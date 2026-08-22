import { createHmac, timingSafeEqual } from "node:crypto";

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

function secureEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export function issueToken(username: string, password: string) {
  const configuredUsername = process.env.AUTH_USERNAME;
  const configuredPassword = process.env.AUTH_PASSWORD;
  if (
    !configuredUsername ||
    !configuredPassword ||
    !secureEqual(username, configuredUsername) ||
    !secureEqual(password, configuredPassword)
  ) {
    return null;
  }

  const payload = Buffer.from(JSON.stringify({ username, issuedAt: Date.now() })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function isValidToken(token: string | undefined) {
  if (!token) return false;
  const [payload, signature] = token.split(".");
  if (!payload || !signature || !secureEqual(signature, sign(payload))) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { issuedAt?: number };
    return typeof parsed.issuedAt === "number" && Date.now() - parsed.issuedAt < TOKEN_TTL_MS;
  } catch {
    return false;
  }
}

export function getRequestToken(authorization: string | undefined, queryToken?: unknown) {
  if (authorization?.startsWith("Bearer ")) return authorization.slice(7);
  return typeof queryToken === "string" ? queryToken : undefined;
}

function sign(payload: string) {
  const secret = process.env.AUTH_TOKEN_SECRET || process.env.AUTH_PASSWORD;
  return createHmac("sha256", secret ?? "missing-auth-secret")
    .update(payload)
    .digest("base64url");
}
