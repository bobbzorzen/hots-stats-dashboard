import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export interface Config {
  replayDirs: string[];
  port: number;
}

export function loadConfig(): Config {
  const file = join(ROOT, 'config.json');
  if (!existsSync(file)) throw new Error('config.json is missing. Run Install.bat, or copy config.example.json.');
  const raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  return { replayDirs: [raw.replayDirs].flat(), port: raw.port ?? 8787 };
}

// The account is part of the replay folder path: ...\2-Hero-1-1234567\Replays\Multiplayer
export function accountOf(path: string): string {
  return path.match(/\d+-Hero-\d+-\d+/)?.[0] ?? 'unknown';
}
