// Reads ability orders from replay.game.events. Unlike the other replay files this
// one is bit-packed, so it needs a type table (protocol.json, from Blizzard's heroprotocol).
import { readFileSync } from 'node:fs';

const protocol = JSON.parse(readFileSync(new URL('./protocol.json', import.meta.url), 'utf8')) as {
  typeinfos: [string, any[]][]; events: Record<string, [number, string]>; eventId: number; delta: number; userId: number;
};

export interface Order { loop: number; user: number; ability: number }

export function abilityOrders(data: Buffer): Order[] {
  let used = 0;
  let next = 0;
  let left = 0;
  function bits(count: number): number {
    let result = 0;
    for (let got = 0; got < count; ) {
      if (left === 0) {
        if (used >= data.length) throw new Error('Unexpected end of game events');
        next = data[used++];
        left = 8;
      }
      const take = Math.min(count - got, left);
      result += (next & ((1 << take) - 1)) * 2 ** (count - got - take);
      next >>= take;
      left -= take;
      got += take;
    }
    return result;
  }
  const int = ([low, size]: number[]) => low + bits(size);
  function skip(bytes: number): null {
    left = 0;
    used += bytes;
    return null;
  }
  function read(id: number): any {
    const [kind, args] = protocol.typeinfos[id];
    switch (kind) {
      case '_int': return int(args[0]);
      case '_bool': return bits(1) !== 0;
      case '_null': return null;
      case '_optional': return bits(1) ? read(args[0]) : null;
      case '_array': return Array.from({ length: int(args[0]) }, () => read(args[1]));
      case '_blob': return skip(int(args[0]));
      case '_bitarray': { for (let n = int(args[0]); n > 0; n -= 32) bits(Math.min(n, 32)); return null; }
      case '_fourcc': return bits(32);
      case '_real32': return bits(32);
      case '_real64': return bits(64);
      case '_choice': {
        const field = args[1][int(args[0])];
        if (!field) throw new Error('Unknown choice in game events');
        return { [field[0]]: read(field[1]) };
      }
      case '_struct': {
        let out: any = {};
        for (const [name, type] of args[0]) {
          const value = read(type);
          if (name !== '__parent') out[name] = value;
          else if (value && typeof value === 'object') Object.assign(out, value);
          else if (args[0].length === 1) out = value;
        }
        return out;
      }
      default: throw new Error(`Unknown type ${kind}`);
    }
  }

  const orders: Order[] = [];
  let loop = 0;
  while (used < data.length) {
    loop += Object.values(read(protocol.delta) as Record<string, number>)[0];
    const user = read(protocol.userId).m_userId as number;
    const event = protocol.events[read(protocol.eventId) as number];
    if (!event) throw new Error('Unknown game event');
    const body = read(event[0]);
    if (event[1] === 'NNet.Game.SCmdEvent' && body.m_abil) orders.push({ loop, user, ability: body.m_abil.m_abilLink });
    left = 0; // every event starts on a new byte
  }
  return orders;
}
