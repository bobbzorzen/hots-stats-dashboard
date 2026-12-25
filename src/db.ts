import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ROOT } from './config.ts';

export const DATA = process.env.HOTS_STATS_DATA ?? join(ROOT, 'data');

export function openDb() {
  mkdirSync(DATA, { recursive: true });
  const db = new DatabaseSync(join(DATA, 'stats.db'));
  db.exec(`
    PRAGMA busy_timeout = 10000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS replays (
      path TEXT PRIMARY KEY, account TEXT NOT NULL, version INTEGER NOT NULL,
      game TEXT, error TEXT
    );
  `);
  return db;
}
