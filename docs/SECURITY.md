# Security model

## Goal

Even if the database, backups or the server itself are compromised, an attacker
must not obtain plaintext health records. The design is **zero-knowledge**: the
API stores and returns ciphertext only.

## Threat model

| Threat | Mitigation | Residual risk |
|--------|-----------|---------------|
| Database or backup theft | Records encrypted client-side with a record key the server never sees | `type` metadata and timestamps leak |
| Server compromise / malicious operator | Same as above; no plaintext or keys on the server | Traffic analysis, account enumeration |
| Stolen share link | Short TTL, revocation, snapshot scoped to a fresh key | Anyone with the full link can read that snapshot |
| Stolen unlocked phone | Token + vault/record keys only in memory; lock on reload | A running tab can be read; screen capture is out of scope |
| Stolen locked phone | PIN required to unwrap the vault key and record key; server stores only a PBKDF2 hash of a derived key | Weak PINs are brute-forceable offline if the wrapped keys are also stolen |
| XSS | React escaping, strict CSP, no `dangerouslySetInnerHTML` | `style-src 'unsafe-inline'` is currently required by inline styles |
| MITM | HTTPS in production, `connect-src 'self'`, HSTS at the reverse proxy | No HSTS header in the app itself |
| Credential stuffing | PBKDF2 on the server, generic `invalid_credentials` error, 10 login attempts/min per IP | Shared NAT addresses can throttle each other |
| Link enumeration | 32-byte random tokens stored as SHA-256 digests, 120 public reads/min per IP | Rate limit is per IP, not per token |
| Recovery phrase theft | 20 characters from a 31-symbol alphabet (~99 bits), verifier only, reset rotates all credentials and sessions | A stolen phrase grants full access until the owner resets |

## What the server can and cannot see

The server sees: phone number, account creation date, record `type` and
timestamps, ciphertext sizes, share labels, share expiry, access IP and
user-agent. It does **not** see: the PIN, the vault key, the record key, record
contents, or the share key (it lives in the URL fragment). It stores only wrapped
copies of the two keys.

## Key hierarchy

```
PIN ──PBKDF2(auth_salt, "auth")──► auth_key ──► server stores PBKDF2(auth_key)
PIN ──PBKDF2(kdf_salt, "vault")──► KEK ──AES-GCM──► wrapped_dek ──► vault_key
vault_key ──AES-GCM──► record_key ──► record_key
recovery code ──PBKDF2(kdf_salt, "recovery")──► KEK' ──AES-GCM──► recovery_wrapped_dek ──► vault_key
recovery code ──SHA-256("samawer-recovery:" + code)──► recovery_hash (server verifier)
record_key ──AES-GCM(12-byte IV)──► record / share snapshot
share_key (random per share) ──AES-GCM──► share ciphertext
```

- Client KDF: PBKDF2-SHA256, 310,000 iterations, 256-bit output.
- Server verifier: PBKDF2-SHA256, 200,000 iterations over `auth_key`.
- Recovery verifier: SHA-256 over a namespaced, normalized recovery code. The
  code carries ~99 bits of entropy, so a fast hash is sufficient; it is compared
  with `hmac.compare_digest`.
- Cipher: AES-256-GCM, 96-bit random IV, authenticated encryption.
- Tokens: `itsdangerous` signed with `SAMAWER_SECRET_KEY`, 7-day max age, and a
  `session_version` claim that the server checks against the account row.
- Share tokens: 32 random bytes, base64url, only the SHA-256 digest is stored.

## Recovery

1. `POST /api/auth/recover/prepare` verifies the recovery verifier and returns
   `kdf_salt`, `recovery_wrapped_dek` and the wrapped `record_key` (all useless
   without the phrase).
2. The client unwraps the vault key locally with the recovery KEK, unwraps the
   record key from it, chooses a new PIN, re-wraps the vault key under the new
   KEK and generates a **new** recovery phrase. The record key is preserved by
   default, so records remain readable without re-encryption.
3. `POST /api/auth/recover` atomically replaces the auth salt/hash, KDF salt,
   wrapped vault key, recovery wrapping and recovery verifier, then increments
   `session_version`. Every previously issued token is rejected immediately.
4. Rate limit: 10 recovery attempts per 15 minutes per IP.

## PIN change

1. The client verifies the current PIN by unwrapping the stored vault key.
2. It derives a new auth key with a fresh `auth_salt`, and a new KEK from the new
   PIN using the existing `kdf_salt`.
3. It re-wraps the vault key and sends the new salt, auth key and wrapped vault
   key to `POST /api/auth/pin` (authenticated, 10 attempts per hour per IP).
4. The server replaces the auth salt/hash and wrapped vault key and increments
   `session_version`, so every other session is rejected immediately.
5. The record key, recovery wrapping and `kdf_salt` are unchanged, so existing
   records and the recovery phrase remain valid. The record key itself is **not**
   rotated by a PIN change.

## Record-key rotation

1. **Settings → Change the encryption key** requires an online token and an empty
   offline outbox.
2. The client decrypts every record, generates a new record key, re-encrypts every
   payload, and wraps the new record key under the unchanged vault key.
3. It calls `POST /api/auth/rotate/prepare` (authenticated, 10 attempts per hour
   per IP), which stages the new wrapped key, then uploads the re-encrypted
   records in chunks of 100 to `/api/auth/rotate/chunk` (200 maximum per call).
4. It calls `/api/auth/rotate/finalize`. The server verifies that the staged ids
   match the stored set exactly, then rewrites every row and `accounts.record_key`
   in one `BEGIN IMMEDIATE` transaction, bumps `session_version`, and returns a
   fresh token. A stale or incomplete set is rejected with `409 conflict` and no
   partial write occurs.
5. The PIN and recovery phrase keep working because only the record key changes.
   The initiating device purges its offline cache; other devices must unlock again
   to receive the new record key.
6. The server never sees plaintext or either key; it only stores re-encrypted
   ciphertext and the wrapped record key.

## Session handling

- The bearer token is held in React state, never in `localStorage`.
- Account metadata (`phone`, `auth_salt`, `kdf_salt`, `wrapped_dek`,
  `record_key`) is stored in `localStorage` so the user can unlock without
  re-entering the phone number. Both stored values are ciphertext.
- Locking the app drops the token, vault key and record key from memory. A reload
  always requires the PIN.
- The vault key and record key unwrapped for normal use are imported as
  **non-extractable**, so they cannot be re-exported by page script; the per-share
  key is separate and extractable. Recovery, PIN change and record-key rotation
  briefly unwrap extractable copies, re-wrap them, and immediately re-import
  non-extractable session copies.
- Resetting the account, changing the PIN or rotating the record key increments
  `session_version`; bearer tokens carry the version they were issued with, so old
  tokens stop working immediately.
- Offline unlock verifies the PIN locally by unwrapping the stored vault key and
  record key. It starts
  a token-less session, so it cannot call authenticated endpoints until the next
  online unlock. Local PIN guessing is bounded only by device security, which is
  equivalent to attacking a stolen wrapped key.
- The offline mirror and outbox hold ciphertext only (plus `type` and timestamps).
  `forget` clears both stores for that account.

## Share safety

- A share never exposes the account record key: a fresh key encrypts a snapshot.
- The key travels in the fragment (`#...`), which browsers do not send to the
  server, and is excluded from `Referer` by `Referrer-Policy: no-referrer`.
- TTL is capped at 30 days; the UI offers 15 minutes, 24 hours and 7 days.
- Revocation is immediate; the public endpoint returns `410` afterwards.
- Every read is audited with IP and user-agent (truncated to 300 chars).

## Transport and browser hardening

Headers set by Flask on every response:

```
Content-Security-Policy: default-src 'self'; base-uri 'self'; object-src 'none';
  frame-ancestors 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline';
  script-src 'self'; connect-src 'self'; form-action 'self'
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: no-referrer
Permissions-Policy: camera=(self), microphone=(), geolocation=()
```

`style-src 'unsafe-inline'` is the one deliberate relaxation (inline styles on
the QR placeholder). Remove it when the remaining inline styles are gone.
Flask adds `Strict-Transport-Security: max-age=...; includeSubDomains` when
`HSTS_SECONDS > 0` (default 1 year when `SAMAWER_ENV=production`, disabled in
development). Production must still terminate TLS at the reverse proxy. Set
`SAMAWER_TRUSTED_PROXIES` to the proxy addresses so `X-Forwarded-For` is honored
only from those peers; an empty list ignores the header entirely.

## Operational requirements

1. Set a strong, unique `SAMAWER_SECRET_KEY` (32 random bytes). The default is
   for development only.
2. Serve over HTTPS; never expose port 5001 directly.
3. Back up the SQLite file, but treat backups as sensitive metadata.
4. Restrict access to the `/data` volume and the host.
5. Rotate `SAMAWER_SECRET_KEY` on suspected compromise — this invalidates all
   sessions but not the encrypted records.

## Known weaknesses (must be addressed before scale)

- **Rotation cannot erase cached ciphertext on other devices**: it invalidates
  their sessions and changes future ciphertext, but a device that already cached
  records under the old record key can still decrypt that local copy.
- **Rotation is chunked but not resumable**: an interrupted rotation must restart
  from `prepare`; staged rows are not reused across attempts.
- **Offline sync uses optimistic versions**: a stale write stops the outbox with a
  conflict banner and an explicit "keep my version" override, but there is no
  field-level merge. A user who forces can overwrite a newer server edit.
- **A token-less offline session cannot sync** until the user unlocks online again.
- **Rate limits are fixed-window and per IP**; behind a shared NAT they are
  coarser than ideal. `X-Forwarded-For` is trusted only from
  `SAMAWER_TRUSTED_PROXIES`.
- **Old recovery phrases are invalidated on reset**, but there is no support
  flow to revoke a phrase without resetting the account.
- **PBKDF2 rather than Argon2id**: acceptable for the pilot, weaker against
  large-scale offline cracking.
- **No certificate pinning**; HSTS depends on the deployment setting TLS and
  `SAMAWER_ENV=production` (or an explicit `SAMAWER_HSTS_SECONDS`).
- **Wolof translations** are not security-reviewed for misleading wording.

## Reporting a vulnerability

Do not open a public issue for a suspected vulnerability. Contact the maintainer
privately with reproduction steps and affected versions. Do not include real
patient data in a report.
