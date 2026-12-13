-- The updown release takes effect at publication, like the initial points
-- release. Preserve previous versions and existing consent timestamps. Do not
-- change scheduling for other policy revisions.
do $release$
declare
  publication timestamptz := clock_timestamp();
  terms_id constant uuid := '7f1fdb6a-5b95-4fd0-a214-2abc9def79cc';
  privacy_id constant uuid := '8525232f-e9c3-4be0-a739-416b1eb6bcb3';
  terms_body text;
  privacy_body text;
  terms_anchor constant text := '## 4. 이용자가 지켜야 할 사항';
  privacy_anchor constant text := '- 게시판·곡소리방:';
  retention_anchor constant text := '- 회원 정보는 회원 탈퇴 또는 서비스 종료 시까지 보유합니다.';
begin
  if (select count(*) from public.policy_document_versions where id in (terms_id, privacy_id)) = 2 then
    return;
  end if;

  if exists (select 1 from public.policy_document_versions
             where superseded_at is null and effective_at > publication) then
    raise exception 'Review pending policy changes before publishing updown notices';
  end if;

  select body into terms_body from public.policy_document_versions
    where type = 'terms' and superseded_at is null and published_at <= publication and effective_at <= publication
    order by effective_at desc, published_at desc limit 1;
  select body into privacy_body from public.policy_document_versions
    where type = 'privacy' and superseded_at is null and published_at <= publication and effective_at <= publication
    order by effective_at desc, published_at desc limit 1;
  if terms_body is null or privacy_body is null or position(terms_anchor in terms_body) = 0
     or position(privacy_anchor in privacy_body) = 0 or position(retention_anchor in privacy_body) = 0
     or position('## 3-1. 포인트와 개미의 내공' in terms_body) = 0 then
    raise exception 'Review current policy wording before publishing updown notices';
  end if;

  terms_body := replace(terms_body, terms_anchor, $updown$## 3-2. 주가 업다운

주가 업다운은 코스피, 코스닥, 나스닥, 달러/원 환율의 다음 종가가 전 거래일 종가보다 오를지 내릴지 맞히는 놀이입니다. 회원은 대상마다 하루 한 번 참여할 수 있습니다. 한 번에 10P 이상, 참여 시점 잔액의 20% 이하를 걸 수 있으며 참여한 뒤에는 변경하거나 취소할 수 없습니다.

맞히면 건 포인트의 2배를 받습니다. 같은 대상을 3회 이상 연속으로 맞히면 건 포인트의 10%에서 50%를 더 받습니다. 틀리면 건 포인트를 돌려받지 못합니다. 두 종가가 같거나 휴장이거나 종가를 확인할 수 없으면 건 포인트를 모두 돌려드립니다. 결과는 운영자가 정산할 때 확인한 시세로 정하며 이후 시세가 정정되어도 다시 정산하지 않습니다.

잔액이 100P 미만이면 하루 한 번 100P까지 채워 받을 수 있습니다.

주가 업다운은 금융상품 거래가 아니며 투자 권유나 조언이 아닙니다. 운영자는 대상, 배율, 한도 등 규칙을 바꾸거나 회차를 취소할 수 있습니다. 취소한 회차에 건 포인트는 돌려드립니다.

$updown$ || terms_anchor);
  privacy_body := replace(privacy_body, privacy_anchor, $updown$- 주가 업다운 운영을 위해 회원 식별자, 참여한 대상과 회차, 고른 방향, 건 포인트, 결과와 지급액, 연속 적중 횟수, 참여 일시를 처리합니다. 참여 한도 확인, 중복 참여 방지와 정산에 이용합니다. 참여 내역은 본인만 조회할 수 있습니다.
$updown$ || privacy_anchor);
  privacy_body := replace(privacy_body, retention_anchor, $updown$- 주가 업다운 참여 내역은 회원 탈퇴 또는 서비스 종료 시까지 보유하며, 탈퇴 시 계정과 함께 삭제합니다.
$updown$ || retention_anchor);

  insert into public.policy_document_versions
    (id, type, summary, body, is_adverse, published_at, effective_at, updated_at, created_at)
  values
    (terms_id, 'terms', '주가 업다운 참여 규칙과 빈손 구제 안내 · 즉시 시행', terms_body,
      false, publication, publication, publication, publication),
    (privacy_id, 'privacy', '주가 업다운 참여 내역 처리와 탈퇴 시 삭제 안내 · 즉시 시행', privacy_body,
      false, publication, publication, publication, publication);
end;
$release$;
