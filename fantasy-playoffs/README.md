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
- Stats columns are present, but player data and live scoring are explicitly placeholders until a verified provider/feed is connected.
- Scoring reference: The Vinegar Touchers' 2026 Sleeper scoring settings (0.5 PPR, 4-point passing TD).

## Setup

1. Run `supabase-setup.sql` in the SQL Editor of Supabase project `insrrawshfbqyjkwgcos`.
2. The draft page can launch before player data is ready. Until `fantasy_players` is populated, the page displays a clearly labeled placeholder and managers can claim their seats, but the draft cannot start. Populate `fantasy_players` with the eligible playoff player pool and stats when ready.
3. Open `https://skreller312.github.io/ChalupaFF/fantasy-playoffs/`.
4. Managers claim positions 1–4. Once all four seats and at least 44 eligible players are present, the start button appears.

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

Initial responsive draft-room frontend, anonymous seat-claim flow, live state subscriptions, and server-side transactional draft RPCs are scaffolded. The player-pool ingestion pipeline and end-to-end testing remain before the draft is ready to use.
