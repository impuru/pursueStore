import { FormEvent, useState } from "react";
import type { KeyType } from "../api";

interface Props {
  disabled: boolean;
  initialDomain?: string;
  lockDomain?: boolean;
  onSubmit: (domain: string, keyType: KeyType) => void;
}

export default function CertificateForm({ disabled, initialDomain = "", lockDomain = false, onSubmit }: Props) {
  const [domain, setDomain] = useState(initialDomain);
  const [keyType, setKeyType] = useState<KeyType>("rsa");
  const [touched, setTouched] = useState(false);

  const trimmed = domain.trim();
  const isValid = /^(?!-)[a-zA-Z0-9-]{1,63}(?<!-)(\.(?!-)[a-zA-Z0-9-]{1,63}(?<!-))+$/.test(trimmed);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!isValid || disabled) return;
    onSubmit(trimmed.toLowerCase(), keyType);
  }

  return (
    <form className="cert-form" onSubmit={handleSubmit}>
      <div className="field">
        <label htmlFor="domain">Domain name</label>
        <input
          id="domain"
          type="text"
          placeholder="example.com"
          value={domain}
          disabled={disabled || lockDomain}
          onChange={(e) => setDomain(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        {touched && !isValid && (
          <p className="field-error">Enter a valid domain, e.g. example.com or app.example.com</p>
        )}
      </div>

      <div className="field">
        <span className="field-label">Key type</span>
        <div className="key-type-toggle" role="radiogroup" aria-label="Key type">
          <button
            type="button"
            className={keyType === "rsa" ? "toggle-option active" : "toggle-option"}
            aria-pressed={keyType === "rsa"}
            disabled={disabled}
            onClick={() => setKeyType("rsa")}
          >
            RSA 2048
          </button>
          <button
            type="button"
            className={keyType === "ecdsa" ? "toggle-option active" : "toggle-option"}
            aria-pressed={keyType === "ecdsa"}
            disabled={disabled}
            onClick={() => setKeyType("ecdsa")}
          >
            ECDSA P-256
          </button>
        </div>
      </div>

      <button type="submit" className="issue-button" disabled={disabled}>
        {disabled ? "Issuing…" : "Issue certificate"}
      </button>
    </form>
  );
}
