// What each tab of the dashboard shows.
import { aftermath, difference, differenceBucket, fight, fightResult, finalXp, leadBucket, minuteBucket, xpLead, XP_SOURCES } from './analysis.ts';
import { biggestLead, countRole, deathBucket, sessionBucket, timeOfDay, weekday, type Context } from './extras.ts';
import type { MapImage } from './types.ts';
import { heroics } from './heroics.ts';
import { healing } from './healing.ts';
import { progress } from './progress.ts';
import { DIMENSIONS, firstToLevel, group, levelLead, winRate } from './stats.ts';
import type { Bucket, Dimension, Filters, Row } from './stats.ts';
import { bars, card, clock, el, heatmap, lines, number, percent, table, tiles } from './ui.ts';

export interface View {
  rows: Row[]; // after filtering
  earlier: Row[]; // same filters, but from before the chosen start date
  from: number | null;
  maps: Record<string, MapImage>;
  filters: Filters;
  context: Map<Row, Context>;
  minGames: number;
  sortBy: 'games' | 'best' | 'worst';
  side: 'all' | 'me' | 'team' | 'enemy'; // whose deaths the heatmaps show
  pick: (dimension: Dimension, value: string) => void;
  setSide: (side: View['side']) => void;
}

const sum = (rows: Row[], value: (r: Row) => number) => rows.reduce((t, r) => t + value(r), 0);
const mean = (rows: Row[], value: (r: Row) => number) => (rows.length ? sum(rows, value) / rows.length : 0);
const share = (rows: Row[], test: (r: Row) => boolean) => (rows.length ? rows.filter(test).length / rows.length : 0);
const stat = (name: string) => (r: Row) => r.me.stats[name] ?? 0;
const team = (name: string) => (r: Row) => r.game.teams[r.me.team][name] ?? 0;
const enemy = (name: string) => (r: Row) => r.game.teams[1 - r.me.team][name] ?? 0;
const inOrder = (buckets: Bucket[]) => buckets.sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
const MINUTES = Array.from({ length: 25 }, (_, i) => i + 1);

const by = (v: View, title: string, key: (r: Row) => string | string[] | null, note = '') =>
  bars(title, inOrder(group(v.rows, key)), v.minGames, undefined, note);

function ranked(v: View, title: string, dimension: Dimension, filter: (b: Bucket) => boolean = () => true): HTMLElement {
  let buckets = group(v.rows, DIMENSIONS[dimension]).filter(filter);
  if (v.sortBy === 'games') buckets.sort((a, b) => b.games - a.games);
  else {
    const direction = v.sortBy === 'best' ? -1 : 1;
    buckets = buckets.filter((b) => b.games >= v.minGames).sort((a, b) => direction * (winRate(a) - winRate(b)));
  }
  return bars(title, buckets, v.minGames, (key) => v.pick(dimension, key));
}

// Monthly win rate as columns above or below 50%.
function trend(v: View): HTMLElement {
  const months = inOrder(group(v.rows, (r) => new Date(r.game.date).toISOString().slice(0, 7)));
  const node = card('Win rate by month (above or below 50%)', true);
  const chart = el('div', 'trend');
  const scale = Math.max(0.1, ...months.filter((b) => b.games >= v.minGames).map((b) => Math.abs(winRate(b) - 0.5)));
  for (const b of months) {
    const column = el('div', `month${b.games < v.minGames ? ' weak' : ''}`);
    column.title = `${b.key}: ${percent(winRate(b))} of ${b.games} games`;
    const fill = el('i', winRate(b) >= 0.5 ? 'up' : 'down');
    fill.style.height = `${Math.min(1, Math.abs(winRate(b) - 0.5) / scale) * 50}%`;
    column.append(fill);
    chart.append(column);
  }
  const box = el('div', 'trend-box');
  box.append(chart);
  const axis = el('div', 'axis muted');
  axis.append(el('span', '', months[0]?.key), el('span', '', `scale: 50% ± ${percent(scale)}`), el('span', '', months.at(-1)?.key));
  node.append(box, axis);
  return node;
}

function streak(rows: Row[], won: boolean): number {
  let now = 0;
  let max = 0;
  for (const r of rows) {
    now = r.me.won === won ? now + 1 : 0;
    max = Math.max(max, now);
  }
  return max;
}

// For each number on the score screen: how it differs between wins and losses.
function factors(v: View): HTMLElement {
  const measures: [string, (r: Row) => number, (r: Row) => number][] = [
    ['Hero damage', team('HeroDamage'), enemy('HeroDamage')],
    ['Siege damage', team('SiegeDamage'), enemy('SiegeDamage')],
    ['Structure damage', team('StructureDamage'), enemy('StructureDamage')],
    ['Minion damage', team('MinionDamage'), enemy('MinionDamage')],
    ['Healing', team('Healing'), enemy('Healing')],
    ['Self healing', team('SelfHealing'), enemy('SelfHealing')],
    ['Damage taken', team('DamageTaken'), enemy('DamageTaken')],
    ['XP contribution', team('ExperienceContribution'), enemy('ExperienceContribution')],
    ['Takedowns', team('Takedowns'), enemy('Takedowns')],
    ['Deaths', team('Deaths'), enemy('Deaths')],
    ['Time spent dead (s)', team('TimeSpentDead'), enemy('TimeSpentDead')],
    ['Outnumbered deaths', team('OutnumberedDeaths'), enemy('OutnumberedDeaths')],
    ['Merc camps', team('MercCampCaptures'), enemy('MercCampCaptures')],
    ['Watch towers', team('WatchTowerCaptures'), enemy('WatchTowerCaptures')],
    ['Regen globes', team('RegenGlobes'), enemy('RegenGlobes')],
    ['Stun time (s)', team('TimeStunningEnemyHeroes'), enemy('TimeStunningEnemyHeroes')],
    ['Root time (s)', team('TimeRootingEnemyHeroes'), enemy('TimeRootingEnemyHeroes')],
    ['Silence time (s)', team('TimeSilencingEnemyHeroes'), enemy('TimeSilencingEnemyHeroes')],
    ['Crowd control time (s)', team('TimeCCdEnemyHeroes'), enemy('TimeCCdEnemyHeroes')],
    ['Clutch heals', team('ClutchHealsPerformed'), enemy('ClutchHealsPerformed')],
    ['Escapes', team('EscapesPerformed'), enemy('EscapesPerformed')],
    ['Teamfight hero damage', team('TeamfightHeroDamage'), enemy('TeamfightHeroDamage')],
    ['Teamfight healing', team('TeamfightHealingDone'), enemy('TeamfightHealingDone')],
    ['Time on fire (s)', team('OnFireTimeOnFire'), enemy('OnFireTimeOnFire')],
  ];
  const wins = v.rows.filter((r) => r.me.won);
  const losses = v.rows.filter((r) => !r.me.won);
  const lines_ = measures.map(([name, mine, theirs]) => {
    const more = v.rows.filter((r) => mine(r) > theirs(r));
    const fewer = v.rows.filter((r) => mine(r) < theirs(r));
    const a = share(more, (r) => r.me.won);
    const b = share(fewer, (r) => r.me.won);
    return { gap: Math.abs(a - b), cells: [name, percent(a), percent(b), `${Math.round((a - b) * 100)}`, number(mean(wins, mine)), number(mean(losses, mine))] };
  }).sort((a, b) => b.gap - a.gap);
  return table('What separates wins from losses (whole team)',
    ['Measure', 'Win when more than enemy', 'Win when less', 'Gap (points)', 'Your team, wins', 'Your team, losses'],
    lines_.map((l) => l.cells), 'Sorted by the size of the gap. A gap shows the two go together, not that one causes the other.');
}

function overview(v: View): HTMLElement[] {
  const wins = share(v.rows, (r) => r.me.won);
  return [
    tiles([
      ['Games', v.rows.length.toLocaleString()],
      ['Win rate', percent(wins)],
      ['Takedowns per death', (sum(v.rows, stat('Takedowns')) / Math.max(1, sum(v.rows, stat('Deaths')))).toFixed(1)],
      ['Avg game length', clock(mean(v.rows, (r) => r.game.duration))],
      ['Hours played', number(sum(v.rows, (r) => r.game.duration) / 3600)],
      ['Longest win streak', String(streak(v.rows, true))],
      ['Longest losing streak', String(streak(v.rows, false))],
      ['MVP', percent(mean(v.rows, stat('EndOfMatchAwardMVPBoolean')))],
    ]),
    trend(v),
    ranked(v, 'Game modes', 'mode'),
    ranked(v, 'Maps', 'map'),
    by(v, 'Game length', DIMENSIONS.length),
    factors(v),
  ];
}

function heroes(v: View): HTMLElement[] {
  const stats = ['SoloKill', 'Assists', 'Deaths', 'HeroDamage', 'SiegeDamage', 'Healing', 'DamageTaken', 'ExperienceContribution'];
  const averages = group(v.rows, DIMENSIONS.hero).sort((a, b) => b.games - a.games).map((b) => {
    const games = v.rows.filter((r) => r.me.hero === b.key);
    return [b.key, String(b.games), percent(winRate(b)), ...stats.map((name) => number(mean(games, stat(name))))];
  });
  const hero = v.filters.hero;
  return [
    ...(hero ? [by(v, `Talents on ${hero}`, (r) => r.me.talents.map((t, i) => `${i + 1}. ${t.replace(hero.replace(/\W/g, ''), '')}`))] : []),
    ranked(v, 'Your heroes', 'hero'),
    ranked(v, 'Matchups: win rate against', 'enemy'),
    ranked(v, 'Win rate playing with', 'ally'),
    ranked(v, 'Roles', 'role'),
    by(v, 'Healers on your team', (r) => countRole([r.me, ...r.allies], 'Healer')),
    by(v, 'Tanks on your team', (r) => countRole([r.me, ...r.allies], 'Tank')),
    by(v, 'Tanks on the enemy team', (r) => countRole(r.enemies, 'Tank')),
    by(v, 'Melee assassins on your team', (r) => countRole([r.me, ...r.allies], 'Melee Assassin')),
    table('Your averages per hero', ['Hero', 'Games', 'Win', 'Kills', 'Assists', 'Deaths', 'Hero dmg', 'Siege dmg', 'Healing', 'Dmg taken', 'XP'], averages, 'Click a heading to sort.'),
  ];
}

function habits(v: View): HTMLElement[] {
  const of = (r: Row) => v.context.get(r)!;
  return [
    ranked(v, 'Teammates', 'teammate', (b) => b.games >= 5),
    by(v, 'Regular teammates with you (20+ games together)', (r) => `${of(r).regulars} regulars`),
    by(v, 'Time of day', (r) => timeOfDay(r.game.date)),
    by(v, 'Day of the week', (r) => weekday(r.game.date)),
    by(v, 'How far into a session', (r) => sessionBucket(of(r).session), 'A session ends after an hour without a game.'),
    by(v, 'After a win or a loss (same session)', (r) => of(r).previous && `after a ${of(r).previous}`),
  ];
}

function xp(v: View): HTMLElement[] {
  const wins = v.rows.filter((r) => r.me.won);
  const losses = v.rows.filter((r) => !r.me.won);
  // The first minute has too little XP for a percentage to mean anything.
  const minutes = MINUTES.slice(1);
  const labels = minutes.map((m) => `${m}m`);
  const average = (rows: Row[], value: (r: Row, second: number) => number | null) => minutes.map((m) => {
    const found = rows.map((r) => value(r, m * 60)).filter((n) => n !== null);
    return found.length >= v.minGames ? found.reduce((a, b) => a + b, 0) / found.length : null;
  });
  const buckets = ['1. behind 20%+', '2. behind 10-20%', '3. behind 3-10%', '4. even', '5. ahead 3-10%', '6. ahead 10-20%', '7. ahead 20%+'];
  const curves = [5, 10, 15, 20].map((minute) => {
    const found = group(v.rows, (r) => {
      const lead = xpLead(r, minute * 60);
      return lead === null ? null : leadBucket(lead);
    });
    return {
      name: `at ${minute} min`,
      values: buckets.map((key) => {
        const b = found.find((f) => f.key === key);
        return b && b.games >= v.minGames ? winRate(b) : null;
      }),
    };
  });
  const sources = XP_SOURCES.map((source) => {
    const mine = (r: Row) => finalXp(r, r.me.team, source) / Math.max(1, r.game.duration / 60);
    const theirs = (r: Row) => finalXp(r, 1 - r.me.team, source) / Math.max(1, r.game.duration / 60);
    return [source, number(mean(wins, mine)), number(mean(losses, mine)),
      percent(share(v.rows.filter((r) => mine(r) > theirs(r)), (r) => r.me.won))];
  });
  const sourceName = { minion: 'minions', creep: 'mercenaries', structure: 'structures', hero: 'hero kills', trickle: 'passive' };
  return [
    lines('Win rate by XP lead', ['<-20%', '-20..-10', '-10..-3', 'even', '+3..10', '+10..20', '>20%'], curves, percent, 'How often you win at each size of XP lead, at four moments.'),
    lines('Average XP lead over the game', labels, [
      { name: 'games you won', values: average(wins, xpLead) },
      { name: 'games you lost', values: average(losses, xpLead) },
    ], percent),
    table('XP sources', ['Source', 'Per minute in wins', 'Per minute in losses', 'Win rate when you got more of it'],
      sources.map(([source, ...rest]) => [sourceName[source as keyof typeof sourceName], ...rest])),
    ...[5, 10, 15, 20].map((m) => by(v, `XP lead at ${m} min`, (r) => {
      const lead = xpLead(r, m * 60);
      return lead === null ? null : leadBucket(lead);
    })),
    by(v, 'Level lead during the game', (r) => [5, 10, 15, 20].flatMap((m) => {
      const lead = levelLead(r, m);
      return lead ? [`${String(m).padStart(2, '0')} min: ${lead}`] : [];
    })),
    by(v, 'First team to a talent tier', (r) => [4, 7, 10, 13, 16, 20].flatMap((level) => {
      const first = firstToLevel(r, level);
      return first ? [`Lvl ${level}: ${first}`] : [];
    })),
    by(v, 'Comebacks and thrown leads', (r) => [
      biggestLead(r, 1 - r.me.team) >= 3 ? 'were 3+ levels behind' : null,
      biggestLead(r, r.me.team) >= 3 ? 'were 3+ levels ahead' : null,
    ].filter((key) => key !== null)),
  ];
}

const CAMP_TYPES = ['Siege', 'Bruiser', 'Boss', 'Doubloons'];

function camps(v: View): HTMLElement[] {
  const rows = v.rows;
  const mine = (type: string) => (r: Row) => r.game.camps.filter((c) => c.type === type && c.team === r.me.team).length;
  const theirs = (type: string) => (r: Row) => r.game.camps.filter((c) => c.type === type && c.team !== r.me.team).length;
  const types = CAMP_TYPES.filter((type) => rows.some((r) => r.game.camps.some((c) => c.type === type)));
  const totals = types.map((type) => {
    const played = rows.filter((r) => r.game.camps.some((c) => c.type === type));
    return [type, number(sum(rows, mine(type))), number(sum(rows, theirs(type))), number(mean(played, mine(type))), number(mean(played, theirs(type)))];
  });
  const effects = types.flatMap((type) => [true, false].map((ours) => {
    const a = aftermath(rows, type, ours);
    return [`${type} by ${ours ? 'your team' : 'enemy'}`, number(a.captures), `${a.xpSwing > 0 ? '+' : ''}${a.xpSwing.toFixed(1)}`,
      percent(a.fortsTaken), percent(a.fortsLost), percent(a.captures ? a.wins / a.captures : 0)];
  }));
  const first = (r: Row, type?: string) => r.game.camps.find((c) => !type || c.type === type);
  const side = (r: Row, teamNumber: number) => (teamNumber === r.me.team ? 'your team' : 'enemy');
  const bosses = (r: Row) => r.game.camps.filter((c) => c.type === 'Boss');
  return [
    tiles([
      ['Bosses your team took', number(sum(rows, mine('Boss')))],
      ['Bosses enemies took', number(sum(rows, theirs('Boss')))],
      ['Siege camps: you / them', `${number(sum(rows, mine('Siege')))} / ${number(sum(rows, theirs('Siege')))}`],
      ['Bruiser camps: you / them', `${number(sum(rows, mine('Bruiser')))} / ${number(sum(rows, theirs('Bruiser')))}`],
    ]),
    table('What happens in the 2 minutes after a capture',
      ['Capture', 'Times', 'XP lead change (points)', 'Enemy fort/keep fell', 'Your fort/keep fell', 'Your win rate'], effects,
      'Includes everything that happened in those 2 minutes, not only what the camp caused. Replays have no structure damage over time, so forts and keeps destroyed stand in for it.'),
    table('Captures in total and per game', ['Camp', 'Your team', 'Enemy', 'Yours per game', 'Enemy per game'], totals),
    ...types.map((type) => by(v, `${type} camps: yours minus theirs`, (r) =>
      r.game.camps.some((c) => c.type === type) ? differenceBucket(difference(r, r.game.camps.filter((c) => c.type === type))) : null)),
    by(v, 'Who took the first camp', (r) => (first(r) ? side(r, first(r)!.team) : null)),
    by(v, 'Who took the first boss', (r) => (first(r, 'Boss') ? side(r, first(r, 'Boss')!.team) : null)),
    by(v, 'When the first boss was taken', (r) => {
      const boss = first(r, 'Boss');
      return boss ? `${minuteBucket(boss.time)}, ${side(r, boss.team)}` : null;
    }),
    by(v, 'When your team took its first camp', (r) => {
      const camp = r.game.camps.find((c) => c.team === r.me.team);
      return camp ? minuteBucket(camp.time, 2) : null;
    }),
    by(v, 'Fights around a boss capture', (r) => bosses(r).map((b) =>
      `${b.team === r.me.team ? 'your boss' : 'enemy boss'}: ${fightResult(r, b.time)}`),
      'Deaths from 45 s before to 15 s after the capture. Counted once per capture.'),
  ];
}

function objectives(v: View): HTMLElement[] {
  const names = [...new Set(v.rows.flatMap((r) => r.game.objectives.map((o) => o.name)))].sort();
  const fortsDown = (r: Row, minute: number) => r.game.forts.filter((f) => f.time <= minute * 60);
  // A fort belongs to the team that lost it, so flip the sign.
  const fortLead = (r: Row, minute: number) => -difference(r, fortsDown(r, minute));
  const side = (r: Row, teamNumber: number) => (teamNumber === r.me.team ? 'your team' : 'enemy');
  const firstFall = (type: 'Fort' | 'Keep') => (r: Row) => {
    const found = r.game.forts.find((f) => f.type === type);
    return found ? (found.team === r.me.team ? 'you lost it' : 'enemy lost it') : null;
  };
  const effect = names.map((name) => {
    let count = 0;
    let swing = 0;
    let forts = 0;
    for (const r of v.rows) {
      for (const o of r.game.objectives) {
        if (o.name !== name || o.team !== r.me.team) continue;
        const before = xpLead(r, o.time);
        const after = xpLead(r, Math.min(o.time + 120, r.game.duration));
        if (before === null || after === null) continue;
        count++;
        swing += (after - before) * 100;
        if (r.game.forts.some((f) => f.team !== r.me.team && f.time > o.time && f.time <= o.time + 120)) forts++;
      }
    }
    return [name, number(count), count ? `${swing > 0 ? '+' : ''}${(swing / count).toFixed(1)}` : '-', count ? percent(forts / count) : '-'];
  });
  return [
    table('In the 2 minutes after your team wins an objective', ['Objective', 'Times', 'XP lead change (points)', 'Enemy fort/keep fell'], effect),
    ...names.map((name) => by(v, `${name}: yours minus theirs`, (r) => {
      const events = r.game.objectives.filter((o) => o.name === name);
      return events.length ? differenceBucket(difference(r, events)) : null;
    })),
    by(v, 'Who got the first objective', (r) => (r.game.objectives[0] ? side(r, r.game.objectives[0].team) : null)),
    by(v, 'First fort', firstFall('Fort')),
    by(v, 'First keep', firstFall('Keep')),
    ...[5, 10, 15].map((m) => by(v, `Fort and keep lead at ${m} min`, (r) =>
      r.game.duration >= m * 60 ? differenceBucket(fortLead(r, m)) : null)),
  ];
}

function deaths(v: View): HTMLElement[] {
  const rows = v.rows;
  const wins = rows.filter((r) => r.me.won);
  const losses = rows.filter((r) => !r.me.won);
  const perGame = (games: Row[], mine: boolean) => MINUTES.map((m) => {
    const played = games.filter((r) => r.game.duration >= m * 60);
    return played.length >= v.minGames
      ? mean(played, (r) => r.game.deaths.filter((d) => (d.team === r.me.team) === mine && d.time > (m - 1) * 60 && d.time <= m * 60).length)
      : null;
  });
  const labels = MINUTES.map((m) => `${m}m`);
  const show = {
    all: () => true,
    me: (d: Row['game']['deaths'][number]) => d.mine === true,
    team: (d: Row['game']['deaths'][number], r: Row) => d.team === r.me.team,
    enemy: (d: Row['game']['deaths'][number], r: Row) => d.team !== r.me.team,
  }[v.side];
  const byMap = new Map<string, Row[]>();
  for (const r of rows) byMap.set(r.game.map, [...(byMap.get(r.game.map) ?? []), r]);
  const maps = [...byMap].filter(([, games]) => games.some((r) => r.game.deaths.length))
    .sort((a, b) => b[1].length - a[1].length).map(([map, games]) => {
    const points = games.flatMap((r) => r.game.deaths.filter((d) => show(d, r)));
    return heatmap(map, points, games[0].game.mapSize, `${games.length} games, ${points.length.toLocaleString()} deaths`, v.maps[map]);
  });
  const chooser = el('div', 'chooser wide');
  chooser.append(el('h2', '', 'Death heatmaps'));
  for (const [key, label] of [['all', 'Everyone'], ['me', 'Only me'], ['team', 'My team'], ['enemy', 'Enemy team']] as const) {
    const button = el('button', v.side === key ? 'active' : '', label);
    button.onclick = () => v.setSide(key);
    chooser.append(button);
  }
  chooser.append(el('span', 'muted', 'Yellow means most deaths, red fewer. North is up. Click a map to enlarge it.'));
  const grid = el('div', 'maps wide');
  grid.append(...maps);
  return [
    tiles([
      ['Your deaths', number(sum(rows, stat('Deaths')))],
      ['Your deaths per game', number(mean(rows, stat('Deaths')))],
      ['Games without dying', percent(share(rows, (r) => r.me.stats.Deaths === 0))],
      ['Hours spent dead', number(sum(rows, stat('TimeSpentDead')) / 3600)],
      ['All heroes killed in these games', number(sum(rows, (r) => r.game.deaths.length))],
    ]),
    lines('Your team: deaths per game in each minute', labels, [
      { name: 'games you won', values: perGame(wins, true) },
      { name: 'games you lost', values: perGame(losses, true) },
    ], number),
    lines('Enemy team: deaths per game in each minute', labels, [
      { name: 'games you won', values: perGame(wins, false) },
      { name: 'games you lost', values: perGame(losses, false) },
    ], number),
    by(v, 'Your deaths in the game', (r) => (r.me.stats.Deaths === undefined ? null : deathBucket(r.me.stats.Deaths))),
    by(v, 'Kill lead: enemy deaths minus yours', (r) => {
      const n = (r.game.teams[1 - r.me.team].Deaths ?? 0) - (r.game.teams[r.me.team].Deaths ?? 0);
      return n <= -8 ? '1. 8+ behind' : n < -2 ? '2. 3-7 behind' : n <= 2 ? '3. within 2' : n < 8 ? '4. 3-7 ahead' : '5. 8+ ahead';
    }),
    by(v, 'First blood', (r) => (r.game.firstBlood === null ? null : r.game.firstBlood === r.me.team ? 'My team' : 'Enemy team')),
    by(v, 'Big fights (4+ deaths within 30 s)', (r) => {
      const seen: string[] = [];
      let until = -999;
      for (const d of r.game.deaths) {
        if (d.time <= until) continue;
        const { mine, theirs } = fight(r, d.time, 0, 30);
        if (mine + theirs < 4) continue;
        until = d.time + 30;
        seen.push(mine === theirs ? 'even' : mine < theirs ? 'you won the fight' : 'you lost the fight');
      }
      return seen;
    }, 'Counted once per fight, so long games weigh more.'),
    chooser,
    grid,
  ];
}

function records(v: View): HTMLElement[] {
  const rows = v.rows;
  const best = (name: string, value: (r: Row) => number | null, format: (n: number) => string = number) => {
    let top: Row | undefined;
    let record = -Infinity;
    for (const r of rows) {
      const n = value(r);
      if (n !== null && n > record) [top, record] = [r, n];
    }
    return top ? [name, format(record), top.me.hero, top.game.map, top.game.mode, new Date(top.game.date).toLocaleDateString()] : null;
  };
  const field = (name: string) => (r: Row) => r.me.stats[name] ?? null;
  const found = [
    best('Most takedowns', field('Takedowns')),
    best('Most solo kills', field('SoloKill')),
    best('Most assists', field('Assists')),
    best('Most deaths', field('Deaths')),
    best('Longest kill streak', field('HighestKillStreak')),
    best('Most hero damage', field('HeroDamage')),
    best('Most siege damage', field('SiegeDamage')),
    best('Most structure damage', field('StructureDamage')),
    best('Most healing', field('Healing')),
    best('Most damage taken', field('DamageTaken')),
    best('Most XP contribution', field('ExperienceContribution')),
    best('Most regen globes', field('RegenGlobes')),
    best('Longest time dead', field('TimeSpentDead'), clock),
    best('Longest game', (r) => r.game.duration, clock),
    best('Fastest win', (r) => (r.me.won ? -r.game.duration : null), (n) => clock(-n)),
    best('Biggest comeback', (r) => (r.me.won ? biggestLead(r, 1 - r.me.team) : null), (n) => `${n} levels behind`),
    best('Biggest lead thrown', (r) => (r.me.won ? null : biggestLead(r, r.me.team)), (n) => `${n} levels ahead`),
    best('Bloodiest game', (r) => r.game.deaths.length, (n) => `${n} deaths`),
    best('Most camps by your team', (r) => r.game.camps.filter((c) => c.team === r.me.team).length),
    best('Most bosses in one game', (r) => r.game.camps.filter((c) => c.type === 'Boss').length),
  ].filter((line) => line !== null);
  return [
    tiles([
      ['Forts and keeps you destroyed', number(sum(rows, (r) => r.game.forts.filter((f) => f.team !== r.me.team).length))],
      ['Forts and keeps you lost', number(sum(rows, (r) => r.game.forts.filter((f) => f.team === r.me.team).length))],
      ['Camps your team captured', number(sum(rows, (r) => r.game.camps.filter((c) => c.team === r.me.team).length))],
      ['Regen globes you picked up', number(sum(rows, stat('RegenGlobes')))],
      ['Your total hero damage', number(sum(rows, stat('HeroDamage')))],
      ['Your total healing', number(sum(rows, stat('Healing')))],
      ['Your total takedowns', number(sum(rows, stat('Takedowns')))],
      ['Comeback wins (3+ levels down)', number(rows.filter((r) => r.me.won && biggestLead(r, 1 - r.me.team) >= 3).length)],
    ]),
    table('Personal records', ['Record', 'Value', 'Hero', 'Map', 'Mode', 'Date'], found),
  ];
}

export const TABS = {
  Overview: overview,
  Progress: (v: View) => progress(v.rows, v.earlier, v.from, v.minGames),
  'Heroes & matchups': heroes,
  'Teammates & habits': habits,
  Healing: healing,
  Heroics: heroics,
  'XP & tempo': xp,
  'Camps & bosses': camps,
  'Objectives & structures': objectives,
  'Deaths & fights': deaths,
  'Records & facts': records,
};
