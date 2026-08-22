import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { basename, dirname, join, relative, resolve } from "node:path";

export interface CertificateHistoryEntry {
  issuedAt: string;
  certificateExpiresAt: string;
  certificatePath: string;
  privateKeyPath: string;
  csrPath: string;
  keyType: "rsa" | "ecdsa";
}

export interface DomainFtpConfig {
  host: string;
  port: number;
  user: string;
  passwordBase64: string;
  secure: boolean;
  remoteWebroot: string;
}

export interface DomainRecord {
  id: string;
  domain: string;
  ftp?: DomainFtpConfig;
  remoteWebroot: string;
  createdAt: string;
  updatedAt: string;
  certificateExpiresAt?: string;
  certificatePath?: string;
  privateKeyPath?: string;
  csrPath?: string;
  certificateHistory: CertificateHistoryEntry[];
}

const dataDirectory =
  basename(process.cwd()).toLowerCase() === "backend"
    ? resolve(process.cwd(), "data")
    : resolve(process.cwd(), "backend", "data");
const filePath = join(dataDirectory, "domainList.json");
const certificateDirectory = join(dataDirectory, "cert");

async function readDomains(): Promise<DomainRecord[]> {
  try {
    const content = await readFile(filePath, "utf8");
    const parsed = JSON.parse(content) as unknown;
    if (!Array.isArray(parsed)) return [];
    let migratedPassword = false;
    const domains = (parsed as (Partial<DomainRecord> & { ftp?: DomainFtpConfig & { password?: string } })[]).map(
      (domain) => {
        const ftp = domain.ftp;
        if (ftp && !ftp.passwordBase64 && ftp.password) {
          ftp.passwordBase64 = Buffer.from(ftp.password, "utf8").toString("base64");
          delete ftp.password;
          migratedPassword = true;
        }
        return {
          ...domain,
          id: domain.id ?? randomUUID(),
          certificateHistory: domain.certificateHistory ?? [],
        } as DomainRecord;
      },
    );
    if ((parsed as Partial<DomainRecord>[]).some((domain) => !domain.id) || migratedPassword)
      await writeDomains(domains);
    return domains;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

async function writeDomains(domains: DomainRecord[]) {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(domains, null, 2)}\n`, "utf8");
}

export async function listDomains(): Promise<DomainRecord[]> {
  return readDomains();
}

export async function getDomain(domain: string): Promise<DomainRecord | undefined> {
  const domains = await readDomains();
  return domains.find((item) => item.domain === domain);
}

export async function getDomainById(id: string): Promise<DomainRecord | undefined> {
  const domains = await readDomains();
  return domains.find((item) => item.id === id);
}

export async function saveDomain(domain: string, ftp?: DomainFtpConfig): Promise<DomainRecord> {
  const domains = await readDomains();
  const now = new Date().toISOString();
  const existing = domains.find((item) => item.domain === domain);
  const record: DomainRecord = existing
    ? {
        ...existing,
        ...(ftp ? { ftp, remoteWebroot: ftp.remoteWebroot } : {}),
        updatedAt: now,
        certificateHistory: existing.certificateHistory ?? [],
      }
    : {
        id: randomUUID(),
        domain,
        ...(ftp ? { ftp, remoteWebroot: ftp.remoteWebroot } : {}),
        remoteWebroot: ftp?.remoteWebroot ?? "",
        createdAt: now,
        updatedAt: now,
        certificateHistory: [],
      };
  const next = existing ? domains.map((item) => (item.domain === domain ? record : item)) : [...domains, record];
  await writeDomains(next);
  return record;
}

export async function removeDomain(domain: string): Promise<boolean> {
  const domains = await readDomains();
  const next = domains.filter((item) => item.domain !== domain);
  if (next.length === domains.length) return false;
  await writeDomains(next);
  return true;
}

export async function saveCertificateArtifacts(
  domain: string,
  keyType: "rsa" | "ecdsa",
  certificate: string,
  privateKey: string,
  csr: string,
  certificateExpiresAt: string,
) {
  const domains = await readDomains();
  const existing = domains.find((item) => item.domain === domain);
  if (!existing) throw new Error(`Cannot save certificate artifacts: domain ${domain} was not found.`);

  const issuedAt = new Date().toISOString();
  const fileStamp = issuedAt.replace(/[^0-9]/g, "").slice(0, 17);
  const domainDirectory = join(certificateDirectory, domain);
  await mkdir(domainDirectory, { recursive: true });

  const certificatePath = join(domainDirectory, `${domain}-${fileStamp}-fullchain.pem`);
  const privateKeyPath = join(domainDirectory, `${domain}-${fileStamp}-privkey.pem`);
  const csrPath = join(domainDirectory, `${domain}-${fileStamp}.csr`);
  await Promise.all([
    writeFile(certificatePath, certificate, "utf8"),
    writeFile(privateKeyPath, privateKey, { encoding: "utf8", mode: 0o600 }),
    writeFile(csrPath, csr, "utf8"),
  ]);

  const relativePath = (path: string) => relative(process.cwd(), path).replaceAll("\\", "/");
  const historyEntry: CertificateHistoryEntry = {
    issuedAt,
    certificateExpiresAt,
    certificatePath: relativePath(certificatePath),
    privateKeyPath: relativePath(privateKeyPath),
    csrPath: relativePath(csrPath),
    keyType,
  };
  const next = domains.map((item) =>
    item.domain === domain
      ? {
          ...item,
          updatedAt: issuedAt,
          certificateExpiresAt,
          certificatePath: historyEntry.certificatePath,
          privateKeyPath: historyEntry.privateKeyPath,
          csrPath: historyEntry.csrPath,
          certificateHistory: [...(item.certificateHistory ?? []), historyEntry],
        }
      : item,
  );
  await writeDomains(next);
}
