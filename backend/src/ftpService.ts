import { Client } from "basic-ftp";
import { Readable } from "node:stream";

export interface FtpConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  secure: boolean;
  remoteWebroot: string; // e.g. /public_html
}

function joinRemotePath(...parts: string[]): string {
  return parts
    .join("/")
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/");
}

/**
 * Uploads `content` as a plain-text file to
 * <remoteWebroot>/.well-known/acme-challenge/<token>
 * creating the directory structure on the FTP server if it doesn't exist yet.
 */
export async function uploadChallengeFile(
  config: FtpConfig,
  token: string,
  content: string
): Promise<string> {
  const client = new Client();
  client.ftp.verbose = false;

  const remoteDir = joinRemotePath(config.remoteWebroot, ".well-known", "acme-challenge");
  const remoteFile = joinRemotePath(remoteDir, token);

  try {
    await client.access({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      secure: config.secure,
    });

    await client.ensureDir(remoteDir);
    // ensureDir leaves the client's cwd inside remoteDir, go back to root
    // so uploadFrom receives an unambiguous absolute-style path next time.
    await client.uploadFrom(Readable.from(Buffer.from(content, "utf8")), token);
  } finally {
    client.close();
  }

  return remoteFile;
}

export async function removeChallengeFile(config: FtpConfig, token: string): Promise<void> {
  const client = new Client();
  client.ftp.verbose = false;
  const remoteDir = joinRemotePath(config.remoteWebroot, ".well-known", "acme-challenge");

  try {
    await client.access({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      secure: config.secure,
    });
    await client.cd(remoteDir);
    await client.remove(token);
  } catch {
    // Best-effort cleanup only - leaving a stale challenge file behind is harmless.
  } finally {
    client.close();
  }
}
