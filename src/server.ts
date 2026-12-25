// Local web server for the dashboard. Only reachable from this computer.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { loadConfig, ROOT } from './config.ts';
import { openDb } from './db.ts';
import type { Game, MyGame } from '../public/types.ts';

const { port } = loadConfig();
const db = openDb();

// Only send what the dashboard uses: stats and talents for your own hero.
function games(): MyGame[] {
  const rows = db.prepare('SELECT account, game FROM replays WHERE game IS NOT NULL').all();
  const unique = new Map<string, MyGame>();
  for (const row of rows) {
    const account = row.account as string;
    const game = JSON.parse(row.game as string) as Game;
    if (!game.players.some((p) => p.toon === account)) continue;
    game.players = game.players.map((p) => (p.toon === account ? p : { ...p, stats: {}, talents: [] }));
    const key = `${account} ${Math.floor(game.date / 60000)} ${game.map}`;
    unique.set(key, { ...game, account });
  }
  return [...unique.values()].sort((a, b) => a.date - b.date);
}

const files: Record<string, string> = {
  '/': 'index.html', '/app.ts': 'app.ts', '/stats.ts': 'stats.ts', '/roles.ts': 'roles.ts', '/extras.ts': 'extras.ts',
};

createServer((req, res) => {
  // Refuse other host names, so a website cannot read your data through DNS tricks.
  const host = req.headers.host?.split(':')[0];
  if (host !== 'localhost' && host !== '127.0.0.1') return void res.writeHead(403).end();
  const url = req.url?.split('?')[0] ?? '/';
  if (url === '/api/games') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(games()));
    return;
  }
  const name = files[url];
  if (!name) return void res.writeHead(404).end('Not found');
  let body = readFileSync(join(ROOT, 'public', name), 'utf8');
  // Browsers cannot run TypeScript, so remove the types before sending it.
  if (name.endsWith('.ts')) body = stripTypeScriptTypes(body);
  const type = name.endsWith('.ts') ? 'text/javascript' : 'text/html';
  res.writeHead(200, { 'content-type': `${type}; charset=utf-8` }).end(body);
}).listen(port, '127.0.0.1', () => console.log(`Dashboard: http://localhost:${port}  (Ctrl+C to stop)`));
