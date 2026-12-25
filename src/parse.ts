// Parses replays that are not in the database yet. Safe to run from a scheduler.
//   node src/parse.ts [--limit N] [--jobs N] [--retry]
import { appendFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { accountOf, loadConfig } from './config.ts';
import { DATA, openDb } from './db.ts';
import { extractMaps } from './maps.ts';
import { PARSER_VERSION, parseReplay } from './replay.ts';

if (!isMainThread) {
  parentPort!.on('message', (path: string) => {
    try {
      parentPort!.postMessage({ path, game: JSON.stringify(parseReplay(path)), error: null });
    } catch (e) {
      parentPort!.postMessage({ path, game: null, error: String((e as Error).message) });
    }
  });
} else {
  await main();
}

async function main() {
  const { values } = parseArgs({
    options: { limit: { type: 'string' }, jobs: { type: 'string' }, retry: { type: 'boolean' } },
  });
  const config = loadConfig();
  const db = openDb();
  const log = (line: string) => {
    console.log(line);
    appendFileSync(join(DATA, 'parse.log'), `${new Date().toISOString()} ${line}\n`);
  };
  const logFile = join(DATA, 'parse.log');
  if ((statSync(logFile, { throwIfNoEntry: false })?.size ?? 0) > 1_000_000) writeFileSync(logFile, '');

  const known = new Set(
    db.prepare(`SELECT path FROM replays WHERE version = ? ${values.retry ? 'AND error IS NULL' : ''}`)
      .all(PARSER_VERSION).map((row) => row.path as string),
  );
  const found = config.replayDirs.flatMap((dir) =>
    readdirSync(resolve(dir))
      .filter((name) => name.endsWith('.StormReplay'))
      .map((name) => join(resolve(dir), name)),
  );
  let queue = found
    .filter((path) => !known.has(path))
    .map((path) => ({ path, modified: statSync(path).mtimeMs }))
    .filter((f) => Date.now() - f.modified > 30_000) // the game may still be writing it
    .sort((a, b) => b.modified - a.modified)
    .map((f) => f.path);
  if (values.limit) queue = queue.slice(0, Number(values.limit));
  log(`${found.length} replays found, ${queue.length} to parse`);
  if (!queue.length) return extractMaps(db, log);

  const insert = db.prepare('INSERT OR REPLACE INTO replays VALUES (?, ?, ?, ?, ?)');
  const total = queue.length;
  const jobs = Math.min(total, Number(values.jobs) || Math.max(1, availableParallelism() - 1));
  let done = 0;
  let failed = 0;
  await Promise.all(
    Array.from({ length: jobs }, () => new Promise<void>((finish, reject) => {
      const worker = new Worker(new URL(import.meta.url));
      const next = () => {
        const path = queue.shift();
        if (path) worker.postMessage(path);
        else worker.terminate().then(() => finish());
      };
      worker.on('error', reject);
      worker.on('message', ({ path, game, error }) => {
        insert.run(path, accountOf(path), PARSER_VERSION, game, error);
        if (error) failed++;
        if (++done % 250 === 0) log(`${done}/${total}`);
        next();
      });
      next();
    })),
  );
  log(`Parsed ${done - failed}, could not read ${failed}`);
  extractMaps(db, log);
}
