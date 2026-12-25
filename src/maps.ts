// Copies minimaps out of the game's own file cache, for the heatmaps.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { crc32, deflateSync } from 'node:zlib';
import { decoder, type Value } from './decode.ts';
import { DATA } from './db.ts';
import { openArchive } from './mpq.ts';
import type { MapImage } from '../public/types.ts';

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

// Turns Minimap.tga into a PNG cut down to the playable area (its non-black part).
export function minimap(tga: Buffer): Buffer {
  const [type, width, height, bits, flags] = [tga[2], tga.readUInt16LE(12), tga.readUInt16LE(14), tga[16], tga[17]];
  if (type !== 2 || (bits !== 24 && bits !== 32)) throw new Error('Unsupported minimap format');
  const size = bits / 8;
  const pixel = (x: number, y: number) => {
    const row = flags & 0x20 ? y : height - 1 - y; // some files are stored bottom-up
    return 18 + tga[0] + (row * width + x) * size;
  };
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = pixel(x, y);
      if (tga[at] > 8 || tga[at + 1] > 8 || tga[at + 2] > 8) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    }
  }
  if (x1 < 0) throw new Error('Minimap is empty');
  const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
  const rgb = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = pixel(x0 + x, y0 + y);
      rgb.set([tga[at + 2], tga[at + 1], tga[at]], (y * w + x) * 3); // TGA is blue, green, red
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

// A replay names the cached files its map was loaded from. One of them has the minimap.
function fromReplay(path: string): { image: Buffer; bounds: MapImage['bounds'] } | null {
  const details = decoder(openArchive(readFileSync(path)).read('replay.details')).value() as { [tag: number]: Value };
  for (const handle of details[10] as Buffer[]) {
    const hash = handle.subarray(8).toString('hex');
    const file = join(CACHE, hash.slice(0, 2), hash.slice(2, 4), `${hash}.${handle.toString('latin1', 0, 4)}`);
    if (!existsSync(file)) continue;
    try {
      const map = openArchive(readFileSync(file));
      return { image: minimap(map.read('Minimap.tga')), bounds: playableArea(map.read('MapInfo')) };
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
  for (const { map } of names as { map: string }[]) {
    if (index[map]) continue;
    for (const { path } of newest.all(map) as { path: string }[]) {
      if (!existsSync(path)) continue;
      const found = fromReplay(path);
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
