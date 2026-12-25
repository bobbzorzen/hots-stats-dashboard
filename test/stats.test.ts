import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterRows, firstToLevel, group, levelLead, toRow } from '../public/stats.ts';
import { decoder, gameMode } from '../src/decode.ts';
import type { MyGame } from '../public/types.ts';

const player = (toon: string, hero: string, team: number, won: boolean) =>
  ({ toon, name: toon, hero, team, won, stats: {}, talents: [] });

const game: MyGame = {
  account: 'me', date: 0, map: 'Sky Temple', mode: 'Storm League', build: 1, duration: 700,
  players: [player('me', 'Varian', 1, true), player('friend', 'Ana', 1, true), player('foe', 'Genji', 0, false)],
  levels: [[0, 100, 400], [0, 50, 200]],
  firstBlood: 1,
  mapSize: [1, 1], teams: [{}, {}], camps: [], deaths: [], forts: [], objectives: [], globes: [[], []], globesSpawned: 0, healers: [], potions: [{ thrown: 0, quick: 0 }, { thrown: 0, quick: 0 }], xp: [[], []],
};

test('matchups and level leads are seen from your side', () => {
  const rows = [toRow(game)];
  assert.deepEqual(group(rows, (r) => r.enemies.map((p) => p.hero)), [{ key: 'Genji', games: 1, wins: 1 }]);
  assert.equal(levelLead(rows[0], 5), 'Ahead');
  assert.equal(levelLead(rows[0], 20), null);
  assert.equal(firstToLevel(rows[0], 2), 'My team first');
  assert.equal(filterRows(rows, { enemy: 'Genji', role: 'Bruiser' }).length, 1);
  assert.equal(filterRows(rows, { ally: 'Genji' }).length, 0);
});

test('decodes a tagged struct', () => {
  // struct with one field: tag 0 = variable-length integer 5
  assert.deepEqual(decoder(Buffer.from([5, 2, 0, 9, 10])).value(), { 0: 5 });
});

test('a game without a known mode id is a custom game', () => {
  assert.equal(gameMode(Buffer.alloc(64)), 'Custom');
});
