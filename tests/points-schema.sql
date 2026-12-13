-- Run with tests/points-postgres.sh in the pre-points upgrade database.
insert into public.profiles(id, email, nickname, nickname_confirmed_at, age_confirmed_at, terms_agreed_at, privacy_agreed_at)
values
  ('00000000-0000-4000-8000-000000000001','old@example.invalid','기존회원',now(),now(),now(),now()),
  ('00000000-0000-4000-8000-000000000002','setup@example.invalid','가입중',now(),now(),now(),null);
create temp table previous_policies as select * from public.policy_document_versions;
\ir ../db/migrations/037_ant_points_policies.sql
\ir ../db/migrations/038_ant_points.sql

do $$
begin
  assert (select count(*) = 1 and min(balance) = 1000 from public.point_accounts), 'only completed members';
  assert (select count(*) = 1 and min(kind) = 'signup' from public.point_transactions), 'one backfill';
  assert not exists (select * from previous_policies except select * from public.policy_document_versions), 'preserve prior versions';
  assert (select count(distinct type) = 2 from public.policy_document_versions where not is_adverse
    and effective_at = published_at and effective_at <= (select min(created_at) from public.point_transactions)
    and body like '%개미의 내공%' and body like '%본인만 조회%' and body like '%탈퇴%거래 내역%'),
    'both points policies effective before the first credit';
  assert (select count(*) = 1 from public.policy_document_versions where type = 'privacy'
    and body like '%개미의 내공%' and body like '%7일 이내의 최근 30건%'), 'keep chat retention';
  assert (select count(*) = 2 and bool_and(relrowsecurity) from pg_class
    where oid in ('public.point_accounts'::regclass, 'public.point_transactions'::regclass));
  for i in 1..2 loop
    declare
      client text := (array['anon','authenticated'])[i];
    begin
      assert not has_table_privilege(client, 'public.point_accounts', 'select,insert,update,delete,truncate');
      assert not has_table_privilege(client, 'public.point_transactions', 'select,insert,update,delete,truncate');
      assert not has_function_privilege(client, 'public.apply_point_transaction(uuid,text,bigint,text)', 'execute');
      assert not has_function_privilege(client, 'public.point_author_grades(uuid[],bigint[])', 'execute');
      assert not has_function_privilege(client, 'public.withdraw_member_account(uuid,text)', 'execute');
    end;
  end loop;
end $$;

set local role authenticated;
do $$ begin
  begin
    update public.point_accounts set balance = 8888;
    raise exception 'client balance write succeeded';
  exception when insufficient_privilege then null; end;
  begin
    perform public.apply_point_transaction('00000000-0000-4000-8000-000000000001','prediction_reward',500,'client');
    raise exception 'client credit succeeded';
  exception when insufficient_privilege then null; end;
end $$;
set local role anon;
do $$ begin
  begin
    perform * from public.point_transactions;
    raise exception 'anonymous history read succeeded';
  exception when insufficient_privilege then null; end;
end $$;

set local role service_role;
do $$
declare
  member constant uuid := '00000000-0000-4000-8000-000000000001';
  setup constant uuid := '00000000-0000-4000-8000-000000000002';
begin
  begin
    perform public.apply_point_transaction(setup,'signup',1000,'signup');
    raise exception 'incomplete signup credited';
  exception when no_data_found then null; end;
  update public.profiles set privacy_agreed_at = now() where id = setup;
  update public.profiles set nickname_confirmed_at = now() where id = setup;
  assert (select count(*) = 1 from public.point_transactions where profile_id = setup);
  assert public.apply_point_transaction(member,'updown_entry',-1000,'play') = '0';
  assert public.apply_point_transaction(member,'signup',1000,'signup') = '1000';
  assert public.apply_point_transaction(member,'updown_entry',-1000,'play') = '0';
  begin
    perform public.apply_point_transaction(member,'price_entry',-1,'low');
    raise exception 'overdraft succeeded';
  exception when check_violation then null; end;
  begin
    perform public.apply_point_transaction(member,'prediction_reward',1,'play');
    raise exception 'conflicting replay accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.apply_point_transaction(member,'signup',1000,'signup-again');
    raise exception 'second welcome credit accepted';
  exception when check_violation then null; end;
  begin
    perform public.apply_point_transaction(member,'price_entry',1,'wrong');
    raise exception 'wrong sign accepted';
  exception when check_violation then null; end;
  assert (select balance = 0 from public.point_accounts where profile_id = member);
  assert (select count(*) = 2 from public.point_transactions where profile_id = member);
  assert public.apply_point_transaction(member,'cancellation_refund',1000,'refund') = '1000';
  assert public.apply_point_transaction(member,'price_entry',-900,'price') = '100';
  assert public.apply_point_transaction(member,'prediction_reward',10000000001,'big') = '10000000101';
  assert public.apply_point_transaction(member,'prediction_reward',9223372026854775706,'max') = '9223372036854775807';
  begin
    perform public.apply_point_transaction(member,'prediction_reward',1,'overflow');
    raise exception 'overflow accepted';
  exception when numeric_value_out_of_range then null; end;
  assert (select count(*) = 6 and sum(amount) = 9223372036854775807 from public.point_transactions where profile_id = member);
end $$;
reset role;

\ir ../db/migrations/037_ant_points_policies.sql
\ir ../db/migrations/038_ant_points.sql
do $$ begin
  assert (select count(*) = (select count(*) + 2 from previous_policies) from public.policy_document_versions);
  assert (select count(*) = 2 from public.point_transactions where kind = 'signup'), 'replayed backfill';
  assert (select max(balance) = 9223372036854775807 from public.point_accounts), 'replay changed balance';
end $$;

-- Failure in the receipt insert rolls back both profile and account.
alter table public.point_transactions add constraint simulate_receipt_failure
  check (profile_id <> '00000000-0000-4000-8000-000000000003'::uuid);
set local role service_role;
do $$
declare
  member constant uuid := '00000000-0000-4000-8000-000000000003';
begin
  begin
    insert into public.profiles(id,email,nickname,nickname_confirmed_at,age_confirmed_at,terms_agreed_at,privacy_agreed_at)
      values (member,'rollback@example.invalid','롤백',now(),now(),now(),now());
    raise exception 'failed receipt committed';
  exception when check_violation then null; end;
  assert not exists (select 1 from public.profiles where id = member);
  assert not exists (select 1 from public.point_accounts where profile_id = member);
end $$;
reset role;
alter table public.point_transactions drop constraint simulate_receipt_failure;

set local role service_role;
do $$
declare
  member constant uuid := '00000000-0000-4000-8000-000000000001';
  first_withdrawal timestamptz;
begin
  update public.profiles set google_sub = 'old-sub' where id = member;
  begin
    perform public.withdraw_member_account(member, '<invalid>');
    raise exception 'invalid hold committed';
  exception when check_violation then null; end;
  assert (select balance = 9223372036854775807 from public.point_accounts where profile_id = member);
  assert (select count(*) = 6 from public.point_transactions where profile_id = member);
  perform public.withdraw_member_account(member, 'admin_forced_withdrawal');
  select withdrawn_at into strict first_withdrawal from public.withdrawn_accounts
    where email = 'old@example.invalid' and google_sub = 'old-sub' and reason = 'admin_forced_withdrawal';
  perform public.withdraw_member_account(member, 'user_requested');
  assert (select withdrawn_at = first_withdrawal from public.withdrawn_accounts where google_sub = 'old-sub');
  assert not exists (select 1 from public.point_accounts where profile_id = member);
  assert not exists (select 1 from public.point_transactions where profile_id = member);
  begin
    insert into public.profiles(id,email,google_sub,nickname,nickname_confirmed_at,age_confirmed_at,terms_agreed_at,privacy_agreed_at)
      values (member,'changed@example.invalid','old-sub','재가입',now(),now(),now(),now());
    raise exception 'cooldown bypassed';
  exception when sqlstate 'P0701' then null; end;
  update public.withdrawn_accounts set withdrawn_at = now() - interval '168 hours' where google_sub = 'old-sub';
  insert into public.profiles(id,email,google_sub,nickname,nickname_confirmed_at,age_confirmed_at,terms_agreed_at,privacy_agreed_at)
    values (member,'old@example.invalid','old-sub','재가입',now(),now(),now(),now());
  assert (select balance = 1000 from public.point_accounts where profile_id = member);
  assert (select count(*) = 1 from public.point_transactions where profile_id = member);
  update public.profiles set role='admin' where id=member;
  perform public.withdraw_member_account(member, 'user_requested');
  assert exists (select 1 from public.point_accounts where profile_id=member);
  update public.profiles set role='user' where id=member;
end $$;
reset role;
