export type KeyType = "rsa" | "ecdsa";

export interface IssueRequest {
  domainId: string;
  keyType: KeyType;
}

export type JobStatus = "pending" | "running" | "done" | "error";

export interface JobResult {
  certificate: string; // full chain, PEM
  privateKey: string; // domain private key, PEM
  csr: string; // PEM, informational
}

export interface JobLogEvent {
  type: "log";
  message: string;
  timestamp: string;
}

export interface JobDoneEvent {
  type: "done";
  result: JobResult;
}

export interface JobErrorEvent {
  type: "error";
  message: string;
}

export type JobEvent = JobLogEvent | JobDoneEvent | JobErrorEvent;

export interface Job {
  id: string;
  status: JobStatus;
  domain: string;
  logs: JobLogEvent[];
  result?: JobResult;
  error?: string;
  subscribers: Set<(event: JobEvent) => void>;
}
