export interface Player {
  name: string;
  toon: string;
  hero: string;
  team: number;
  won: boolean;
  stats: Record<string, number>;
  talents: string[];
  late?: { link: number; uses: HeroicUse[] }[]; // abilities first used after level 10 (server only)
}

export interface Game {
  date: number; // ms since 1970
  map: string;
  mode: string;
  build: number;
  duration: number; // seconds
  players: Player[];
  levels: number[][]; // per team: second at which each level was reached
  firstBlood: number | null; // team
  mapSize: [number, number];
  teams: Record<string, number>[]; // per team: every score-screen stat, summed
  camps: Camp[];
  deaths: Death[];
  forts: Fort[];
  objectives: Objective[];
  globes: number[][]; // per team: regen globes picked up in each minute
  globesSpawned: number; // both teams' regen globes that appeared
  potions: { thrown: number; quick: number }[]; // per team: Deckard potions; quick = gone in under 9.5 s
  healers: Healer[];
  heroics?: Heroic[]; // added by the server
  xp: XpSample[][]; // per team, in time order
}

// Times are seconds on the in-game clock; teams are 0 or 1.
export interface Camp { time: number; team: number; type: string }
export interface Death { time: number; team: number; x: number; y: number; healer: boolean; mine?: boolean; hero?: string }
export interface Fort { time: number; team: number; type: 'Fort' | 'Keep' } // team that lost it
export interface Objective { time: number; team: number; name: string }
export interface XpSample { time: number; minion: number; creep: number; structure: number; hero: number; trickle: number }

// casts: hero ability orders in each minute
export interface Healer { team: number; hero: string; toon: string; healing: number; casts: number[] }

// Second of the press, then enemy deaths within 10 s: those the caster helped kill, and all.
export type HeroicUse = [time: number, own: number, team: number];
export interface Heroic { team: number; hero: string; toon: string; talent: string; uses: HeroicUse[] }

// A game seen from one of your accounts.
export interface MyGame extends Game {
  account: string; // toon handle
}

// A minimap picture and the part of the map it shows, in map coordinates.
export interface MapImage { file: string; bounds: [left: number, bottom: number, right: number, top: number] }
