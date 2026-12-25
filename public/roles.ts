const ROLES: Record<string, string> = {
  Tank: "Anub'arak,Arthas,Blaze,Cho,Diablo,E.T.C.,Garrosh,Johanna,Mal'Ganis,Mei,Muradin,Stitches,Tyrael",
  Bruiser: 'Artanis,Chen,Deathwing,Dehaka,D.Va,Gazlowe,Hogger,Imperius,Leoric,Malthael,Ragnaros,Rexxar,Sonya,Thrall,Varian,Xul,Yrel',
  'Ranged Assassin': "Azmodan,Cassia,Chromie,Falstad,Fenix,Gall,Genji,Greymane,Gul'dan,Hanzo,Jaina,Junkrat,Kael'thas,Kel'Thuzad,Li-Ming,Lunara,Mephisto,Nazeebo,Nova,Orphea,Probius,Raynor,Sgt. Hammer,Sylvanas,Tassadar,Tracer,Tychus,Valla,Xal'atath,Zagara,Zul'jin",
  'Melee Assassin': "Alarak,Illidan,Kerrigan,Maiev,Murky,Qhira,Samuro,The Butcher,Valeera,Zeratul",
  Healer: "Alexstrasza,Ana,Anduin,Auriel,Brightwing,Deckard,Kharazim,Li Li,Lt. Morales,Lúcio,Malfurion,Rehgar,Stukov,Tyrande,Uther,Whitemane",
  Support: 'Abathur,Medivh,The Lost Vikings,Zarya',
};

const byHero = new Map(Object.entries(ROLES).flatMap(([role, heroes]) => heroes.split(',').map((h) => [h, role])));

export const roleOf = (hero: string): string => byHero.get(hero) ?? 'Unknown';
