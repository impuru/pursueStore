import { useState } from "react";
import type { CertificateResult as Result } from "../api";

interface Props {
  domain: string;
  result: Result;
}

function download(filename: string, content: string) {
  const blob = new Blob([content], { type: "application/x-pem-file" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function Block({
  label,
  content,
  filename,
}: {
  label: string;
  content: string;
  filename: string;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="result-block">
      <div className="result-block-header">
        <h3>{label}</h3>
        <div className="result-actions">
          <button type="button" onClick={handleCopy}>
            {copied ? "Copied" : "Copy"}
          </button>
          <button type="button" onClick={() => download(filename, content)}>
            Download
          </button>
        </div>
      </div>
      <textarea readOnly value={content} spellCheck={false} rows={10} />
    </div>
  );
}

export default function CertificateResult({ domain, result }: Props) {
  return (
    <div className="cert-result">
      <div className="cert-result-badge">
        <span className="seal">✓</span>
        <div>
          <p className="cert-result-domain">{domain}</p>
          <p className="cert-result-sub">Certificate issued by Let&apos;s Encrypt</p>
        </div>
      </div>

      <Block label="Certificate (fullchain.pem)" content={result.certificate} filename={`${domain}-fullchain.pem`} />
      <Block label="Private key (privkey.pem)" content={result.privateKey} filename={`${domain}-privkey.pem`} />
      <Block label="CSR (for reference)" content={result.csr} filename={`${domain}.csr`} />

      <p className="cert-result-note">
        Keep the private key secret. Install the certificate and key on your web server or load balancer
        to enable HTTPS for {domain}.
      </p>
    </div>
  );
}
