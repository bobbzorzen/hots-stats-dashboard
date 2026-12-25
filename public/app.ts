import { contexts, type Context } from './extras.ts';
import { TABS, type View } from './tabs.ts';
import { DIMENSIONS, filterRows, group, toRow, type Dimension, type Filters, type Row } from './stats.ts';
import type { MyGame } from './types.ts';
import { el } from './ui.ts';

const filters: Filters = {};
let rows: Row[] = [];
let context = new Map<Row, Context>();
let minGames = 10;
let sortBy: View['sortBy'] = 'games';
let side: View['side'] = 'all';
// The date range, as yyyy-mm-dd. Empty means no limit.
let from = '';
let to = '';
let tab = decodeURIComponent(location.hash.slice(1)) as keyof typeof TABS;
if (!(tab in TABS)) tab = 'Overview';

const $ = (id: string) => document.getElementById(id)!;

const day = (ms: number) => new Date(ms).toLocaleDateString('sv-SE'); // yyyy-mm-dd, local time
const start = () => (from ? new Date(`${from}T00:00:00`).getTime() : null);
const end = () => (to ? new Date(`${to}T23:59:59.999`).getTime() : Infinity);

function dates() {
  const input = (value: string, title: string, change: (v: string) => void) => {
    const node = document.createElement('input');
    node.type = 'date';
    node.title = title;
    node.value = value;
    node.className = value ? 'date active' : 'date';
    node.onchange = () => { change(node.value); render(); };
    return node;
  };
  const presets = ([['All time', 0], ['30 days', 30], ['90 days', 90], ['12 months', 365], ['2 years', 730]] as const).map(([name, days]) => {
    const wanted = days ? day(Date.now() - days * 86_400_000) : '';
    const button = el('button', from === wanted && !to ? 'active' : '', name);
    button.onclick = () => { from = wanted; to = ''; render(); };
    return button;
  });
  $('dates').replaceChildren(el('span', 'muted', 'Period'), ...presets,
    el('span', 'muted', 'from'), input(from, 'From date', (v) => { from = v; }),
    el('span', 'muted', 'to'), input(to, 'To date', (v) => { to = v; }));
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
    sortBy, (v) => { sortBy = v as View['sortBy']; }));
  const min = document.createElement('input');
  min.type = 'number';
  min.value = String(minGames);
  min.onchange = () => { minGames = Number(min.value) || 1; render(); };
  const label = el('label', 'muted', 'Min games ');
  label.append(min);
  const clear = el('button', '', 'Clear filters');
  clear.onclick = () => {
    for (const key of Object.keys(filters)) delete filters[key as Dimension];
    from = to = '';
    render();
  };
  $('controls').replaceChildren(...nodes, label, clear);
}

function render() {
  controls();
  dates();
  $('tabs').replaceChildren(...Object.keys(TABS).map((name) => {
    const button = el('button', name === tab ? 'active' : '', name);
    button.onclick = () => { tab = name as keyof typeof TABS; location.hash = name; render(); };
    return button;
  }));
  const matching = filterRows(rows, filters);
  const first = start();
  const shown = matching.filter((r) => r.game.date >= (first ?? 0) && r.game.date <= end());
  const earlier = first === null ? [] : matching.filter((r) => r.game.date < first);
  if (!shown.length) return $('panels').replaceChildren(el('div', 'muted', 'No games match these filters.'));
  // Only the open tab is calculated.
  $('panels').replaceChildren(...TABS[tab]({
    rows: shown, earlier, from: first, maps, filters, context, minGames, sortBy, side,
    pick: (dimension, value) => { filters[dimension] = value; render(); },
    setSide: (value) => { side = value; render(); },
  }));
}

const maps = await (await fetch('/api/maps')).json() as View['maps'];
const response = await fetch('/api/games');
rows = (await response.json() as MyGame[]).map(toRow);
context = contexts(rows);
if (rows.length) render();
else $('panels').textContent = 'No games yet. Run the parser first.';
