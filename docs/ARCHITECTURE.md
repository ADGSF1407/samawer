# Architecture

## Context

SamaWér gives a patient a portable, encrypted health record that works on a
low-end phone and can be handed to a clinician through a short-lived QR link.
The pilot targets francophone West Africa (Senegal first) with a B2B2C model:
clinics, pharmacies, insurers and employers pay, patients use it for free.

The product constraint that shapes every technical decision: **the server must
never be able to read health data.** All encryption and decryption happens in
the browser.

## Components

```
┌──────────────────────────────┐        ┌──────────────────────────────┐
│ Browser (React PWA)          │        │ Flask API                    │
│                              │        │                              │
│  PIN ──► PBKDF2 ──► auth_key │──POST─►│  hash(auth_key) ──► accounts │
│  PIN ──► PBKDF2 ──► KEK      │        │                              │
│  KEK unwraps vault key       │        │  records: opaque ciphertext  │
│  vault key unwraps record key│◄─JSON─►│  shares: opaque ciphertext   │
│                              │        │  audit: access events        │
│  Service worker caches shell │        │  SQLite (WAL)                │
└──────────────────────────────┘        └──────────────────────────────┘
```

- `frontend/` — React 19, TypeScript, Vite, `vite-plugin-pwa`, `react-router-dom`,
  WebCrypto, `qrcode`.
- `backend/` — Flask application factory, blueprints per domain, `sqlite3` from
  the standard library, `itsdangerous` tokens, PBKDF2 verification.
- SQLite is deliberate for the pilot: one file, trivial backup, no operational
  surface. Moving to PostgreSQL is a repository-layer change, not a rewrite.

## Cryptographic protocol

All primitives are WebCrypto. The server implements only PBKDF2 verification.

### Registration

1. The client generates two random 16-byte salts: `auth_salt` and `kdf_salt`.
2. `auth_key = Base64(PBKDF2-SHA256(pin, auth_salt + ":auth", 310_000, 256))`
3. `KEK = PBKDF2-SHA256(pin, kdf_salt + ":vault", 310_000, 256)`
4. `vault_key` and `record_key` are separate random AES-256-GCM keys. The vault
   key is wrapped by the KEK, and the record key is wrapped by the vault key.
5. `wrapped_dek = iv.ciphertext` where `ciphertext = AES-GCM(KEK, Base64(vault_key))`
6. `record_key = iv.ciphertext` where `ciphertext = AES-GCM(vault_key, Base64(record_key))`
7. A 20-character recovery code is generated; a second wrapping of the **vault
   key** is derived with `PBKDF2(recovery_code, kdf_salt + ":recovery", 310_000, 256)`.
8. The client also sends `SHA-256("samawer-recovery:" + normalized_code)` as a
   recovery verifier.
9. The server stores `auth_salt`, `PBKDF2(auth_key, auth_salt, 200_000)`,
   `kdf_salt`, `wrapped_dek`, `record_key`, `recovery_wrapped_dek`,
   `recovery_hash`. It never receives the PIN, the recovery phrase, the vault key
   or the record key in plaintext.

### Login / unlock

1. The client fetches `auth_salt` and `kdf_salt` for the phone number.
2. It derives `auth_key`, sends it, and receives a signed token plus
   `wrapped_dek` and `record_key`.
3. It derives the KEK from the PIN, unwraps the vault key **locally**, then
   unwraps the record key from it. Legacy accounts without `record_key` use the
   vault key directly as the record key.
4. The token, vault key and record key live in memory; only account metadata
   (phone, salts, wrapped vault key, wrapped record key) is persisted in
   `localStorage`.

### Recovery

1. The client derives the verifier from the phrase and calls
   `POST /api/auth/recover/prepare`.
2. The server checks the verifier and returns `kdf_salt`,
   `recovery_wrapped_dek` and `record_key`; all are useless without the phrase.
3. The client unwraps the vault key **locally**, then the record key from it,
   asks for a new PIN, re-wraps the vault key, and generates a fresh recovery
   phrase. The record key is preserved unless the client explicitly replaces it.
4. `POST /api/auth/recover` atomically replaces the auth hash, salts, wrapped
   vault key and verifier, then increments `session_version`.
5. Tokens embed the version they were issued with, so every old session is
   rejected (`401 session_expired`) as soon as the reset commits.

### PIN change

1. The unlocked client verifies the current PIN by unwrapping the stored vault
   key.
2. It derives a new `auth_key` with a fresh `auth_salt`, and a new KEK from the
   new PIN using the **existing** `kdf_salt`.
3. It re-wraps the vault key and calls `POST /api/auth/pin` with the new salt,
   auth key and wrapped vault key.
4. The server replaces the auth salt/hash and wrapped vault key, increments
   `session_version`, and returns a fresh token.
5. The record key, KDF salt and recovery wrapping are untouched, so existing
   data and the recovery phrase keep working. Other devices are signed out by
   the version bump.

### Record-key rotation

1. The client requires an online token and an empty outbox.
2. It lists every record, decrypts each with the current record key, generates a
   new record key, and re-encrypts every payload.
3. It wraps the new record key under the unchanged vault key and calls
   `POST /api/auth/rotate/prepare`, which creates a staging rotation and stores
   the new wrapped key.
4. It uploads the re-encrypted records in chunks of 100 to
   `POST /api/auth/rotate/chunk`; the server accepts up to 200 per call and
   upserts each staged row by id.
5. It calls `POST /api/auth/rotate/finalize`. The server opens `BEGIN IMMEDIATE`,
   checks that the staged ids match the stored set exactly, rewrites every row
   plus `accounts.record_key`, bumps `session_version`, and returns a fresh
   token. A stale or incomplete set is rejected with `409 conflict` and live
   data is untouched.
6. The client saves the new metadata and purges its offline cache, because cached
   ciphertext is encrypted with the old record key. The PIN and recovery phrase
   remain valid.

### Records

`AES-GCM(record_key, JSON)` with a fresh 12-byte IV per write. The row stores `type`,
`ciphertext` and `iv`. The `type` is metadata used for filtering and is the only
health-related hint the server sees.

### Offline writes

The browser keeps a local mirror and an outbox in IndexedDB:

1. Every create/edit/delete is encrypted with the record key and written to the
   local record store plus an outbox operation, before any network call.
2. The UI renders the local mirror immediately; pending rows are marked.
3. If a token is available, the outbox flushes in creation order. A create
   returns a server id that replaces the local id.
4. Operations coalesce: edits to an unsynced create update that create, and a
   delete of an unsynced create removes both the row and the operation.
5. A network failure stops the flush and keeps the remaining operations for the
   next attempt (mount, manual reload, or the `online` event).
6. If the server lost a record being updated (`404`), the client recreates it
   with the latest payload.
7. Only ciphertext is persisted. Offline unlock derives the KEK from the PIN,
   unwraps the vault key and record key locally and starts a token-less session;
   the next online unlock supplies the token and flushes the outbox. Rotation
   purges the mirror and outbox for the account because old cached ciphertext
   cannot be read with the new record key.

### Sharing

A share is a **snapshot**, not a live view:

1. The client builds an emergency summary from decrypted records.
2. It generates a **fresh** AES key (`share_key`), encrypts the snapshot with it.
3. The server stores the ciphertext and returns an unguessable token.
4. The link is `https://host/s/<token>#<Base64(share_key)>`.
5. The fragment is never sent to the server; only the holder of the link can
   decrypt the snapshot.
6. Expiry is enforced server-side (15 min, 24 h or 7 days); revocation is a flag.
7. Each public read appends a `view` event to the owner's audit log.

## Data model

| Table | Columns (abridged) |
|-------|--------------------|
| `accounts` | `id`, `phone` (unique), `auth_salt`, `auth_hash`, `kdf_salt`, `wrapped_dek`, `record_key`, `recovery_wrapped_dek`, `recovery_hash`, `session_version`, `created_at` |
| `records` | `id`, `account_id`, `type`, `ciphertext`, `iv`, `version`, `created_at`, `updated_at` |
| `rotations` | `id`, `account_id`, `record_key`, `created_at` |
| `rotation_items` | `rotation_id`, `record_id`, `ciphertext`, `iv` |
| `shares` | `id`, `account_id`, `token_hash`, `label`, `ciphertext`, `iv`, `expires_at`, `revoked`, `created_at` |
| `audit` | `id`, `share_id`, `account_id`, `event`, `ip`, `user_agent`, `created_at` |
| `rate_limits` | `bucket` (PK), `count`, `reset_at` |

Share tokens are stored as SHA-256 digests, so a database dump cannot be used to
enumerate valid links. `db.init_db()` also applies additive migrations for
databases created before `recovery_hash`, `session_version` and `record_key`
existed. Accounts created before `record_key` fall back to using the vault key as
the record key.

The browser adds two IndexedDB stores (`samawer-offline`): `records`, a
per-account ciphertext mirror with a `pending` flag, and `outbox`, the ordered
write queue. Neither store contains plaintext or key material.

## HTTP surface

- Success: `{"data": ...}`; errors: `{"error": {"code", "message"}}`.
- Auth: `Authorization: Bearer <itsdangerous token>`, 7-day max age, validated
  against the account's `session_version`.
- Status codes: `400` validation, `401` credentials/expired session, `404`
  missing, `409` duplicate phone, stale record version or stale rotation set,
  `410` revoked/expired share, `413` oversized payload, `429` rate limited (with
  `Retry-After`).
- Rate limits (SQLite fixed window, per IP): register 10/h, salts 60/min, login
  10/min, recovery 10/15 min, PIN change 10/h, rotation prepare 10/h, public
  share reads 120/min.
- `client_ip()` honors `X-Forwarded-For` only when the direct peer is listed in
  `SAMAWER_TRUSTED_PROXIES`; otherwise the socket address is used.
- The Flask app serves the built SPA, with `/api/*` and `/health` excluded from
  the SPA fallback.
- Security headers: CSP, `X-Frame-Options: DENY`, `nosniff`, `no-referrer`,
  restrictive permissions policy, and HSTS when `HSTS_SECONDS > 0` (default in
  production).

## Deployment

- **Development**: Vite on `:5173` proxies to Flask on `:5001`.
- **Single process**: `npm run build`, then Flask serves `frontend/dist`.
- **Docker**: multi-stage image (Node build → Python + Gunicorn), SQLite in the
  `/data` volume, Compose healthcheck on `/health`.
- **CI**: backend lint/tests, frontend typecheck/tests/build, live e2e
  (recovery, offline sync, PIN change, record-key rotation) against a throwaway
  API, Playwright browser flows (registration, unlock, second device, shares,
  rotation, offline, conflicts), Docker build.

## Decisions and trade-offs

| Decision | Why | Cost |
|----------|-----|------|
| Flask + `sqlite3` over FastAPI/SQLAlchemy | Fewer dependencies on a very new Python runtime; fast to audit | Manual SQL, no async |
| Client-side crypto | Server breach does not expose health data | No server-side search; PIN loss means data loss |
| Snapshot shares | Simple revocation and expiry; no live key delegation | Re-sharing needed after edits |
| Key in URL fragment | Standard zero-knowledge pattern; key never reaches the server | Anyone with the full link can read it |
| PBKDF2 over Argon2 | Available in WebCrypto everywhere, no WASM dependency | Weaker against GPU cracking than Argon2id |
| `localStorage` for account metadata | Survives reloads, avoids re-fetching salts | Phone number and wrapped key are readable on a compromised device |

## Known gaps

- Sync uses optimistic per-record versions. A `409` stops the outbox and the UI
  offers an explicit "keep my version" override; there is no field-level merge.
- A token-less offline session cannot flush until the user unlocks online again.
- Rotation is chunked (100 client-side, 200 server maximum) but an interrupted
  rotation is restarted from scratch. Ciphertext already cached on another device
  cannot be erased remotely.
- Rate limits are per IP. `X-Forwarded-For` is trusted only from proxies listed in
  `SAMAWER_TRUSTED_PROXIES`; an unset list means no forwarded headers are honored.
- SQLite + 2 Gunicorn workers is a pilot configuration.
- Wolof copy needs native review.
