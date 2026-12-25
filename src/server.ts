// Local web server for the dashboard. Only reachable from this computer.
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { loadConfig, ROOT } from './config.ts';
import { openDb } from './db.ts';
import { resolveHeroics } from './heroics.ts';
import { mapIndex, MAPS } from './maps.ts';
import { PARSER_VERSION } from './replay.ts';
import type { Game, MyGame } from '../public/types.ts';

const { port } = loadConfig();
const db = openDb();

// Only send what the dashboard uses: your own stats and talents, and others' healing.
function games(): MyGame[] {
  const rows = db.prepare('SELECT account, game FROM replays WHERE game IS NOT NULL AND version = ?').all(PARSER_VERSION);
  const unique = new Map<string, MyGame>();
  const parsed = rows.map((row) => ({ account: row.account as string, game: JSON.parse(row.game as string) as Game }));
  resolveHeroics(parsed.map((p) => p.game));
  for (const { account, game } of parsed) {
    if (!game.players.some((p) => p.toon === account)) continue;
    game.players = game.players.map(({ late, ...p }) => (p.toon === account ? p : { ...p, stats: { Healing: p.stats.Healing ?? 0 }, talents: [] }));
    // Mark your own deaths, and leave other players' account handles out of the death list.
    game.deaths = game.deaths.map((d) => {
      // The dashboard does not use the victim's hero.
      const { toon, hero, ...death } = d as typeof d & { toon?: string };
      return { ...death, mine: toon === account };
    });
    const key = `${account} ${Math.floor(game.date / 60000)} ${game.map}`;
    unique.set(key, { ...game, account });
  }
  return [...unique.values()].sort((a, b) => a.date - b.date);
}

const PUBLIC = join(ROOT, 'public');
const files = new Set(readdirSync(PUBLIC));

createServer((req, res) => {
  // Refuse other host names, so a website cannot read your data through DNS tricks.
  const host = req.headers.host?.split(':')[0];
  if (host !== 'localhost' && host !== '127.0.0.1') return void res.writeHead(403).end();
  const url = req.url?.split('?')[0] ?? '/';
  if (url === '/api/games') {
    // Thousands of games make a large response, and it compresses well.
    res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' })
      .end(gzipSync(JSON.stringify(games()), { level: 1 }));
    return;
  }
  if (url === '/api/maps') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(mapIndex()));
    return;
  }
  const map = Object.values(mapIndex()).find((m) => url === `/maps/${m.file}`);
  if (map) return void res.writeHead(200, { 'content-type': 'image/png' }).end(readFileSync(join(MAPS, map.file)));
  const name = url === '/' ? 'index.html' : url.slice(1);
  if (!files.has(name)) return void res.writeHead(404).end('Not found');
  let body = readFileSync(join(PUBLIC, name), 'utf8');
  // Browsers cannot run TypeScript, so remove the types before sending it.
  if (name.endsWith('.ts')) body = stripTypeScriptTypes(body);
  const type = name.endsWith('.ts') ? 'text/javascript' : 'text/html';
  res.writeHead(200, { 'content-type': `${type}; charset=utf-8` }).end(body);
}).listen(port, '127.0.0.1', () => console.log(`Dashboard: http://localhost:${port}  (Ctrl+C to stop)`));
