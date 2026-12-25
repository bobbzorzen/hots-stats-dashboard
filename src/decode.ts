// Blizzard's "versioned" encoding tags every value with its type, so it can be
// read without per-build protocol files and keeps working after game patches.
export type Value = number | null | Buffer | Value[] | { [tag: number]: Value };

export function decoder(data: Buffer) {
  let pos = 0;
  function byte(): number {
    if (pos >= data.length) throw new Error('Unexpected end of replay data');
    return data[pos++];
  }
  function vint(): number {
    let b = byte();
    const sign = b & 1 ? -1 : 1;
    let result = (b >> 1) & 0x3f;
    for (let scale = 64; b & 0x80; scale *= 128) {
      b = byte();
      result += (b & 0x7f) * scale;
    }
    return sign * result;
  }
  function bytes(length: number): Buffer {
    pos += length;
    return data.subarray(pos - length, pos);
  }
  function value(): Value {
    const type = byte();
    switch (type) {
      case 0: return Array.from({ length: vint() }, value);
      case 1: return bytes(Math.ceil(vint() / 8));
      case 2: return bytes(vint());
      case 3: { const tag = vint(); return { [tag]: value() }; }
      case 4: return byte() ? value() : null;
      case 5: {
        const out: { [tag: number]: Value } = {};
        for (let n = vint(); n > 0; n--) { const tag = vint(); out[tag] = value(); }
        return out;
      }
      case 6: return byte();
      case 7: return bytes(4).readUInt32LE();
      case 8: return Number(bytes(8).readBigUInt64LE());
      case 9: return vint();
      default: throw new Error(`Unknown value type ${type}`);
    }
  }
  return { value, done: () => pos >= data.length };
}

// The game mode id lives in replay.initData, which is bit-packed and would need
// per-build protocol files. Searching for the known ids avoids that.
const MODES: Record<number, string> = {
  50001: 'Quick Match', 50021: 'Versus AI', 50031: 'Brawl', 50041: 'Practice',
  50051: 'Unranked Draft', 50061: 'Hero League', 50071: 'Team League',
  50091: 'Storm League', 50101: 'ARAM',
};

export function gameMode(initData: Buffer): string {
  const bit = (p: number) => (initData[p >> 3] >> (p & 7)) & 1;
  // Read n bits the way Blizzard's bit-packed reader does, starting at bit p.
  const bits = (p: number, n: number) => {
    let result = 0;
    for (let got = 0; got < n; ) {
      const take = Math.min(n - got, 8 - (p & 7));
      const chunk = (initData[p >> 3] >> (p & 7)) & ((1 << take) - 1);
      result += chunk * 2 ** (n - got - take);
      got += take;
      p += take;
    }
    return result;
  };
  for (let p = 0; p + 33 <= initData.length * 8; p++) {
    if (!bit(p)) continue; // "value present" flag
    const mode = MODES[bits(p + 1, 32)];
    if (mode) return mode;
  }
  return 'Custom';
}
