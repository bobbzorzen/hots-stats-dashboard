// Turns one replay file into a plain game record.
import { readFileSync } from 'node:fs';
import { openArchive } from './mpq.ts';
import { abilityOrders } from './abilities.ts';
import { roleOf } from '../public/roles.ts';
import { decoder, gameMode, type Value } from './decode.ts';
import type { Camp, Death, Fort, Game, Healer, HeroicUse, Objective, Player, XpSample } from '../public/types.ts';

// Bump when the record shape changes: the next run then re-reads every replay.
export const PARSER_VERSION = 8;

type Struct = { [tag: number]: any };

const STATS = [
  'Takedowns', 'Deaths', 'SoloKill', 'Assists', 'HeroDamage', 'SiegeDamage', 'StructureDamage', 'MinionDamage',
  'CreepDamage', 'Healing', 'SelfHealing', 'DamageTaken', 'DamageSoaked', 'ExperienceContribution',
  'MercCampCaptures', 'WatchTowerCaptures', 'TimeSpentDead', 'TimeCCdEnemyHeroes', 'TimeSilencingEnemyHeroes',
  'TimeRootingEnemyHeroes', 'TimeStunningEnemyHeroes', 'ClutchHealsPerformed', 'EscapesPerformed',
  'VengeancesPerformed', 'OutnumberedDeaths', 'TeamfightHealingDone', 'TeamfightDamageTaken',
  'TeamfightHeroDamage', 'HighestKillStreak', 'Multikill', 'MinionKills', 'RegenGlobes',
  'ProtectionGivenToAllies', 'OnFireTimeOnFire', 'EndOfMatchAwardMVPBoolean',
  'EndOfMatchAwardMostHealingBoolean', 'EndOfMatchAwardClutchHealerBoolean', 'EndOfMatchAwardMostProtectionBoolean',
];

// Map objective events: what to call them, and which field names the winning team.
const OBJECTIVES: Record<string, [string, string]> = {
  TributeCollected: ['Tribute', 'TeamID'],
  RavenCurseActivated: ['Raven curse', 'TeamID'],
  SkyTempleCaptured: ['Sky temple', 'TeamID'],
  SoulEatersSpawned: ['Webweavers', 'TeamID'],
  'Infernal Shrine Captured': ['Infernal shrine', 'Winning Team'],
  'Immortal Defeated': ['Immortal', 'Winning Team'],
  DragonKnightActivated: ['Dragon Knight', 'TeamID'],
  VolskayaCapturePointComplete: ['Protector', 'WinningTeam'],
  'Altar Captured': ['Altar', 'Firing Team'],
  GhostShipCaptured: ['Ghost ship', 'TeamID'],
  WarheadJunctionNukeFired: ['Nuke fired', 'OwningTeam'],
};

// Teams are written as 1/2, or as fixed-point 1/2 (4096/8192).
const teamIndex = (value: number) => (value >= 4096 ? value / 4096 : value) - 1;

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
  const camps: Camp[] = [];
  const deaths: Death[] = [];
  const forts: Fort[] = [];
  const objectives: Objective[] = [];
  const globes: number[][] = [[], []];
  const xp: XpSample[][] = [[], []];
  const townTeam = new Map<number, number>();
  const users = new Map<number, number>(); // user id of the input log -> player id
  const potions = [{ thrown: 0, quick: 0 }, { thrown: 0, quick: 0 }];
  const potionUnits = new Map<string, { team: number; loop: number }>();
  let globesSpawned = 0;
  const kills: { time: number; team: number; killers: number[] }[] = []; // team = the one that died
  let mapSize: [number, number] = [0, 0];

  const events = decoder(archive.read('replay.tracker.events'));
  let loop = 0;
  while (!events.done()) {
    loop += Object.values(events.value() as Struct)[0] as number;
    const type = events.value() as number;
    const event = events.value() as Struct;

    if (type === 9) { // player setup
      if (event[2] !== null) users.set(event[2], event[0]);
    } else if (type === 1) { // unit born
      const unit = text(event[2]);
      if (unit.startsWith('RegenGlobe')) globesSpawned++;
      const team = event[3] <= 5 ? 0 : event[3] <= 10 ? 1 : event[3] - 11;
      if (unit.startsWith('Deckard') && unit.endsWith('Potion') && (team === 0 || team === 1)) {
        potions[team].thrown++;
        potionUnits.set(`${event[0]}/${event[1]}`, { team, loop });
      }
    } else if (type === 2) { // unit died
      const potion = potionUnits.get(`${event[0]}/${event[1]}`);
      if (potion && loop - potion.loop < 152) potions[potion.team].quick++; // under 9.5 seconds
    } else if (type === 10) { // stat event
      const pairs = (list: Struct[] | null): Record<string, any> =>
        Object.fromEntries((list ?? []).map((e) => [text(e[0][0]), e[1]]));
      const name = text(event[0]);
      const strings = pairs(event[1]);
      const ints = pairs(event[2]);
      const fixed = pairs(event[3]);
      const time = seconds(loop);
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
        // One entry per killer, all under the same key.
        const killers = ((event[2] ?? []) as Struct[]).filter((e) => text(e[0][0]) === 'KillingPlayer').map((e) => e[1] as number);
        kills.push({ time, team: who.player.team, killers });
        deaths.push({
          time, team: who.player.team, hero: who.player.hero, toon: who.player.toon,
          x: Math.round(fixed.PositionX / 4096), y: Math.round(fixed.PositionY / 4096),
          healer: roleOf(who.player.hero) === 'Healer',
        } as Death);
      } else if (name === 'RegenGlobePickedUp' && who) {
        const minute = Math.max(0, Math.floor(time / 60));
        const counts = globes[who.player.team];
        while (counts.length <= minute) counts.push(0);
        counts[minute]++;
      } else if (name === 'GameStart') {
        mapSize = [fixed.MapSizeX / 4096, fixed.MapSizeY / 4096];
      } else if (name === 'JungleCampCapture') {
        camps.push({ time, team: teamIndex(fixed.TeamID), type: text(strings.CampType).replace(' Camp', '') });
      } else if (name === 'TownStructureInit') {
        townTeam.set(ints.TownID, teamIndex(ints.Team));
      } else if (name === 'TownStructureDeath') {
        const team = townTeam.get(ints.TownID);
        if (team !== undefined) forts.push({ time, team, type: text(strings.UnitType).endsWith('L3') ? 'Keep' : 'Fort' });
      } else if (name === 'PeriodicXPBreakdown' || name === 'EndOfGameXPBreakdown') {
        // The last sample is written once per player, so keep one per team and time.
        const team = name === 'EndOfGameXPBreakdown' ? who?.player.team : teamIndex(ints.Team);
        const at = name === 'EndOfGameXPBreakdown' ? time : Math.round(fixed.GameTime / 4096);
        if (team !== undefined && (xp[team].at(-1)?.time ?? -1) < at - 1) {
          const amount = (key: string) => Math.round((fixed[key] ?? 0) / 4096);
          xp[team].push({
            time: at, minion: amount('MinionXP'), creep: amount('CreepXP'), structure: amount('StructureXP'),
            hero: amount('HeroXP'), trickle: amount('TrickleXP'),
          });
        }
      } else if (name === 'BraxisHoldoutMapEventComplete') {
        const team = fixed.TeamOrderProgress >= fixed.TeamChaosProgress ? 0 : 1;
        objectives.push({ time, team, name: 'Zerg wave' });
      } else if (name in OBJECTIVES) {
        const [label, field] = OBJECTIVES[name];
        const team = teamIndex(ints[field] ?? fixed[field]);
        if (team === 0 || team === 1) objectives.push({ time, team, name: label });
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

  const teams = [0, 1].map((team) => {
    const sum: Record<string, number> = {};
    for (const p of players) {
      if (p.team !== team) continue;
      for (const [key, value] of Object.entries(p.stats)) sum[key] = (sum[key] ?? 0) + value;
    }
    return sum;
  });

  // Healers' ability orders per minute. Orders used by three or more players
  // (mount, hearth, attack and so on) are not hero abilities.
  const healers = new Map<number, Healer>(); // by user id
  for (const [user, playerId] of users) {
    const player = byId.get(playerId)?.player;
    if (!player || roleOf(player.hero) !== 'Healer') continue;
    healers.set(user, { team: player.team, hero: player.hero, toon: player.toon, healing: player.stats.Healing ?? 0, casts: [] });
  }
  const addLate = (orders: { loop: number; user: number; ability: number }[], owners: Map<number, Set<number>>) => {
    for (const [user, playerId] of users) {
      const player = byId.get(playerId)?.player;
      // Chromie gets every talent two levels early.
      const unlock = player ? levels[player.team][player.hero === 'Chromie' ? 7 : 9] : undefined;
      if (!player || unlock === undefined) continue;
      const presses = new Map<number, number[]>();
      for (const o of orders) {
        if (o.user !== user || o.loop < startLoop || owners.get(o.ability)!.size > 2) continue;
        presses.set(o.ability, [...(presses.get(o.ability) ?? []), seconds(o.loop)]);
      }
      player.late = [...presses].filter(([, times]) => times[0] >= unlock).map(([link, times]) => {
        const uses: HeroicUse[] = [];
        for (const t of times) {
          if (uses.length && t - uses.at(-1)![0] < 20) continue;
          const after = kills.filter((k) => k.team !== player.team && k.time >= t && k.time <= t + 10);
          uses.push([t, after.filter((k) => k.killers.includes(playerId)).length, after.length]);
        }
        return { link, uses };
      });
    }
  };
  try {
    const orders = abilityOrders(archive.read('replay.game.events'));
    const owners = new Map<number, Set<number>>();
    for (const o of orders) owners.set(o.ability, (owners.get(o.ability) ?? new Set()).add(o.user));
    addLate(orders, owners);
    const last = new Map<string, number>();
    for (const o of orders) {
      const healer = healers.get(o.user);
      if (!healer || owners.get(o.ability)!.size > 2 || o.loop < startLoop) continue;
      const key = `${o.user}/${o.ability}`;
      if (o.loop - (last.get(key) ?? -16) < 16) continue; // repeated presses within a second
      last.set(key, o.loop);
      const minute = Math.floor((o.loop - startLoop) / 16 / 60);
      while (healer.casts.length <= minute) healer.casts.push(0);
      healer.casts[minute]++;
    }
  } catch {
    // A game version whose input log differs: everything else is still usable.
  }

  return {
    healers: [...healers.values()], potions, globesSpawned,
    mapSize, teams, camps, deaths, forts, objectives, xp, globes,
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
