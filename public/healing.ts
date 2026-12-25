// Healing and sustain. Replays only give healing as a total for the whole game,
// so anything about timing comes from globe pickups, deaths and game length.
import { xpAt } from './analysis.ts';
import { fights, healingByMinute } from './inferred.ts';
import { countRole } from './extras.ts';
import { roleOf } from './roles.ts';
import { group, winRate, type Bucket, type Row } from './stats.ts';
import type { View } from './tabs.ts';
import { bars, card, el, lines, number, percent, table, tiles } from './ui.ts';

const sum = (rows: Row[], value: (r: Row) => number) => rows.reduce((t, r) => t + value(r), 0);
const mean = (rows: Row[], value: (r: Row) => number) => (rows.length ? sum(rows, value) / rows.length : 0);
const minutes = (r: Row) => Math.max(1, r.game.duration / 60);
const team = (r: Row, name: string) => r.game.teams[r.me.team][name] ?? 0;
const enemy = (r: Row, name: string) => r.game.teams[1 - r.me.team][name] ?? 0;
const healers = (players: { hero: string }[]) => players.filter((p) => roleOf(p.hero) === 'Healer').length;
const mine = (r: Row) => [r.me, ...r.allies];
const perMinute = (rows: Row[], value: (r: Row) => number) => sum(rows, value) / Math.max(1, sum(rows, minutes));
const inOrder = (buckets: Bucket[]) => buckets.sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));

const LENGTHS = [['<12m', 0, 12], ['12-15', 12, 15], ['15-18', 15, 18], ['18-21', 18, 21], ['21-24', 21, 24], ['24-27', 24, 27], ['27m+', 27, 999]] as const;
const byLength = (rows: Row[]) => LENGTHS.map(([, low, high]) => rows.filter((r) => r.game.duration >= low * 60 && r.game.duration < high * 60));
const MINUTES = Array.from({ length: 25 }, (_, i) => i);
const TEAM_SIZES = [['no healer', 0], ['one healer', 1], ['two or more', 2]] as const;
const healerGroup = (rows: Row[], size: number) => rows.filter((r) => Math.min(2, healers(mine(r))) === size);

function healingLead(r: Row): string | null {
  const theirs = enemy(r, 'Healing');
  const ours = team(r, 'Healing');
  if (!ours && !theirs) return null;
  const ratio = ours / Math.max(1, theirs);
  if (ratio < 0.67) return '1. far less than enemy';
  if (ratio < 0.9) return '2. less than enemy';
  if (ratio <= 1.1) return '3. about the same';
  if (ratio <= 1.5) return '4. more than enemy';
  return '5. far more than enemy';
}

// The healer heroes on one side, with how much they healed.
function healerHeroes(rows: Row[], side: (r: Row) => Row['allies'], minGames: number): string[][] {
  const found = new Map<string, { games: number; wins: number; healing: number; minutes: number }>();
  for (const r of rows) {
    for (const p of side(r)) {
      if (roleOf(p.hero) !== 'Healer') continue;
      const h = found.get(p.hero) ?? { games: 0, wins: 0, healing: 0, minutes: 0 };
      h.games++;
      h.wins += r.me.won ? 1 : 0;
      h.healing += p.stats.Healing ?? 0;
      h.minutes += minutes(r);
      found.set(p.hero, h);
    }
  }
  return [...found].filter(([, h]) => h.games >= minGames).sort((a, b) => b[1].games - a[1].games)
    .map(([hero, h]) => [hero, String(h.games), percent(h.wins / h.games), number(h.healing / h.games), number(h.healing / h.minutes)]);
}

function ownHealing(rows: Row[], minGames: number): string[][] {
  const heroes = group(rows.filter((r) => roleOf(r.me.hero) === 'Healer'), (r) => r.me.hero);
  return heroes.filter((b) => b.games >= minGames).sort((a, b) => b.games - a.games).map((b) => {
    const games = rows.filter((r) => r.me.hero === b.key);
    const stat = (name: string) => (r: Row) => r.me.stats[name] ?? 0;
    const wins = games.filter((r) => r.me.won);
    const losses = games.filter((r) => !r.me.won);
    return [b.key, String(b.games), percent(winRate(b)), number(perMinute(games, stat('Healing'))),
      number(perMinute(wins, stat('Healing'))), number(perMinute(losses, stat('Healing'))),
      number(mean(games, stat('TeamfightHealingDone'))), number(mean(games, stat('ClutchHealsPerformed'))), number(mean(games, stat('Deaths')))];
  });
}

// Your healing per minute on a healer, split into four equal groups of your own games.
function ownQuarters(rows: Row[]): (r: Row) => string | null {
  const rate = (r: Row) => (r.me.stats.Healing ?? 0) / minutes(r);
  const sorted = rows.filter((r) => roleOf(r.me.hero) === 'Healer').map(rate).sort((a, b) => a - b);
  const cuts = [0.25, 0.5, 0.75].map((q) => sorted[Math.floor(sorted.length * q)]);
  const names = ['1. your lowest quarter', '2. below your middle', '3. above your middle', '4. your highest quarter'];
  return (r) => (roleOf(r.me.hero) === 'Healer' ? names[cuts.filter((c) => rate(r) >= c).length] : null);
}

function xpLeadAt(r: Row, second: number): number | null {
  const theirs = xpAt(r.game.xp[1 - r.me.team], second);
  return theirs ? (xpAt(r.game.xp[r.me.team], second) - theirs) / theirs : null;
}

// Regen globes a team picked up before a given minute.
const globesBy = (r: Row, side: number, minute: number) => r.game.globes[side].slice(0, minute).reduce((t, n) => t + n, 0);
const globeLead = (r: Row, minute: number) => globesBy(r, r.me.team, minute) - globesBy(r, 1 - r.me.team, minute);

function globeGroup(r: Row, minute: number): string | null {
  if (r.game.duration < minute * 60) return null;
  const lead = globeLead(r, minute);
  if (lead <= -6) return '1. 6+ behind';
  if (lead < -1) return '2. 2-5 behind';
  if (lead <= 1) return '3. within 1';
  return lead < 6 ? '4. 2-5 ahead' : '5. 6+ ahead';
}

// What followed a globe lead at five minutes, in games that reached ten.
function afterGlobes(rows: Row[], minGames: number): string[][] {
  const reached = rows.filter((r) => r.game.duration >= 600);
  const names = ['1. 6+ behind', '2. 2-5 behind', '3. within 1', '4. 2-5 ahead', '5. 6+ ahead'];
  return names.map((name) => {
    const games = reached.filter((r) => globeGroup(r, 5) === name);
    if (!games.length || games.length < minGames) return [];
    const deaths = (side: (r: Row) => number) => mean(games, (r) => r.game.deaths.filter((d) => d.team === side(r) && d.time >= 300 && d.time < 600).length);
    const leads = games.map((r) => xpLeadAt(r, 600)).filter((x): x is number => x !== null);
    return [name.slice(3), String(games.length), percent(mean(games, (r) => (r.me.won ? 1 : 0))),
      number(deaths((r) => r.me.team)), number(deaths((r) => 1 - r.me.team)),
      leads.length ? percent(leads.reduce((t, x) => t + x, 0) / leads.length) : '-'];
  }).filter((line) => line.length);
}

function globesByMap(rows: Row[], minGames: number): string[][] {
  return group(rows, (r) => r.game.map).filter((b) => b.games >= minGames).sort((a, b) => b.games - a.games).map((b) => {
    const games = rows.filter((r) => r.game.map === b.key && r.game.duration >= 300);
    const win = (of: Row[]) => (of.length >= minGames ? percent(mean(of, (r) => (r.me.won ? 1 : 0))) : '-');
    return [b.key, String(b.games), number(perMinute(games, (r) => team(r, 'RegenGlobes'))),
      win(games.filter((r) => globeLead(r, 5) > 1)), win(games.filter((r) => globeLead(r, 5) < -1))];
  });
}

// "AnaBioticGrenadeAntiHealer" -> "Biotic Grenade Anti Healer"
function talentName(hero: string, id: string): string {
  const prefix = hero.replace(/[^A-Za-z]/g, '');
  const rest = id.startsWith(prefix) && id.length > prefix.length ? id.slice(prefix.length) : id;
  return rest.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
}

function talents(rows: Row[], minGames: number): string[][] {
  const picks = rows.flatMap((r) => r.me.talents.map((talent, tier) => ({ key: `${r.me.hero}|${tier + 1}|${talent}`, won: r.me.won })));
  const found = new Map<string, [number, number]>();
  for (const p of picks) {
    const t = found.get(p.key) ?? [0, 0];
    found.set(p.key, [t[0] + 1, t[1] + (p.won ? 1 : 0)]);
  }
  return [...found].filter(([, [games]]) => games >= minGames)
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([key, [games, wins]]) => {
      const [hero, tier, id] = key.split('|');
      return [hero, tier, talentName(hero, id), String(games), percent(wins / games)];
    });
}

function records(rows: Row[]): string[][] {
  const best = (name: string, value: (r: Row) => number) => {
    let top: Row | undefined;
    for (const r of rows) if (!top || value(r) > value(top)) top = r;
    return top ? [name, number(value(top)), top.me.hero, top.game.map, top.game.mode, new Date(top.game.date).toLocaleDateString()] : [];
  };
  const stat = (name: string) => (r: Row) => r.me.stats[name] ?? 0;
  return [
    best('Most healing by you', stat('Healing')),
    best('Most healing per minute by you', (r) => (r.me.stats.Healing ?? 0) / minutes(r)),
    best('Most self healing by you', stat('SelfHealing')),
    best('Most teamfight healing by you', stat('TeamfightHealingDone')),
    best('Most clutch heals by you', stat('ClutchHealsPerformed')),
    best('Most healing by your team', (r) => team(r, 'Healing')),
    best('Most healing by an enemy team', (r) => enemy(r, 'Healing')),
    best('Most globes by you', stat('RegenGlobes')),
  ].filter((line) => line.length);
}

export function healing(v: View): HTMLElement[] {
  const rows = v.rows;
  const wins = rows.filter((r) => r.me.won);
  const losses = rows.filter((r) => !r.me.won);
  const min = v.minGames;
  const bar = (title: string, key: (r: Row) => string | null, note = '') =>
    bars(title, inOrder(group(rows, key)), min, undefined, note);
  const atLeast = (games: Row[], value: (games: Row[]) => number) => (games.length >= min ? value(games) : null);
  const onHealer = rows.filter((r) => roleOf(r.me.hero) === 'Healer');

  const globes = (games: Row[]) => MINUTES.map((m) => {
    const played = games.filter((r) => r.game.duration >= (m + 1) * 60);
    return atLeast(played, (p) => mean(p, (r) => r.game.globes[r.me.team][m] ?? 0));
  });
  const deaths = (games: Row[]) => MINUTES.map((m) => {
    const played = games.filter((r) => r.game.duration >= (m + 1) * 60);
    return atLeast(played, (p) => mean(p, (r) => r.game.deaths.filter((d) => d.team === r.me.team && d.time >= m * 60 && d.time < (m + 1) * 60).length));
  });
  const minuteLabels = MINUTES.map((m) => `${m + 1}m`);
  const lengthLabels = LENGTHS.map(([label]) => label);

  const note = card('How sure is this?', true,
    'Recorded: everything not marked otherwise comes straight from the replay. Worked out: “(worked out)” applies a rule of ours to recorded times, such as what counts as one fight. Estimate: “(estimate)” or “(inferred)” is a guess the replay cannot confirm.');
  if (!rows.some((r) => team(r, 'Healing'))) note.append(el('div', 'muted', 'No healing in these games.'));

  return [
    tiles([
      ['Healing by your teams', number(sum(rows, (r) => team(r, 'Healing')))],
      ['Healing by you', number(sum(rows, (r) => r.me.stats.Healing ?? 0))],
      ['Your games on a healer', `${onHealer.length.toLocaleString()} (${percent(onHealer.length / Math.max(1, rows.length))})`],
      ['Win rate on a healer', percent(mean(onHealer, (r) => (r.me.won ? 1 : 0)))],
      ['Clutch heals by you', number(sum(rows, (r) => r.me.stats.ClutchHealsPerformed ?? 0))],
      ['Games with no healer', number(healerGroup(rows, 0).length)],
      ['Games with 2+ healers', number(healerGroup(rows, 2).length)],
    ]),
    note,
    bar('Healers on your team', (r) => countRole(mine(r), 'Healer')),
    bar('Healers on the enemy team', (r) => countRole(r.enemies, 'Healer')),
    bar('Healers: yours against theirs', (r) => `${Math.min(2, healers(mine(r)))} against ${Math.min(2, healers(r.enemies))}`, '2 means two or more.'),
    bar('Team healing compared with the enemy', healingLead),
    bar('Healing compared, by game length', (r) => {
      const ours = team(r, 'Healing');
      const theirs = enemy(r, 'Healing');
      const length = r.game.duration < 900 ? '1. under 15 min' : r.game.duration < 1320 ? '2. 15-22 min' : '3. over 22 min';
      return ours === theirs ? null : `${length}: ${ours > theirs ? 'more' : 'less'}`;
    }),
    bar('Your healing on a healer', ownQuarters(rows), 'Healing per minute, against your own other healer games.'),
    bar('Self healing compared with the enemy', (r) => (team(r, 'SelfHealing') > enemy(r, 'SelfHealing') ? 'your team healed itself more' : 'enemy healed itself more')),
    bar('Protection given to allies', (r) => {
      const d = team(r, 'ProtectionGivenToAllies') - enemy(r, 'ProtectionGivenToAllies');
      return d === 0 ? null : d > 0 ? 'your team gave more' : 'enemy gave more';
    }, 'Shields and armour given to teammates.'),
    bar('Regen globes compared with the enemy', (r) => {
      const d = team(r, 'RegenGlobes') - enemy(r, 'RegenGlobes');
      return d < -10 ? '1. 11+ fewer' : d < 0 ? '2. 1-10 fewer' : d === 0 ? '3. equal' : d <= 10 ? '4. 1-10 more' : '5. 11+ more';
    }),
    card('Regen globes and how games went', true, 'Globes often follow from already winning a lane or fight, so the early leads say the most.'),
    bar('Globe lead after 3 minutes', (r) => globeGroup(r, 3), 'Your team’s pickups minus the enemy’s.'),
    bar('Globe lead after 5 minutes', (r) => globeGroup(r, 5)),
    bar('Globe lead after 10 minutes', (r) => globeGroup(r, 10), 'By now the winning side also controls more of the map.'),
    table('What followed a globe lead at 5 minutes', ['Globes at 5 min', 'Games', 'Win', 'Your deaths, 5-10 min', 'Enemy deaths, 5-10 min', 'XP lead at 10 min'], afterGlobes(rows, min)),
    table('Globes by map', ['Map', 'Games', 'Team globes/min', 'Win when ahead at 5 min', 'Win when behind at 5 min'], globesByMap(rows, min)),
    lines('Win rate by game length and healers', lengthLabels, TEAM_SIZES.map(([name, size]) => ({
      name, values: byLength(healerGroup(rows, size)).map((games) => atLeast(games, (g) => mean(g, (r) => (r.me.won ? 1 : 0)))),
    })), percent, 'Does going without a healer work better early?'),
    lines('Team healing per minute by game length', lengthLabels, [
      { name: 'games you won', values: byLength(wins).map((games) => atLeast(games, (g) => perMinute(g, (r) => team(r, 'Healing')))) },
      { name: 'games you lost', values: byLength(losses).map((games) => atLeast(games, (g) => perMinute(g, (r) => team(r, 'Healing')))) },
    ], number, 'Where longer games sit higher, more of the healing comes late.'),
    lines('Your team: globes picked up in each minute', minuteLabels, [
      { name: 'games you won', values: globes(wins) },
      { name: 'games you lost', values: globes(losses) },
    ], number, 'Globe pickups are timed in the replay.'),
    lines('Your team: deaths in each minute, by healers', minuteLabels,
      TEAM_SIZES.map(([name, size]) => ({ name, values: deaths(healerGroup(rows, size)) })), number),
    table('Your healing per healer hero', ['Hero', 'Games', 'Win', 'Healing/min', 'In wins', 'In losses', 'Teamfight healing', 'Clutch heals', 'Deaths'], ownHealing(rows, min)),
    table('Healers on your team (not you)', ['Hero', 'Games', 'Your win rate', 'Healing per game', 'Healing/min'], healerHeroes(rows, (r) => r.allies, min)),
    table('Healers you played against', ['Hero', 'Games', 'Your win rate', 'Healing per game', 'Healing/min'], healerHeroes(rows, (r) => r.enemies, min)),
    card('Healer deaths', true, 'A fight here means three or more deaths, each within 15 seconds of the one before.'),
    ...fights(rows, min),
    card('Healing over time', true, 'Replays never say when healing happened. The estimate takes each healer’s end total and spreads it over the minutes they used hero abilities, weighted up by team level. Damage abilities count too, and passive healing, misses, overhealing and talents are not seen.'),
    ...healingByMinute(rows, min),
    card('Potions, globes and talents', true, 'A potion that vanishes in under 9.5 seconds was most likely drunk; the replay does not say why it vanished. Talent lists include talents that have nothing to do with healing.'),
    bar('Share of all regen globes your team picked up', (r) => {
      if (!r.game.globesSpawned) return null;
      const share = team(r, 'RegenGlobes') / r.game.globesSpawned;
      return share < 0.35 ? '1. under 35%' : share < 0.45 ? '2. 35-45%' : share < 0.55 ? '3. 45-55%' : '4. 55% or more';
    }),
    bar('Deckard potions drunk quickly (inferred)', (r) => {
      const p = r.game.potions[r.me.team];
      if (p.thrown < 5) return null;
      const share = p.quick / p.thrown;
      return share < 0.4 ? '1. under 40%' : share < 0.6 ? '2. 40-60%' : '3. over 60%';
    }, 'Your team’s potions, in games with at least five.'),
    bar('Your end-of-game healing awards', (r) => r.me.stats.EndOfMatchAwardMostHealingBoolean ? 'Most healing'
      : r.me.stats.EndOfMatchAwardClutchHealerBoolean ? 'Clutch healer'
      : r.me.stats.EndOfMatchAwardMostProtectionBoolean ? 'Most protection' : null),
    table('Your talents on healer heroes', ['Hero', 'Tier', 'Talent', 'Games', 'Win'], talents(onHealer, min)),
    table('Healing records', ['Record', 'Value', 'Your hero', 'Map', 'Mode', 'Date'], records(rows)),
  ];
}
