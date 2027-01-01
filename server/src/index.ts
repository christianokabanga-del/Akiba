import 'dotenv/config';
import { createApp } from './app.js';
import { getDb } from './db/connection.js';
import { seedIfEmpty } from './db/seed.js';

const db = getDb();
seedIfEmpty(db);

const app = createApp(db);
const port = Number(process.env.PORT || 4000);
const host = process.env.HOST || '0.0.0.0';

app.listen(port, host, () => {
  console.log(`[akiba] API + web running at http://${host}:${port}`);
  console.log(`[akiba] Database: ${process.env.AKIBA_DB_PATH || './data/akiba.sqlite'}`);
});
