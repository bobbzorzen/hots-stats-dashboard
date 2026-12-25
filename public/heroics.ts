// Heroic abilities and the kills that came right after them.
import { group, winRate, type Row } from './stats.ts';
import type { View } from './tabs.ts';
import type { Heroic } from './types.ts';
import { bars, card, lines, number, percent, table, talentName, tiles } from './ui.ts';

interface Use { row: Row; heroic: Heroic }
const mean = (values: number[]) => (values.length ? values.reduce((t, n) => t + n, 0) / values.length : 0);

function summary(list: Use[]) {
  const uses = list.flatMap((u) => u.heroic.uses);
  return {
    games: list.length,
    win: mean(list.map((u) => (u.row.me.won ? 1 : 0))),
    perGame: uses.length / Math.max(1, list.length),
    ownKills: mean(uses.map(([, own]) => own)),
    anyKill: mean(uses.map(([, , team]) => (team > 0 ? 1 : 0))),
    teamKills: mean(uses.map(([, , team]) => team)),
    best: Math.max(0, ...uses.map(([, own]) => own)),
  };
}

const HEADINGS = ['Hero', 'Heroic', 'Games', 'Your win rate', 'Uses per game', 'Uses followed by a kill', 'Team kills per use', 'Kills with a hand in, per use', 'Most from one use'];

function heroTable(title: string, list: Use[], minGames: number): HTMLElement {
  const groups = new Map<string, Use[]>();
  for (const u of list) {
    const key = `${u.heroic.hero}|${u.heroic.talent}`;
    groups.set(key, [...(groups.get(key) ?? []), u]);
  }
  const rows = [...groups].filter(([, g]) => g.length >= minGames).sort((a, b) => b[1].length - a[1].length).map(([key, g]) => {
    const [hero, talent] = key.split('|');
    const s = summary(g);
    return [hero, talentName(hero, talent), String(s.games), percent(s.win), number(s.perGame), percent(s.anyKill),
      number(s.teamKills), number(s.ownKills), String(s.best)];
  });
  return table(title, HEADINGS, rows);
}

export function heroics(v: View): HTMLElement[] {
  const mine: Use[] = [];
  const allies: Use[] = [];
  const enemies: Use[] = [];
  for (const row of v.rows) {
    for (const heroic of row.game.heroics ?? []) {
      (heroic.toon === row.game.account ? mine : heroic.team === row.me.team ? allies : enemies).push({ row, heroic });
    }
  }
  const s = summary(mine);
  const min = v.minGames;
  const rate = (use: Use) => (use.heroic.uses.length ? use.heroic.uses.filter(([, , team]) => team > 0).length / use.heroic.uses.length : null);
  const byGame = new Map(mine.map((u) => [u.row, u]));
  const bar = (title: string, key: (r: Row) => string | null, note = '') =>
    bars(title, group(v.rows, key).sort((a, b) => a.key.localeCompare(b.key)), min, undefined, note);
  const teamShare = (r: Row, side: number) => {
    const uses = (r.game.heroics ?? []).filter((h) => h.team === side).flatMap((h) => h.uses);
    return uses.length ? uses.filter(([, , team]) => team > 0).length / uses.length : null;
  };
  const minutes = Array.from({ length: 16 }, (_, i) => i + 10);
  const timing = (won: boolean) => {
    const list = mine.filter((u) => u.row.me.won === won);
    return minutes.map((m) => {
      const played = list.filter((u) => u.row.game.duration >= (m + 1) * 60);
      return played.length >= min ? mean(played.map((u) => u.heroic.uses.filter(([t]) => t >= m * 60 && t < (m + 1) * 60).length)) : null;
    });
  };
  const record = summary(mine).best;
  const recordUse = mine.find((u) => u.heroic.uses.some(([, own]) => own === record));

  return [
    tiles([
      ['Your heroic uses', number(mine.reduce((t, u) => t + u.heroic.uses.length, 0))],
      ['Uses per game', number(s.perGame)],
      ['Followed by a kill', percent(s.anyKill)],
      ['Kills with a hand in, per use', number(s.ownKills)],
      ['Most from one use', recordUse ? `${record} (${recordUse.heroic.hero})` : '-'],
      ['Games with your heroic identified', `${mine.length.toLocaleString()} of ${v.rows.length.toLocaleString()}`],
    ]),
    card('How sure is this?', true,
      'Inferred: which button is each heroic is worked out by comparing games, and uses are key presses, so a cancelled or failed cast counts. A kill “follows” a use when an enemy dies within 10 seconds. That is timing, not proof the heroic did it, and heroics are mostly pressed in fights where kills happen anyway. Presses within 20 seconds count once. Passive heroics, and some heroes, cannot be identified and are left out.'),
    bar('Your heroic uses that were followed by a kill (inferred)', (r) => {
      const use = byGame.get(r);
      const share = use ? rate(use) : null;
      return share === null ? null : share < 0.25 ? '1. under 25%' : share < 0.5 ? '2. 25-50%' : share < 0.75 ? '3. 50-75%' : '4. 75% or more';
    }, 'Winning teams get more kills, so expect this to track results.'),
    bar('Team whose heroics were followed by kills more often (inferred)', (r) => {
      const ours = teamShare(r, r.me.team);
      const theirs = teamShare(r, 1 - r.me.team);
      return ours === null || theirs === null || ours === theirs ? null : ours > theirs ? 'your team' : 'enemy team';
    }),
    lines('Your heroic uses in each minute (inferred)', minutes.map((m) => `${m + 1}m`), [
      { name: 'games you won', values: timing(true) },
      { name: 'games you lost', values: timing(false) },
    ], (n) => n.toFixed(2)),
    heroTable('Your heroics (inferred)', mine, min),
    heroTable('Teammates’ heroics (inferred)', allies, min),
    heroTable('Enemy heroics (inferred)', enemies, min),
  ];
}
