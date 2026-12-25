# hots-stats

A local dashboard for your Heroes of the Storm replays: win rates by hero, map and mode,
matchups, teammates, XP and tempo,
camps and bosses, objectives, structures, death heatmaps, records and talents. Nothing leaves your computer.

## Windows

1. Download or clone this repository.
2. Double-click **Install.bat**. It installs Node.js if you do not have it, asks which
   replay folders are yours, parses them and offers to keep parsing new games.
3. Double-click **Start-Dashboard.bat**.

**Uninstall.bat** removes the scheduled task, database, settings and anything the installer
added. It only removes Node.js if the installer put it there.

## Linux, macOS or by hand

Needs Node.js 22.18 or newer.

    npm ci --omit=dev
    cp config.example.json config.json   # then edit the replay folders
    npm run parse
    npm start

To parse new replays with cron, every 30 minutes:

    */30 * * * * cd /path/to/hots-stats && /usr/bin/node src/parse.ts > /dev/null

## The parser

`node src/parse.ts` only reads replays it has not seen, so it is safe to run as often as
you like. Options: `--limit N` (newest N), `--jobs N`, `--retry` (try failed files again).
Results go to `data/stats.db`; the log is `data/parse.log`.

## Notes

- Death heatmaps are drawn on the minimaps that the game has cached on your PC
  (`C:\ProgramData\Blizzard Entertainment\Battle.net\Cache`). The parser copies them into
  `data/maps`. The game does not record which part of a map its drawing covers,
  so the parser places it where your death positions fit the walkable ground. They are Blizzard's artwork, so they are not part of this repository. A map
  without a cached copy gets a plain background.

- Click a bar to filter everything by it. Faded bars have fewer games than "Min games".
- Replays contain no matchmaking rating.
- Map and hero names follow the language your game client was in.
- Roles come from the list in `public/roles.ts`; add new heroes there.

## Development

    npm install
    npm test
    npm run typecheck

## Facts and estimates

Replays record healing only as a total per game. Charts marked "(worked out)" group recorded times by a rule, and those marked "(estimate)" or "(inferred)" are guesses the replay cannot confirm.

Reading ability use relies on type tables from Blizzard's heroprotocol; see THIRD-PARTY-LICENSES.txt.
