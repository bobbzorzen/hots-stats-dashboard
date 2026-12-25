export interface Player {
  name: string;
  toon: string;
  hero: string;
  team: number;
  won: boolean;
  stats: Record<string, number>;
  talents: string[];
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
}

// A game seen from one of your accounts.
export interface MyGame extends Game {
  account: string; // toon handle
}
