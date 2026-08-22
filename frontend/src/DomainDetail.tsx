import { useEffect, useRef, useState, type FormEvent } from "react";
import CertificateForm from "./components/CertificateForm";
import CertificateResult from "./components/CertificateResult";
import LogConsole, { type LogLine } from "./components/LogConsole";
import {
  certificateDownloadUrl,
  getDomainById,
  saveDomain,
  startIssuance,
  streamIssuance,
  type CertificateResult as Result,
  type DomainFtpInput,
  type DomainRecord,
  type KeyType,
} from "./api";

type Status = "idle" | "running" | "done" | "error";

function FtpDetails({ record, onSaved }: { record: DomainRecord; onSaved: (record: DomainRecord) => void }) {
  const [editing, setEditing] = useState(false);
  const [host, setHost] = useState("");
  const [port, setPort] = useState(String(record.ftp?.port ?? 21));
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [webroot, setWebroot] = useState("");
  const [secure, setSecure] = useState(record.ftp?.secure ?? false);
  const [passwordIsBase64, setPasswordIsBase64] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function startEditing() {
    setHost("");
    setUser("");
    setPassword("");
    setWebroot("");
    setPort(String(record.ftp?.port ?? 21));
    setSecure(record.ftp?.secure ?? false);
    setPasswordIsBase64(false);
    setError(null);
    setEditing(true);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!record.ftp && (!host.trim() || !user.trim() || !password.trim() || !webroot.trim())) {
      setError("Complete all FTP details before saving.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const ftp: DomainFtpInput = {
        host: host.trim() || record.ftp?.host || "",
        port: Number(port),
        user: user.trim() || record.ftp?.user || "",
        password: password || record.ftp?.password || "",
        secure,
        remoteWebroot: webroot.trim() || record.ftp?.remoteWebroot || "",
        passwordIsBase64,
      };
      onSaved(await saveDomain(record.domain, ftp, record.id));
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update FTP details.");
    } finally {
      setSaving(false);
    }
  }

  if (editing)
    return (
      <div
        className="modal-backdrop"
        role="presentation"
        onMouseDown={(event) => event.target === event.currentTarget && setEditing(false)}
      >
        <form className="ftp-details-panel ftp-edit-modal" onSubmit={submit}>
          <div className="ftp-panel-heading">
            <div>
              <p className="eyebrow">Deployment</p>
              <h2>Update FTP details</h2>
            </div>
            <button type="button" className="icon-button" aria-label="Close" onClick={() => setEditing(false)}>
              x
            </button>
          </div>
          <div className="ftp-edit-grid">
            <div className="field">
              <label htmlFor="detail-ftp-host">FTP host</label>
              <input
                id="detail-ftp-host"
                value={host}
                onChange={(event) => setHost(event.target.value)}
                placeholder={record.ftp?.host ?? "ftp.example.com"}
              />
            </div>
            <div className="field">
              <label htmlFor="detail-ftp-port">Port</label>
              <input
                id="detail-ftp-port"
                type="number"
                min="1"
                max="65535"
                value={port}
                onChange={(event) => setPort(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="detail-ftp-user">Username</label>
              <input
                id="detail-ftp-user"
                value={user}
                onChange={(event) => setUser(event.target.value)}
                placeholder={record.ftp?.user ?? "FTP username"}
              />
            </div>
            <div className="field">
              <label className="password-label" htmlFor="detail-ftp-password">
                <span>Password</span>
                <span className="inline-checkbox">
                  <input
                    type="checkbox"
                    checked={passwordIsBase64}
                    onChange={(event) => setPasswordIsBase64(event.target.checked)}
                  />{" "}
                  Base64
                </span>
              </label>
              <input
                id="detail-ftp-password"
                type={passwordIsBase64 ? "text" : "password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={record.ftp?.password ?? "Leave unchanged"}
              />
            </div>
            <div className="field">
              <label htmlFor="detail-ftp-webroot">Remote webroot</label>
              <input
                id="detail-ftp-webroot"
                value={webroot}
                onChange={(event) => setWebroot(event.target.value)}
                placeholder={record.ftp?.remoteWebroot ?? "/public_html"}
              />
            </div>
          </div>
          <label className="checkbox-field">
            <input type="checkbox" checked={secure} onChange={(event) => setSecure(event.target.checked)} /> Use secure
            FTP
          </label>
          {error && <p className="field-error">{error}</p>}
          <div className="modal-actions">
            <button type="button" className="secondary-button" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={saving}>
              {saving ? "Saving..." : "Save FTP details"}
            </button>
          </div>
        </form>
      </div>
    );

  return (
    <section className="ftp-details-panel">
      <div className="ftp-panel-heading">
        <div>
          <p className="eyebrow">Deployment</p>
          <h2>FTP details</h2>
        </div>
        <button type="button" className="secondary-button" onClick={startEditing}>
          Edit
        </button>
      </div>
      {record.ftp ? (
        <div className="masked-ftp ftp-detail-list">
          <span>Host {record.ftp.host}</span>
          <span>Port {record.ftp.port}</span>
          <span>User {record.ftp.user}</span>
          <span>Password {record.ftp.password}</span>
          <span>Webroot {record.ftp.remoteWebroot}</span>
          <span>{record.ftp.secure ? "Secure FTP enabled" : "Plain FTP enabled"}</span>
        </div>
      ) : (
        <p className="history-empty">No custom FTP details saved. Add them before issuing.</p>
      )}
    </section>
  );
}

export default function DomainDetail({ domainId }: { domainId: string }) {
  const [domainName, setDomainName] = useState("");
  const [domainRecord, setDomainRecord] = useState<DomainRecord | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [lines, setLines] = useState<LogLine[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const stopStreamRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    getDomainById(domainId)
      .then((record) => {
        setDomainRecord(record);
        setDomainName(record.domain);
      })
      .catch((err) => setErrorMessage(err instanceof Error ? err.message : "Unable to load domain history."));
  }, [domainId]);

  async function handleSubmit(_domain: string, keyType: KeyType) {
    stopStreamRef.current?.();
    setResult(null);
    setErrorMessage(null);
    setLines([]);
    setStatus("running");
    try {
      const jobId = await startIssuance(domainId, keyType);
      stopStreamRef.current = streamIssuance(jobId, (event) => {
        if (event.type === "log")
          setLines((previous) => [...previous, { message: event.message, timestamp: event.timestamp }]);
        else if (event.type === "done") {
          setResult(event.result);
          setStatus("done");
          getDomainById(domainId)
            .then(setDomainRecord)
            .catch(() => undefined);
        } else {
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
    <div className="page manage-page">
      <header className="page-header">
        <a className="back-link" href="/">
          ← All domains
        </a>
        <p className="eyebrow">HTTP-01 · via FTP</p>
        <h1>Issue an SSL certificate</h1>
        <p className="subtitle">
          Request a certificate for <strong>{domainName}</strong> from Let&apos;s Encrypt.
        </p>
      </header>
      <main className="manage-layout">
        <section className="manage-flow">
          <CertificateForm
            key={domainRecord?.id ?? "loading"}
            initialDomain={domainName}
            lockDomain
            disabled={status === "running"}
            onSubmit={handleSubmit}
          />
          {errorMessage && (
            <div className="error-banner" role="alert">
              {errorMessage}
            </div>
          )}
          <LogConsole lines={lines} status={status} />
          {status === "done" && result && <CertificateResult domain={domainName} result={result} />}
        </section>
        <aside className="manage-sidebar">
          <div className="history-panel">
            <div className="history-heading">
              <p className="eyebrow">Archive</p>
              <h2>Certificate history</h2>
            </div>
            {!domainRecord?.certificateHistory.length ? (
              <p className="history-empty">Issued certificates will appear here.</p>
            ) : (
              <div className="history-list">
                {[...domainRecord.certificateHistory].reverse().map((entry) => (
                  <article className="history-entry" key={`${entry.issuedAt}-${entry.certificatePath}`}>
                    <div className="history-entry-top">
                      <span className="domain-status" />
                      <span>{entry.keyType.toUpperCase()}</span>
                    </div>
                    <strong>{new Date(entry.issuedAt).toLocaleDateString()}</strong>
                    <p>Expires {new Date(entry.certificateExpiresAt).toLocaleDateString()}</p>
                    <dl>
                      <dt>Certificate</dt>
                      <dd>{entry.certificatePath}</dd>
                      <dt>Private key</dt>
                      <dd>{entry.privateKeyPath}</dd>
                      <dt>CSR</dt>
                      <dd>{entry.csrPath}</dd>
                    </dl>
                    <div className="history-downloads">
                      <a href={certificateDownloadUrl(entry.certificatePath)} className="history-download" download>
                        Certificate
                      </a>
                      <a href={certificateDownloadUrl(entry.privateKeyPath)} className="history-download" download>
                        Private key
                      </a>
                      <a href={certificateDownloadUrl(entry.csrPath)} className="history-download" download>
                        CSR
                      </a>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
          {domainRecord && <FtpDetails record={domainRecord} onSaved={setDomainRecord} />}
        </aside>
      </main>
      <footer className="page-footer">
        <p>Certificates are issued directly by Let&apos;s Encrypt. Private keys are only returned to this browser.</p>
      </footer>
    </div>
  );
}
