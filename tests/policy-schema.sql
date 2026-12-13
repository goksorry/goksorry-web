-- Disposable local Postgres only. Includes schema and replays the migration to
-- verify idempotence; rolls back all fixtures. Never run on the linked project.
begin;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql as $$ select null::uuid $$;
\ir ../db/schema.sql
create temp table published_before_replay as select * from public.policy_document_versions;
\ir ../db/migrations/031_reduce_retention_cadence.sql
\ir ../db/migrations/037_ant_points_policies.sql

do $$ begin
  assert not exists (select * from public.policy_document_versions except select * from published_before_replay), 'no duplicate on replay';
  assert not exists (select * from published_before_replay except select * from public.policy_document_versions), 'preserve published history';
  assert (select bool_and(effective_at - published_at >= interval '168 hours') from public.policy_document_versions where is_adverse), 'at least seven full days notice';
  assert (select count(*) = 4 and bool_and(is_adverse and extract(hour from effective_at at time zone 'Asia/Seoul') = 0)
    from public.policy_document_versions where id in ('8b52c24b-bf91-4a62-b542-fb2c5fe2b317','a59af39c-a758-4a8f-878a-a9bf5634ba17',
      '59c66f82-6df5-4f93-910b-52ff364bd4a5','b782af64-6e13-4a1a-a38d-60ba8f48a9a2')), 'four historical revisions scheduled at Korea midnight';
  assert (select count(distinct type) = 2 and bool_and(not is_adverse and published_at = effective_at)
    from public.policy_document_versions
    where superseded_at is null and effective_at <= clock_timestamp() and body like '%개미의 내공%'), 'points effective on publication';
end $$;

insert into public.profiles(id, email, nickname) values
  ('00000000-0000-4000-8000-000000000001', 'departing@example.invalid', '탈퇴회원'),
  ('00000000-0000-4000-8000-000000000002', 'remaining@example.invalid', '남은회원');
insert into public.goksorry_room_entries(id, author_kind, author_id, guest_owner_hash, author_label, content) values
  ('00000000-0000-4000-8000-000000000010', 'member', '00000000-0000-4000-8000-000000000001', null, '탈퇴회원', '삭제할 원글'),
  ('00000000-0000-4000-8000-000000000020', 'member', '00000000-0000-4000-8000-000000000002', null, '남은회원', '유지할 원글'),
  ('00000000-0000-4000-8000-000000000030', 'guest', null, 'guest-fixture', '비회원', '유지할 비회원 글');
insert into public.goksorry_room_replies(entry_id, author_kind, author_id, author_label, content) values
  ('00000000-0000-4000-8000-000000000020', 'member', '00000000-0000-4000-8000-000000000001', '탈퇴회원', '다른 글에 작성한 댓글도 삭제'),
  ('00000000-0000-4000-8000-000000000010', 'member', '00000000-0000-4000-8000-000000000002', '남은회원', '원글과 함께 삭제'),
  ('00000000-0000-4000-8000-000000000020', 'member', '00000000-0000-4000-8000-000000000002', '남은회원', '유지할 댓글');
grant usage on schema public to service_role;
grant all on public.profiles, public.goksorry_room_entries, public.goksorry_room_replies to service_role;
set local role service_role;
delete from public.profiles where id = '00000000-0000-4000-8000-000000000001';
reset role;
do $$ begin
  assert (select count(*) = 2 from public.goksorry_room_entries), 'unrelated member and guest entries must survive';
  assert (select count(*) = 1 from public.goksorry_room_replies), 'own replies and replies to removed parent must be deleted';
  assert (select count(*) = 0 from public.goksorry_room_entries where author_label = '탈퇴회원'), 'nickname must not survive as orphan content';
  assert (select count(*) = 0 from public.goksorry_room_replies where author_label = '탈퇴회원'), 'reply nickname must not survive';
  assert (select reply_count = 1 from public.goksorry_room_entries where id = '00000000-0000-4000-8000-000000000020'), 'reply count must stay consistent';
  assert not has_function_privilege('anon', 'public.delete_member_room_content()', 'execute'), 'cleanup function is not a public RPC';
end $$;
rollback;
