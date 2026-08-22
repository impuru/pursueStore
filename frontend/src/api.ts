export type KeyType = "rsa" | "ecdsa";

export interface CertificateResult {
  certificate: string;
  privateKey: string;
  csr: string;
}

export interface CertificateHistoryEntry {
  issuedAt: string;
  certificateExpiresAt: string;
  certificatePath: string;
  privateKeyPath: string;
  csrPath: string;
  keyType: KeyType;
}

export interface DomainRecord {
  id: string;
  domain: string;
  ftp: {
    host: string;
    port: number;
    user: string;
    password: string;
    secure: boolean;
    remoteWebroot: string;
  } | null;
  remoteWebroot: string;
  createdAt: string;
  updatedAt: string;
  certificateExpiresAt?: string;
  certificatePath?: string;
  privateKeyPath?: string;
  csrPath?: string;
  certificateHistory: CertificateHistoryEntry[];
}

export interface DomainFtpInput {
  host: string;
  port: number;
  user: string;
  password: string;
  secure: boolean;
  remoteWebroot: string;
  passwordIsBase64?: boolean;
}

export type IssueEvent =
  | { type: "log"; message: string; timestamp: string }
  | { type: "done"; result: CertificateResult }
  | { type: "error"; message: string };

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:4000";

let authToken = sessionStorage.getItem("pursue-store-auth-token");

export function setAuthToken(token: string | null) {
  authToken = token;
  if (token) sessionStorage.setItem("pursue-store-auth-token", token);
  else sessionStorage.removeItem("pursue-store-auth-token");
}

export function hasAuthToken() {
  return Boolean(authToken);
}

export async function login(username: string, password: string): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
  if (!res.ok || !data.token) throw new Error(data.error ?? "Unable to sign in.");
  setAuthToken(data.token);
  return data.token;
}

export function certificateDownloadUrl(path: string): string {
  return `${BASE_URL}/api/certificates/download?path=${encodeURIComponent(path)}&token=${encodeURIComponent(authToken ?? "")}`;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers);
  if (authToken) headers.set("Authorization", `Bearer ${authToken}`);
  const res = await fetch(`${BASE_URL}${path}`, { ...options, headers });
  if (!res.ok) {
    if (res.status === 401) handleUnauthorized();
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? "Request failed.");
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

function handleUnauthorized() {
  setAuthToken(null);
  window.dispatchEvent(new Event("auth-expired"));
}

export function listDomains(): Promise<DomainRecord[]> {
  return request<DomainRecord[]>("/api/domains");
}

export function saveDomain(domain: string, ftp?: DomainFtpInput, editingDomainId?: string): Promise<DomainRecord> {
  const path = editingDomainId ? `/api/domains/${encodeURIComponent(editingDomainId)}` : "/api/domains";
  return request<DomainRecord>(path, {
    method: editingDomainId ? "PATCH" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(ftp ? { domain, ftp } : { domain }),
  });
}

export function deleteDomain(id: string): Promise<void> {
  return request<void>(`/api/domains/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function getDomainById(id: string): Promise<DomainRecord> {
  return request<DomainRecord>(`/api/domains/${encodeURIComponent(id)}`);
}

export async function startIssuance(domainId: string, keyType: KeyType): Promise<string> {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (authToken) headers.set("Authorization", `Bearer ${authToken}`);
  const res = await fetch(`${BASE_URL}/api/issue`, {
    method: "POST",
    headers,
    body: JSON.stringify({ domainId, keyType }),
  });

  if (!res.ok) {
    if (res.status === 401) handleUnauthorized();
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? "Failed to start certificate issuance.");
  }

  const data = (await res.json()) as { jobId: string };
  return data.jobId;
}

/**
 * Opens an SSE stream for the given job and invokes `onEvent` for every
 * log line / completion / error. Returns a cleanup function to close the stream early.
 */
export function streamIssuance(jobId: string, onEvent: (event: IssueEvent) => void): () => void {
  const source = new EventSource(`${BASE_URL}/api/issue/${jobId}/stream?token=${encodeURIComponent(authToken ?? "")}`);

  source.onmessage = (evt) => {
    const parsed = JSON.parse(evt.data) as IssueEvent;
    onEvent(parsed);
    if (parsed.type === "done" || parsed.type === "error") {
      source.close();
    }
  };

  source.onerror = () => {
    onEvent({ type: "error", message: "Lost connection to the server." });
    source.close();
  };

  return () => source.close();
}
