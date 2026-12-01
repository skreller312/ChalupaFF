-- NFL Playoff Survivor League — Supabase schema
-- Run once in Supabase SQL Editor for project doiphqcqtpplllosnwnb.
-- Passwords are managed by Supabase Auth (bcrypt hashing); never store plaintext passwords.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 2 and 24),
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.league_settings (
  id boolean primary key default true check (id = true),
  lock_at timestamptz not null default '2027-01-16T18:00:00Z',
  season integer not null default 2026,
  updated_at timestamptz not null default now()
);
insert into public.league_settings(id) values (true) on conflict (id) do nothing;

create table if not exists public.teams (
  team_id text primary key,
  name text not null,
  abbreviation text not null unique,
  conference text not null check (conference in ('AFC','NFC')),
  seed integer check (seed between 1 and 7),
  record text,
  logo_url text,
  is_projected boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.games (
  game_slot text primary key,
  round integer not null check (round between 1 and 4),
  conference text check (conference in ('AFC','NFC','SB')),
  home_team_id text references public.teams(team_id),
  away_team_id text references public.teams(team_id),
  kickoff_at timestamptz,
  status text not null default 'scheduled' check (status in ('scheduled','in_progress','final','postponed','cancelled')),
  home_score integer,
  away_score integer,
  winner_team_id text references public.teams(team_id),
  espn_event_id text,
  updated_at timestamptz not null default now()
);

create table if not exists public.picks (
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  game_slot text not null references public.games(game_slot) on delete cascade,
  team_id text not null references public.teams(team_id),
  updated_at timestamptz not null default now(),
  primary key(user_id, game_slot)
);

create table if not exists public.bracket_entries (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  super_bowl_total integer check (super_bowl_total between 0 and 120),
  updated_at timestamptz not null default now()
);

create index if not exists picks_game_slot_idx on public.picks(game_slot);
create index if not exists games_status_idx on public.games(status);

-- The first account registered becomes league administrator.
create or replace function public.handle_new_survivor_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  first_admin boolean;
  requested_name text;
begin
  select not exists(select 1 from public.profiles where is_admin) into first_admin;
  requested_name := coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'),''), split_part(new.email,'@',1));
  insert into public.profiles(user_id, display_name, is_admin)
  values(new.id, left(requested_name,24), first_admin);
  insert into public.bracket_entries(user_id) values(new.id);
  return new;
end; $$;

drop trigger if exists on_auth_user_created_survivor on auth.users;
create trigger on_auth_user_created_survivor
after insert on auth.users
for each row execute procedure public.handle_new_survivor_user();

create or replace function public.is_survivor_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles where user_id = auth.uid() and is_admin);
$$;

create or replace function public.picks_are_locked()
returns boolean language sql stable security definer set search_path = public as $$
  select now() >= (select lock_at from public.league_settings where id = true);
$$;

-- Realtime is used for picks and game results.
alter table public.picks replica identity full;
alter table public.games replica identity full;
alter table public.profiles replica identity full;

alter table public.profiles enable row level security;
alter table public.league_settings enable row level security;
alter table public.teams enable row level security;
alter table public.games enable row level security;
alter table public.picks enable row level security;
alter table public.bracket_entries enable row level security;

drop policy if exists "profiles readable by league" on public.profiles;
create policy "profiles readable by league" on public.profiles for select to authenticated using (true);
drop policy if exists "users update own profile" on public.profiles;
create policy "users update own profile" on public.profiles for update to authenticated
using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "admin manage profiles" on public.profiles;
create policy "admin manage profiles" on public.profiles for all to authenticated
using (public.is_survivor_admin()) with check (public.is_survivor_admin());

drop policy if exists "league settings readable" on public.league_settings;
create policy "league settings readable" on public.league_settings for select to authenticated using (true);
drop policy if exists "admin manage settings" on public.league_settings;
create policy "admin manage settings" on public.league_settings for all to authenticated
using (public.is_survivor_admin()) with check (public.is_survivor_admin());

drop policy if exists "teams readable" on public.teams;
create policy "teams readable" on public.teams for select to authenticated using (true);
drop policy if exists "admin manage teams" on public.teams;
create policy "admin manage teams" on public.teams for all to authenticated
using (public.is_survivor_admin()) with check (public.is_survivor_admin());

drop policy if exists "games readable" on public.games;
create policy "games readable" on public.games for select to authenticated using (true);
drop policy if exists "admin manage games" on public.games;
create policy "admin manage games" on public.games for all to authenticated
using (public.is_survivor_admin()) with check (public.is_survivor_admin());

-- Picks and score predictions are private until the lock time, including to the admin.
drop policy if exists "picks private until lock" on public.picks;
create policy "picks private until lock" on public.picks for select to authenticated
using (user_id = auth.uid() or public.picks_are_locked());
drop policy if exists "users submit own picks before lock" on public.picks;
create policy "users submit own picks before lock" on public.picks for insert to authenticated
with check (user_id = auth.uid() and (not public.picks_are_locked() or public.is_survivor_admin()));
drop policy if exists "users edit own picks before lock" on public.picks;
create policy "users edit own picks before lock" on public.picks for update to authenticated
using ((user_id = auth.uid() and not public.picks_are_locked()) or public.is_survivor_admin())
with check ((user_id = auth.uid() and not public.picks_are_locked()) or public.is_survivor_admin());
drop policy if exists "users delete own picks before lock" on public.picks;
create policy "users delete own picks before lock" on public.picks for delete to authenticated
using ((user_id = auth.uid() and not public.picks_are_locked()) or public.is_survivor_admin());

drop policy if exists "entries private until lock" on public.bracket_entries;
create policy "entries private until lock" on public.bracket_entries for select to authenticated
using (user_id = auth.uid() or public.picks_are_locked());
drop policy if exists "users insert own entry" on public.bracket_entries;
create policy "users insert own entry" on public.bracket_entries for insert to authenticated
with check (user_id = auth.uid() and (not public.picks_are_locked() or public.is_survivor_admin()));
drop policy if exists "users edit own entry" on public.bracket_entries;
create policy "users edit own entry" on public.bracket_entries for update to authenticated
using ((user_id = auth.uid() and not public.picks_are_locked()) or public.is_survivor_admin())
with check ((user_id = auth.uid() and not public.picks_are_locked()) or public.is_survivor_admin());

-- Leaderboard is safe to expose after lock because underlying picks remain protected by RLS.
create or replace view public.leaderboard
with (security_invoker = true) as
select
  p.user_id,
  p.display_name,
  coalesce(sum(case
    when g.winner_team_id = pk.team_id then g.round
    else 0 end),0)::integer as points,
  be.super_bowl_total,
  max(case when g.game_slot = 'SUPER_BOWL' and g.status = 'final'
    then (g.home_score + g.away_score) end) as actual_super_bowl_total,
  count(pk.game_slot)::integer as picks_submitted,
  count(g.winner_team_id)::integer as games_final
from public.profiles p
left join public.picks pk on pk.user_id = p.user_id
left join public.games g on g.game_slot = pk.game_slot
left join public.bracket_entries be on be.user_id = p.user_id
group by p.user_id, p.display_name, be.super_bowl_total;

-- Seed the current projected 14-team field as of Dec 1, 2026.
insert into public.teams(team_id,name,abbreviation,conference,seed,record,logo_url,is_projected) values
('BUF','Buffalo Bills','BUF','AFC',1,'10-1','https://a.espncdn.com/i/teamlogos/nfl/500/buf.png',true),
('JAX','Jacksonville Jaguars','JAX','AFC',2,'8-3','https://a.espncdn.com/i/teamlogos/nfl/500/jax.png',true),
('CIN','Cincinnati Bengals','CIN','AFC',3,'8-3','https://a.espncdn.com/i/teamlogos/nfl/500/cin.png',true),
('DEN','Denver Broncos','DEN','AFC',4,'8-3','https://a.espncdn.com/i/teamlogos/nfl/500/den.png',true),
('KC','Kansas City Chiefs','KC','AFC',5,'8-3','https://a.espncdn.com/i/teamlogos/nfl/500/kc.png',true),
('PIT','Pittsburgh Steelers','PIT','AFC',6,'7-4','https://a.espncdn.com/i/teamlogos/nfl/500/pit.png',true),
('NE','New England Patriots','NE','AFC',7,'6-5','https://a.espncdn.com/i/teamlogos/nfl/500/ne.png',true),
('SF','San Francisco 49ers','SF','NFC',1,'10-1','https://a.espncdn.com/i/teamlogos/nfl/500/sf.png',true),
('CHI','Chicago Bears','CHI','NFC',2,'9-2','https://a.espncdn.com/i/teamlogos/nfl/500/chi.png',true),
('NYG','New York Giants','NYG','NFC',3,'7-3-1','https://a.espncdn.com/i/teamlogos/nfl/500/nyg.png',true),
('CAR','Carolina Panthers','CAR','NFC',4,'6-5','https://a.espncdn.com/i/teamlogos/nfl/500/car.png',true),
('DET','Detroit Lions','DET','NFC',5,'8-3','https://a.espncdn.com/i/teamlogos/nfl/500/det.png',true),
('MIN','Minnesota Vikings','MIN','NFC',6,'8-3','https://a.espncdn.com/i/teamlogos/nfl/500/min.png',true),
('LAR','Los Angeles Rams','LAR','NFC',7,'7-4','https://a.espncdn.com/i/teamlogos/nfl/500/lar.png',true)
on conflict(team_id) do update set name=excluded.name, abbreviation=excluded.abbreviation, conference=excluded.conference,
seed=excluded.seed, record=excluded.record, logo_url=excluded.logo_url, is_projected=true, updated_at=now();

insert into public.games(game_slot,round,conference,home_team_id,away_team_id) values
('AFC_WC_2_7',1,'AFC','JAX','NE'),
('AFC_WC_3_6',1,'AFC','CIN','PIT'),
('AFC_WC_4_5',1,'AFC','DEN','KC'),
('NFC_WC_2_7',1,'NFC','CHI','LAR'),
('NFC_WC_3_6',1,'NFC','NYG','MIN'),
('NFC_WC_4_5',1,'NFC','CAR','DET'),
('AFC_DIV_TOP',2,'AFC',null,null),
('AFC_DIV_OTHER',2,'AFC',null,null),
('NFC_DIV_TOP',2,'NFC',null,null),
('NFC_DIV_OTHER',2,'NFC',null,null),
('AFC_CHAMP',3,'AFC',null,null),
('NFC_CHAMP',3,'NFC',null,null),
('SUPER_BOWL',4,'SB',null,null)
on conflict(game_slot) do nothing;

-- Grant authenticated access to the view and tables; RLS determines each row's visibility.
grant select on public.profiles, public.league_settings, public.teams, public.games,
  public.picks, public.bracket_entries, public.leaderboard to authenticated;
grant insert, update, delete on public.picks, public.bracket_entries to authenticated;
grant update on public.profiles to authenticated;
grant update on public.teams, public.games, public.league_settings to authenticated;

-- Prevent a user from granting themselves administrator status.
create or replace function public.guard_survivor_admin_flag()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.is_admin is distinct from old.is_admin and not public.is_survivor_admin() then
    raise exception 'Only an existing league administrator can change administrator status';
  end if;
  return new;
end; $$;
drop trigger if exists guard_survivor_admin_flag on public.profiles;
create trigger guard_survivor_admin_flag before update on public.profiles
for each row execute procedure public.guard_survivor_admin_flag();

revoke update on public.profiles from authenticated;
grant update(display_name) on public.profiles to authenticated;

-- Enable Supabase Realtime broadcasts for the live dashboard.
do $$
begin
  alter publication supabase_realtime add table public.games;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.picks;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.profiles;
exception when duplicate_object then null;
end $$;
