import { useRef, useState } from "react";
import CertificateForm from "./components/CertificateForm";
import LogConsole, { type LogLine } from "./components/LogConsole";
import CertificateResult from "./components/CertificateResult";
import { startIssuance, streamIssuance, type CertificateResult as Result, type KeyType } from "./api";

type Status = "idle" | "running" | "done" | "error";

export default function App() {
  const [status, setStatus] = useState<Status>("idle");
  const [domain, setDomain] = useState("");
  const [lines, setLines] = useState<LogLine[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const stopStreamRef = useRef<(() => void) | null>(null);

  async function handleSubmit(domainValue: string, keyType: KeyType) {
    stopStreamRef.current?.();
    setDomain(domainValue);
    setResult(null);
    setErrorMessage(null);
    setLines([]);
    setStatus("running");

    try {
      const jobId = await startIssuance(domainValue, keyType);
      stopStreamRef.current = streamIssuance(jobId, (event) => {
        if (event.type === "log") {
          setLines((prev) => [...prev, { message: event.message, timestamp: event.timestamp }]);
        } else if (event.type === "done") {
          setResult(event.result);
          setStatus("done");
        } else if (event.type === "error") {
          setErrorMessage(event.message);
          setStatus("error");
        }
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Something went wrong.");
      setStatus("error");
    }
  }

  return (
    <div className="page">
      <header className="page-header">
        <p className="eyebrow">HTTP-01 · via FTP</p>
        <h1>Issue an SSL certificate</h1>
        <p className="subtitle">
          Enter a domain, and this tool will request a certificate from Let&apos;s Encrypt, publish the
          validation file to your web server over FTP, and hand you back the certificate and key.
        </p>
      </header>

      <main className="page-main">
        <CertificateForm disabled={status === "running"} onSubmit={handleSubmit} />

        {errorMessage && (
          <div className="error-banner" role="alert">
            {errorMessage}
          </div>
        )}

        <LogConsole lines={lines} status={status} />

        {status === "done" && result && <CertificateResult domain={domain} result={result} />}
      </main>

      <footer className="page-footer">
        <p>Certificates are issued directly by Let&apos;s Encrypt. This tool never sees or stores your keys.</p>
      </footer>
    </div>
  );
}
