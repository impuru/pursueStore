import "dotenv/config";
import { X509Certificate } from "node:crypto";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import express from "express";
import cors from "cors";
import { getRequestToken, isValidToken, issueToken } from "./auth.js";
import { issueCertificate } from "./acmeService.js";
import { complete, createJob, fail, getJob, log, subscribe } from "./jobManager.js";
import {
  getDomainById,
  listDomains,
  removeDomain,
  saveCertificateArtifacts,
  saveDomain,
  type DomainFtpConfig,
  type DomainRecord,
} from "./domainStore.js";
import type { IssueRequest } from "./types.js";

const PORT = Number(process.env.PORT ?? 4000);
const CORS_ORIGIN = (process.env.CORS_ORIGIN ?? "http://localhost:5173").split(",").map((s) => s.trim());

const REQUIRED_ENV = ["ACME_EMAIL", "ACME_ACCOUNT_KEY_PATH", "FTP_HOST", "FTP_USER", "FTP_PASSWORD"] as const;

function assertEnv() {
  const missing = REQUIRED_ENV.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    console.error(
      `Missing required environment variables: ${missing.join(", ")}. Copy .env.example to .env and fill it in.`,
    );
    process.exit(1);
  }
}

assertEnv();

const app = express();
app.use(cors({ origin: CORS_ORIGIN }));
app.use(express.json());

const DOMAIN_RE = /^(?!-)[A-Za-z0-9-]{1,63}(?<!-)(\.(?!-)[A-Za-z0-9-]{1,63}(?<!-))+$/;

function normalizeDomain(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function mask(value: string) {
  return value.length <= 2 ? "****" : `****${value.slice(-2)}`;
}

function decodePassword(passwordBase64: string) {
  return Buffer.from(passwordBase64, "base64").toString("utf8");
}

function isMasked(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("****");
}

function isBase64(value: string) {
  return (
    value.length > 0 &&
    value.length % 4 === 0 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(value) &&
    Buffer.from(value, "base64").toString("base64") === value
  );
}

function publicDomain(domain: DomainRecord) {
  if (!domain.ftp) return { ...domain, ftp: null };
  return {
    ...domain,
    remoteWebroot: domain.ftp.remoteWebroot,
    ftp: {
      host: mask(domain.ftp.host),
      port: domain.ftp.port,
      user: mask(domain.ftp.user),
      password: mask(decodePassword(domain.ftp.passwordBase64)),
      secure: domain.ftp.secure,
      remoteWebroot: domain.ftp.remoteWebroot,
    },
  };
}

function parseFtp(body: Record<string, unknown>, existing?: DomainFtpConfig): DomainFtpConfig | null {
  const source = body.ftp && typeof body.ftp === "object" ? (body.ftp as Record<string, unknown>) : body;
  const value = (key: string) => (typeof source[key] === "string" ? source[key].trim() : "");
  const passwordValue = value("password");
  const passwordIsBase64 = source.passwordIsBase64 === true;
  if (passwordValue && !isMasked(passwordValue) && passwordIsBase64 && !isBase64(passwordValue)) return null;
  const passwordBase64 =
    !passwordValue || isMasked(passwordValue)
      ? existing?.passwordBase64 || ""
      : passwordIsBase64
        ? passwordValue
        : Buffer.from(passwordValue, "utf8").toString("base64");
  const ftp: DomainFtpConfig = {
    host: !value("host") || isMasked(value("host")) ? existing?.host || "" : value("host"),
    port: Number(source.port ?? existing?.port ?? 21),
    user: !value("user") || isMasked(value("user")) ? existing?.user || "" : value("user"),
    passwordBase64,
    secure: source.secure === undefined ? (existing?.secure ?? false) : Boolean(source.secure),
    remoteWebroot:
      !value("remoteWebroot") && !value("webroot")
        ? existing?.remoteWebroot || ""
        : value("remoteWebroot") || value("webroot"),
  };
  return ftp.host && ftp.user && ftp.passwordBase64 && ftp.remoteWebroot && Number.isInteger(ftp.port) ? ftp : null;
}

app.post("/api/auth/login", (req, res) => {
  const token = issueToken(String(req.body?.username ?? ""), String(req.body?.password ?? ""));
  if (!token) return res.status(401).json({ error: "Invalid username or password." });
  res.json({ token });
});

app.use("/api", (req, res, next) => {
  if (req.path === "/auth/login" || req.path === "/health") return next();
  if (!isValidToken(getRequestToken(req.header("authorization"), req.query.token))) {
    return res.status(401).json({ error: "Authentication required." });
  }
  next();
});

app.get("/api/certificates/download", (req, res) => {
  const requestedPath = typeof req.query.path === "string" ? req.query.path : "";
  const backendRoot =
    basename(process.cwd()).toLowerCase() === "backend" ? process.cwd() : resolve(process.cwd(), "backend");
  const certificateRoot = resolve(backendRoot, "data", "cert");
  const filePath = isAbsolute(requestedPath)
    ? resolve(requestedPath)
    : resolve(dirname(certificateRoot), "..", requestedPath.replace(/^backend[\\/]/, ""));
  const pathFromRoot = relative(certificateRoot, filePath);

  if (
    !requestedPath ||
    pathFromRoot.startsWith("..") ||
    pathFromRoot.includes("..\\") ||
    pathFromRoot.includes("../")
  ) {
    return res.status(400).json({ error: "Invalid certificate file path." });
  }

  res.download(filePath, basename(filePath), (error) => {
    const fileError = error as NodeJS.ErrnoException | undefined;
    if (fileError && !res.headersSent)
      res.status(fileError.code === "ENOENT" ? 404 : 500).json({ error: "Certificate file not found." });
  });
});

app.get("/api/domains", async (_req, res) => {
  res.json((await listDomains()).map(publicDomain));
});

app.get("/api/domains/:id", async (req, res) => {
  const domain = await getDomainById(req.params.id);
  if (!domain) return res.status(404).json({ error: "Domain not found." });
  res.json(publicDomain(domain));
});

app.post("/api/domains", async (req, res) => {
  const domain = normalizeDomain(req.body?.domain);
  if (!DOMAIN_RE.test(domain)) return res.status(400).json({ error: "Please provide a valid domain name." });
  const ftpInput =
    req.body?.ftp && typeof req.body.ftp === "object"
      ? (req.body.ftp as Record<string, unknown>)
      : (req.body as Record<string, unknown>);
  const suppliedPassword = typeof ftpInput.password === "string" ? ftpInput.password.trim() : "";
  if (
    ftpInput.passwordIsBase64 === true &&
    suppliedPassword &&
    !isMasked(suppliedPassword) &&
    !isBase64(suppliedPassword)
  ) {
    return res.status(400).json({ error: "FTP password is not valid Base64." });
  }
  const ftp = parseFtp(req.body as Record<string, unknown>);
  res.status(201).json(publicDomain(await saveDomain(domain, ftp ?? undefined)));
});

app.patch("/api/domains/:id", async (req, res) => {
  const existing = await getDomainById(req.params.id);
  if (!existing) return res.status(404).json({ error: "Domain not found." });
  const domain = existing.domain;
  const ftpInput =
    req.body?.ftp && typeof req.body.ftp === "object"
      ? (req.body.ftp as Record<string, unknown>)
      : (req.body as Record<string, unknown>);
  const suppliedPassword = typeof ftpInput.password === "string" ? ftpInput.password.trim() : "";
  if (
    ftpInput.passwordIsBase64 === true &&
    suppliedPassword &&
    !isMasked(suppliedPassword) &&
    !isBase64(suppliedPassword)
  ) {
    return res.status(400).json({ error: "FTP password is not valid Base64." });
  }
  const ftp = parseFtp(req.body as Record<string, unknown>, existing?.ftp);
  res.json(publicDomain(await saveDomain(domain, ftp ?? undefined)));
});

app.delete("/api/domains/:id", async (req, res) => {
  const existing = await getDomainById(req.params.id);
  const removed = existing ? await removeDomain(existing.domain) : false;
  if (!removed) return res.status(404).json({ error: "Domain not found." });
  res.status(204).send();
});

app.post("/api/issue", async (req, res) => {
  const body = req.body as Partial<IssueRequest>;
  const domainRecord = await getDomainById(body.domainId ?? "");
  const domain = domainRecord?.domain ?? "";
  const keyType = body.keyType === "ecdsa" ? "ecdsa" : "rsa";

  if (!domain || !DOMAIN_RE.test(domain)) {
    return res.status(400).json({ error: "Please provide a valid domain name, e.g. example.com" });
  }
  if (domain.includes("*")) {
    return res
      .status(400)
      .json({ error: "Wildcard domains need DNS-01 validation, which this tool does not support." });
  }

  if (!domainRecord) return res.status(404).json({ error: "Save this domain before issuing a certificate." });

  const job = createJob(domain);
  res.json({ jobId: job.id });

  // Run the issuance in the background; progress is streamed over SSE.
  (async () => {
    try {
      const result = await issueCertificate({
        domain,
        keyType,
        remoteWebroot: domainRecord.ftp?.remoteWebroot ?? domainRecord.remoteWebroot,
        domainKeyPath: domainRecord.privateKeyPath,
        email: process.env.ACME_EMAIL!,
        accountKeyPath: process.env.ACME_ACCOUNT_KEY_PATH!,
        ftp: {
          host: domainRecord.ftp?.host ?? process.env.FTP_HOST!,
          port: domainRecord.ftp?.port ?? Number(process.env.FTP_PORT ?? 21),
          user: domainRecord.ftp?.user ?? process.env.FTP_USER!,
          password: domainRecord.ftp ? decodePassword(domainRecord.ftp.passwordBase64) : process.env.FTP_PASSWORD!,
          secure: domainRecord.ftp?.secure ?? (process.env.FTP_SECURE ?? "true").toLowerCase() !== "false",
          remoteWebroot: domainRecord.ftp?.remoteWebroot ?? domainRecord.remoteWebroot,
        },
        onLog: (message) => log(job, message),
      });
      const certificateMatch = result.certificate.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/);
      if (!certificateMatch) throw new Error("The certificate response did not contain a valid PEM certificate.");
      const certificate = new X509Certificate(certificateMatch[0]);
      await saveCertificateArtifacts(
        domain,
        keyType,
        result.certificate,
        result.privateKey,
        result.csr,
        new Date(certificate.validTo).toISOString(),
      );
      complete(job, result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[ACME] Certificate issuance failed for ${domain}:`, err);
      fail(job, message);
    }
  })();
});

app.get("/api/issue/:jobId/stream", (req, res) => {
  const job = getJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: "Unknown job id" });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  // Replay anything that already happened before this client connected.
  for (const entry of job.logs) {
    res.write(`data: ${JSON.stringify(entry)}\n\n`);
  }
  if (job.status === "done" && job.result) {
    res.write(`data: ${JSON.stringify({ type: "done", result: job.result })}\n\n`);
  } else if (job.status === "error" && job.error) {
    res.write(`data: ${JSON.stringify({ type: "error", message: job.error })}\n\n`);
  }

  const unsubscribe = subscribe(job, (event) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
    if (event.type === "done" || event.type === "error") {
      res.end();
    }
  });

  req.on("close", unsubscribe);
});

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`Pursue Store backend listening on http://localhost:${PORT}`);
});
