import * as acme from "acme-client";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { existsSync } from "node:fs";
import type { FtpConfig } from "./ftpService.js";
import { removeChallengeFile, uploadChallengeFile } from "./ftpService.js";
import type { KeyType } from "./types.js";

export interface AcmeIssueOptions {
  domain: string;
  keyType: KeyType;
  email: string;
  accountKeyPath: string;
  ftp: FtpConfig;
  onLog: (message: string) => void;
}

export interface AcmeIssueResult {
  certificate: string;
  privateKey: string;
  csr: string;
}

async function loadOrCreateAccountKey(path: string, onLog: (m: string) => void): Promise<Buffer> {
  if (existsSync(path)) {
    onLog("Reusing existing ACME account key.");
    return readFile(path);
  }
  onLog("No ACME account key found, generating a new one.");
  const key = await acme.crypto.createPrivateKey();
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, key);
  return key;
}

async function createDomainKey(keyType: KeyType): Promise<Buffer> {
  return keyType === "ecdsa"
    ? acme.crypto.createPrivateEcdsaKey("P-256")
    : acme.crypto.createPrivateRsaKey(2048);
}

export async function issueCertificate(options: AcmeIssueOptions): Promise<AcmeIssueResult> {
  const { domain, keyType, email, accountKeyPath, ftp, onLog } = options;

  const accountKey = await loadOrCreateAccountKey(accountKeyPath, onLog);

  const client = new acme.Client({
    directoryUrl: acme.directory.letsencrypt.production,
    accountKey,
  });

  onLog("Registering / confirming ACME account with Let's Encrypt...");
  await client.createAccount({
    termsOfServiceAgreed: true,
    contact: [`mailto:${email}`],
  });

  onLog(`Generating ${keyType === "ecdsa" ? "ECDSA P-256" : "RSA 2048"} key pair for ${domain}...`);
  const domainKey = await createDomainKey(keyType);
  const [, csr] = await acme.crypto.createCsr(
    { commonName: domain },
    domainKey
  );

  onLog("Creating certificate order...");
  const order = await client.createOrder({
    identifiers: [{ type: "dns", value: domain }],
  });

  const authorizations = await client.getAuthorizations(order);

  for (const authz of authorizations) {
    const challenge = authz.challenges.find((c) => c.type === "http-01");
    if (!challenge) {
      throw new Error(
        `Let's Encrypt did not offer an http-01 challenge for ${authz.identifier.value}.`
      );
    }

    const keyAuthorization = await client.getChallengeKeyAuthorization(challenge);
    const remotePath = `${ftp.remoteWebroot}/.well-known/acme-challenge/${challenge.token}`;

    onLog(`Uploading validation file to FTP path ${remotePath} ...`);
    await uploadChallengeFile(ftp, challenge.token, keyAuthorization);

    onLog(
      `Validation file uploaded. Make sure http://${authz.identifier.value}/.well-known/acme-challenge/${challenge.token} is publicly reachable.`
    );

    try {
      onLog("Notifying Let's Encrypt that the challenge is ready...");
      await client.completeChallenge(challenge);

      onLog("Waiting for Let's Encrypt to validate the challenge...");
      await client.waitForValidStatus(challenge);
      onLog(`Challenge for ${authz.identifier.value} validated successfully.`);
    } finally {
      onLog("Removing validation file from FTP server...");
      await removeChallengeFile(ftp, challenge.token);
    }
  }

  onLog("Finalizing order and requesting certificate...");
  await client.finalizeOrder(order, csr);
  const certificate = await client.getCertificate(order);

  onLog("Certificate issued successfully.");

  return {
    certificate,
    privateKey: domainKey.toString(),
    csr: csr.toString(),
  };
}
