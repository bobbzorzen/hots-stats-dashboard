import assert from 'node:assert/strict';
import { test } from 'node:test';
import { biggestLead, contexts } from '../public/extras.ts';
import { toRow } from '../public/stats.ts';
import type { MyGame } from '../public/types.ts';

const game = (minute: number, won: boolean): MyGame => ({
  account: 'me', date: minute * 60_000, map: 'Sky Temple', mode: 'ARAM', build: 1, duration: 1200,
  players: [{ toon: 'me', name: 'me', hero: 'Ana', team: 0, won, stats: {}, talents: [] }],
  levels: [[0, 100, 200], [0, 300, 400]],
  firstBlood: null,
  mapSize: [1, 1], teams: [{}, {}], camps: [], deaths: [], forts: [], objectives: [], globes: [[], []], globesSpawned: 0, healers: [], potions: [{ thrown: 0, quick: 0 }, { thrown: 0, quick: 0 }], xp: [[], []],
});

test('a long break starts a new session', () => {
  const rows = [game(0, false), game(25, true), game(300, true)].map(toRow);
  const found = contexts(rows);
  assert.deepEqual(rows.map((r) => [found.get(r)!.session, found.get(r)!.previous]), [[1, null], [2, 'loss'], [1, null]]);
});

test('finds the biggest level lead of each team', () => {
  const row = toRow(game(0, true));
  assert.equal(biggestLead(row, 0), 2);
  assert.equal(biggestLead(row, 1), 0);
});
