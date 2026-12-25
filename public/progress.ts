// How your play has changed over time.
import { winRate, group, type Row } from './stats.ts';
import { card, el, lines, number, percent, table } from './ui.ts';

interface Measure {
  name: string;
  value: (rows: Row[]) => number;
  format: (n: number) => string;
  better: 'higher' | 'lower';
}

const sum = (rows: Row[], value: (r: Row) => number) => rows.reduce((t, r) => t + value(r), 0);
const stat = (rows: Row[], name: string) => sum(rows, (r) => r.me.stats[name] ?? 0);
const perMinute = (rows: Row[], name: string) => stat(rows, name) / Math.max(1, sum(rows, (r) => r.game.duration) / 60);
const share = (rows: Row[], test: (r: Row) => boolean) => sum(rows, (r) => (test(r) ? 1 : 0)) / Math.max(1, rows.length);

export const MEASURES: Measure[] = [
  { name: 'Win rate', value: (r) => share(r, (x) => x.me.won), format: percent, better: 'higher' },
  { name: 'Takedowns per death', value: (r) => stat(r, 'Takedowns') / Math.max(1, stat(r, 'Deaths')), format: number, better: 'higher' },
  { name: 'Deaths per 10 minutes', value: (r) => perMinute(r, 'Deaths') * 10, format: (n) => n.toFixed(2), better: 'lower' },
  { name: 'Hero damage per minute', value: (r) => perMinute(r, 'HeroDamage'), format: number, better: 'higher' },
  { name: 'Siege damage per minute', value: (r) => perMinute(r, 'SiegeDamage'), format: number, better: 'higher' },
  { name: 'XP contribution per minute', value: (r) => perMinute(r, 'ExperienceContribution'), format: number, better: 'higher' },
  { name: 'MVP', value: (r) => share(r, (x) => x.me.stats.EndOfMatchAwardMVPBoolean === 1), format: percent, better: 'higher' },
  { name: 'Games without dying', value: (r) => share(r, (x) => x.me.stats.Deaths === 0), format: percent, better: 'higher' },
];

export type Step = 'month' | 'quarter' | 'year';

export function period(ms: number, step: Step): string {
  const date = new Date(ms);
  const year = date.getFullYear();
  if (step === 'year') return String(year);
  if (step === 'quarter') return `${year} Q${Math.floor(date.getMonth() / 3) + 1}`;
  return `${year}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function periods(rows: Row[], step: Step): [string, Row[]][] {
  const found = new Map<string, Row[]>();
  for (const r of rows) {
    const key = period(r.game.date, step);
    found.set(key, [...(found.get(key) ?? []), r]);
  }
  return [...found].sort(([a], [b]) => a.localeCompare(b));
}

function comparison(now: Row[], before: Row[], title: string, minGames: number): HTMLElement {
  if (now.length < minGames || before.length < minGames) {
    const node = card(title, true);
    node.append(el('div', 'muted', 'Not enough games on one side to compare.'));
    return node;
  }
  const body = MEASURES.map((m) => {
    const a = m.value(now);
    const b = m.value(before);
    const change = b ? (a - b) / b : 0;
    const verdict = Math.abs(change) < 0.02 ? 'about the same' : (change > 0) === (m.better === 'higher') ? 'better' : 'worse';
    return [m.name, m.format(a), m.format(b), `${change > 0 ? '+' : ''}${Math.round(change * 100)}%`, verdict];
  });
  return table(title, ['Measure', `This period (${now.length})`, `Before (${before.length})`, 'Change', ''], body,
    'Your mix of heroes and game modes can move these too, so filter to one to compare like with like.');
}

export function progress(rows: Row[], earlier: Row[], from: number | null, minGames: number): HTMLElement[] {
  // Without a chosen start date, compare the last 12 months with what came before them.
  const newest = rows.reduce((t, r) => Math.max(t, r.game.date), 0);
  const cut = from ?? newest - 365 * 86_400_000;
  const now = from === null ? rows.filter((r) => r.game.date >= cut) : rows;
  const before = from === null ? rows.filter((r) => r.game.date < cut) : earlier;

  const span = (newest - rows.reduce((t, r) => Math.min(t, r.game.date), newest)) / 86_400_000;
  const step: Step = span > 900 ? 'quarter' : 'month';
  const slots = periods(rows, step);
  const charts = MEASURES.map((m) => lines(`${m.name} by ${step}`, slots.map(([key]) => key), [{
    name: m.name,
    values: slots.map(([, games]) => (games.length >= minGames ? m.value(games) : null)),
  }], m.format));

  const years = periods(rows, 'year').map(([year, games]) => [
    year, String(games.length), ...MEASURES.map((m) => m.format(m.value(games))),
    group(games, (r) => r.me.hero).sort((a, b) => b.games - a.games)[0].key,
    group(games, (r) => r.me.hero).filter((b) => b.games >= minGames).sort((a, b) => winRate(b) - winRate(a))[0]?.key ?? '-',
  ]);

  return [
    comparison(now, before, from === null ? 'Last 12 months against everything before' : 'Selected period against everything before', minGames),
    table('Year by year', ['Year', 'Games', ...MEASURES.map((m) => m.name), 'Most played', 'Best hero'], years),
    ...charts,
  ];
}
