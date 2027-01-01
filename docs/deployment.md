# Akiba — Deployment Guide

Akiba is a single Node process serving both the API and the built web app,
backed by one SQLite file. There are no other services to run.

## Prerequisites

- **Node.js ≥ 22** (required for the built-in `node:sqlite` module)
- npm

## Option A — Run from source (recommended for personal use)

```bash
git clone https://github.com/christianokabanga-del/Akiba.git
cd Akiba
npm install
npm run build
npm start
```

The server listens on `PORT` (default **4000**) and serves the UI at
`http://localhost:4000`. The database is created automatically at
`./data/akiba.sqlite`. Locally (non-production) an empty database is seeded
with demo data on first run; with `NODE_ENV=production` it starts empty for
your real accounts (`AKIBA_SEED_DEMO=true` forces demo data, `false` forces
empty — or use the in-app **Settings → Load demo data** button).

To keep it running in the background on Linux/macOS:

```bash
nohup npm start > akiba.log 2>&1 &
```

## Option B — systemd service (Linux)

Create `/etc/systemd/system/akiba.service`:

```ini
[Unit]
Description=Akiba personal finance tracker
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/akiba
Environment=PORT=4000
Environment=AKIBA_PASSCODE=change-me
ExecStart=/usr/bin/npm start
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now akiba
```

## Option C — Docker (works on any VPS)

The repo ships a production `Dockerfile` (multi-stage: builds server + client,
then a slim runtime image) and a `docker-compose.yml` with a persistent
volume for the SQLite database:

```bash
docker compose up -d --build
# → http://localhost:4000
```

Compose starts the app empty (`AKIBA_SEED_DEMO=false`) so you add your real
accounts; the in-app **Settings → Load demo data** button fills an empty
database with sample data if you just want to explore. Set `AKIBA_PASSCODE`
in a `.env` file beside `docker-compose.yml` to lock the app. Backups are the
`akiba-data` volume (`docker volume ls`) or Settings → Export JSON backup.

Plain Docker without Compose:

```bash
docker build -t akiba .
docker run -d --name akiba -p 4000:4000 \
  -v akiba-data:/app/data \
  -e NODE_ENV=production \
  -e AKIBA_PASSCODE=change-me \
  akiba
```

## Option E — Render / Railway (managed, persistent disk)

For a hands-off host with a persistent disk, use the included **`render.yaml`**
Blueprint: in Render choose **New → Blueprint**, connect this repo, and Render
creates the web service + disk from the file. Key settings are already in the
Blueprint (`AKIBA_DB_PATH=/var/data/akiba.sqlite`, `AKIBA_SEED_DEMO=false`);
set `AKIBA_PASSCODE` in the dashboard. Railway works the same way — deploy
from the repo, attach a volume mounted at `/var/data`, and set the same
environment variables.

## Option D — Vercel

The repo ships a ready-made Vercel configuration:

- **`vercel.json`** — builds the server (`server/dist`) and the client
  (`client/dist`), serves the SPA statically, rewrites `/api/*` to the
  serverless function, and falls back to `index.html` for client routes.
- **`api/index.js`** — serverless entry point that runs the same Express app
  as local development (no `listen()`; Vercel invokes it per request).
- **`.nvmrc` + `engines`** — pin Node 22, required for the built-in
  `node:sqlite` module.

### Steps

1. In the Vercel dashboard choose **Add New… → Project** and import this
   repository.
2. Leave **Root Directory** as the repo root (`./`). The `vercel.json`
   settings override the presets — build command, install command, and
   output directory (`client/dist`) are all defined there.
3. Deploy. Push to the production branch (`main`) for production
   deployments; other branches get preview deployments.

### How routing works on Vercel

| Request | Handled by |
| --- | --- |
| `/` and static assets | `client/dist` (static) |
| `/api/*` | `api/index.js` serverless function → Express app |
| Any other path | Rewritten to `index.html` (SPA fallback) |

### Data persistence caveat

Vercel functions have a read-only filesystem except `/tmp`, so the handler
defaults `AKIBA_DB_PATH` to `/tmp/akiba.sqlite`. The database survives warm
invocations but resets on cold starts. Production never auto-seeds demo data
(`NODE_ENV=production`); use **Settings → Load demo data** in the app to fill
an empty database with samples for evaluation. For durable real-world data,
run on a host with a persistent disk (Options A–C/E) — the app is fully
functional there with your own accounts and transactions.

### Troubleshooting

- **404 at `/`** — the project's Root Directory or Output Directory was
  overridden in the dashboard; reset them to the repo root / let
  `vercel.json` win.
- **Build fails with `No workspaces found: --workspace=server`** — the
  project's Root Directory is set to `server/` instead of the repo root, so
  the build runs inside `server/` where no npm workspaces exist. Set
  **Root Directory** to the repo root (empty) in Project Settings → General.
  If the value cannot be cleared (some API/connector paths cannot unset it),
  delete and recreate the project with the repo root as the root directory
  — recreating is safe when the only deployments are errored ones.
- **`/api/...` returns 404 or HTML** — the rewrite to `api/index.js` is not
  active; check the deployment used the current `vercel.json` and view the
  function logs under *Deployments → Functions*.
- **`ERR_UNKNOWN_BUILTIN_MODULE: node:sqlite`** — the project is running an
  older Node version; set Node 22 in Project Settings → General → Node.js
  Version (the repo's `.nvmrc`/`engines` should already select it).

## Environment variables

See `.env.example` for the full list. The important ones:

| Variable | Production recommendation |
| --- | --- |
| `PORT` | Set to your hosting platform's port if it assigns one |
| `AKIBA_DB_PATH` | Point at a persistent volume (e.g. `./data/akiba.sqlite`) |
| `AKIBA_SEED_DEMO` | `false` for a real install |
| `AKIBA_PASSCODE` | **Always set** if the port is reachable beyond your machine |
| `AKIBA_LLM_API_KEY` | Optional; enables AI wording enrichment |

## Backups

- **In-app:** Settings → *Export JSON backup* (complete snapshot), and
  *Import JSON backup* to restore.
- **File-level:** stop the server and copy `data/akiba.sqlite` (plus the
  `-wal`/`-shm` files if present). Restore by replacing the file.

## Reverse proxy (HTTPS)

Terminate TLS in front of Akiba with your usual proxy. Minimal nginx:

```nginx
server {
    listen 443 ssl;
    server_name akiba.example.com;
    # ... ssl_certificate directives ...

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## Updating

```bash
git pull
npm install
npm run build
npm start   # or restart your service manager
```

Database migrations are forward-only via `SCHEMA_VERSION` in
`server/src/db/schema.ts`; the schema is created with `IF NOT EXISTS`, so an
existing database is preserved across updates. Take a JSON backup before
major upgrades.

## Development deployment

```bash
npm run dev   # server :4000 (tsx watch) + client :5173 (Vite HMR, /api proxied)
```

## Health check

`GET /api/health` returns `{ status: "ok", product: "akiba", authEnabled, timestamp }` — use it for uptime probes.
