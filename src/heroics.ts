// The input log numbers abilities but does not name them. Each player's heroic is
// named by their level 10 talent, so the matching number can be found by looking
// across games: the ability, first used after level 10, that players with that
// talent use and players with the hero's other heroic do not.
import type { Game } from '../public/types.ts';

// Their heroic is not the fourth talent, or not unlocked by it.
const DIFFERENT = new Set(['Varian', 'Tracer', 'Deathwing']);

export function resolveHeroics(games: Game[]): void {
  interface Picks { games: number; links: Map<number, number> }
  const found = new Map<string, Map<string, Picks>>(); // build and hero -> talent
  const heroKey = (game: Game, hero: string) => `${game.build} ${hero}`;

  for (const game of games) {
    for (const p of game.players) {
      const talent = p.talents[3];
      if (!talent || !p.late || DIFFERENT.has(p.hero)) continue;
      const talents = found.get(heroKey(game, p.hero)) ?? new Map<string, Picks>();
      found.set(heroKey(game, p.hero), talents);
      const picks = talents.get(talent) ?? { games: 0, links: new Map() };
      talents.set(talent, picks);
      picks.games++;
      for (const { link } of p.late) picks.links.set(link, (picks.links.get(link) ?? 0) + 1);
    }
  }

  const chosen = new Map<string, number>(); // build, hero and talent -> ability number
  for (const [key, talents] of found) {
    for (const [talent, picks] of talents) {
      if (picks.games < 3) continue;
      const others = [...talents].filter(([name]) => name !== talent).map(([, p]) => p);
      const otherGames = others.reduce((t, p) => t + p.games, 0);
      let best: [number, number] | null = null; // link, score
      for (const [link, count] of picks.links) {
        const share = count / picks.games;
        const elsewhere = otherGames ? others.reduce((t, p) => t + (p.links.get(link) ?? 0), 0) / otherGames : 0;
        const score = share - elsewhere;
        if (share >= 0.5 && score >= 0.35 && (!best || score > best[1])) best = [link, score];
      }
      if (best) chosen.set(`${key} ${talent}`, best[0]);
    }
  }

  for (const game of games) {
    game.heroics = [];
    for (const p of game.players) {
      const talent = p.talents[3];
      const link = talent ? chosen.get(`${heroKey(game, p.hero)} ${talent}`) : undefined;
      if (link === undefined) continue;
      // No uses means the player had the heroic and never pressed it.
      const uses = p.late?.find((a) => a.link === link)?.uses ?? [];
      game.heroics.push({ team: p.team, hero: p.hero, toon: p.toon, talent, uses });
    }
  }
}
