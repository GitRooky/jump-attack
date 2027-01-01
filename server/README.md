# jump-attack server

The platform's own backend: accounts, coach/athlete teams, and the whole-database backups the app syncs. It replaces
the Supabase project the app used to ship with.

Everything is Node 22 alone — `node:http`, `node:sqlite` and `node:crypto`. **It has no dependencies, so there is
nothing to install.**

## Run it

```sh
cd server
npm start                      # http://0.0.0.0:8787, database in server/data/jumpattack.db
PORT=9000 DB_PATH=./dev.db npm start
npm test                       # node:test, real sockets, in-memory database
npm run typecheck              # borrows mobile/node_modules/.bin/tsc
```

| Variable   | Default                     | Meaning                                                                        |
| ---------- | --------------------------- | ------------------------------------------------------------------------------ |
| `PORT`     | `8787`                      | Port to listen on                                                               |
| `HOST`     | `0.0.0.0`                   | Bind address; `0.0.0.0` lets a phone on the same Wi-Fi reach it                 |
| `DB_PATH`  | `server/data/jumpattack.db` | SQLite file; `:memory:` for a throwaway run                                     |
| `WEB_ROOT` | `mobile/dist`               | A built web app to serve at `/`; the pages are served only when it has been built |

### Check it without the app

With the server running, `scripts/smoke.sh` walks the whole API with curl and tells you which step disappointed:

```sh
bash scripts/smoke.sh            # PORT=9000 bash scripts/smoke.sh for another port
```

It registers a coach and an athlete, creates a team, joins with the invite code, uploads a snapshot, reads it back
as the athlete and as the coach, checks that a stale `expectedHash` is refused with `409`, that a stranger and a
former coach get `403`, and that signing out ends one device's session only. Accounts carry a timestamp in the
address, so it can be run again and again.

The data itself is a plain SQLite file, readable with any tool:

```sh
sqlite3 data/jumpattack.db 'select email, name from account;'
sqlite3 data/jumpattack.db 'select account_id, backup_date, hash, device, length(data) from backup;'
```

## Point the app at it

The app reads its server address from the environment at start-up (`mobile/src/sync/config.ts`):

```sh
cd mobile
EXPO_PUBLIC_API_URL=http://192.168.1.20:8787 npm start     # a laptop on the same Wi-Fi
EXPO_PUBLIC_API_URL=https://api.example.com npm run build:web
```

Leave the variable unset and the app runs exactly as before, with backup files only.

## One address for every device

Build the web app once and the server will serve it at `/` next to the API, so **one URL is the whole platform** —
pages and data on the same origin, nothing to configure in the browser:

```sh
cd mobile && EXPO_PUBLIC_API_URL=http://192.168.1.20:8787 npm run build:web   # writes mobile/dist
cd ../server && npm start           # http://192.168.1.20:8787/ is the app, /api/v1/ is the API
curl -sI http://127.0.0.1:8787/ | grep -i cross-origin   # the isolation headers the web database needs
```

The address is baked into the bundle at build time, so build it with the address **the device's browser will use** —
the LAN IP for the tablets at home, the public `https://…` once the server is reachable from outside. `localhost`
only works on the machine that runs the server.

Open that address on an iPhone, an iPad and a MacBook and sign in with the same account: the accounts, teams and
snapshots live in the server's one SQLite file, so all three read and write the same records. Signing in is per
device (`/me` lists them) and sessions last 90 days, sliding, so no daily login.

Where the address lives decides whether "from anywhere" actually works:

| Setup                              | Reachable from                       | Notes                                                                 |
| ---------------------------------- | ------------------------------------ | --------------------------------------------------------------------- |
| `http://<mac's LAN IP>:8787`        | home Wi-Fi only, Mac awake           | Fine for a first look; nothing leaves the house                        |
| a tunnel (Cloudflare Tunnel, ngrok) | anywhere, while the Mac is awake     | Free, no port forwarding; give it a named domain so the URL is stable  |
| a small VPS with a domain           | anywhere, always                     | ~5 €/month, TLS via Caddy; this is what "always available" means       |

Two browser facts to plan around:

- **The web build wants HTTPS.** Its database is SQLite in WebAssembly, which needs `SharedArrayBuffer`, which
  browsers only give a cross-origin-isolated page — comfortably true on `https://…` and on `localhost`. The server
  sends `Cross-Origin-Opener-Policy`/`Cross-Origin-Embedder-Policy` itself (no service worker needed), but a plain
  `http://` address on a phone can still be treated as insecure and stall on 「正在准备本地数据库…」. The native app
  (`EXPO_PUBLIC_API_URL=http://<LAN IP>:8787 npm start` in Expo Go) has no such restriction.
- **One tab at a time.** The browser database takes an exclusive lock, so a second tab shows 「已经在另一个标签页里打开了」.
  Different devices are unaffected — that lock is per browser, not per account.

### Pages for the front end, this server for the data

GitHub Pages can host the pages but not this server: it hands out static files and cannot run Node or hold
`data/jumpattack.db`. What it can do is point at a server you run. The published site
(`https://<owner>.github.io/<repo>/`) is built by [`.github/workflows/web.yml`](../.github/workflows/web.yml), which
takes the address from one repository variable:

```
Settings → Secrets and variables → Actions → Variables → JUMP_ATTACK_API_URL = https://jump.example.com
```

Push to `main` (or run the *Web* workflow by hand) and the site signs in against your server from any device: the
pages are HTTPS, always on and free, and only the data needs a box that is awake. The same variable feeds
[`eas-update.yml`](../.github/workflows/eas-update.yml), so the Expo Go build points at that server too.

Three things must hold before a page on `github.io` can reach the server:

- **HTTPS.** A browser refuses a `http://` request from an `https://` page, so the server needs a certificate — Caddy
  on a VPS, or a tunnel's own `https://` address.
- **CORS.** The server already answers it: `Access-Control-Allow-Origin: *`, the `Authorization`/`Content-Type`
  preflight, and `Cross-Origin-Resource-Policy: cross-origin` (which the site's COEP needs).
- **A host the phone can reach.** `192.168.1.20` is not one, from a phone on 4G. See the table above.

### What "shared" means for the data

Sync is a whole-database snapshot, not row-by-row merging:

- Each account keeps one snapshot **per calendar day**; uploading replaces that day's row, guarded by `expectedHash`.
- A device pulls the newest snapshot on sign-in and when the app comes to the foreground, so the ordinary case —
  edit on the iPad, pick up the iPhone later — just works and shows the iPad's data.
- Edit on two devices at once and the second uploader gets `409 hash_conflict`; the app then asks which side to keep.
  Nothing is merged silently and nothing is lost without a question. If you want to be certain, let the device sync
  (open the app, or 我的 → 数据备份与同步 → 立即同步) before you start editing on it.

## What it stores

| Table         | Holds                                                              |
| ------------- | ------------------------------------------------------------------ |
| `account`     | email, display name, scrypt password hash                         |
| `session`     | one row per signed-in device; only the SHA-256 of the bearer token |
| `team`        | a coach's team and its invite code                                |
| `team_member` | who is in a team, as `coach` or `athlete`                          |
| `backup`      | one whole-database snapshot per account per day, as JSON text     |

The schema is created on every start (all statements are idempotent) in `src/db.ts`.

## Who may read what

- An account reads and writes **only its own** snapshots.
- A coach reads an athlete's newest snapshot **only** after that athlete joined the coach's team with its invite
  code, and loses that access the moment the athlete leaves. Nothing else in the API lets one account read another's
  data.
- The invite code can be rotated by the coach; the old one stops working at once.
- Registration and sign-in are rate limited per address (30 tries per 10 minutes).

## API

All bodies are JSON, all responses camelCase. A failed call answers
`{ "error": { "code": "...", "message": "...", ... } }` with its HTTP status; the app turns `code` into words.

| Method   | Path                           | Who       | Does                                                                    |
| -------- | ------------------------------ | --------- | ------------------------------------------------------------------------ |
| `GET`    | `/api/v1/health`               | anyone    | liveness                                                                 |
| `POST`   | `/api/v1/auth/register`        | anyone    | `{email, password, name, device}` → `{token, account, teams, devices}`    |
| `POST`   | `/api/v1/auth/login`           | anyone    | the same, for an existing account                                         |
| `POST`   | `/api/v1/auth/logout`          | signed in | ends this device's session only                                          |
| `GET`    | `/api/v1/me`                   | signed in | account, teams, devices                                                  |
| `GET`    | `/api/v1/devices`              | signed in | every device signed in to this account                                   |
| `GET`    | `/api/v1/teams`                | signed in | my teams (a coach also gets the invite code)                             |
| `POST`   | `/api/v1/teams`                | signed in | `{name}` → creates a team, caller becomes its coach                      |
| `POST`   | `/api/v1/teams/join`           | signed in | `{code}` → joins as an athlete (this is the consent)                     |
| `POST`   | `/api/v1/teams/:id/invite`     | coach     | rotates the invite code                                                  |
| `DELETE` | `/api/v1/teams/:id/membership` | athlete   | leaves the team, taking the coach's access away                          |
| `GET`    | `/api/v1/teams/:id/members`    | coach     | the team's athletes and when each last synced                            |
| `GET`    | `/api/v1/backups/latest`       | signed in | `{hash, updatedAt, device}` of my newest snapshot, or `null`              |
| `GET`    | `/api/v1/backups/latest/data`  | signed in | the same plus `data`                                                     |
| `POST`   | `/api/v1/backups`              | signed in | `{date, hash, schemaVersion, device, data, expectedHash}`                |
| `GET`    | `/api/v1/athletes`             | coach     | every athlete of every team I coach, with their last sync                 |
| `GET`    | `/api/v1/athletes/:id/backup`  | coach     | that athlete's newest snapshot (or my own)                               |

### Uploading is a compare-and-swap

`POST /api/v1/backups` replaces the row for that day **only if** the cloud still holds `expectedHash`. Two phones of
one account uploading at the same moment would otherwise overwrite each other silently; instead the loser gets
`409 hash_conflict` with `latestHash` in the error body, keeps its own data, and the next sync sees both sides
changed and asks the person which one to keep. No history is merged or dropped without asking.

## Deploying

One process, one file, no build step. On any box with Node 22:

```sh
node --experimental-strip-types src/index.ts        # or: npm start
```

Put it behind a TLS-terminating reverse proxy (Caddy, nginx, a cloud load balancer) and back up `data/` — that
directory is the whole platform. A systemd unit or `pm2` keeps it running.

With the web build next to it, the proxy is all the setup there is — one domain, both pages and API, and the HTTPS
that the web database needs:

```
jump.example.com {
	encode zstd gzip
	reverse_proxy 127.0.0.1:8787
}
```

Copy `mobile/dist` along with `src/` (or point `WEB_ROOT` at it), and remember the web bundle bakes in the server
address at build time: build it with `EXPO_PUBLIC_API_URL=https://jump.example.com npm run build:web`.
