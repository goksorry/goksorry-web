# 곡소리닷컴 DB 스키마

Supabase CLI로 [배포용 마이그레이션](../supabase/migrations)을 관리합니다. [번호별 SQL 이력](migrations)과 [기준 스키마](schema.sql)도 함께 유지합니다.

## 변경 절차

- 새 변경은 `npx supabase migration new ... --workdir .` 로 생성합니다.
- `npx supabase db push --workdir . --linked --dry-run`으로 적용 대상을 먼저 확인합니다. `npx supabase db push --workdir .`로 확인한 변경을 적용합니다.
- `supabase/migrations` 에 들어간 변경은 필요 시 `db/migrations` 에도 같은 내용을 반영합니다.
- 스키마나 초기 시드 성격의 내용이 바뀌면 `schema.sql` 도 함께 갱신합니다.

## 회원 포인트와 개미의 내공

[서비스 컨셉](../docs/service-concept.md)에 따라 모든 놀이가 회원별 계좌와 거래 내역을 공유합니다. [포인트 문서](../docs/points.md)에 등급표, 거래 종류와 재시도 규칙이 있습니다.

| 번호 SQL | Supabase CLI 이력 | 적용 내용 |
| --- | --- | --- |
| [037](migrations/037_ant_points_policies.sql) | [20261212173658](../supabase/migrations/20261212173658_ant_points_policies.sql) | 포인트 관련 이용약관과 개인정보처리방침을 게시와 동시에 시행합니다. |
| [038](migrations/038_ant_points.sql) | [20261212173819](../supabase/migrations/20261212173819_ant_points.sql) | 두 정책이 모두 시행된 뒤 계좌·거래 내역·서버 함수·가입 트리거를 만들고 기존 가입 완료 회원에게 한 번 지급합니다. |

| [039](migrations/039_updown_policies.sql) | [20261214030000](../supabase/migrations/20261214030000_updown_policies.sql) | 주가 업다운 관련 이용약관과 개인정보처리방침을 게시와 동시에 시행합니다. |
| [040](migrations/040_updown.sql) | [20261214030100](../supabase/migrations/20261214030100_updown.sql) | `relief` 거래 유형, 업다운 회차·참여 테이블과 참여·정산·구제 함수를 추가합니다. |

037과 038, 039와 040을 각각 순서대로 적용한 뒤 웹을 배포합니다. [포인트 배포 확인](../docs/points.md#공지와-적용-순서) · [업다운 배포 확인](../docs/updown.md#정책-문서와-적용-순서)

- `profiles.id`당 `point_accounts` 한 행을 사용합니다. `point_transactions`에는 변동량과 처리 직후 잔액을 `bigint`로 기록하며 `(profile_id, request_key)`가 중복을 막습니다.
- 서버는 `apply_point_transaction`으로 잔액 검증과 거래 기록을 함께 처리합니다. 두 테이블은 RLS를 켜고 `anon`, `authenticated`의 직접 접근을 차단합니다.
- 내공은 잔액에서 계산합니다. 공개 글을 읽을 때 `point_author_grades`가 [등급 경계](../lib/points.ts)를 사용합니다. 게시글이나 월드 기록에 작성 당시 잔액과 등급을 복사하지 않습니다.
- `withdraw_member_account`에서 프로필을 삭제하면 계좌와 거래 내역도 삭제됩니다. [7일 재가입 제한](../docs/data-retention.md#member-points)에는 포인트가 남지 않습니다.
- 웹 저장소 루트에서 `bash tests/points-postgres.sh`를 실행하면 임시 PostgreSQL에서 SQL 원본 일치, 신규 설치와 업그레이드, 재실행, 권한, 동시 차감·중복 보상, 탈퇴와 재가입을 검증합니다. [주가 업다운](../docs/updown.md#로컬-검증)의 회차 일정, 한도, 정산, 환불, 구제도 함께 검증합니다.

## 곡소리방

- 곡소리방 덧글 최대 길이는 160자입니다.
- `goksorry_room_entries.reply_count`는 덧글 insert/update/delete trigger로 유지합니다.

## 개미 월드 기록

- `026_world_snapshots.sql` / `20261114171745_world_snapshots.sql`: RLS를 켠 서버 전용 10분 기록 테이블입니다.
- 수집 완료 시 [같은 10분 구간을 갱신](../lib/world-store.ts)합니다. 방문자 조회는 기록을 만들지 않습니다. 7일이 지난 기록은 [하루 두 번 실행되는 정리 작업](../docs/data-retention.md#other-retention-schedules)이 삭제합니다.
- 기존 기록 backfill은 없습니다. 마이그레이션 적용 후 첫 수집 완료부터 기록됩니다.
- 임시 로컬 PostgreSQL 검증: `psql "$WORLD_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/world-schema.sql` (저장소 루트에서 실행). 검사는 트랜잭션을 롤백합니다.
