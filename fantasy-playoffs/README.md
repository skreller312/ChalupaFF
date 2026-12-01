# Fantasy Playoffs — ChalupaFF

A separate four-manager NFL playoff fantasy draft app. It lives at `/fantasy-playoffs/` and does not modify Survivor or Strahdsmas.

## Draft specification

- Four fixed draft positions (1–4), claimed by display name; no account/login. Position 1 is the commissioner and starts the draft.
- Snake draft, 11 rounds, 44 total selections.
- Unlimited pick time; no automatic picks and no trades.
- Roster: 2 QB, 3 RB, 3 WR, 2 TE, 1 FLEX (RB/WR/TE). FLEX is the only overflow slot: once used, no position can exceed its base limit.
- A manager may draft only one player from any NFL team.
- Position limits and the single FLEX slot are enforced transactionally by Supabase; the browser also disables invalid picks.
- A player may only be drafted once globally.
- Live updates use Supabase Realtime.
- The interface is responsive/mobile-first and keeps draft board, player pool, and roster on one page.
- Player identity and 2026 regular-season half-PPR stats are imported from Sleeper using the standalone import utility; playoff projections and live scoring are not yet connected.
- Scoring reference: The Vinegar Touchers' 2026 Sleeper scoring settings (0.5 PPR, 4-point passing TD).

## Setup

1. Run `supabase-setup.sql` in the SQL Editor of Supabase project `insrrawshfbqyjkwgcos`.
2. Open `https://skreller312.github.io/ChalupaFF/fantasy-playoffs/import-players.html` and click **Fetch Player Data**. The utility reads Sleeper's public NFL player database and 2026 weekly stats, then generates a SQL import file for the current projected 14-team playoff field. Download the SQL and run it in the existing Supabase SQL Editor. It does not need a Supabase secret key and does not write to the database directly.
3. The importer uses the Week 13 playoff picture as of December 1, 2026, with standings through Week 12. It calculates half-PPR season points, PPG, games played, and each player's last four played games. Refresh the import as the playoff picture changes.
4. Open `https://skreller312.github.io/ChalupaFF/fantasy-playoffs/`.
5. Managers claim positions 1–4. Once all four seats and at least 44 eligible players are present, the start button appears.

The browser uses the existing public Supabase publishable key. Never put a Supabase service-role/secret key in frontend code.

## Anonymous seat ownership

The browser generates a random 256-bit recovery token and stores it in local storage. Supabase stores only its SHA-256 digest. The token is never displayed or published. Clearing browser storage loses control of that seat; a commissioner recovery procedure can be added if needed.

## Player data

The app schema expects one row per player in `fantasy_players`:
- `player_id`, `full_name`, `position`, `team_id`, `team_abbr`, `team_name`
- `is_playoff_eligible`
- `avg_ppg`, `season_points`, `last4_points`, `games_played`, `stats_updated_at`
- Optional team logo and player headshot URLs

Sleeper's league scoring settings are stored as the reference scoring JSON in the singleton settings row. Player stats must be calculated with those scoring rules.

## Current implementation stage

Responsive draft-room frontend, anonymous seat-claim flow, live state subscriptions, server-side transactional draft RPCs, and a Sleeper-to-SQL player import utility are in place. Verify the import and complete end-to-end testing before draft day.
