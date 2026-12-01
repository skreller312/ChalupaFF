-- Fantasy Playoffs: anonymous four-manager snake draft
-- Run in the Supabase SQL Editor for project insrrawshfbqyjkwgcos.
-- Separate tables and RPCs; does not modify Survivor or Strahdsmas.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.fantasy_draft_settings (
  id boolean primary key default true check (id = true),
  status text not null default 'lobby' check (status in ('lobby','drafting','complete')),
  season integer not null default 2026,
  scoring_settings jsonb not null default '{"pass_yd":0.04,"pass_td":4,"pass_int":-1,"pass_2pt":2,"rush_yd":0.1,"rush_td":6,"rush_2pt":2,"rec":0.5,"rec_yd":0.1,"rec_td":6,"rec_2pt":2,"fum_lost":-2}'::jsonb,
  started_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.fantasy_draft_settings(id) values (true) on conflict (id) do nothing;

create table if not exists public.fantasy_draft_seats (
  seat_number integer primary key check (seat_number between 1 and 4),
  display_name text not null check (length(trim(display_name)) between 1 and 30),
  token_hash text not null,
  claimed_at timestamptz not null default now()
);

create unique index if not exists fantasy_draft_seats_token_hash_uidx on public.fantasy_draft_seats(token_hash);

create table if not exists public.fantasy_players (
  player_id text primary key,
  full_name text not null,
  position text not null check (position in ('QB','RB','WR','TE')),
  team_id text not null,
  team_abbr text not null,
  team_name text not null,
  team_logo_url text,
  headshot_url text,
  avg_ppg numeric(7,2),
  season_points numeric(9,2),
  last4_points numeric(7,2),
  games_played integer not null default 0,
  stats_updated_at timestamptz,
  is_playoff_eligible boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.fantasy_draft_picks (
  pick_number integer primary key check (pick_number between 1 and 44),
  round_number integer not null check (round_number between 1 and 11),
  pick_in_round integer not null check (pick_in_round between 1 and 4),
  seat_number integer not null references public.fantasy_draft_seats(seat_number),
  player_id text not null unique references public.fantasy_players(player_id),
  roster_slot text not null check (roster_slot in ('QB1','QB2','RB1','RB2','RB3','WR1','WR2','WR3','TE1','TE2','FLEX')),
  picked_at timestamptz not null default now(),
  unique(seat_number, roster_slot)
);
create index if not exists fantasy_players_available_idx
  on public.fantasy_players(is_playoff_eligible, position, full_name);
create index if not exists fantasy_picks_seat_idx
  on public.fantasy_draft_picks(seat_number, pick_number);

alter table public.fantasy_draft_settings enable row level security;
alter table public.fantasy_draft_seats enable row level security;
alter table public.fantasy_players enable row level security;
alter table public.fantasy_draft_picks enable row level security;

drop policy if exists "fantasy settings readable" on public.fantasy_draft_settings;
create policy "fantasy settings readable" on public.fantasy_draft_settings for select to anon, authenticated using (true);
drop policy if exists "fantasy seats readable" on public.fantasy_draft_seats;
create policy "fantasy seats readable" on public.fantasy_draft_seats for select to anon, authenticated using (true);
drop policy if exists "fantasy players readable" on public.fantasy_players;
create policy "fantasy players readable" on public.fantasy_players for select to anon, authenticated using (true);
drop policy if exists "fantasy picks readable" on public.fantasy_draft_picks;
create policy "fantasy picks readable" on public.fantasy_draft_picks for select to anon, authenticated using (true);

grant select on public.fantasy_draft_settings, public.fantasy_players, public.fantasy_draft_picks to anon, authenticated;
revoke select on public.fantasy_draft_seats from anon, authenticated;
grant select (seat_number, display_name, claimed_at) on public.fantasy_draft_seats to anon, authenticated;

create or replace function public.claim_fantasy_draft_seat(
  p_seat_number integer, p_display_name text, p_recovery_token text
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  existing public.fantasy_draft_seats%rowtype;
  clean_name text := trim(coalesce(p_display_name,''));
  token_digest text;
begin
  if p_seat_number not between 1 and 4 then raise exception 'Choose a valid draft position.'; end if;
  if length(clean_name) not between 1 and 30 then raise exception 'Name must be 1–30 characters.'; end if;
  if length(coalesce(p_recovery_token,'')) < 32 then raise exception 'Invalid recovery token.'; end if;
  token_digest := encode(digest(p_recovery_token, 'sha256'), 'hex');
  if exists(select 1 from public.fantasy_draft_settings where id and status <> 'lobby') then
    raise exception 'Draft positions are locked because the draft has started.';
  end if;

  select * into existing from public.fantasy_draft_seats where seat_number = p_seat_number for update;
  if found then
    if existing.token_hash <> token_digest then raise exception 'That draft position has already been claimed.'; end if;
    update public.fantasy_draft_seats set display_name = clean_name where seat_number = p_seat_number;
  else
    if exists(select 1 from public.fantasy_draft_seats where token_hash = token_digest) then
      raise exception 'This browser already owns a different draft position.';
    end if;
    insert into public.fantasy_draft_seats(seat_number, display_name, token_hash)
    values(p_seat_number, clean_name, token_digest);
  end if;
  return jsonb_build_object('seat_number',p_seat_number,'display_name',clean_name);
end; $$;

create or replace function public.release_fantasy_draft_seat(
  p_seat_number integer, p_recovery_token text
) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare token_digest text := encode(digest(coalesce(p_recovery_token,''), 'sha256'), 'hex');
begin
  if exists(select 1 from public.fantasy_draft_settings where id and status <> 'lobby') then
    raise exception 'Draft positions cannot be released after the draft starts.';
  end if;
  delete from public.fantasy_draft_seats
   where seat_number = p_seat_number and token_hash = token_digest;
  return found;
end; $$;

drop function if exists public.start_fantasy_draft();

create or replace function public.start_fantasy_draft(p_recovery_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  claimed integer;
  token_digest text := encode(digest(coalesce(p_recovery_token,''), 'sha256'), 'hex');
  draft_status text;
begin
  select status into draft_status
    from public.fantasy_draft_settings where id for update;
  if draft_status is distinct from 'lobby' then raise exception 'The draft has already started.'; end if;
  if not exists(select 1 from public.fantasy_draft_seats where seat_number=1 and token_hash=token_digest) then
    raise exception 'Only the manager in draft position 1 can start the draft.';
  end if;
  select count(*) into claimed from public.fantasy_draft_seats;
  if claimed <> 4 then raise exception 'All four draft positions must be claimed before starting.'; end if;
  if (select count(*) from public.fantasy_players where is_playoff_eligible) < 44 then
    raise exception 'The eligible player pool must contain at least 44 players.';
  end if;
  update public.fantasy_draft_settings set status='drafting', started_at=now(), updated_at=now() where id;
  return jsonb_build_object('status','drafting');
end; $$;

create or replace function public.make_fantasy_draft_pick(
  p_recovery_token text, p_player_id text
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  token_digest text := encode(digest(coalesce(p_recovery_token,''), 'sha256'), 'hex');
  seat integer;
  total_picks integer;
  next_pick integer;
  round_no integer;
  slot_no integer;
  expected_seat integer;
  player_row public.fantasy_players%rowtype;
  roster_count integer;
  pos_count integer;
  slot_name text;
  base_max integer;
begin
  perform 1 from public.fantasy_draft_settings where id and status='drafting' for update;
  if not found then raise exception 'The draft is not currently active.'; end if;

  select seat_number into seat from public.fantasy_draft_seats where token_hash=token_digest;
  if seat is null then raise exception 'This browser does not own a draft position.'; end if;

  select count(*) into total_picks from public.fantasy_draft_picks;
  if total_picks >= 44 then raise exception 'The draft is complete.'; end if;
  next_pick := total_picks + 1;
  round_no := ((next_pick - 1) / 4) + 1;
  slot_no := ((next_pick - 1) % 4) + 1;
  expected_seat := case when mod(round_no,2)=1 then slot_no else 5-slot_no end;
  if seat <> expected_seat then raise exception 'It is not your turn. The current pick belongs to position %.', expected_seat; end if;

  select * into player_row from public.fantasy_players
   where player_id=p_player_id and is_playoff_eligible for update;
  if not found then raise exception 'That player is not available in the playoff pool.'; end if;
  if exists(select 1 from public.fantasy_draft_picks where player_id=p_player_id) then
    raise exception 'That player has already been drafted.';
  end if;
  if exists(select 1 from public.fantasy_draft_picks p join public.fantasy_players fp using(player_id)
            where p.seat_number=seat and fp.team_id=player_row.team_id) then
    raise exception 'You already drafted a player from %.', player_row.team_name;
  end if;

  select count(*) into roster_count from public.fantasy_draft_picks where seat_number=seat;
  if roster_count >= 11 then raise exception 'Your roster is already full.'; end if;
  select count(*) into pos_count from public.fantasy_draft_picks p
    join public.fantasy_players fp using(player_id)
    where p.seat_number=seat and fp.position=player_row.position;

  -- Base position limits are QB 2, RB 3, WR 3, TE 2.
  -- A fourth RB/WR or third TE may use the single FLEX slot.
  if player_row.position='QB' then
    base_max:=2;
  elsif player_row.position in ('RB','WR') then
    base_max:=3;
  else
    base_max:=2;
  end if;

  if player_row.position='QB' then
    if pos_count >= base_max then raise exception 'Your QB limit (2) is already full.'; end if;
    slot_name := case when pos_count=0 then 'QB1' else 'QB2' end;
  elsif pos_count < base_max then
    if player_row.position='RB' then slot_name := 'RB'||(pos_count+1);
    elsif player_row.position='WR' then slot_name := 'WR'||(pos_count+1);
    else slot_name := 'TE'||(pos_count+1);
    end if;
  else
    if exists(select 1 from public.fantasy_draft_picks where seat_number=seat and roster_slot='FLEX') then
      raise exception 'Your FLEX slot is already filled; the % limit cannot be exceeded.', player_row.position;
    end if;
    slot_name := 'FLEX';
  end if;

  insert into public.fantasy_draft_picks(pick_number,round_number,pick_in_round,seat_number,player_id,roster_slot)
  values(next_pick,round_no,slot_no,seat,p_player_id,slot_name);

  if next_pick=44 then
    update public.fantasy_draft_settings set status='complete',updated_at=now() where id;
  end if;
  return jsonb_build_object('pick_number',next_pick,'round_number',round_no,'pick_in_round',slot_no,
    'seat_number',seat,'player_id',p_player_id,'roster_slot',slot_name);
end; $$;

create or replace function public.reset_fantasy_draft(
  p_recovery_token text, p_password text
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $
declare
  token_digest text := encode(digest(coalesce(p_recovery_token,''), 'sha256'), 'hex');
  draft_status text;
begin
  -- Only the holder of seat 1 can reset, and the password is checked server-side.
  if encode(digest(coalesce(p_password,''), 'sha256'), 'hex')
     <> encode(digest('nuke', 'sha256'), 'hex') then
    raise exception 'Incorrect reset password.';
  end if;

  select status into draft_status
    from public.fantasy_draft_settings where id for update;
  if not exists (
    select 1 from public.fantasy_draft_seats
    where seat_number = 1 and token_hash = token_digest
  ) then
    raise exception 'Only the commissioner in draft position 1 can reset the draft.';
  end if;

  delete from public.fantasy_draft_picks;
  update public.fantasy_draft_settings
     set status='lobby', started_at=null, updated_at=now()
   where id;
  return jsonb_build_object('status','lobby','picks_cleared',true);
end; $;

revoke all on function public.claim_fantasy_draft_seat(integer,text,text) from public;
revoke all on function public.release_fantasy_draft_seat(integer,text) from public;
revoke all on function public.start_fantasy_draft(text) from public;
revoke all on function public.make_fantasy_draft_pick(text,text) from public;\nrevoke all on function public.reset_fantasy_draft(text,text) from public;
grant execute on function public.claim_fantasy_draft_seat(integer,text,text) to anon, authenticated;
grant execute on function public.release_fantasy_draft_seat(integer,text) to anon, authenticated;
grant execute on function public.start_fantasy_draft(text) to anon, authenticated;
grant execute on function public.make_fantasy_draft_pick(text,text) to anon, authenticated;\ngrant execute on function public.reset_fantasy_draft(text,text) to anon, authenticated;

do $$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    begin alter publication supabase_realtime add table public.fantasy_draft_seats; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.fantasy_draft_picks; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.fantasy_draft_settings; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.fantasy_players; exception when duplicate_object then null; end;
  end if;
end $$;
