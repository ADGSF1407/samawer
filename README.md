# SamaWér

Portable, zero-knowledge personal health record for francophone West Africa.
The API never sees plaintext health data: records are encrypted in the browser
and the server only stores opaque ciphertext.

- **Backend**: Flask + SQLite (`backend/`)
- **Frontend**: React 19 + TypeScript + Vite PWA (`frontend/`)
- **Spec**: [`docs/PRD.md`](docs/PRD.md)
- **Architecture**: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **Security model**: [`docs/SECURITY.md`](docs/SECURITY.md)

## Table of Contents

- [Features](#features)
- [Quick start (development)](#quick-start-development)
  - [Environment variables](#environment-variables)
- [Tests](#tests)
- [Docker](#docker)
  - [Backups](#backups)
  - [Windows without Docker Desktop](#windows-without-docker-desktop)
- [API surface](#api-surface)
- [Recovery](#recovery)
- [Changing the PIN](#changing-the-pin)
- [Rotating the encryption key](#rotating-the-encryption-key)
- [Offline behaviour](#offline-behaviour)
- [Known limitations](#known-limitations)
- [License](#license)

## Features

- PIN-based account with a client-derived authentication key (the PIN never leaves the device)
- AES-256-GCM encryption of every record in the browser
- Profiles, allergies, conditions, medications and measurements
- Temporary emergency shares: encrypted snapshot, QR code, key carried in the URL fragment
- Share revocation and an access audit log
- Recovery phrase that restores the data key and rotates the PIN, wrapping and sessions
- PIN change for an unlocked account, re-wrapping the vault key and rotating sessions
- Record-key rotation under **Settings**: re-encrypts every record in resumable chunks without changing the recovery phrase
- Fixed-window rate limits on auth, recovery, PIN change, key rotation and public share reads
- Offline writes: records are cached and queued in IndexedDB, then synced on reconnect
- Optimistic versioning with an explicit conflict banner and "keep my version" override
- Offline unlock from the locally stored wrapped key (no network required)
- French and Wolof UI (Wolof strings need native review)
- Installable PWA with an offline application shell
- Mobile-first, keyboard-accessible interface

## Quick start (development)

Requirements: Python 3.10+, Node 20+.

```bash
# Terminal 1 — API on http://127.0.0.1:5001
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
source .venv/bin/activate
pip install -e ".[dev]"
python -m samawer
```

```bash
# Terminal 2 — web app on http://127.0.0.1:5173
cd frontend
npm install
npm run dev
```

Vite proxies `/api` and `/health` to port 5001. Build the frontend once to let
Flask serve the SPA on a single port:

```bash
cd frontend
npm run build
# then open http://127.0.0.1:5001
```

### Environment variables

| Variable | Default | Purpose |
|----------|---------|---------|
| `SAMAWER_SECRET_KEY` | `dev-secret-change-me` | Session token signing key — **set in production** |
| `SAMAWER_DATABASE` | `<repo>/instance/samawer.db` | SQLite database path |
| `SAMAWER_DIST` | auto-detected `frontend/dist` | SPA build directory |
| `SAMAWER_HOST` | `127.0.0.1` | Dev server bind address |
| `SAMAWER_PORT` | `5001` | Dev server port |
| `SAMAWER_DEBUG` | unset | `1` enables Flask debug mode (development only) |
| `SAMAWER_ENV` | `development` | Set to `production` to enable HSTS by default |
| `SAMAWER_HSTS_SECONDS` | `31536000` in production, `0` otherwise | Override the HSTS max-age (`0` disables) |
| `SAMAWER_TRUSTED_PROXIES` | unset | Comma-separated proxy IPs allowed to set `X-Forwarded-For` |

## Tests

```bash
# Backend: 78 tests, ~92% coverage
cd backend
.venv/Scripts/python -m pytest        # Windows
.venv/bin/python -m pytest            # Unix

# Frontend: 37 unit tests, type check and production build
cd frontend
npm test
npm run typecheck
npm run build

# End-to-end: live recovery, offline sync, PIN and record-key rotation (point it at an API)
$env:SAMAWER_API = "http://127.0.0.1:5001"
npm run test:e2e

# Browser E2E: registration, unlock, second device, shares, rotation, offline, conflicts
npm run test:playwright
```

`tasks.ps1` (Windows) and `Makefile` (Unix) wrap the same commands, including
`e2e` / `test-e2e`, which start a throwaway API on port 5001, run the live test
and stop the server. Playwright starts its own throwaway API (port 5001, temporary
database) and serves the built SPA, so run `npm run build` first. The
`playwright` / `test-playwright` tasks do that automatically. Install the browser
once with `npx playwright install chromium`.

## Docker

```bash
export SAMAWER_SECRET_KEY="$(openssl rand -hex 32)"
docker compose up --build
# http://127.0.0.1:8000
```

On PowerShell, set `$env:SAMAWER_SECRET_KEY = "<hex>"` instead of `export`.

The image builds the frontend with Node, then runs the Flask app with Gunicorn.
SQLite lives in the `samawer-data` named volume, so the same Compose file works on
Linux, macOS and Windows.

### Backups

`.\tasks.ps1 -Task backup` (Windows) or `make backup` (Unix) takes a consistent
online snapshot through the SQLite backup API, copies it out of the container
into `backups/`, verifies it with `PRAGMA integrity_check` and prunes copies
older than 30 days. A raw copy also works while the stack is stopped:

```bash
docker compose cp samawer:/data/samawer.db ./samawer.db.bak
```

For unattended daily runs, put the stack secret in a gitignored `.env` next to
`docker-compose.yml` so the backup can bring the stack up on its own:

```ini
SAMAWER_SECRET_KEY=<hex>
```

On Windows without Docker Desktop, the backup task also starts the WSL engine
through the `Samawer Docker WSL` logon task when the daemon is down. Schedule it
daily with Task Scheduler (`tasks.ps1 -Task backup`) or cron.

### Windows without Docker Desktop

When Docker Desktop cannot install (broken Windows component store, Home
edition), run the engine inside WSL2 and point the Windows CLI at it:

```powershell
wsl -d Ubuntu -u root -- systemctl start docker   # engine (or use a logon task)
$env:DOCKER_HOST = "tcp://127.0.0.1:2375"          # then use docker/compose normally
```

WSL's `localhostForwarding` relays `127.0.0.1:2375` from Windows to the
daemon's loopback socket inside the VM, so the engine can stay bound to
loopback only (verified on WSL 2: the forwarded connection arrives as
`127.0.0.1`). Configure it once inside WSL:

```bash
sudo mkdir -p /etc/systemd/system/docker.service.d
sudo tee /etc/systemd/system/docker.service.d/override.conf >/dev/null <<'EOF'
[Service]
ExecStart=
ExecStart=/usr/bin/dockerd -H fd:// -H tcp://127.0.0.1:2375
EOF
sudo systemctl daemon-reload
sudo systemctl restart docker
```

`docker info` from Windows then reaches the WSL engine through `127.0.0.1:2375`,
and the unauthenticated Docker API is not reachable from the WSL virtual
network. If a particular WSL build does not forward loopback-bound services,
bind to `0.0.0.0` instead: WSL NAT keeps that port off the physical LAN, but any
process in the VM can then reach the API.

Bind-mounting a Windows path (`./data`) into that daemon fails from Windows
mode flags; the named volume above avoids the problem entirely.

## API surface

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| `GET` | `/health` | no | Liveness probe |
| `POST` | `/api/auth/register` | no | Create an account (client-generated salts, wrapped vault key and record key) |
| `GET` | `/api/auth/salts` | no | Fetch KDF salts for a phone number |
| `POST` | `/api/auth/login` | no | Exchange the client-derived auth key for a token, wrapped vault key and record key |
| `POST` | `/api/auth/recover/prepare` | no | Verify the recovery phrase and fetch the recovery wrapping plus record key |
| `POST` | `/api/auth/recover` | no | Reset credentials with a recovery phrase and rotate sessions |
| `POST` | `/api/auth/pin` | yes | Change the PIN, re-wrap the vault key and rotate sessions |
| `POST` | `/api/auth/rotate/prepare` | yes | Start a record-key rotation and stage the new wrapped key |
| `POST` | `/api/auth/rotate/chunk` | yes | Stage up to 200 re-encrypted records per call |
| `POST` | `/api/auth/rotate/finalize` | yes | Atomically swap in the staged record set and new key |
| `GET` | `/api/auth/me` | yes | Current account |
| `GET`/`POST` | `/api/records` | yes | List / create encrypted records |
| `PUT`/`DELETE` | `/api/records/<id>` | yes | Update / delete a record |
| `POST`/`GET` | `/api/shares` | yes | Create / list temporary shares |
| `DELETE` | `/api/shares/<id>` | yes | Revoke a share |
| `GET` | `/api/public/shares/<token>` | no | Read an encrypted share snapshot |
| `GET` | `/api/audit` | yes | Access log for the account |

Responses use `{"data": ...}` on success and
`{"error": {"code": "...", "message": "..."}}` on failure.

## Recovery

The recovery phrase is shown once at registration. To restore an account, choose
"Use a recovery phrase" on the sign-in screen, enter the phone number, the phrase
and a new PIN. The vault key is unwrapped in the browser, the record key is
unwrapped from it, the vault key is re-wrapped under the new PIN, and a fresh
recovery phrase is issued. The record key is preserved, so existing records stay
readable. All previous sessions are invalidated.

## Changing the PIN

An unlocked account can change its PIN under **Settings**. The client verifies the
current PIN by unwrapping the vault key, re-wraps it under a KEK derived from the
new PIN, and posts the new auth salt, auth key and wrapped vault key. The record
key, KDF salt and recovery wrapping are unchanged, so existing data and the
recovery phrase keep working. The server increments `session_version`, which signs
out every other session and returns a fresh token for the current device.

## Rotating the encryption key

**Settings → Change the encryption key** generates a new record key, decrypts every
record in the browser, and re-encrypts it under the new key. It calls
`POST /api/auth/rotate/prepare`, uploads the re-encrypted records in chunks of 100
to `/api/auth/rotate/chunk` (the server accepts up to 200 per call), then calls
`/api/auth/rotate/finalize`. Finalize swaps the staged set in with
`BEGIN IMMEDIATE`, bumps `session_version`, and returns a fresh token. The new
record key is wrapped under the unchanged vault key, so the PIN and recovery phrase
still work. Sessions are rotated and the local offline cache is purged. Rotation
requires a connection and refuses to run while offline writes are pending; a stale
or incomplete staged set is rejected without touching live data.

## Offline behaviour

While offline, the app unlocks from the locally stored wrapped key, shows the last
cached records (ciphertext at rest, decrypted in memory), and queues every create,
edit and delete in an IndexedDB outbox. Reconnecting flushes the outbox in order
and refreshes the cache. Pending changes are shown as a count, and a delete made
before a create syncs never reaches the server.

## Known limitations

- Sync uses optimistic versions per record. A stale edit stops the outbox with a conflict banner and a "keep my version" override; there is no field-level merge.
- Record-key rotation is chunked (100 records per client call, 200 server maximum) and purges the offline cache. An interrupted rotation must be restarted; it does not resume.
- Rate limits are per IP. `SAMAWER_TRUSTED_PROXIES` enables `X-Forwarded-For` only when the direct peer is a listed proxy.
- Wolof translations are best-effort and need a native speaker review.
- SQLite and a single Gunicorn container target the pilot scale, not a national rollout.

## License

Released under the [MIT License](LICENSE).
