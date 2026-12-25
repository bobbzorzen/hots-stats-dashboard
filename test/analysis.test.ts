import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aftermath, differenceBucket, fightResult, xpAt, xpLead } from '../public/analysis.ts';
import { toRow } from '../public/stats.ts';
import type { MyGame, XpSample } from '../public/types.ts';

const sample = (time: number, xp: number): XpSample => ({ time, minion: xp, creep: 0, structure: 0, hero: 0, trickle: 0 });

const game = {
  account: 'me', duration: 600,
  players: [{ toon: 'me', hero: 'Ana', team: 0, won: true }],
  xp: [[sample(60, 100), sample(180, 400)], [sample(60, 100), sample(180, 200)]],
  camps: [{ time: 60, team: 0, type: 'Boss' }],
  forts: [{ time: 100, team: 1, type: 'Fort' }],
  deaths: [{ time: 50, team: 1 }],
} as unknown as MyGame;

test('XP is interpolated between samples', () => {
  assert.equal(xpAt(game.xp[0], 30), 50);
  assert.equal(xpAt(game.xp[0], 120), 250);
  assert.equal(xpLead(toRow(game), 180), 1);
});

test('measures what follows a capture', () => {
  const row = toRow(game);
  assert.deepEqual(aftermath([row], 'Boss', true), { captures: 1, xpSwing: 100, fortsTaken: 1, fortsLost: 0, wins: 1 });
  assert.equal(fightResult(row, 60), 'you won the fight');
});

test('difference buckets sort from fewer to more', () => {
  const labels = [-5, -2, -1, 0, 1, 2, 9].map(differenceBucket);
  assert.deepEqual(labels, [...labels].sort());
  assert.equal(labels[2], '3. 1 fewer');
});
