import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playableArea } from '../src/maps.ts';

test('finds the playable area, including on one-lane maps', () => {
  const info = Buffer.alloc(64);
  [248, 216].forEach((n, i) => info.writeUInt32LE(n, 16 + i * 4));
  [0, 63, 248, 162].forEach((n, i) => info.writeUInt32LE(n, 33 + i * 4));
  assert.deepEqual(playableArea(info), [0, 63, 248, 162]);
});
