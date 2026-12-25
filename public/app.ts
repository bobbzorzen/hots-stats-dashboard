import { DIMENSIONS, filterRows, firstToLevel, group, levelLead, toRow, winRate } from './stats.ts';
import type { Bucket, Dimension, Filters, Row } from './stats.ts';
import { biggestLead, contexts, countRole, deathBucket, sessionBucket, timeOfDay, weekday } from './extras.ts';
import type { Context } from './extras.ts';
import type { MyGame } from './types.ts';

const filters: Filters = {};
let rows: Row[] = [];
let context = new Map<Row, Context>();
let minGames = 10;
let sortBy: 'games' | 'best' | 'worst' = 'games';

const $ = (id: string) => document.getElementById(id)!;
const percent = (n: number) => `${Math.round(n * 100)}%`;

// Player names come from other people, so only ever set them as text.
function el(tag: string, className = '', text = ''): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function sorted(buckets: Bucket[]): Bucket[] {
  if (sortBy === 'games') return buckets.sort((a, b) => b.games - a.games);
  const direction = sortBy === 'best' ? -1 : 1;
  return buckets
    .filter((b) => b.games >= minGames)
    .sort((a, b) => direction * (winRate(a) - winRate(b)));
}

function panel(title: string, buckets: Bucket[], dimension?: Dimension): HTMLElement {
  const card = el('div', 'card');
  card.append(el('h2', '', title));
  const head = el('div', 'bar head');
  const scale = el('span', 'scale');
  scale.append(el('span', '', '30%'), el('span', '', '50%'), el('span', '', '70%'));
  head.append(el('span'), scale, el('span', '', 'Win'), el('span', '', 'Games'));
  const list = el('div', 'scroll');
  for (const b of buckets.slice(0, 200)) {
    const bar = el('div', `bar${b.games < minGames ? ' weak' : ''}${dimension ? ' click' : ''}`);
    const track = el('div', 'track');
    // The bar grows from the 50% line: right for winning, left for losing.
    const fill = el('i', winRate(b) >= 0.5 ? 'up' : 'down');
    // A full bar is 20 points from 50%, because most win rates sit close to it.
    fill.style.width = `${Math.min(1, Math.abs(winRate(b) - 0.5) / 0.2) * 50}%`;
    track.append(fill);
    const label = el('span', '', b.key);
    label.title = b.key;
    bar.append(label, track, el('span', '', percent(winRate(b))), el('span', 'muted', String(b.games)));
    if (dimension) bar.onclick = () => { filters[dimension] = b.key; render(); };
    list.append(bar);
  }
  if (!buckets.length) list.append(el('div', 'muted', 'Not enough games'));
  card.append(head, list);
  return card;
}

// Monthly win rate as columns above or below 50%.
function trend(months: Bucket[]): HTMLElement {
  const card = el('div', 'card wide');
  card.append(el('h2', '', 'Win rate by month (above or below 50%)'));
  const chart = el('div', 'trend');
  const scale = Math.max(0.1, ...months.filter((b) => b.games >= minGames).map((b) => Math.abs(winRate(b) - 0.5)));
  for (const b of months) {
    const column = el('div', `month${b.games < minGames ? ' weak' : ''}`);
    column.title = `${b.key}: ${percent(winRate(b))} of ${b.games} games`;
    const fill = el('i', winRate(b) >= 0.5 ? 'up' : 'down');
    fill.style.height = `${Math.min(1, Math.abs(winRate(b) - 0.5) / scale) * 50}%`;
    column.append(fill);
    chart.append(column);
  }
  const box = el('div', 'trend-box');
  box.append(chart);
  const axis = el('div', 'axis muted');
  axis.append(el('span', '', months[0]?.key), el('span', '', `scale: 50% ± ${percent(scale)}`), el('span', '', months.at(-1)?.key));
  card.append(box, axis);
  return card;
}

function tiles(shown: Row[]) {
  const sum = (stat: string) => shown.reduce((total, r) => total + (r.me.stats[stat] ?? 0), 0);
  const average = (total: number) => (shown.length ? total / shown.length : 0);
  const wins = shown.filter((r) => r.me.won).length;
  const takedowns = sum('Takedowns');
  const deaths = sum('Deaths');
  let streak = 0;
  let best = 0;
  for (const r of shown) {
    streak = r.me.won ? streak + 1 : 0;
    best = Math.max(best, streak);
  }
  const values: [string, string][] = [
    ['Games', String(shown.length)],
    ['Win rate', percent(shown.length ? wins / shown.length : 0)],
    ['Takedowns per death', (takedowns / Math.max(1, deaths)).toFixed(1)],
    ['Avg deaths', average(deaths).toFixed(1)],
    ['Avg game length', `${Math.round(average(shown.reduce((t, r) => t + r.game.duration, 0)) / 60)} min`],
    ['Avg hero damage', Math.round(average(sum('HeroDamage'))).toLocaleString()],
    ['MVP', percent(average(sum('EndOfMatchAwardMVPBoolean')))],
    ['Longest win streak', String(best)],
    ['Longest losing streak', String(shown.reduce((s, r) => {
      const now = r.me.won ? 0 : s.now + 1;
      return { now, max: Math.max(s.max, now) };
    }, { now: 0, max: 0 }).max)],
    ['Deathless games', percent(average(shown.filter((r) => r.me.stats.Deaths === 0).length))],
    ['Comeback wins (3+ levels down)', String(shown.filter((r) => r.me.won && biggestLead(r, 1 - r.me.team) >= 3).length)],
    ['Thrown leads (3+ levels up)', String(shown.filter((r) => !r.me.won && biggestLead(r, r.me.team) >= 3).length)],
    ['Hours played', Math.round(shown.reduce((t, r) => t + r.game.duration, 0) / 3600).toLocaleString()],
  ];
  $('tiles').replaceChildren(...values.map(([name, value]) => {
    const card = el('div', 'card');
    card.append(el('div', 'muted', name), el('div', 'big', value));
    return card;
  }));
}

function table(title: string, headings: string[], lines: string[][]): HTMLElement {
  const card = el('div', 'card wide');
  card.append(el('h2', '', title));
  const node = document.createElement('table');
  const head = node.createTHead().insertRow();
  for (const text of headings) head.append(el('th', '', text));
  const body = node.createTBody();
  for (const line of lines) {
    const row = body.insertRow();
    for (const text of line) row.append(el('td', '', text));
  }
  const scroll = el('div', 'scroll');
  scroll.append(node);
  card.append(scroll);
  return card;
}

function heroAverages(shown: Row[]): HTMLElement {
  const heroes = sorted(group(shown, DIMENSIONS.hero));
  const stats = ['SoloKill', 'Assists', 'Deaths', 'HeroDamage', 'SiegeDamage', 'Healing', 'DamageTaken', 'ExperienceContribution'];
  return table('Your averages per hero', ['Hero', 'Games', 'Win', 'Kills', 'Assists', 'Deaths', 'Hero dmg', 'Siege dmg', 'Healing', 'Dmg taken', 'XP'],
    heroes.map((b) => {
      const games = shown.filter((r) => r.me.hero === b.key);
      return [b.key, String(b.games), percent(winRate(b)), ...stats.map((stat) => {
        const average = games.reduce((t, r) => t + (r.me.stats[stat] ?? 0), 0) / games.length;
        return average < 100 ? average.toFixed(1) : Math.round(average).toLocaleString();
      })];
    }));
}

function records(shown: Row[]): HTMLElement {
  const describe = (r: Row) => [r.me.hero, r.game.map, new Date(r.game.date).toLocaleDateString()];
  const best = (name: string, value: (r: Row) => number | null, format = (n: number) => n.toLocaleString()) => {
    let top: Row | undefined;
    for (const r of shown) {
      const v = value(r);
      if (v !== null && (!top || v > value(top)!)) top = r;
    }
    return top ? [name, format(value(top)!), ...describe(top)] : null;
  };
  const stat = (key: string) => (r: Row) => r.me.stats[key] ?? null;
  const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const lines = [
    best('Most takedowns', stat('Takedowns')),
    best('Most solo kills', stat('SoloKill')),
    best('Most deaths', stat('Deaths')),
    best('Most hero damage', stat('HeroDamage')),
    best('Most siege damage', stat('SiegeDamage')),
    best('Most healing', stat('Healing')),
    best('Most damage taken', stat('DamageTaken')),
    best('Longest game', (r) => r.game.duration, clock),
    best('Fastest win', (r) => (r.me.won ? -r.game.duration : null), (n) => clock(-n)),
    best('Biggest comeback', (r) => (r.me.won ? biggestLead(r, 1 - r.me.team) : null), (n) => `${n} levels behind`),
  ].filter((line) => line !== null);
  return table('Personal records', ['Record', 'Value', 'Hero', 'Map', 'Date'], lines);
}

function controls() {
  const select = (label: string, options: [string, string][], value: string, change: (v: string) => void) => {
    const node = document.createElement('select');
    node.title = label;
    node.className = value && label !== 'sort' ? 'active' : '';
    for (const [v, text] of options) node.add(new Option(text, v));
    node.value = value;
    node.onchange = () => { change(node.value); render(); };
    return node;
  };
  const dimensions: Dimension[] = ['account', 'mode', 'year', 'map', 'role', 'hero', 'teammate', 'enemy', 'ally', 'length'];
  const nodes: HTMLElement[] = dimensions.map((dim) => {
    const keys = group(rows, DIMENSIONS[dim])
      .filter((b) => dim !== 'teammate' || b.games >= 5 || b.key === filters.teammate)
      .map((b) => b.key)
      .sort();
    return select(dim, [['', `All: ${dim}`], ...keys.map((k): [string, string] => [k, `${dim}: ${k}`])],
      filters[dim] ?? '', (v) => { if (v) filters[dim] = v; else delete filters[dim]; });
  });
  nodes.push(select('sort', [['games', 'Sort: most played'], ['best', 'Sort: best win rate'], ['worst', 'Sort: worst win rate']],
    sortBy, (v) => { sortBy = v as typeof sortBy; }));
  const min = document.createElement('input');
  min.type = 'number';
  min.value = String(minGames);
  min.onchange = () => { minGames = Number(min.value) || 1; render(); };
  const label = el('label', 'muted', 'Min games ');
  label.append(min);
  const clear = el('button', '', 'Clear filters');
  clear.onclick = () => { for (const key of Object.keys(filters)) delete filters[key as Dimension]; render(); };
  $('controls').replaceChildren(...nodes, label, clear);
}

function render() {
  const shown = filterRows(rows, filters);
  controls();
  tiles(shown);
  const by = (dim: Dimension) => sorted(group(shown, DIMENSIONS[dim]));
  const inOrder = (b: Bucket[]) => b.sort((a, c) => a.key.localeCompare(c.key));
  const panels = [
    panel('Your heroes', by('hero'), 'hero'),
    panel('Matchups: win rate against', by('enemy'), 'enemy'),
    panel('Win rate playing with', by('ally'), 'ally'),
    panel('Maps', by('map'), 'map'),
    panel('Roles', by('role'), 'role'),
    panel('Teammates', sorted(group(shown, DIMENSIONS.teammate).filter((b) => b.games >= 5)), 'teammate'),
    panel('Game length', inOrder(group(shown, DIMENSIONS.length)), 'length'),
    panel('Level lead during the game', inOrder(group(shown, (r) =>
      [5, 10, 15, 20].flatMap((m) => {
        const lead = levelLead(r, m);
        return lead ? [`${String(m).padStart(2, '0')} min: ${lead}`] : [];
      })))),
    panel('First team to a talent tier', inOrder(group(shown, (r) =>
      [10, 16, 20].flatMap((level) => {
        const first = firstToLevel(r, level);
        return first ? [`Lvl ${level}: ${first}`] : [];
      })))),
    panel('First blood', group(shown, (r) =>
      r.game.firstBlood === null ? null : r.game.firstBlood === r.me.team ? 'My team' : 'Enemy team')),
    panel('Game modes', by('mode'), 'mode'),
  ];
  const of = (r: Row) => context.get(r)!;
  const ordered = (title: string, key: (r: Row) => string | null) => panel(title, inOrder(group(shown, key)));
  panels.push(
    ordered('Time of day', (r) => timeOfDay(r.game.date)),
    ordered('Day of the week', (r) => weekday(r.game.date)),
    ordered('How far into a session', (r) => sessionBucket(of(r).session)),
    ordered('After a win or a loss (same session)', (r) => of(r).previous && `after a ${of(r).previous}`),
    ordered('Regular teammates with you (20+ games together)', (r) => `${of(r).regulars} regulars`),
    ordered('Your deaths in the game', (r) => (r.me.stats.Deaths === undefined ? null : deathBucket(r.me.stats.Deaths))),
    ordered('Healers on your team', (r) => countRole([r.me, ...r.allies], 'Healer')),
    ordered('Tanks on your team', (r) => countRole([r.me, ...r.allies], 'Tank')),
    ordered('Tanks on the enemy team', (r) => countRole(r.enemies, 'Tank')),
    heroAverages(shown),
    records(shown),
  );
  if (filters.hero) {
    panels.unshift(panel(`Talents on ${filters.hero}`, inOrder(group(shown, (r) =>
      r.me.talents.map((t, i) => `${i + 1}. ${t.replace(filters.hero!.replace(/\W/g, ''), '')}`)))));
  }
  const months = inOrder(group(shown, (r) => new Date(r.game.date).toISOString().slice(0, 7)));
  $('panels').replaceChildren(trend(months), ...panels);
}

const response = await fetch('/api/games');
rows = (await response.json() as MyGame[]).map(toRow);
context = contexts(rows);
if (rows.length) render();
else $('panels').textContent = 'No games yet. Run the parser first.';
