import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawnMinimap, playableArea } from '../src/maps.ts';

test('finds the playable area, including on one-lane maps', () => {
  const info = Buffer.alloc(64);
  [248, 216].forEach((n, i) => info.writeUInt32LE(n, 16 + i * 4));
  [0, 63, 248, 162].forEach((n, i) => info.writeUInt32LE(n, 33 + i * 4));
  assert.deepEqual(playableArea(info), [0, 63, 248, 162]);
});

test('the drawing is placed where the deaths fit its ground', () => {
  // A 200x200 picture with two patches of walkable (dark) ground on lighter terrain.
  const dds = Buffer.alloc(128 + 200 * 200 * 4);
  dds.write('DDS ');
  [200, 200].forEach((n, i) => dds.writeUInt32LE(n, 12 + i * 4));
  dds.writeUInt32LE(32, 88);
  const walkable = (x: number, y: number) => (x >= 40 && x < 80 && y >= 40 && y < 60) || (x >= 100 && x < 160 && y >= 120 && y < 170);
  for (let y = 0; y < 200; y++) {
    for (let x = 0; x < 200; x++) dds.set(walkable(x, y) ? [30, 30, 30, 255] : [90, 90, 90, 255], 128 + (y * 200 + x) * 4);
  }
  // Deaths on that ground, for a picture of 2 pixels per unit centred on (53, 47) of the map.
  const deaths = [];
  for (let x = 0; x < 200; x += 3) {
    for (let y = 0; y < 200; y += 3) {
      if (walkable(x, y)) deaths.push({ x: 53 + (x - 100) / 2, y: 47 - (y - 100) / 2 });
    }
  }
  const { bounds } = drawnMinimap(dds, 100, [0, 0, 100, 100], deaths);
  [3, -3, 103, 97].forEach((expected, i) => assert.ok(Math.abs(bounds[i] - expected) < 2, `${bounds}`));
});
