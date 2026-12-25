import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveHeroics } from '../src/heroics.ts';
import type { Game } from '../public/types.ts';

const game = (talent: string, links: number[]) => ({
  build: 1,
  players: [{ hero: 'Ana', toon: 't', team: 0, talents: ['a', 'b', 'c', talent], late: links.map((link) => ({ link, uses: [[700, 1, 2]] })) }],
}) as unknown as Game;

test('finds the ability that goes with each heroic', () => {
  // 9 is a later talent that players of either heroic use.
  const games = [1, 2, 3].flatMap(() => [game('AnaEye', [5, 9]), game('AnaNano', [6, 9])]);
  games.push(game('AnaEye', []));
  resolveHeroics(games);
  assert.equal(games[0].heroics![0].uses.length, 1);
  assert.equal(games[1].heroics![0].talent, 'AnaNano');
  assert.equal(games.at(-1)!.heroics![0].uses.length, 0);
});
