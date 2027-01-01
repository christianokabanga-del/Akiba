// Vercel serverless entry point for the Akiba API.
//
// vercel.json rewrites every /api/* request to this function, which runs the
// same Express app used by the local server (server/src/index.ts) — minus
// listen(), since Vercel invokes it per-request.
// Requires Node >= 22 (uses the built-in `node:sqlite` module); see .nvmrc.
//
// The compiled server in server/dist is produced by the Vercel build command
// (`npm run build -w server`) before functions are bundled.
//
// Note: Vercel's filesystem is read-only except /tmp, so the SQLite database
// defaults to /tmp/akiba.sqlite (override with AKIBA_DB_PATH). Data persists
// across warm invocations but resets on cold starts — the demo seed repopulates
// an empty database automatically (set AKIBA_SEED_DEMO=false to start empty).
import { createDatabase } from '../server/dist/db/connection.js';
import { seedIfEmpty } from '../server/dist/db/seed.js';
import { createApp } from '../server/dist/app.js';

const db = createDatabase(process.env.AKIBA_DB_PATH || '/tmp/akiba.sqlite');
seedIfEmpty(db);
const app = createApp(db);

export default function handler(req, res) {
  // Defensive: if the platform rewrote the URL to the function file path,
  // restore the original /api/... path before handing off to Express.
  if (req.url && req.url.startsWith('/api/index')) {
    req.url = req.url.replace(/^\/api\/index(\.js)?/, '/api');
    if (req.url === '/api') req.url = '/api/';
  }
  return app(req, res);
}
