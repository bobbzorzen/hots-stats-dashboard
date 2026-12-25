import { roleOf } from './roles.ts';
import type { MyGame, Player } from './types.ts';

export interface Row {
  game: MyGame;
  me: Player;
  allies: Player[];
  enemies: Player[];
}

export interface Bucket {
  key: string;
  games: number;
  wins: number;
}

export function toRow(game: MyGame): Row {
  const me = game.players.find((p) => p.toon === game.account)!;
  return {
    game,
    me,
    allies: game.players.filter((p) => p.team === me.team && p !== me),
    enemies: game.players.filter((p) => p.team !== me.team),
  };
}

export const winRate = (b: Bucket) => (b.games ? b.wins / b.games : 0);

// Group games by one or more keys per game (e.g. every enemy hero).
export function group(rows: Row[], keys: (row: Row) => string | string[] | null): Bucket[] {
  const buckets = new Map<string, Bucket>();
  for (const row of rows) {
    const found = keys(row);
    for (const key of found === null ? [] : [found].flat()) {
      const b = buckets.get(key) ?? { key, games: 0, wins: 0 };
      b.games++;
      if (row.me.won) b.wins++;
      buckets.set(key, b);
    }
  }
  return [...buckets.values()];
}

export function levelAt(levelTimes: number[], second: number): number {
  return levelTimes.filter((t) => t <= second).length;
}

export function levelLead(row: Row, minute: number): string | null {
  if (row.game.duration < minute * 60) return null;
  const mine = levelAt(row.game.levels[row.me.team], minute * 60);
  const theirs = levelAt(row.game.levels[1 - row.me.team], minute * 60);
  return mine > theirs ? 'Ahead' : mine < theirs ? 'Behind' : 'Even';
}

export function firstToLevel(row: Row, level: number): string | null {
  const mine = row.game.levels[row.me.team][level - 1] ?? Infinity;
  const theirs = row.game.levels[1 - row.me.team][level - 1] ?? Infinity;
  if (mine === theirs) return null;
  return mine < theirs ? 'My team first' : 'Enemy first';
}

export function lengthBucket(seconds: number): string {
  const minutes = seconds / 60;
  if (minutes < 15) return '1. under 15 min';
  if (minutes < 20) return '2. 15-20 min';
  if (minutes < 25) return '3. 20-25 min';
  return '4. 25 min or more';
}

export const DIMENSIONS = {
  hero: (r: Row) => r.me.hero,
  role: (r: Row) => roleOf(r.me.hero),
  map: (r: Row) => r.game.map,
  mode: (r: Row) => r.game.mode,
  year: (r: Row) => String(new Date(r.game.date).getFullYear()),
  account: (r: Row) => r.game.account,
  enemy: (r: Row) => r.enemies.map((p) => p.hero),
  ally: (r: Row) => r.allies.map((p) => p.hero),
  teammate: (r: Row) => r.allies.filter((p) => !p.toon.endsWith('-0')).map((p) => p.name),
  length: (r: Row) => lengthBucket(r.game.duration),
};

export type Dimension = keyof typeof DIMENSIONS;
export type Filters = Partial<Record<Dimension, string>>;

export function filterRows(rows: Row[], filters: Filters): Row[] {
  const active = Object.entries(filters) as [Dimension, string][];
  return rows.filter((row) => active.every(([dim, value]) => [DIMENSIONS[dim](row)].flat().includes(value)));
}
