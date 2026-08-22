export type KeyType = "rsa" | "ecdsa";

export interface CertificateResult {
  certificate: string;
  privateKey: string;
  csr: string;
}

export type IssueEvent =
  | { type: "log"; message: string; timestamp: string }
  | { type: "done"; result: CertificateResult }
  | { type: "error"; message: string };

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:4000";

export async function startIssuance(domain: string, keyType: KeyType): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/issue`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ domain, keyType }),
  });

  if (!res.ok) {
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
  const source = new EventSource(`${BASE_URL}/api/issue/${jobId}/stream`);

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
