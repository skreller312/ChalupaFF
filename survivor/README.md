# NFL Playoff Survivor — ChalupaFF

Mobile-first playoff bracket pool for the 2026 NFL season (postseason played in January–February 2027).

## Current feature set

- Supabase Auth registration and login; passwords are hashed and managed by Supabase Auth.
- First account registered after the SQL setup becomes league administrator.
- Full 13-game NFL playoff bracket with dynamic NFL reseeding for the Divisional Round.
- Scoring: Wild Card 1 point, Divisional 2, Conference Championships 4, Super Bowl 8.
- Super Bowl tiebreaker: predict the combined points scored by both teams; closest prediction wins a points tie.
- Picks are private until January 16, 2027 at 12:00 PM Central (18:00 UTC), then visible to all league members.
- Server-side row-level security enforces pick privacy and the lock deadline.
- Live leaderboard, player bracket drill-down, game center, and pick percentages after lock.
- Supabase Realtime plus 60-second client refresh.
- ESPN scoreboard sync workflow runs every five minutes and writes game status/scores to Supabase.
- Admin page for member management, admin roles, lockout overrides, projected seeds, and manual game-result corrections.
- Mobile-first dark navy sports dashboard.

## Repository and URL

- Repository: https://github.com/skreller312/ChalupaFF
- App directory: /survivor/
- After the feature branch is merged and GitHub Pages deploys: https://skreller312.github.io/ChalupaFF/survivor/

This is a separate app directory and does not modify the existing ChalupaFF dashboard or /strahd/.

## Supabase setup

Uses the existing ChalupaFF Supabase project:
https://doiphqcqtpplllosnwnb.supabase.co

1. Open Supabase Dashboard → SQL Editor.
2. Run the complete supabase-setup.sql script in this directory.
3. In Authentication → URL Configuration, set the Site URL to:
   https://skreller312.github.io/ChalupaFF/survivor/
4. Add the same URL to the allowed Redirect URLs. If GitHub Pages preview URLs are used, add only the exact additional URLs needed.
5. In Authentication settings, choose whether email confirmation is required. If enabled, users must confirm their email before logging in.
6. The first account registered after the trigger is installed is automatically made league admin. Register the league owner first, before sharing the public URL.

The frontend uses the existing project's public publishable key. A publishable/anon key is expected to be visible in a browser and is protected by Supabase Row Level Security. Never put the Supabase service-role key in app.js or any browser asset.

## Enable automatic scores

The GitHub Actions workflow .github/workflows/sync-survivor-scores.yml polls ESPN's public NFL scoreboard every five minutes and updates the games table.

In GitHub → repository Settings → Secrets and variables → Actions, add:

- SUPABASE_SERVICE_ROLE_KEY — the service-role key from Supabase Project Settings → API.

The workflow already has the project URL configured. The service-role key stays in GitHub Actions secrets and is only used by the server-side workflow. You can run the workflow manually from the Actions tab to test it.

The NFL postseason schedule and game IDs are not available yet. Until ESPN publishes the 2027 postseason slate, the sync job should report that no postseason games are available and make no changes. Once games appear, the job maps ESPN events to the bracket slots and writes live/final scores.

## Projected playoff field (initial seed data)

The initial 14-team field is a projection, not a final playoff bracket, based on the standings snapshot available December 1, 2026. Seeds and records must be updated as the regular season finishes. The admin page allows seed changes; the actual field and schedule should be confirmed before the January 16 lock.

### AFC

| Seed | Team | Record |
|---:|---|---:|
| 1 | Buffalo Bills | 10–1 |
| 2 | Jacksonville Jaguars | 8–3 |
| 3 | Cincinnati Bengals | 8–3 |
| 4 | Denver Broncos | 8–3 |
| 5 | Kansas City Chiefs | 8–3 |
| 6 | Pittsburgh Steelers | 7–4 |
| 7 | New England Patriots | 6–5 |

### NFC

| Seed | Team | Record |
|---:|---|---:|
| 1 | San Francisco 49ers | 10–1 |
| 2 | Chicago Bears | 9–2 |
| 3 | New York Giants | 7–3–1 |
| 4 | Carolina Panthers | 6–5 |
| 5 | Detroit Lions | 8–3 |
| 6 | Minnesota Vikings | 8–3 |
| 7 | Los Angeles Rams | 7–4 |

## Important bracket logic

NFL reseeding means the Divisional Round is not a fixed bracket path. The app models this by:

- The No. 1 seed plays the lowest remaining Wild Card seed.
- The other two Wild Card winners play each other.
- Users select their own Wild Card winners first; those picks determine their available Divisional Round choices.
- Divisional picks then determine the available Conference Championship picks, and conference winners determine the Super Bowl pick.

This preserves a full bracket-prediction experience while matching the NFL's reseeding rules.

## Scoring and tiebreaker

| Round | Correct pick |
|---|---:|
| Wild Card | 1 |
| Divisional | 2 |
| Conference Championship | 4 |
| Super Bowl | 8 |

There are 13 playoff games, for a maximum of 30 points. If users tie on points, the winner is the participant whose predicted combined Super Bowl points are closest to the actual combined score. If still tied, display the tied players as co-leaders.

## Lock and visibility

The database lock is stored as 2027-01-16T18:00:00Z (12:00 PM Central Standard Time). Before that time, each participant can read only their own picks and tiebreaker. At/after that time, RLS allows all authenticated league members to read everyone's picks. The client countdown is informational; database policies use server time.

## Known operational requirements

- The SQL setup must be run in Supabase before the site can authenticate.
- The GitHub Actions service-role secret must be configured before automated score sync can write results.
- The initial team list and seeds are provisional and should be reviewed after the regular season.
- ESPN's public scoreboard is an unofficial integration endpoint; if ESPN changes its response shape, update sync-scores.mjs.
- Supabase Realtime must be enabled for games, picks, and profiles; the SQL script adds them to supabase_realtime.
