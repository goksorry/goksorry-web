-- Run with tests/points-postgres.sh in a database created from db/schema.sql.
-- Rolls back every fixture so the browser pass starts from a clean schema.
begin;
insert into public.profiles(id, email, nickname, nickname_confirmed_at, age_confirmed_at, terms_agreed_at, privacy_agreed_at)
select ('00000000-0000-4000-8000-00000000010' || n)::uuid, 'updown' || n || '@example.invalid', '업다운' || n, now(), now(), now(), now()
from generate_series(1, 4) n;

do $$
declare
  client text;
begin
  assert (select count(distinct type) = 2 from public.policy_document_versions
    where id in ('7f1fdb6a-5b95-4fd0-a214-2abc9def79cc', '8525232f-e9c3-4be0-a739-416b1eb6bcb3')
      and not is_adverse and effective_at = published_at and body like '%주가 업다운%' and body like '%개미의 내공%'),
    'both updown policies effective on publication';
  assert (select count(*) = 1 from public.policy_document_versions
    where id = '8525232f-e9c3-4be0-a739-416b1eb6bcb3' and body like '%고른 방향%'
      and body like '%주가 업다운 참여 내역은 회원 탈퇴%' and body like '%7일 이내의 최근 30건%'), 'privacy keeps earlier notices';
  assert (select count(*) = 1 from public.policy_document_versions
    where id = '7f1fdb6a-5b95-4fd0-a214-2abc9def79cc' and body like '%## 3-1. 포인트와 개미의 내공%## 3-2. 주가 업다운%## 4. 이용자가 지켜야 할 사항%'),
    'terms keep their section order';
  assert (select count(*) = 2 and bool_and(relrowsecurity) from pg_class
    where oid in ('public.updown_rounds'::regclass, 'public.updown_entries'::regclass));
  foreach client in array array['anon', 'authenticated'] loop
    assert not has_table_privilege(client, 'public.updown_rounds', 'select,insert,update,delete,truncate');
    assert not has_table_privilege(client, 'public.updown_entries', 'select,insert,update,delete,truncate');
    assert not has_function_privilege(client, 'public.updown_open_rounds(timestamptz)', 'execute');
    assert not has_function_privilege(client, 'public.updown_place_entry(uuid,bigint,text,bigint)', 'execute');
    assert not has_function_privilege(client, 'public.updown_settle_round(bigint,numeric,numeric)', 'execute');
    assert not has_function_privilege(client, 'public.claim_point_relief(uuid)', 'execute');
  end loop;
  assert not has_table_privilege('service_role', 'public.updown_entries', 'delete,truncate');
end $$;

set role service_role;

-- Schedule: weekdays only, Korean cutoffs, one round per target and day.
do $$
declare
  kst constant text := 'Asia/Seoul';
begin
  -- Monday 08:49: the Korean targets still accept the same day.
  assert (select count(*) = 4 from public.updown_open_rounds(timestamp '2026-12-14 08:49' at time zone kst));
  assert (select round_date = '2026-12-14' and closes_at = timestamp '2026-12-14 08:50' at time zone kst
      and settles_at = timestamp '2026-12-14 16:40' at time zone kst
    from public.updown_rounds where target = 'kospi'), 'kospi same-day round';
  assert (select round_date = '2026-12-14' and closes_at = timestamp '2026-12-14 22:00' at time zone kst
      and settles_at = timestamp '2026-12-15 07:00' at time zone kst
    from public.updown_rounds where target = 'nasdaq'), 'nasdaq settles the next morning';
  assert (select round_date = '2026-12-14' and settles_at = timestamp '2026-12-15 07:00' at time zone kst
    from public.updown_rounds where target = 'usdkrw'), 'usdkrw settles the next morning';
  -- At the cutoff the next day opens. NASDAQ stays on Monday until 22:00.
  assert (select array_agg(round_date order by target) = array['2026-12-15', '2026-12-15', '2026-12-14', '2026-12-15']::date[]
    from public.updown_open_rounds(timestamp '2026-12-14 08:50' at time zone kst));
  -- Friday night and the weekend open Monday.
  assert (select bool_and(round_date = '2026-12-21')
    from public.updown_open_rounds(timestamp '2026-12-18 22:00' at time zone kst));
  assert (select bool_and(round_date = '2026-12-21')
    from public.updown_open_rounds(timestamp '2026-12-20 23:59' at time zone kst));
  assert (select count(*) = 4 + 3 + 4 from public.updown_rounds), 'replays do not duplicate rounds';
end $$;
reset role;
delete from public.updown_rounds;
set role service_role;

do $$
declare
  a constant uuid := '00000000-0000-4000-8000-000000000101';
  b constant uuid := '00000000-0000-4000-8000-000000000102';
  c constant uuid := '00000000-0000-4000-8000-000000000103';
  first_round bigint;
  second_round bigint;
  other_round bigint;
  rid bigint;
  receipts integer;
  step integer;
begin
  insert into public.updown_rounds(target, round_date, closes_at, settles_at)
    values ('kospi', '2026-01-05', now() + interval '1 hour', now() + interval '2 hours') returning id into first_round;
  insert into public.updown_rounds(target, round_date, closes_at, settles_at)
    values ('kospi', '2026-01-06', now() + interval '1 hour', now() + interval '2 hours') returning id into second_round;
  insert into public.updown_rounds(target, round_date, closes_at, settles_at)
    values ('nasdaq', '2026-01-05', now() + interval '1 hour', now() + interval '2 hours') returning id into other_round;

  -- Stake limits follow the balance at the time of each entry.
  begin perform public.updown_place_entry(a, first_round, 'up', 201); raise exception 'over the limit';
  exception when sqlstate 'P0712' then null; end;
  begin perform public.updown_place_entry(a, first_round, 'up', 9); raise exception 'under the minimum';
  exception when sqlstate 'P0712' then null; end;
  begin perform public.updown_place_entry(a, first_round, 'sideways', 10); raise exception 'unknown side';
  exception when sqlstate 'P0712' then null; end;
  begin perform public.updown_place_entry(gen_random_uuid(), first_round, 'up', 10); raise exception 'no account';
  exception when no_data_found then null; end;
  assert public.updown_place_entry(a, first_round, 'up', 200) = '800';
  begin perform public.updown_place_entry(a, first_round, 'down', 10); raise exception 'second entry';
  exception when sqlstate 'P0711' then null; end;
  begin perform public.updown_place_entry(a, other_round, 'up', 161); raise exception 'limit ignores the new balance';
  exception when sqlstate 'P0712' then null; end;
  assert public.updown_place_entry(a, other_round, 'down', 160) = '640';
  assert public.updown_place_entry(b, first_round, 'down', 100) = '900';
  assert public.updown_place_entry(c, first_round, 'up', 10) = '990';

  -- Not due, then closed to new entries, then out of order.
  begin perform public.updown_settle_round(first_round, 100, 101); raise exception 'settled early';
  exception when sqlstate 'P0713' then null; end;
  update public.updown_rounds set closes_at = now() - interval '2 hours', settles_at = now() - interval '1 hour';
  begin perform public.updown_place_entry(b, second_round, 'up', 10); raise exception 'late entry';
  exception when sqlstate 'P0710' then null; end;
  begin perform public.updown_settle_round(second_round, 100, 101); raise exception 'out of order';
  exception when sqlstate 'P0714' then null; end;

  -- A win pays twice the stake. A loss pays nothing. Replays change nothing.
  assert public.updown_settle_round(first_round, 2500.10, 2500.11) = 'settled';
  assert (select balance = 1040 from public.point_accounts where profile_id = a);
  assert (select balance = 900 from public.point_accounts where profile_id = b);
  assert (select status = 'won' and payout = 400 and streak_after = 1 from public.updown_entries where round_id = first_round and profile_id = a);
  assert (select status = 'lost' and payout = 0 and streak_after = 0 from public.updown_entries where round_id = first_round and profile_id = b);
  assert (select outcome = 'up' and basis_price = 2500.10 and result_price = 2500.11 from public.updown_rounds where id = first_round);
  select count(*) into receipts from public.point_transactions;
  assert public.updown_settle_round(first_round, 2500, 2400) = 'settled';
  assert (select count(*) = receipts from public.point_transactions), 'replay pays nothing';
  assert (select outcome = 'up' from public.updown_rounds where id = first_round), 'replay keeps the result';

  -- Equal closes and missing closes refund. Streaks are per target.
  assert public.updown_settle_round(other_round, 300, 300) = 'cancelled';
  assert (select balance = 1200 from public.point_accounts where profile_id = a);
  assert (select status = 'refunded' and payout = 160 and streak_after is null from public.updown_entries where round_id = other_round);
  assert public.updown_settle_round(second_round, null, null) = 'cancelled';
  assert public.updown_settle_round(second_round, 1, 2) = 'cancelled';

  -- Member c keeps winning 100P stakes: the third win adds 10%, the seventh and later 50%.
  perform public.apply_point_transaction(c, 'prediction_reward', 10000, 'seed');
  for step in 2..9 loop
    insert into public.updown_rounds(target, round_date, closes_at, settles_at)
      values ('kospi', date '2026-01-06' + step, now() + interval '1 hour', now() + interval '2 hours') returning id into rid;
    perform public.updown_place_entry(c, rid, 'down', 100);
    update public.updown_rounds set closes_at = now() - interval '2 hours', settles_at = now() - interval '1 hour' where id = rid;
    -- Step 6 is refunded and must not change the streak. Step 9 loses.
    perform public.updown_settle_round(rid, 100, case step when 6 then 100 when 9 then 101 else 99 end);
    assert (select status || ' ' || payout || ' ' || coalesce(streak_after::text, '-') = (case step
        when 2 then 'won 200 2' when 3 then 'won 210 3' when 4 then 'won 220 4' when 5 then 'won 230 5'
        when 6 then 'refunded 100 -' when 7 then 'won 240 6' when 8 then 'won 250 7' else 'lost 0 0' end)
      from public.updown_entries where round_id = rid and profile_id = c), 'streak step ' || step;
  end loop;
  assert (select balance = 990 + 20 + 10000 + 100 + 110 + 120 + 130 + 140 + 150 - 100 from public.point_accounts where profile_id = c);
  assert (select count(*) = 0 from public.updown_entries where status = 'pending');
end $$;

-- Relief: only below 100P, up to 100P, once per Korean day.
do $$
declare
  d constant uuid := '00000000-0000-4000-8000-000000000104';
begin
  begin perform public.claim_point_relief(d); raise exception 'relief above the floor';
  exception when sqlstate 'P0715' then null; end;
  perform public.apply_point_transaction(d, 'price_entry', -960, 'spend');
  begin perform public.apply_point_transaction(d, 'relief', 61, 'relief:wrong'); raise exception 'relief above 100P';
  exception when check_violation then null; end;
  assert public.claim_point_relief(d) = '100';
  assert (select amount = 60 and request_key = 'relief:' || (now() at time zone 'Asia/Seoul')::date
    from public.point_transactions where profile_id = d and kind = 'relief');
  perform public.apply_point_transaction(d, 'price_entry', -70, 'spend-again');
  begin perform public.claim_point_relief(d); raise exception 'second relief today';
  exception when sqlstate 'P0716' then null; end;
  -- The next Korean day allows another claim.
  reset role;
  update public.point_transactions set request_key = 'relief:2000-01-01' where profile_id = d and kind = 'relief';
  set role service_role;
  assert public.claim_point_relief(d) = '100';
  begin perform public.claim_point_relief(gen_random_uuid()); raise exception 'relief without an account';
  exception when no_data_found then null; end;
end $$;

-- Withdrawal removes the member's entries and keeps the round.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-000000000101';
  rounds integer := (select count(*) from public.updown_rounds);
begin
  assert exists (select 1 from public.updown_entries where profile_id = a);
  perform public.withdraw_member_account(a, 'user_requested');
  assert not exists (select 1 from public.updown_entries where profile_id = a);
  assert (select count(*) = rounds from public.updown_rounds);
end $$;
reset role;
rollback;
