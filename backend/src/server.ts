import "dotenv/config";
import express from "express";
import cors from "cors";
import { issueCertificate } from "./acmeService.js";
import { complete, createJob, fail, getJob, log, subscribe } from "./jobManager.js";
import type { IssueRequest } from "./types.js";

const PORT = Number(process.env.PORT ?? 4000);
const CORS_ORIGIN = (process.env.CORS_ORIGIN ?? "http://localhost:5173")
  .split(",")
  .map((s) => s.trim());

const REQUIRED_ENV = [
  "ACME_EMAIL",
  "ACME_ACCOUNT_KEY_PATH",
  "FTP_HOST",
  "FTP_USER",
  "FTP_PASSWORD",
  "FTP_REMOTE_WEBROOT",
] as const;

function assertEnv() {
  const missing = REQUIRED_ENV.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    // eslint-disable-next-line no-console
    console.error(
      `Missing required environment variables: ${missing.join(", ")}. Copy .env.example to .env and fill it in.`
    );
    process.exit(1);
  }
}

assertEnv();

const app = express();
app.use(cors({ origin: CORS_ORIGIN }));
app.use(express.json());

const DOMAIN_RE = /^(?!-)[A-Za-z0-9-]{1,63}(?<!-)(\.(?!-)[A-Za-z0-9-]{1,63}(?<!-))+$/;

app.post("/api/issue", (req, res) => {
  const body = req.body as Partial<IssueRequest>;
  const domain = (body.domain ?? "").trim().toLowerCase();
  const keyType = body.keyType === "ecdsa" ? "ecdsa" : "rsa";

  if (!domain || !DOMAIN_RE.test(domain)) {
    return res.status(400).json({ error: "Please provide a valid domain name, e.g. example.com" });
  }
  if (domain.includes("*")) {
    return res
      .status(400)
      .json({ error: "Wildcard domains need DNS-01 validation, which this tool does not support." });
  }

  const job = createJob(domain);
  res.json({ jobId: job.id });

  // Run the issuance in the background; progress is streamed over SSE.
  (async () => {
    try {
      const result = await issueCertificate({
        domain,
        keyType,
        email: process.env.ACME_EMAIL!,
        accountKeyPath: process.env.ACME_ACCOUNT_KEY_PATH!,
        ftp: {
          host: process.env.FTP_HOST!,
          port: Number(process.env.FTP_PORT ?? 21),
          user: process.env.FTP_USER!,
          password: process.env.FTP_PASSWORD!,
          secure: (process.env.FTP_SECURE ?? "true").toLowerCase() !== "false",
          remoteWebroot: process.env.FTP_REMOTE_WEBROOT!,
        },
        onLog: (message) => log(job, message),
      });
      complete(job, result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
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
  // eslint-disable-next-line no-console
  console.log(`ACME SSL backend listening on http://localhost:${PORT}`);
});
