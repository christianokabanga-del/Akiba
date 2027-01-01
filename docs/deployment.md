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
`./data/akiba.sqlite` and seeded with demo data on first run
(`AKIBA_SEED_DEMO=false` to start empty).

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

## Option C — Docker

```dockerfile
FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build
VOLUME ["/app/data"]
EXPOSE 4000
CMD ["npm", "start"]
```

```bash
docker build -t akiba .
docker run -d --name akiba -p 4000:4000 \
  -v akiba-data:/app/data \
  -e AKIBA_PASSCODE=change-me \
  akiba
```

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
