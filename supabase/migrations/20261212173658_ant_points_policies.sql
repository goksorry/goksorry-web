-- The initial points release takes effect at publication. Preserve previous
-- versions and existing signup consent timestamps. Do not change scheduling
-- for other policy revisions.
do $release$
declare
  publication timestamptz := clock_timestamp();
  terms_id constant uuid := '927c6c77-0ee1-475d-9072-1d00a457fefa';
  privacy_id constant uuid := '5ae2d920-5acc-434b-8421-b853222db9a0';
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
    raise exception 'Review pending policy changes before publishing point notices';
  end if;

  select body into terms_body from public.policy_document_versions
    where type = 'terms' and superseded_at is null and published_at <= publication and effective_at <= publication
    order by effective_at desc, published_at desc limit 1;
  select body into privacy_body from public.policy_document_versions
    where type = 'privacy' and superseded_at is null and published_at <= publication and effective_at <= publication
    order by effective_at desc, published_at desc limit 1;
  if terms_body is null or privacy_body is null or position(terms_anchor in terms_body) = 0
     or position(privacy_anchor in privacy_body) = 0 or position(retention_anchor in privacy_body) = 0 then
    raise exception 'Review current policy wording before publishing point notices';
  end if;

  terms_body := replace(terms_body, terms_anchor, $points$## 3-1. 포인트와 개미의 내공

가입을 완료하면 가입 축하 포인트 1,000P를 한 번 지급합니다. 도입 전에 가입을 완료한 회원에게도 한 번 지급합니다. 포인트는 서비스 안에서만 쓰이며 현금으로 구매하거나 환전할 수 없고 다른 회원에게 양도할 수 없습니다.

보유 포인트에 따라 ‘개미의 내공’ 등급이 오르거나 내려갑니다. 잔액은 0P 미만이 될 수 없습니다. 100억P부터는 최고 등급을 유지하며 계속 적립할 수 있습니다. 전체 등급표와 본인의 잔액 및 지급·차감 내역은 [내 프로필](/profile)에서 확인할 수 있습니다.

게시판과 곡소리방의 글·댓글에는 기존 작성물을 포함해 닉네임 옆에 현재 등급이 공개됩니다. 비회원과 실시간 채팅에는 등급을 표시하지 않습니다. 정확한 잔액과 거래 내역은 본인만 조회할 수 있습니다.

탈퇴하면 포인트 잔액과 거래 내역을 삭제하며 복구할 수 없습니다. 탈퇴 후 7일이 지나 새로 가입을 완료하면 1,000P를 지급합니다.

$points$ || terms_anchor);
  privacy_body := replace(privacy_body, privacy_anchor, $points$- 포인트와 개미의 내공 운영을 위해 회원 식별자, 포인트 잔액, 거래 식별자, 지급·차감 일시, 사유, 변동량과 변동 후 잔액을 처리합니다. 중복 지급 방지, 거래 내역 조회 및 등급 계산에 이용합니다. 게시판과 곡소리방의 글·댓글에는 기존 작성물을 포함해 닉네임 옆에 현재 등급을 공개합니다. 등급표를 통해 보유 포인트 범위를 알 수 있습니다. 정확한 잔액과 거래 내역은 본인만 조회할 수 있습니다. 비회원과 실시간 채팅에는 등급을 표시하지 않습니다.
$points$ || privacy_anchor);
  privacy_body := replace(privacy_body, retention_anchor, $points$- 포인트 잔액과 거래 내역은 회원 탈퇴 또는 서비스 종료 시까지 보유하며, 탈퇴 시 계정과 함께 삭제합니다. 재가입 제한 확인을 위해 포인트 정보를 남기지 않습니다.
$points$ || retention_anchor);

  insert into public.policy_document_versions
    (id, type, summary, body, is_adverse, published_at, effective_at, updated_at, created_at)
  values
    (terms_id, 'terms', '가입 축하 포인트 지급과 개미의 내공 등급 공개 안내 · 즉시 시행', terms_body,
      false, publication, publication, publication, publication),
    (privacy_id, 'privacy', '포인트 거래 내역 처리, 등급 공개 범위와 탈퇴 시 삭제 안내 · 즉시 시행', privacy_body,
      false, publication, publication, publication, publication);
end;
$release$;
