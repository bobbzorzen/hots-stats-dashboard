// Stats about habits, comebacks and team makeup.
import { roleOf } from './roles.ts';
import { levelAt, type Row } from './stats.ts';

export interface Context {
  session: number; // 1 = first game of a sitting
  previous: 'win' | 'loss' | null; // previous game in the same sitting
  regulars: number; // teammates you have played with often
}

const BREAK_MS = 60 * 60 * 1000;
const REGULAR_GAMES = 20;

// Worked out over all games, so filtering does not change which session a game was in.
export function contexts(rows: Row[]): Map<Row, Context> {
  const together = new Map<string, number>();
  for (const r of rows) for (const p of r.allies) together.set(p.toon, (together.get(p.toon) ?? 0) + 1);

  const out = new Map<Row, Context>();
  const last = new Map<string, Row>();
  for (const r of [...rows].sort((a, b) => a.game.date - b.game.date)) {
    const before = last.get(r.game.account);
    const sameSitting = before && r.game.date - before.game.date - r.game.duration * 1000 < BREAK_MS;
    out.set(r, {
      session: sameSitting ? out.get(before)!.session + 1 : 1,
      previous: sameSitting ? (before.me.won ? 'win' : 'loss') : null,
      regulars: r.allies.filter((p) => !p.toon.endsWith('-0') && together.get(p.toon)! >= REGULAR_GAMES).length,
    });
    last.set(r.game.account, r);
  }
  return out;
}

// The most levels one team was ahead of the other at any moment.
export function biggestLead(row: Row, team: number): number {
  const mine = row.game.levels[team];
  const theirs = row.game.levels[1 - team];
  return Math.max(0, ...mine.map((second, i) => i + 1 - levelAt(theirs, second)));
}

export const WEEKDAYS = ['1. Monday', '2. Tuesday', '3. Wednesday', '4. Thursday', '5. Friday', '6. Saturday', '7. Sunday'];

export const weekday = (ms: number) => WEEKDAYS[(new Date(ms).getDay() + 6) % 7];

export function timeOfDay(ms: number): string {
  const hour = new Date(ms).getHours();
  if (hour < 6) return '4. Night (00-06)';
  if (hour < 12) return '1. Morning (06-12)';
  if (hour < 18) return '2. Afternoon (12-18)';
  return '3. Evening (18-24)';
}

export const sessionBucket = (n: number) =>
  n === 1 ? '1. first game' : n <= 3 ? '2. game 2-3' : n <= 6 ? '3. game 4-6' : '4. game 7 or later';

export const deathBucket = (deaths: number) =>
  deaths === 0 ? '1. no deaths' : deaths <= 2 ? '2. 1-2 deaths' : deaths <= 5 ? '3. 3-5 deaths' : '4. 6 or more';

export function countRole(players: { hero: string }[], role: string): string {
  const n = players.filter((p) => roleOf(p.hero) === role).length;
  return n >= 2 ? '2 or more' : String(n);
}
