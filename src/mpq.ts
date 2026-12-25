// Minimal reader for the MPQ archive format that .StormReplay files use.
import { inflateSync } from 'node:zlib';
import Bunzip from 'seek-bzip';

const cryptTable = new Uint32Array(0x500);
for (let i = 0, seed = 0x00100001; i < 0x100; i++) {
  for (let j = i; j < 0x500; j += 0x100) {
    seed = (seed * 125 + 3) % 0x2aaaab;
    const high = (seed & 0xffff) << 16;
    seed = (seed * 125 + 3) % 0x2aaaab;
    cryptTable[j] = (high | (seed & 0xffff)) >>> 0;
  }
}

function hash(name: string, type: number): number {
  let a = 0x7fed7fed;
  let b = 0xeeeeeeee;
  for (const ch of name.toUpperCase()) {
    const code = ch.charCodeAt(0);
    a = (cryptTable[(type << 8) + code] ^ (a + b)) >>> 0;
    b = (code + a + b + (b << 5) + 3) >>> 0;
  }
  return a;
}

function decrypt(data: Buffer, key: number): Buffer {
  const out = Buffer.from(data);
  let seed = 0xeeeeeeee;
  for (let i = 0; i + 4 <= out.length; i += 4) {
    seed = (seed + cryptTable[0x400 + (key & 0xff)]) >>> 0;
    const value = (out.readUInt32LE(i) ^ (key + seed)) >>> 0;
    key = (((~key << 21) + 0x11111111) | (key >>> 11)) >>> 0;
    seed = (value + seed + (seed << 5) + 3) >>> 0;
    out.writeUInt32LE(value, i);
  }
  return out;
}

function decompress(data: Buffer): Buffer {
  const body = data.subarray(1);
  if (data[0] === 0) return body;
  if (data[0] === 2) return inflateSync(body);
  if (data[0] === 16) return Bunzip.decode(body);
  throw new Error(`Unsupported compression type ${data[0]}`);
}

export function openArchive(file: Buffer) {
  // Replays put a user data block in front of the archive; cached map files do not.
  const magic = file.toString('latin1', 0, 4);
  if (magic !== 'MPQ\x1b' && magic !== 'MPQ\x1a') throw new Error('Not a replay file');
  const wrapped = magic === 'MPQ\x1b';
  const base = wrapped ? file.readUInt32LE(8) : 0;
  const userData = wrapped ? file.subarray(16, 16 + file.readUInt32LE(12)) : Buffer.alloc(0);
  const sectorSize = 512 << file.readUInt16LE(base + 14);
  const table = (offsetAt: number, countAt: number, name: string) => {
    const start = base + file.readUInt32LE(base + offsetAt);
    return decrypt(file.subarray(start, start + 16 * file.readUInt32LE(base + countAt)), hash(name, 3));
  };
  const hashes = table(16, 24, '(hash table)');
  const blocks = table(20, 28, '(block table)');

  function read(name: string): Buffer {
    const a = hash(name, 1);
    const b = hash(name, 2);
    for (let i = 0; i < hashes.length; i += 16) {
      if (hashes.readUInt32LE(i) !== a || hashes.readUInt32LE(i + 4) !== b) continue;
      const entry = hashes.readUInt32LE(i + 12) * 16;
      const offset = base + blocks.readUInt32LE(entry);
      const packed = blocks.readUInt32LE(entry + 4);
      const size = blocks.readUInt32LE(entry + 8);
      const flags = blocks.readUInt32LE(entry + 12);
      if (flags & 0x00010000) throw new Error(`${name} is encrypted`);
      const data = file.subarray(offset, offset + packed);
      const compressed = (flags & 0x200) !== 0;
      if (flags & 0x01000000) return compressed && size > packed ? decompress(data) : data;
      const sectors: Buffer[] = [];
      for (let n = 0, left = size; left > 0; n++) {
        const sector = data.subarray(data.readUInt32LE(n * 4), data.readUInt32LE(n * 4 + 4));
        const expected = Math.min(sectorSize, left);
        sectors.push(compressed && sector.length < expected ? decompress(sector) : sector);
        left -= expected;
      }
      return Buffer.concat(sectors);
    }
    throw new Error(`${name} not found in replay`);
  }
  return { userData, read };
}
