# Pursue Store Certificate Manager (React + Vite + Node/ACME/FTP)

Issues Let's Encrypt certificates using the HTTP-01 challenge. The validation
file ACME gives you is uploaded straight to your FTP-hosted webroot — no
manual copy/paste, no shell access to the server needed. The resulting
certificate and private key are shown in the UI for copy or download.

## Why there's a backend

A browser cannot speak FTP (there is no FTP API in JS), and Let's Encrypt's
ACME API does not send CORS headers, so it can't be called directly from a
page either. So this is two pieces:

- **`frontend/`** — React + Vite + TSX. The form, live issuance log, and
  the certificate/key viewer.
- **`backend/`** — a small Node/Express service that does the actual ACME
  protocol work (via `acme-client`) and the FTP upload (via `basic-ftp`),
  and streams progress back to the browser over Server-Sent Events.

Your FTP credentials and ACME account email live only in the backend's
`.env` file — they're never sent to or stored in the browser.

## How it works

1. You submit a domain and a key type in the UI.
2. The backend creates/loads a persistent ACME account key, then opens an
   order with Let's Encrypt for that domain.
3. For the domain's `http-01` challenge, the backend computes the required
   file content and uploads it via FTP to:
   `<FTP_REMOTE_WEBROOT>/.well-known/acme-challenge/<token>`
4. It tells Let's Encrypt the file is in place; Let's Encrypt fetches
   `http://<domain>/.well-known/acme-challenge/<token>` to confirm you
   control the domain.
5. Once validated, the backend finalizes the order, retrieves the
   certificate, and removes the challenge file from FTP.
6. The certificate (full chain), private key, and CSR are streamed to the
   browser, where you can copy or download each as a `.pem`/`.key` file.

**Prerequisite:** the domain must already point (via DNS) at a web server
whose document root is reachable through the FTP account you configure, and
port 80 must be publicly reachable (Let's Encrypt's HTTP-01 validator
connects over plain HTTP, following at most one redirect).

## Setup

### Backend

```bash
cd backend
cp .env.example .env   # fill in ACME_EMAIL and your FTP details
npm install
npm run dev            # http://localhost:4000
```

### Frontend

```bash
cd frontend
cp .env.example .env   # point VITE_API_BASE_URL at the backend if not localhost:4000
npm install
npm run dev            # http://localhost:5173
```

Open http://localhost:5173, enter a domain you control, pick a key type,
and click **Issue certificate**.

## Notes & limitations

- **Production Let's Encrypt only.** This points at Let's Encrypt's
  production directory, which has real rate limits (a handful of
  certificates per domain per week). While testing, consider swapping
  `acme.directory.letsencrypt.production` for
  `acme.directory.letsencrypt.staging` in `backend/src/acmeService.ts`.
- **No wildcard domains.** Wildcards require DNS-01 validation, not
  HTTP-01/FTP — the backend rejects domains containing `*`.
- **The account key persists** to `ACME_ACCOUNT_KEY_PATH` (default
  `backend/data/account-key.pem`) after the first run — don't delete it,
  or Let's Encrypt will see a "new" account on every issuance.
- **In-memory job store.** Issuance jobs live in the backend's memory, so
  they don't survive a server restart. Fine for a single-instance tool;
  swap for Redis/a DB if you need multiple backend instances.
