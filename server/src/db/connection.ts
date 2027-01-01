import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { SCHEMA_SQL, SCHEMA_VERSION } from './schema.js';

export type Db = DatabaseSync;
export type SqlParam = string | number | bigint | Uint8Array | null;

let singleton: Db | null = null;

export function createDatabase(filePath: string): Db {
  if (filePath !== ':memory:') {
    const full = resolve(filePath);
    mkdirSync(dirname(full), { recursive: true });
  }
  const db = new DatabaseSync(filePath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (filePath !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA_SQL);
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get('schema_version') as
    | { value: string }
    | undefined;
  if (!row) {
    db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(
      'schema_version',
      String(SCHEMA_VERSION),
    );
  }
  return db;
}

export function getDb(): Db {
  if (!singleton) {
    const path = process.env.AKIBA_DB_PATH || './data/akiba.sqlite';
    singleton = createDatabase(path);
  }
  return singleton;
}

/** Useful for tests: swap the singleton connection. */
export function setDb(db: Db | null): void {
  singleton = db;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function uid(prefix = ''): string {
  const id = globalThis.crypto.randomUUID();
  return prefix ? `${prefix}_${id}` : id;
}

/** Normalize node:sqlite null-prototype rows into plain objects. */
export function plain<T>(row: unknown): T | undefined {
  return row ? ({ ...(row as Record<string, unknown>) } as T) : undefined;
}

export function plainAll<T>(rows: unknown[]): T[] {
  return rows.map((r) => ({ ...(r as Record<string, unknown>) } as T));
}

export function getSetting(db: Db, key: string, fallback: string): string {
  const row = plain<{ value: string }>(db.prepare('SELECT value FROM settings WHERE key = ?').get(key));
  return row?.value ?? fallback;
}

export function setSetting(db: Db, key: string, value: string): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}
