import { useEffect, useState, type FormEvent } from "react";
import { deleteDomain, listDomains, saveDomain, type DomainRecord } from "./api";

const DOMAIN_RE = /^(?!-)[a-zA-Z0-9-]{1,63}(?<!-)(\.(?!-)[a-zA-Z0-9-]{1,63}(?<!-))+$/;
const manageUrl = (id: string) => `/${encodeURIComponent(id)}/manage`;

function DomainModal({
  domain,
  onClose,
  onSaved,
}: {
  domain: DomainRecord | null;
  onClose: () => void;
  onSaved: (record: DomainRecord) => void;
}) {
  const [name, setName] = useState(domain?.domain ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const normalized = name.trim().toLowerCase();
    if (!DOMAIN_RE.test(normalized)) return setError("Enter a valid domain, e.g. example.com.");
    setBusy(true);
    try {
      onSaved(await saveDomain(normalized, undefined, domain?.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save domain.");
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <form className="domain-modal" onSubmit={submit}>
        <div className="modal-heading">
          <div>
            <p className="eyebrow">Domain setup</p>
            <h2>{domain ? "Edit domain" : "Add a domain"}</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Close" onClick={onClose}>
            x
          </button>
        </div>
        <div className="field">
          <label htmlFor="domain-url">Domain URL</label>
          <input
            id="domain-url"
            type="text"
            value={name}
            disabled={Boolean(domain)}
            onChange={(event) => setName(event.target.value)}
            placeholder="example.com"
            autoFocus
          />
        </div>
        {error && <p className="field-error">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? "Saving..." : "Save domain"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function DomainDashboard() {
  const [domains, setDomains] = useState<DomainRecord[]>([]);
  const [modalDomain, setModalDomain] = useState<DomainRecord | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);

  useEffect(() => {
    listDomains()
      .then(setDomains)
      .catch((err) => setError(err instanceof Error ? err.message : "Unable to load domains."));
  }, []);

  async function remove(domain: DomainRecord) {
    if (!window.confirm(`Delete ${domain.domain}?`)) return;
    try {
      await deleteDomain(domain.id);
      setDomains((current) => current.filter((item) => item.id !== domain.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete domain.");
    }
  }

  function updateDomain(record: DomainRecord) {
    setDomains((current) =>
      current.some((item) => item.domain === record.domain)
        ? current.map((item) => (item.domain === record.domain ? record : item))
        : [...current, record],
    );
    setModalDomain(undefined);
  }

  return (
    <div className="page dashboard-page">
      <header className="page-header dashboard-header">
        <div>
          <p className="eyebrow">Pursue Store certificate workspace</p>
          <h1>Your domains</h1>
          <p className="subtitle">Manage domains and certificates from one workspace.</p>
        </div>
        <button className="primary-button" onClick={() => setModalDomain(null)}>
          + Add domain
        </button>
      </header>
      <main className="page-main">
        {error && (
          <div className="error-banner" role="alert">
            {error}
          </div>
        )}
        {domains.length === 0 ? (
          <section className="empty-state">
            <span className="empty-mark">+</span>
            <h2>No domains yet</h2>
            <p>Add your first domain to begin.</p>
            <button className="primary-button" onClick={() => setModalDomain(null)}>
              Add a domain
            </button>
          </section>
        ) : (
          <div className="domain-grid">
            {domains.map((domain) => (
              <article className="domain-card" key={domain.id}>
                <div className="domain-card-top">
                  <span className="domain-status" />
                  <span className="domain-label">
                    {domain.certificateExpiresAt ? "Certificate active" : "Ready to issue"}
                  </span>
                  <div className="menu-wrap">
                    <button
                      className="icon-button dots-button"
                      aria-label={`Actions for ${domain.domain}`}
                      onClick={() => setOpenMenu(openMenu === domain.domain ? null : domain.domain)}
                    >
                      ...
                    </button>
                    {openMenu === domain.domain && (
                      <div className="action-menu">
                        <button
                          onClick={() => {
                            setModalDomain(domain);
                            setOpenMenu(null);
                          }}
                        >
                          Edit
                        </button>
                        <button className="danger-action" onClick={() => remove(domain)}>
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                <h2>{domain.domain}</h2>
                {domain.certificateExpiresAt && (
                  <p className="expiry">Expires {new Date(domain.certificateExpiresAt).toLocaleDateString()}</p>
                )}
                <div className="domain-card-actions">
                  <a className="primary-button" href={manageUrl(domain.id)}>
                    Manage Certificate
                  </a>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>
      {modalDomain !== undefined && (
        <DomainModal domain={modalDomain} onClose={() => setModalDomain(undefined)} onSaved={updateDomain} />
      )}
    </div>
  );
}
