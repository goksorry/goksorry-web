-- Apply after the updown policies. A round is one trading day of one target.
-- Members stake points on whether its close ends above or below the previous
-- close. All times follow Asia/Seoul, which has no daylight saving time.
alter table public.point_transactions drop constraint if exists point_transaction_kind_amount;
alter table public.point_transactions add constraint point_transaction_kind_amount check (
  (kind = 'signup' and amount = 1000 and request_key = 'signup' and balance_after = 1000)
  or (request_key <> 'signup' and (
    (kind in ('updown_entry', 'price_entry') and amount < 0)
    or (kind in ('prediction_reward', 'cancellation_refund') and amount > 0)
    or (kind = 'relief' and amount between 1 and 100 and balance_after = 100)
  ))
);

create table if not exists public.updown_rounds (
  id bigint generated always as identity primary key,
  target text not null check (target in ('kospi', 'kosdaq', 'nasdaq', 'usdkrw')),
  round_date date not null,
  closes_at timestamptz not null,
  settles_at timestamptz not null check (settles_at > closes_at),
  status text not null default 'open' check (status in ('open', 'settled', 'cancelled')),
  basis_price numeric,
  result_price numeric,
  outcome text check (outcome in ('up', 'down')),
  settled_at timestamptz,
  unique (target, round_date),
  constraint updown_round_result check (
    (status = 'open' and outcome is null and settled_at is null)
    or (status = 'cancelled' and outcome is null and settled_at is not null)
    or (status = 'settled' and settled_at is not null and basis_price > 0 and result_price > 0
        and outcome = case when result_price > basis_price then 'up' when result_price < basis_price then 'down' end)
  )
);

-- The primary key allows one entry per member and round. Withdrawal removes
-- the entries with the account.
create table if not exists public.updown_entries (
  round_id bigint not null references public.updown_rounds(id),
  profile_id uuid not null references public.point_accounts(profile_id) on delete cascade,
  side text not null check (side in ('up', 'down')),
  stake bigint not null check (stake >= 10),
  status text not null default 'pending' check (status in ('pending', 'won', 'lost', 'refunded')),
  payout bigint not null default 0 check (payout >= 0),
  streak_after integer check (streak_after >= 0),
  created_at timestamptz not null default clock_timestamp(),
  primary key (round_id, profile_id)
);
create index if not exists updown_entries_member_idx on public.updown_entries (profile_id, round_id desc);

alter table public.updown_rounds enable row level security;
alter table public.updown_entries enable row level security;
revoke all on public.updown_rounds, public.updown_entries from public, anon, authenticated, service_role;
revoke all on sequence public.updown_rounds_id_seq from public, anon, authenticated, service_role;
grant select, insert, update on public.updown_rounds, public.updown_entries to service_role;

-- Each target accepts entries for its next weekday until the cutoff. Holidays
-- are not known in advance. A round without a close is cancelled at settlement.
create or replace function public.updown_open_rounds(p_now timestamptz default clock_timestamp())
returns setof public.updown_rounds
language plpgsql
security invoker
set search_path = ''
as $$
declare
  spec record;
  day date;
  closes timestamptz;
begin
  for spec in
    select * from (values
      ('kospi', time '08:50', interval '16 hours 40 minutes'),
      ('kosdaq', time '08:50', interval '16 hours 40 minutes'),
      ('nasdaq', time '22:00', interval '31 hours'),
      ('usdkrw', time '08:50', interval '31 hours')
    ) as specs(target, cutoff, settle_after)
  loop
    day := (p_now at time zone 'Asia/Seoul')::date;
    loop
      closes := (day + spec.cutoff) at time zone 'Asia/Seoul';
      exit when extract(isodow from day) < 6 and closes > p_now;
      day := day + 1;
    end loop;
    insert into public.updown_rounds (target, round_date, closes_at, settles_at)
      values (spec.target, day, closes, (day::timestamp + spec.settle_after) at time zone 'Asia/Seoul')
      on conflict (target, round_date) do nothing;
    return query select * from public.updown_rounds r where r.target = spec.target and r.round_date = day;
  end loop;
end;
$$;

-- Lock the round before the account, the same order as settlement. The stake
-- limit uses the balance read under the account lock, so parallel entries on
-- other targets cannot exceed it.
create or replace function public.updown_place_entry(
  p_profile_id uuid, p_round_id bigint, p_side text, p_stake bigint
) returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_round public.updown_rounds%rowtype;
  current_balance bigint;
begin
  select * into target_round from public.updown_rounds where id = p_round_id for share;
  if not found or target_round.status <> 'open' or clock_timestamp() >= target_round.closes_at then
    raise exception 'Updown round is closed' using errcode = 'P0710';
  end if;
  select balance into current_balance from public.point_accounts
    where profile_id = p_profile_id for update;
  if not found then
    raise exception 'Missing point account' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.updown_entries where round_id = p_round_id and profile_id = p_profile_id) then
    raise exception 'Updown entry already exists' using errcode = 'P0711';
  end if;
  if p_side is null or p_side not in ('up', 'down') or p_stake is null
     or p_stake < 10 or p_stake > current_balance / 5 then
    raise exception 'Updown stake or side is not allowed' using errcode = 'P0712';
  end if;
  insert into public.updown_entries (round_id, profile_id, side, stake)
    values (p_round_id, p_profile_id, p_side, p_stake);
  return public.apply_point_transaction(p_profile_id, 'updown_entry', -p_stake, 'updown:' || p_round_id || ':entry');
end;
$$;

-- A null, non-positive or equal pair of prices cancels the round and refunds
-- every entry. Replays return the recorded status without paying again.
-- Rounds of one target settle in date order so streaks stay consistent.
create or replace function public.updown_settle_round(p_round_id bigint, p_basis numeric, p_result numeric)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_round public.updown_rounds%rowtype;
  entry public.updown_entries%rowtype;
  result_side text;
  streak integer;
begin
  select * into target_round from public.updown_rounds where id = p_round_id for update;
  if not found then
    raise exception 'Missing updown round' using errcode = 'P0002';
  end if;
  if target_round.status <> 'open' then
    return target_round.status;
  end if;
  if clock_timestamp() < target_round.settles_at then
    raise exception 'Updown round is not due' using errcode = 'P0713';
  end if;
  if exists (select 1 from public.updown_rounds r
             where r.target = target_round.target and r.round_date < target_round.round_date and r.status = 'open') then
    raise exception 'Earlier updown round is still open' using errcode = 'P0714';
  end if;

  if p_basis is null or p_result is null or p_basis <= 0 or p_result <= 0 or p_basis = p_result then
    for entry in select * from public.updown_entries where round_id = p_round_id order by profile_id loop
      perform public.apply_point_transaction(entry.profile_id, 'cancellation_refund', entry.stake,
        'updown:' || p_round_id || ':refund');
    end loop;
    update public.updown_entries set status = 'refunded', payout = stake where round_id = p_round_id;
    update public.updown_rounds set status = 'cancelled', basis_price = p_basis, result_price = p_result,
      settled_at = clock_timestamp() where id = p_round_id;
    return 'cancelled';
  end if;

  result_side := case when p_result > p_basis then 'up' else 'down' end;
  for entry in select * from public.updown_entries where round_id = p_round_id order by profile_id loop
    if entry.side <> result_side then
      update public.updown_entries set status = 'lost', streak_after = 0
        where round_id = p_round_id and profile_id = entry.profile_id;
      continue;
    end if;
    select coalesce((
      select e.streak_after from public.updown_entries e
      join public.updown_rounds r on r.id = e.round_id
      where e.profile_id = entry.profile_id and r.target = target_round.target and e.status in ('won', 'lost')
      order by r.round_date desc limit 1), 0) + 1 into streak;
    -- From the third consecutive win, 10% of the stake per win up to 50%.
    entry.payout := entry.stake * 2 + entry.stake * least(50, greatest(0, (streak - 2) * 10)) / 100;
    perform public.apply_point_transaction(entry.profile_id, 'prediction_reward', entry.payout,
      'updown:' || p_round_id || ':reward');
    update public.updown_entries set status = 'won', payout = entry.payout, streak_after = streak
      where round_id = p_round_id and profile_id = entry.profile_id;
  end loop;
  update public.updown_rounds set status = 'settled', basis_price = p_basis, result_price = p_result,
    outcome = result_side, settled_at = clock_timestamp() where id = p_round_id;
  return 'settled';
end;
$$;

-- Once per Korean calendar day, a member below 100P is topped up to 100P.
create or replace function public.claim_point_relief(p_profile_id uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_balance bigint;
  relief_key constant text := 'relief:' || (clock_timestamp() at time zone 'Asia/Seoul')::date;
begin
  select balance into current_balance from public.point_accounts
    where profile_id = p_profile_id for update;
  if not found then
    raise exception 'Missing point account' using errcode = 'P0002';
  end if;
  if current_balance >= 100 then
    raise exception 'Balance is not below the relief floor' using errcode = 'P0715';
  end if;
  if exists (select 1 from public.point_transactions
             where profile_id = p_profile_id and request_key = relief_key) then
    raise exception 'Relief already claimed today' using errcode = 'P0716';
  end if;
  return public.apply_point_transaction(p_profile_id, 'relief', 100 - current_balance, relief_key);
end;
$$;

revoke all on function public.updown_open_rounds(timestamptz), public.updown_place_entry(uuid, bigint, text, bigint),
  public.updown_settle_round(bigint, numeric, numeric), public.claim_point_relief(uuid)
  from public, anon, authenticated;
grant execute on function public.updown_open_rounds(timestamptz), public.updown_place_entry(uuid, bigint, text, bigint),
  public.updown_settle_round(bigint, numeric, numeric), public.claim_point_relief(uuid)
  to service_role;
