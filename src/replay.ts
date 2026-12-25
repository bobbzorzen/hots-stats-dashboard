// Turns one replay file into a plain game record.
import { readFileSync } from 'node:fs';
import { openArchive } from './mpq.ts';
import { decoder, gameMode, type Value } from './decode.ts';
import type { Game, Player } from '../public/types.ts';

// Bump when the record shape changes: the next run then re-reads every replay.
export const PARSER_VERSION = 1;

type Struct = { [tag: number]: any };

const STATS = [
  'Takedowns', 'Deaths', 'SoloKill', 'Assists', 'HeroDamage', 'SiegeDamage', 'Healing', 'SelfHealing',
  'DamageTaken', 'ExperienceContribution', 'MercCampCaptures', 'TimeSpentDead', 'EndOfMatchAwardMVPBoolean',
];

export function parseReplay(path: string): Game {
  const archive = openArchive(readFileSync(path));
  const header = decoder(archive.userData).value() as Struct;
  const details = decoder(archive.read('replay.details')).value() as Struct;
  const text = (v: Value) => (v as Buffer).toString('utf8');

  const players: Player[] = (details[0] as Struct[])
    .filter((p) => p[8] === 1 || p[8] === 2) // observers have no result
    .map((p) => ({
      name: text(p[0]),
      toon: `${p[1][0]}-Hero-${p[1][2]}-${p[1][4]}`,
      hero: text(p[10]),
      team: p[5],
      won: p[8] === 1,
      stats: {},
      talents: [],
    }));
  if (!players.some((p) => p.won)) throw new Error('Game has no winner');

  const startLoop = 610; // the in-game clock starts when the gates open
  const seconds = (loop: number) => Math.round((loop - startLoop) / 16);
  const byId = new Map<number, { player: Player; id: number }>();
  const levels: number[][] = [[], []];
  let firstBlood: number | null = null;

  const events = decoder(archive.read('replay.tracker.events'));
  let loop = 0;
  while (!events.done()) {
    loop += Object.values(events.value() as Struct)[0] as number;
    const type = events.value() as number;
    const event = events.value() as Struct;

    if (type === 10) { // stat event
      const pairs = (list: Struct[] | null): Record<string, any> =>
        Object.fromEntries((list ?? []).map((e) => [text(e[0][0]), e[1]]));
      const name = text(event[0]);
      const strings = pairs(event[1]);
      const ints = pairs(event[2]);
      const who = byId.get(ints.PlayerID);
      if (name === 'PlayerInit') {
        // Computer players have no handle; they are listed in the same order as their ids.
        const toon = strings.ToonHandle ? text(strings.ToonHandle) : null;
        const taken = new Set([...byId.values()].map((entry) => entry.player));
        const player = players.find((p) => !taken.has(p) && (toon ? p.toon === toon : p.toon.endsWith('-0')));
        if (player) byId.set(ints.PlayerID, { player, id: ints.PlayerID });
      } else if (name === 'LevelUp' && who) {
        levels[who.player.team][ints.Level - 1] ??= seconds(loop);
      } else if (name === 'PlayerDeath' && who) {
        firstBlood ??= 1 - who.player.team;
      } else if (name === 'EndOfGameTalentChoices' && who) {
        who.player.talents = Object.entries(strings)
          .filter(([key]) => key.startsWith('Tier '))
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([, talent]) => text(talent));
      }
    } else if (type === 11) { // score screen
      for (const row of event[0] as Struct[]) {
        const stat = text(row[0]);
        if (!STATS.includes(stat)) continue;
        // The table can have gaps, so count only the filled slots.
        const filled = (row[1] as Struct[][]).filter((slot) => slot.length);
        for (const { player, id } of byId.values()) {
          const value = filled[id - 1]?.[0]?.[0];
          if (value !== undefined) player.stats[stat] = value;
        }
      }
    }
  }

  return {
    date: Math.round(details[5] / 10000 - 11644473600000),
    map: text(details[1]),
    mode: gameMode(archive.read('replay.initData')),
    build: header[1][5],
    duration: seconds(header[3]),
    players,
    levels,
    firstBlood,
  };
}
