-- Apply after the point policy notice period. A profile owns exactly one
-- account. Deleting it also removes idempotency keys, including the welcome key.
create table if not exists public.point_accounts (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  balance bigint not null default 0 check (balance >= 0)
);

create table if not exists public.point_transactions (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.point_accounts(profile_id) on delete cascade,
  request_key text not null check (char_length(btrim(request_key)) between 1 and 160),
  kind text not null,
  amount bigint not null,
  balance_after bigint not null check (balance_after >= 0),
  created_at timestamptz not null default clock_timestamp(),
  unique (profile_id, request_key),
  constraint point_transaction_kind_amount check (
    (kind = 'signup' and amount = 1000 and request_key = 'signup' and balance_after = 1000)
    or (request_key <> 'signup' and (
      (kind in ('updown_entry', 'price_entry') and amount < 0)
      or (kind in ('prediction_reward', 'cancellation_refund') and amount > 0)
    ))
  )
);
create index if not exists point_transactions_history_idx on public.point_transactions (profile_id, id desc);

alter table public.point_accounts enable row level security;
alter table public.point_transactions enable row level security;
revoke all on public.point_accounts, public.point_transactions from public, anon, authenticated, service_role;
revoke all on sequence public.point_transactions_id_seq from public, anon, authenticated, service_role;
grant select, insert, update (balance) on public.point_accounts to service_role;
grant select, insert on public.point_transactions to service_role;

-- Only the trusted server can submit a change. Holding the account lock before
-- testing the key serializes retries as well as competing debits. Return the
-- original receipt on replay, even if newer changes have since been recorded.
create or replace function public.apply_point_transaction(
  p_profile_id uuid, p_kind text, p_amount bigint, p_request_key text
) returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_balance bigint;
  receipt public.point_transactions%rowtype;
begin
  if p_kind = 'signup' then
    insert into public.point_accounts (profile_id)
    select id from public.profiles
    where id = p_profile_id and nickname_confirmed_at is not null and age_confirmed_at is not null
      and terms_agreed_at is not null and privacy_agreed_at is not null
    on conflict (profile_id) do nothing;
  end if;

  select balance into current_balance from public.point_accounts
    where profile_id = p_profile_id for update;
  if not found then
    raise exception 'Missing point account' using errcode = 'P0002';
  end if;

  select * into receipt from public.point_transactions
    where profile_id = p_profile_id and request_key = p_request_key;
  if found then
    if receipt.kind is distinct from p_kind or receipt.amount is distinct from p_amount then
      raise exception 'Point request key already used with different values' using errcode = '22023';
    end if;
    return receipt.balance_after::text;
  end if;

  if p_amount < -current_balance then
    raise exception 'Insufficient points' using errcode = '23514';
  end if;
  current_balance := current_balance + p_amount;
  insert into public.point_transactions (profile_id, request_key, kind, amount, balance_after)
    values (p_profile_id, p_request_key, p_kind, p_amount, current_balance);
  update public.point_accounts set balance = current_balance where profile_id = p_profile_id;
  return current_balance::text;
end;
$$;
revoke all on function public.apply_point_transaction(uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function public.apply_point_transaction(uuid, text, bigint, text) to service_role;

-- Public author payloads only need the one-based rank. The server supplies
-- the same inclusive lower bounds used by the profile and all badge labels.
create or replace function public.point_author_grades(p_profile_ids uuid[], p_minimums bigint[])
returns table (profile_id uuid, grade integer)
language sql stable
security invoker
set search_path = ''
as $$
  select a.profile_id, width_bucket(a.balance, p_minimums)
  from public.point_accounts a where a.profile_id = any(p_profile_ids);
$$;
revoke all on function public.point_author_grades(uuid[], bigint[]) from public, anon, authenticated;
grant execute on function public.point_author_grades(uuid[], bigint[]) to service_role;

-- The hold and both cascades commit together. Read identity from the row
-- actually deleted, so retrying with a stale session never renews a hold.
create or replace function public.withdraw_member_account(p_profile_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  removed_email text;
  removed_sub text;
begin
  delete from public.profiles where id = p_profile_id and role = 'user'
    returning lower(email), google_sub into removed_email, removed_sub;
  if not found then
    return;
  end if;

  -- An expired hold can still be present until the next retention pass.
  delete from public.withdrawn_accounts
    where google_sub = removed_sub and withdrawn_at <= clock_timestamp() - interval '168 hours';
  insert into public.withdrawn_accounts (email, google_sub, withdrawn_at, reason)
    values (removed_email, removed_sub, clock_timestamp(), p_reason)
    on conflict (email) do update set
      google_sub = excluded.google_sub, withdrawn_at = excluded.withdrawn_at, reason = excluded.reason;
end;
$$;
revoke all on function public.withdraw_member_account(uuid, text) from public, anon, authenticated;
grant execute on function public.withdraw_member_account(uuid, text) to service_role;

-- The trigger is part of the same statement as signup, including the path
-- that finishes an incomplete legacy profile. A stale JWT cannot skip the hold.
create or replace function goksorry_private.grant_signup_points()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.nickname_confirmed_at is not null and old.age_confirmed_at is not null
     and old.terms_agreed_at is not null and old.privacy_agreed_at is not null then
    return new;
  end if;

  if exists (select 1 from public.withdrawn_accounts
             where (email = lower(new.email) or google_sub = new.google_sub)
               and withdrawn_at > clock_timestamp() - interval '168 hours') then
    raise exception 'Account is in the rejoin cooldown' using errcode = 'P0701';
  end if;
  perform public.apply_point_transaction(new.id, 'signup', 1000, 'signup');
  return new;
end;
$$;
revoke all on function goksorry_private.grant_signup_points() from public, anon, authenticated;

drop trigger if exists profiles_grant_signup_points on public.profiles;
create trigger profiles_grant_signup_points
after insert or update of nickname_confirmed_at, age_confirmed_at, terms_agreed_at, privacy_agreed_at
on public.profiles
for each row when (
  new.nickname_confirmed_at is not null and new.age_confirmed_at is not null
  and new.terms_agreed_at is not null and new.privacy_agreed_at is not null
)
execute function goksorry_private.grant_signup_points();

-- Preserve any subsequent spending on migration replay.
do $backfill$
begin
  perform public.apply_point_transaction(p.id, 'signup', 1000, 'signup')
  from public.profiles p
  where p.nickname_confirmed_at is not null and p.age_confirmed_at is not null
    and p.terms_agreed_at is not null and p.privacy_agreed_at is not null
    and not exists (select 1 from public.point_accounts a where a.profile_id = p.id);
end;
$backfill$;
