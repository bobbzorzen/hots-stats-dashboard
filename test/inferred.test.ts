import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupFights } from '../public/inferred.ts';

const death = (time: number) => ({ time, team: 0, x: 0, y: 0, healer: false });

test('a fight is three or more deaths close together', () => {
  const found = groupFights([80, 10, 20, 34, 100, 101].map(death));
  assert.deepEqual(found.map((f) => f.map((d) => d.time)), [[10, 20, 34]]);
});
