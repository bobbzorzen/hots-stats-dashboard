// Healing figures that are not recorded as such: fights are grouped from death
// times, and healing over time is estimated from ability use.
import type { Row } from './stats.ts';
import type { Death, Game, Healer } from './types.ts';
import { bars, lines, number, percent, table } from './ui.ts';

const mean = (values: number[]) => (values.length ? values.reduce((t, n) => t + n, 0) / values.length : 0);

// Deaths grouped into fights: three or more, each within 15 s of the one before.
export function groupFights(deaths: Death[]): Death[][] {
  const groups: Death[][] = [];
  for (const death of [...deaths].sort((a, b) => a.time - b.time)) {
    const current = groups.at(-1);
    if (current && death.time - current.at(-1)!.time <= 15) current.push(death);
    else groups.push([death]);
  }
  return groups.filter((g) => g.length >= 3);
}

export function fights(rows: Row[], minGames: number): HTMLElement[] {
  const names = ['Your healer died first', 'Enemy healer died first', 'No healer died'];
  const found = names.map(() => [] as { own: number; theirs: number }[]);
  for (const r of rows) {
    for (const fight of groupFights(r.game.deaths)) {
      const first = fight.find((d) => d.healer);
      const own = fight.filter((d) => d.team === r.me.team).length;
      found[!first ? 2 : first.team === r.me.team ? 0 : 1].push({ own, theirs: fight.length - own });
    }
  }
  const followed = (r: Row, side: number) => r.game.deaths.filter((d) => d.healer && d.team === side)
    .map((h) => r.game.deaths.filter((d) => d !== h && d.team === side && d.time >= h.time && d.time <= h.time + 15).length);
  const difference = (r: Row) => r.game.deaths.filter((d) => d.healer).reduce((t, d) => t + (d.team === r.me.team ? 1 : -1), 0);
  const counts = new Map<string, { key: string; games: number; wins: number }>();
  for (const r of rows.filter((x) => x.game.deaths.some((d) => d.healer))) {
    const d = difference(r);
    const key = d >= 3 ? '1. yours died 3+ more' : d > 0 ? '2. yours died 1-2 more' : d === 0 ? '3. equal' : d >= -2 ? '4. theirs died 1-2 more' : '5. theirs died 3+ more';
    const bucket = counts.get(key) ?? { key, games: 0, wins: 0 };
    bucket.games++;
    bucket.wins += r.me.won ? 1 : 0;
    counts.set(key, bucket);
  }
  return [
    table('Who lost a healer first (worked out)', ['Fight', 'Fights', 'Fights you won on kills', 'Your deaths', 'Enemy deaths'],
      found.map((list, i) => [names[i], String(list.length), percent(mean(list.map((f) => (f.theirs > f.own ? 1 : 0)))),
        number(mean(list.map((f) => f.own))), number(mean(list.map((f) => f.theirs)))])),
    table('Teammates lost in the 15 seconds after a healer died (worked out)', ['Healer', 'Healer deaths', 'Teammates who followed'],
      [['Yours', (r: Row) => r.me.team], ['Enemy', (r: Row) => 1 - r.me.team]].map(([name, side]) => {
        const all = rows.flatMap((r) => followed(r, (side as (r: Row) => number)(r)));
        return [name as string, String(all.length), number(mean(all))];
      })),
    bars('Healer deaths compared', [...counts.values()].sort((a, b) => a.key.localeCompare(b.key)), minGames),
  ];
}

// HotS scales healing by about 4% per team level.
function estimate(game: Game, healer: Healer): number[] {
  const weights = healer.casts.map((casts, minute) => {
    const level = game.levels[healer.team].filter((at) => at != null && at <= minute * 60 + 30).length;
    return casts * 1.04 ** Math.max(0, level - 1);
  });
  const total = weights.reduce((t, n) => t + n, 0);
  return weights.map((w) => (total ? (healer.healing * w) / total : 0));
}

export function healingByMinute(rows: Row[], minGames: number): HTMLElement[] {
  const minutes = Array.from({ length: 25 }, (_, i) => i);
  const labels = minutes.map((m) => `${m + 1}m`);
  type Series = { duration: number; values: number[] };
  const average = (list: Series[]) => minutes.map((m) => {
    const played = list.filter((s) => s.duration >= (m + 1) * 60);
    return played.length >= minGames ? mean(played.map((s) => s.values[m] ?? 0)) : null;
  });
  // One series per game: the sum of the chosen healers in it. Games without ability data are left out.
  const series = (games: Row[], pick: (r: Row, h: Healer) => boolean, value: (r: Row, h: Healer) => number[]) =>
    games.flatMap((r) => {
      const chosen = r.game.healers.filter((h) => pick(r, h) && h.casts.length);
      if (!chosen.length) return [];
      const parts = chosen.map((h) => value(r, h));
      return [{ duration: r.game.duration, values: minutes.map((m) => parts.reduce((t, p) => t + (p[m] ?? 0), 0)) }];
    });
  const ours = (r: Row, h: Healer) => h.team === r.me.team;
  const own = (r: Row, h: Healer) => h.toon === r.game.account;
  const healed = (r: Row, h: Healer) => estimate(r.game, h);
  const used = (_: Row, h: Healer) => h.casts;
  const wins = rows.filter((r) => r.me.won);
  const losses = rows.filter((r) => !r.me.won);
  const chart = (title: string, pick: typeof ours, value: typeof healed | typeof used) => lines(title, labels, [
    { name: 'games you won', values: average(series(wins, pick, value)) },
    { name: 'games you lost', values: average(series(losses, pick, value)) },
  ], number);
  return [
    chart('Your team’s healing by minute (estimate)', ours, healed),
    chart('Your own healing by minute (estimate)', own, healed),
    chart('Your hero ability uses by minute, as a healer', own, used),
  ];
}
