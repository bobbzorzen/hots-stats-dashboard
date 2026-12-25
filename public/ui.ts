// Small DOM building blocks. Names come from other people, so text is only set as text.
import { winRate, type Bucket } from './stats.ts';
import type { MapImage } from './types.ts';

export const percent = (n: number) => `${Math.round(n * 100)}%`;
export const number = (n: number) => (Math.abs(n) < 100 ? (+n.toFixed(1)).toString() : Math.round(n).toLocaleString());
export const clock = (second: number) => `${Math.floor(second / 60)}:${String(Math.floor(second % 60)).padStart(2, '0')}`;

export function el(tag: string, className = '', text = ''): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function card(title: string, wide = false, note = ''): HTMLElement {
  const node = el('div', wide ? 'card wide' : 'card');
  node.append(el('h2', '', title));
  if (note) node.append(el('p', 'note muted', note));
  return node;
}

export function tiles(values: [string, string][]): HTMLElement {
  const grid = el('div', 'tiles wide');
  for (const [name, value] of values) {
    const tile = el('div', 'card tile');
    tile.append(el('div', 'muted', name), el('div', 'big', value));
    grid.append(tile);
  }
  return grid;
}

// Win rate per bucket, as bars growing from the 50% line.
export function bars(title: string, buckets: Bucket[], minGames: number, pick?: (key: string) => void, note = ''): HTMLElement {
  const node = card(title, false, note);
  const head = el('div', 'bar head');
  const scale = el('span', 'scale');
  scale.append(el('span', '', '30%'), el('span', '', '50%'), el('span', '', '70%'));
  head.append(el('span'), scale, el('span', '', 'Win'), el('span', '', 'Games'));
  const list = el('div', 'scroll');
  for (const b of buckets.slice(0, 200)) {
    const bar = el('div', `bar${b.games < minGames ? ' weak' : ''}${pick ? ' click' : ''}`);
    const track = el('div', 'track');
    const fill = el('i', winRate(b) >= 0.5 ? 'up' : 'down');
    // A full bar is 20 points from 50%, because most win rates sit close to it.
    fill.style.width = `${Math.min(1, Math.abs(winRate(b) - 0.5) / 0.2) * 50}%`;
    track.append(fill);
    const label = el('span', '', b.key);
    label.title = b.key;
    bar.append(label, track, el('span', '', percent(winRate(b))), el('span', 'muted', String(b.games)));
    if (pick) bar.onclick = () => pick(b.key);
    list.append(bar);
  }
  if (!buckets.length) list.append(el('div', 'muted', 'Not enough games'));
  node.append(head, list);
  return node;
}

export function table(title: string, headings: string[], lines: string[][], note = ''): HTMLElement {
  const node = card(title, true, note);
  const grid = document.createElement('table');
  const head = grid.createTHead().insertRow();
  headings.forEach((text, column) => {
    const th = el('th', '', text);
    // Click a heading to sort by that column.
    th.onclick = () => {
      const body = grid.tBodies[0];
      const value = (row: HTMLTableRowElement) => row.cells[column].textContent!.replace(/[\s,%+]/g, '');
      const direction = th.dataset.order === 'down' ? 1 : -1;
      th.dataset.order = direction === 1 ? 'up' : 'down';
      body.append(...[...body.rows].sort((a, b) => direction * value(a).localeCompare(value(b), undefined, { numeric: true })));
    };
    head.append(th);
  });
  const body = grid.createTBody();
  for (const line of lines) {
    const row = body.insertRow();
    for (const text of line) row.append(el('td', '', text));
  }
  const scroll = el('div', 'scroll');
  scroll.append(grid);
  node.append(scroll);
  return node;
}

export interface Series { name: string; values: (number | null)[] }

const COLOURS = ['#3987e5', '#e66767', '#199e70', '#c98500'];

function svg(tag: string, attributes: Record<string, string | number>, text = ''): SVGElement {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  node.textContent = text;
  return node;
}

export function lines(title: string, labels: string[], series: Series[], format: (n: number) => string, note = ''): HTMLElement {
  const node = card(title, false, note);
  const known = series.flatMap((s) => s.values).filter((v) => v !== null);
  if (!known.length) {
    node.append(el('div', 'muted', 'Not enough games'));
    return node;
  }
  const legend = el('div', 'legend');
  series.forEach((s, i) => {
    const item = el('span', '', s.name);
    item.style.setProperty('--key', COLOURS[i]);
    legend.append(item);
  });
  const [width, height, left, bottom] = [560, 240, 48, 22];
  const low = Math.min(...known);
  const high = Math.max(...known, low + 1e-9);
  const x = (i: number) => left + (i * (width - left - 12)) / Math.max(1, labels.length - 1);
  const y = (v: number) => 10 + (1 - (v - low) / (high - low)) * (height - bottom - 20);
  const chart = svg('svg', { viewBox: `0 0 ${width} ${height}`, class: 'chart' });
  for (let step = 0; step <= 4; step++) {
    const value = low + ((high - low) * step) / 4;
    chart.append(svg('line', { x1: left, x2: width - 12, y1: y(value), y2: y(value), class: 'grid' }));
    chart.append(svg('text', { x: left - 6, y: y(value) + 4, 'text-anchor': 'end' }, format(value)));
  }
  const every = Math.ceil(labels.length / 10);
  labels.forEach((label, i) => {
    if (i % every === 0) chart.append(svg('text', { x: x(i), y: height - 4, 'text-anchor': i === labels.length - 1 ? 'end' : 'middle' }, label));
  });
  series.forEach((s, i) => {
    let path = '';
    s.values.forEach((v, j) => {
      if (v !== null) path += `${path && s.values[j - 1] !== null ? 'L' : 'M'}${x(j)} ${y(v)}`;
    });
    chart.append(svg('path', { d: path, fill: 'none', stroke: COLOURS[i], 'stroke-width': 2 }));
    s.values.forEach((v, j) => {
      if (v === null) return;
      const dot = svg('circle', { cx: x(j), cy: y(v), r: 4, fill: COLOURS[i] });
      dot.append(svg('title', {}, `${s.name}, ${labels[j]}: ${format(v)}`));
      chart.append(dot);
    });
  });
  node.append(legend, chart);
  return node;
}

// A death-density picture of one map. Positions are drawn north-up.
export function heatmap(title: string, points: { x: number; y: number }[], size: [number, number], note: string, image?: MapImage): HTMLElement {
  const node = card(title, false, note);
  node.classList.add('mapcard');
  node.title = 'Click to enlarge';
  node.onclick = () => {
    node.classList.toggle('wide');
    node.scrollIntoView({ block: 'nearest' });
  };
  const cell = 1.5;
  // Show what the minimap shows. Without one, crop to where deaths happened.
  const bound = (values: number[], pick: (...n: number[]) => number) => values.reduce((a, b) => pick(a, b), values[0] ?? 0);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [left, low, right, high] = image?.bounds ?? [
    Math.max(0, bound(xs, Math.min) - 8), Math.max(0, bound(ys, Math.min) - 8),
    Math.min(size[0], bound(xs, Math.max) + 8), Math.min(size[1], bound(ys, Math.max) + 8),
  ];
  const columns = Math.ceil((right - left) / cell) || 1;
  const rows = Math.ceil((high - low) / cell) || 1;
  const counts = new Float64Array(columns * rows);
  for (const p of points) {
    // Spread each death a little over its neighbours so the picture reads as density.
    for (let dx = -2; dx <= 2; dx++) {
      for (let dy = -2; dy <= 2; dy++) {
        const cx = Math.floor((p.x - left) / cell) + dx;
        const cy = Math.floor((p.y - low) / cell) + dy;
        if (cx >= 0 && cy >= 0 && cx < columns && cy < rows) counts[cy * columns + cx] += Math.exp(-(dx * dx + dy * dy) / 1.5);
      }
    }
  }
  // Scale to the 98th percentile, so one very busy spot does not dim everything else.
  const busy = [...counts].filter((n) => n > 0.2).sort((a, b) => a - b);
  const top = busy[Math.floor(busy.length * 0.98)] || 1;
  const canvas = document.createElement('canvas');
  canvas.width = columns;
  canvas.height = rows;
  canvas.className = 'heat';
  const draw = canvas.getContext('2d')!;
  for (let i = 0; i < counts.length; i++) {
    const strength = Math.min(1, counts[i] / top);
    // Quiet ground stays clear, so the map shows through.
    if (strength < 0.08) continue;
    // Red where there are some deaths, through orange to pale yellow where there are most.
    draw.fillStyle = `hsl(${strength * 58} 100% ${48 + strength * strength * 32}% / ${Math.min(0.95, 0.15 + strength)})`;
    draw.fillRect(i % columns, rows - 1 - Math.floor(i / columns), 1, 1);
  }
  if (!image) {
    node.append(canvas);
    return node;
  }
  const frame = el('div', 'map');
  frame.style.aspectRatio = `${right - left} / ${high - low}`;
  const picture = document.createElement('img');
  picture.src = `/maps/${image.file}`;
  picture.alt = `${title} minimap`;
  frame.append(picture, canvas);
  node.append(frame);
  return node;
}

// "AnaBioticGrenadeAntiHealer" -> "Biotic Grenade Anti Healer"
export function talentName(hero: string, id: string): string {
  const prefix = hero.replace(/[^A-Za-z]/g, '');
  const rest = id.startsWith(prefix) && id.length > prefix.length ? id.slice(prefix.length) : id;
  return rest.replace(/^.*HeroicAbility/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2');
}
