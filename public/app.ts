import { DIMENSIONS, filterRows, firstToLevel, group, levelLead, toRow, winRate } from './stats.ts';
import type { Bucket, Dimension, Filters, Row } from './stats.ts';
import type { MyGame } from './types.ts';

const filters: Filters = {};
let rows: Row[] = [];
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
  const list = el('div', 'scroll');
  for (const b of buckets.slice(0, 200)) {
    const bar = el('div', `bar${b.games < minGames ? ' weak' : ''}${dimension ? ' click' : ''}`);
    const track = el('div', 'track');
    const fill = el('i');
    fill.style.width = percent(winRate(b));
    fill.style.background = winRate(b) >= 0.5 ? '#3fb67b' : '#e0605a';
    track.append(fill);
    const label = el('span', '', b.key);
    label.title = b.key;
    bar.append(label, track, el('span', '', percent(winRate(b))), el('span', 'muted', String(b.games)));
    if (dimension) bar.onclick = () => { filters[dimension] = b.key; render(); };
    list.append(bar);
  }
  if (!buckets.length) list.append(el('div', 'muted', 'Not enough games'));
  card.append(list);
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
  ];
  $('tiles').replaceChildren(...values.map(([name, value]) => {
    const card = el('div', 'card');
    card.append(el('div', 'muted', name), el('div', 'big', value));
    return card;
  }));
}

function controls() {
  const select = (label: string, options: [string, string][], value: string, change: (v: string) => void) => {
    const node = document.createElement('select');
    node.title = label;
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
    panel('By month', inOrder(group(shown, (r) => new Date(r.game.date).toISOString().slice(0, 7)))),
  ];
  if (filters.hero) {
    panels.unshift(panel(`Talents on ${filters.hero}`, inOrder(group(shown, (r) =>
      r.me.talents.map((t, i) => `${i + 1}. ${t.replace(filters.hero!.replace(/\W/g, ''), '')}`)))));
  }
  $('panels').replaceChildren(...panels);
}

const response = await fetch('/api/games');
rows = (await response.json() as MyGame[]).map(toRow);
if (rows.length) render();
else $('panels').textContent = 'No games yet. Run the parser first.';
