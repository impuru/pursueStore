import { randomUUID } from "node:crypto";
import type { Job, JobEvent, JobResult } from "./types.js";

// Simple in-memory job store. Fine for a single-instance tool like this;
// swap for Redis/DB if you ever need multi-instance deployment.
const jobs = new Map<string, Job>();

export function createJob(domain: string): Job {
  const job: Job = {
    id: randomUUID(),
    status: "pending",
    domain,
    logs: [],
    subscribers: new Set(),
  };
  jobs.set(job.id, job);
  return job;
}

export function getJob(id: string): Job | undefined {
  return jobs.get(id);
}

function emit(job: Job, event: JobEvent) {
  for (const subscriber of job.subscribers) {
    subscriber(event);
  }
}

export function log(job: Job, message: string) {
  job.status = job.status === "pending" ? "running" : job.status;
  const entry = { type: "log" as const, message, timestamp: new Date().toISOString() };
  job.logs.push(entry);
  emit(job, entry);
}

export function complete(job: Job, result: JobResult) {
  job.status = "done";
  job.result = result;
  emit(job, { type: "done", result });
}

export function fail(job: Job, message: string) {
  job.status = "error";
  job.error = message;
  emit(job, { type: "error", message });
}

export function subscribe(job: Job, cb: (event: JobEvent) => void) {
  job.subscribers.add(cb);
  return () => job.subscribers.delete(cb);
}
