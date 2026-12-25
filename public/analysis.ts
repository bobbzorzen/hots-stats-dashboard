// XP, camp, boss, structure and fight calculations. "Mine" always means your team.
import type { Row } from './stats.ts';
import type { XpSample } from './types.ts';

export const XP_SOURCES = ['minion', 'creep', 'structure', 'hero', 'trickle'] as const;
export type XpSource = (typeof XP_SOURCES)[number];

const total = (s: XpSample) => s.minion + s.creep + s.structure + s.hero + s.trickle;

// XP at a moment, interpolated between the replay's samples.
export function xpAt(samples: XpSample[], second: number): number {
  let time = 0;
  let value = 0;
  for (const s of samples) {
    if (s.time >= second) return value + ((total(s) - value) * (second - time)) / Math.max(1, s.time - time);
    time = s.time;
    value = total(s);
  }
  return value;
}

// Your XP lead as a share of the enemy's XP.
export function xpLead(row: Row, second: number): number | null {
  if (second > row.game.duration || second <= 0) return null;
  const theirs = xpAt(row.game.xp[1 - row.me.team], second);
  return theirs ? (xpAt(row.game.xp[row.me.team], second) - theirs) / theirs : null;
}

export function leadBucket(lead: number): string {
  if (lead < -0.2) return '1. behind 20%+';
  if (lead < -0.1) return '2. behind 10-20%';
  if (lead < -0.03) return '3. behind 3-10%';
  if (lead <= 0.03) return '4. even';
  if (lead <= 0.1) return '5. ahead 3-10%';
  if (lead <= 0.2) return '6. ahead 10-20%';
  return '7. ahead 20%+';
}

export function finalXp(row: Row, team: number, source: XpSource): number {
  return row.game.xp[team].at(-1)?.[source] ?? 0;
}

// Your count minus the enemy's, for camps, objectives or forts.
export function difference(row: Row, events: { team: number }[]): number {
  return events.reduce((n, e) => n + (e.team === row.me.team ? 1 : -1), 0);
}

export function differenceBucket(n: number): string {
  if (n <= -3) return '1. 3+ fewer';
  if (n < 0) return `${4 + n}. ${-n} fewer`;
  if (n === 0) return '4. equal';
  if (n < 3) return `${4 + n}. ${n} more`;
  return '7. 3+ more';
}

export function minuteBucket(second: number, size = 5): string {
  const start = Math.floor(second / 60 / size) * size;
  return `${String(start).padStart(2, '0')}-${String(start + size).padStart(2, '0')} min`;
}

export interface Aftermath {
  captures: number;
  xpSwing: number; // change in XP lead over the window, in percentage points
  fortsTaken: number; // share of captures followed by an enemy fort or keep falling
  fortsLost: number;
  wins: number;
}

// What happens in the minutes after a camp capture by the given side.
export function aftermath(rows: Row[], type: string, mine: boolean, window = 120): Aftermath {
  const sum: Aftermath = { captures: 0, xpSwing: 0, fortsTaken: 0, fortsLost: 0, wins: 0 };
  let measured = 0;
  for (const row of rows) {
    for (const camp of row.game.camps) {
      if (camp.type !== type || (camp.team === row.me.team) !== mine) continue;
      sum.captures++;
      if (row.me.won) sum.wins++;
      const before = xpLead(row, camp.time);
      const after = xpLead(row, Math.min(camp.time + window, row.game.duration));
      if (before !== null && after !== null) {
        sum.xpSwing += (after - before) * 100;
        measured++;
      }
      const fell = row.game.forts.filter((f) => f.time > camp.time && f.time <= camp.time + window);
      if (fell.some((f) => f.team !== row.me.team)) sum.fortsTaken++;
      if (fell.some((f) => f.team === row.me.team)) sum.fortsLost++;
    }
  }
  if (sum.captures) {
    sum.fortsTaken /= sum.captures;
    sum.fortsLost /= sum.captures;
  }
  if (measured) sum.xpSwing /= measured;
  return sum;
}

// Deaths around a moment: how many of yours and of theirs.
export function fight(row: Row, second: number, before = 45, after = 15) {
  const result = { mine: 0, theirs: 0 };
  for (const d of row.game.deaths) {
    if (d.time >= second - before && d.time <= second + after) result[d.team === row.me.team ? 'mine' : 'theirs']++;
  }
  return result;
}

export function fightResult(row: Row, second: number): string {
  const { mine, theirs } = fight(row, second);
  if (mine === theirs) return mine ? 'even trade' : 'no deaths';
  return mine < theirs ? 'you won the fight' : 'you lost the fight';
}
