// Copies minimaps out of the game's own file cache, for the heatmaps.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { crc32, deflateSync } from 'node:zlib';
import { decoder, type Value } from './decode.ts';
import { DATA } from './db.ts';
import { openArchive } from './mpq.ts';
import type { Game, MapImage } from '../public/types.ts';

export const MAPS = join(DATA, 'maps');
const INDEX = join(MAPS, 'index.json');
const CACHE = join(process.env.ProgramData ?? 'C:\\ProgramData', 'Blizzard Entertainment', 'Battle.net', 'Cache');

export function mapIndex(): Record<string, MapImage> {
  return existsSync(INDEX) ? JSON.parse(readFileSync(INDEX, 'utf8')) : {};
}

function png(width: number, height: number, rgb: Buffer): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length);
    out.write(type, 4, 'latin1');
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, data.length + 8)), data.length + 8);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2], 8); // 8 bits per channel, RGB
  const lines = Buffer.alloc((width * 3 + 1) * height); // each line starts with filter type 0
  for (let y = 0; y < height; y++) rgb.copy(lines, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(lines)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Neutral slate, so that the heat colours stand out on every map.
const OUTSIDE = [11, 14, 24];
const GROUND = [52, 64, 92];
const WALLS = [132, 148, 190];

function slate(tone: number, solid: number): number[] {
  return OUTSIDE.map((c, n) => Math.round(c + (GROUND[n] + (WALLS[n] - GROUND[n]) * tone - c) * solid));
}

// Turns Minimap.tga, a rendering of the playable area, into a PNG of just that area.
export function minimap(tga: Buffer): Buffer {
  const [type, width, height, bits, flags] = [tga[2], tga.readUInt16LE(12), tga.readUInt16LE(14), tga[16], tga[17]];
  if (type !== 2 || (bits !== 24 && bits !== 32)) throw new Error('Unsupported minimap format');
  const size = bits / 8;
  const pixel = (x: number, y: number) => {
    const row = flags & 0x20 ? y : height - 1 - y; // some files are stored bottom-up
    return 18 + tga[0] + (row * width + x) * size;
  };
  const light = (x: number, y: number) => {
    const at = pixel(x, y);
    return (tga[at] + tga[at + 1] + tga[at + 2]) / 3;
  };
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (light(x, y) > 8) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    }
  }
  if (x1 < 0) throw new Error('Minimap is empty');
  const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
  // These renderings are dark, so stretch their brightness over the whole range.
  const levels = new Array<number>(256).fill(0);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) levels[Math.round(light(x, y))]++;
  const percentile = (share: number) => {
    let seen = 0;
    return levels.findIndex((n) => (seen += n) >= share * w * h);
  };
  const [low, high] = [percentile(0.02), percentile(0.98)];
  const rgb = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tone = Math.min(1, Math.max(0, (light(x0 + x, y0 + y) - low) / Math.max(1, high - low)));
      rgb.set(slate(tone, 1), (y * w + x) * 3);
    }
  }
  return png(w, h, rgb);
}

// MapInfo stores the playable area as four numbers somewhere after the map's size.
export function playableArea(info: Buffer): MapImage['bounds'] {
  const width = info.readUInt32LE(16);
  const height = info.readUInt32LE(20);
  for (let at = 24; at + 16 <= info.length; at++) {
    const [left, bottom, right, top] = [0, 4, 8, 12].map((n) => info.readUInt32LE(at + n));
    if (left < 64 && bottom < 64 && right <= width && top <= height && right - left > width / 2 && top - bottom > height / 4) {
      return [left, bottom, right, top];
    }
  }
  throw new Error('No playable area in MapInfo');
}

// The in-game minimap (CustomMiniMap.dds) is a clear flat drawing, but the game does not
// say which part of the map it covers. Heroes can only die on walkable ground, so it is
// placed where the deaths from your replays fit that ground best.
export function drawnMinimap(
  dds: Buffer, mapHeight: number, play: MapImage['bounds'], deaths: { x: number; y: number }[],
): { image: Buffer; bounds: MapImage['bounds'] } {
  const [height, width, bits] = [dds.readUInt32LE(12), dds.readUInt32LE(16), dds.readUInt32LE(88)];
  if (dds.toString('latin1', 0, 4) !== 'DDS ' || bits !== 32) throw new Error('Unsupported minimap format');
  if (deaths.length < 200) throw new Error('Too few deaths to place the drawing');
  const at = (x: number, y: number) => 128 + (y * width + x) * 4; // blue, green, red, alpha
  const light = (i: number) => (dds[i] + dds[i + 1] + dds[i + 2]) / 3;
  const ground = new Uint8Array(width * height);
  const solid = new Uint8Array(width * height);
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (dds[at(x, y) + 3] <= 128) continue;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      solid[y * width + x] = 1;
      if (light(at(x, y)) < 58) ground[y * width + x] = 1;
    }
  }
  if (x1 < 0) throw new Error('Minimap is empty');

  // Death density over the playable area, one value per map unit.
  const [left, bottom, right, top] = play;
  const [columns, rows] = [right - left, top - bottom];
  const density = new Float64Array(columns * rows);
  for (const d of deaths) {
    const [cx, cy] = [Math.floor(d.x - left), Math.floor(d.y - bottom)];
    if (cx >= 0 && cy >= 0 && cx < columns && cy < rows) density[cy * columns + cx]++;
  }
  const rooted = density.map(Math.sqrt);
  const sum = rooted.reduce((a, b) => a + b, 0);
  const average = sum / rooted.length;

  // How well the ground matches the density (a correlation) for one placement:
  // `scale` pixels per map unit, with the picture's centre at (cx, cy) on the map.
  const score = (scale: number, cx: number, cy: number) => {
    let product = 0;
    let onGround = 0;
    let inside = 0;
    for (let row = 0; row < rows; row++) {
      const y = Math.round(height / 2 - (bottom + row + 0.5 - cy) * scale);
      if (y < 0 || y >= height) continue;
      for (let column = 0; column < columns; column++) {
        const x = Math.round(width / 2 + (left + column + 0.5 - cx) * scale);
        if (x < 0 || x >= width || !solid[y * width + x]) continue;
        inside += rooted[row * columns + column];
        if (!ground[y * width + x]) continue;
        onGround++;
        product += rooted[row * columns + column] - average;
      }
    }
    const share = onGround / rooted.length;
    // Deaths cannot be outside the map, so placements that leave some out count for much less.
    return (product / Math.sqrt(share * (1 - share) + 1e-9)) * (inside / sum) ** 20;
  };

  // Search coarsely around the usual placement, then more finely around the best one.
  let best = { score: -Infinity, scale: 2, cx: (left + right) / 2, cy: (bottom + top) / 2 };
  for (const [scaleStep, scaleSteps, step, stepsX, stepsY] of [[0.1, 7, 3, 3, 6], [0.03, 3, 1, 3, 3], [0.01, 3, 0.4, 3, 3]]) {
    const from = { ...best, scale: scaleSteps === 7 ? 2.3 : best.scale };
    for (let i = -scaleSteps; i <= scaleSteps; i++) {
      for (let j = -stepsX; j <= stepsX; j++) {
        for (let k = -stepsY; k <= stepsY; k++) {
          const [scale, cx, cy] = [from.scale + i * scaleStep, from.cx + j * step, from.cy + k * step];
          const value = score(scale, cx, cy);
          if (value > best.score) best = { score: value, scale, cx, cy };
        }
      }
    }
  }
  // A weak match means the drawing cannot be trusted to line up.
  const spread = Math.sqrt(rooted.reduce((a, b) => a + (b - average) ** 2, 0) / rooted.length);
  if (best.score / (spread * rooted.length) < 0.18) throw new Error('The drawing does not match the deaths');

  const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
  const rgb = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = at(x0 + x, y0 + y);
      rgb.set(slate(Math.min(1, Math.max(0, (light(i) - 40) / 50)), dds[i + 3] / 255), (y * w + x) * 3);
    }
  }
  const mapX = (x: number) => best.cx + (x - width / 2) / best.scale;
  const mapY = (y: number) => best.cy - (y - height / 2) / best.scale;
  return { image: png(w, h, rgb), bounds: [mapX(x0), mapY(y1 + 1), mapX(x1 + 1), mapY(y0)] };
}

// A replay names the cached files its map was loaded from. One of them has the minimap.
function fromReplay(path: string, deaths: { x: number; y: number }[]): { image: Buffer; bounds: MapImage['bounds'] } | null {
  const details = decoder(openArchive(readFileSync(path)).read('replay.details')).value() as { [tag: number]: Value };
  for (const handle of details[10] as Buffer[]) {
    const hash = handle.subarray(8).toString('hex');
    const file = join(CACHE, hash.slice(0, 2), hash.slice(2, 4), `${hash}.${handle.toString('latin1', 0, 4)}`);
    if (!existsSync(file)) continue;
    try {
      const map = openArchive(readFileSync(file));
      const info = map.read('MapInfo');
      const play = playableArea(info);
      // The drawing has one of two names, depending on the map.
      for (const name of ['CustomMiniMap.dds', 'Base.StormData\\CustomMiniMap.dds']) {
        try {
          return drawnMinimap(map.read(name), info.readUInt32LE(20), play, deaths);
        } catch {
          // Try the next one.
        }
      }
      return { image: minimap(map.read('Minimap.tga')), bounds: play };
    } catch {
      // Most of the files hold other things than the map.
    }
  }
  return null;
}

export function extractMaps(db: DatabaseSync, log: (line: string) => void): void {
  if (!existsSync(CACHE)) return;
  const index = mapIndex();
  const names = db.prepare("SELECT DISTINCT json_extract(game, '$.map') AS map FROM replays WHERE game IS NOT NULL").all();
  const newest = db.prepare("SELECT path FROM replays WHERE json_extract(game, '$.map') = ? ORDER BY json_extract(game, '$.date') DESC LIMIT 20");
  const recent = db.prepare("SELECT game FROM replays WHERE json_extract(game, '$.map') = ? ORDER BY json_extract(game, '$.date') DESC LIMIT 80");
  for (const { map } of names as { map: string }[]) {
    if (index[map]) continue;
    const deaths = (recent.all(map) as { game: string }[]).flatMap((row) => (JSON.parse(row.game) as Game).deaths);
    for (const { path } of newest.all(map) as { path: string }[]) {
      if (!existsSync(path)) continue;
      const found = fromReplay(path, deaths);
      if (!found) continue;
      mkdirSync(MAPS, { recursive: true });
      // Plain ASCII names keep the image addresses simple in every game language.
      const file = `${map.replace(/[^a-z0-9]+/gi, '-') || 'map'}-${crc32(map).toString(16)}.png`;
      writeFileSync(join(MAPS, file), found.image);
      index[map] = { file, bounds: found.bounds };
      writeFileSync(INDEX, JSON.stringify(index));
      log(`Added minimap for ${map}`);
      break;
    }
  }
}
