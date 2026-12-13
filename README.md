# goksorry-web

곡소리닷컴은 주식 커뮤니티의 분위기를 읽고, 서로의 곡소리에 공감하고, 내 개미를 키우며 노는 곳입니다. Next.js App Router와 Supabase로 두 가지 화면과 하나의 회원 계정을 제공합니다.

**곡소리 지수**는 커뮤니티 분위기를 보여 줍니다. **포인트(P)**는 사이트의 여러 놀이에서 함께 모으고 쓰도록 설계했습니다. **개미의 내공**은 지금 가진 포인트에 따라 1~20단 사이에서 오르내립니다. 개인의 포인트와 등급은 지수나 표본에 영향을 주지 않습니다.

## 문서 길잡이

| 궁금한 내용 | 문서 |
| --- | --- |
| 서비스의 방향, 현재 구현한 범위와 앞으로의 놀이 후보 | [곡소리닷컴의 서비스 컨셉](docs/service-concept.md) |
| 가입 축하, 20개 등급, 거래 처리, 공개 범위, 도입 순서 | [포인트와 개미의 내공](docs/points.md) |
| 지수 상승·하락 맞히기의 규칙, 정산, 적용 순서 | [주가 업다운](docs/updown.md) |
| 지수·출처와 피드의 차이, 광장과 상세 창의 데이터 경로 | [홈과 피드](docs/sentiment-home.md) |
| 광장·심리 전장·개미극장, 접속자와 기록 | [개미인생](docs/ant-world.md) · [HD-2D 아트](docs/ant-world-hd2d-art.md) |
| 회원 탈퇴, 수집과 보관, DB 변경 | [데이터 보관](docs/data-retention.md) · [외부 콘텐츠 범위](docs/community-content-scope.md) · [DB](db/README.md) |

## 주요 기능

- 개미인생 메타버스 `/`에서 5단계 주식 삐에로와 픽셀 개미를 만나고 광장·심리 전장·개미극장을 탐색합니다. 기존 `/analysis`와 `/classic` 링크는 종목과 출처를 유지해 홈으로 이동합니다.
- 광장 상단의 지수와 출처 버튼으로 상세 창을 엽니다. 출처 목록에서 공포·희망 좌우 비교와 통합 보기를 전환할 수 있습니다.
- 개미인생과 프로필은 같은 포인트 계좌를 사용합니다. 1,000P 가입 축하 지급과 내공 배지, 지수의 상승·하락을 맞히는 [주가 업다운](docs/updown.md)을 구현했습니다. 출석 보상, 꾸미기 등은 후속 기획 후보입니다.
- 자체 게시판 `/community`
- 곡소리방 `/goksorry-room`
- 공개 곡소리 지수 API `/api/overview`
- API 문서 `/docs`, `/docs.txt`, `/openapi.json`
- Google OAuth 로그인과 관리자 기능
- 최초 계정 생성 게이트 `/profile`
- 관리자 정책 문서 편집 `/admin/policies`

## 인증 모델

- 로그인은 NextAuth + Google OAuth를 사용합니다.
- Google 로그인 직후에는 세션만 생기고, `/profile`에서 `가입 완료`를 눌러야 실제 `profiles` 계정이 생성됩니다.
- `profile_setup_required = true` 상태에서는 아직 회원 가입이 완료되지 않은 상태입니다.
- 이 상태에서는 게시판 쓰기, 신고, 채팅 참여, 관리자 기능이 차단됩니다.
- 이 상태에서는 헤더의 `채팅` 탭과 우하단 채팅 독 버튼도 숨깁니다.
- 가입 완료와 최초 포인트 지급은 같은 DB 트랜잭션에서 처리합니다. 가입 전에는 계좌와 배지가 없습니다. 상단과 프로필에서 본인의 잔액을 확인할 수 있습니다.
- 게시판과 곡소리방의 글·댓글에는 기존 작성물을 포함해 조회 시점의 등급만 표시합니다. 등급표를 통해 잔액 구간은 유추할 수 있습니다. 비회원과 실시간 채팅에는 배지를 표시하지 않습니다.

## 쿠키 동의 / 브라우저 저장 규칙

- 모든 신규 쿠키, `localStorage` 기반 기능은 먼저 [`lib/persistence-registry.ts`](./lib/persistence-registry.ts)에 등록해야 합니다.
- 브라우저 저장 접근은 직접 `document.cookie` / `window.localStorage`를 쓰지 말고 [`lib/browser-persistence.ts`](./lib/browser-persistence.ts)를 통합니다.
- 카테고리는 `essential` 과 `analytics` 두 가지입니다.
- `essential` 에는 쿠키 동의 상태, 개미 색상과 효과음, 등락률 색상, 비회원 채팅 세션 및 닉네임, 곡소리방 비회원 작성자 세션 같은 서비스 동작용 저장이 들어갑니다.
- `analytics` 는 Google Analytics 같은 방문 통계용 저장만 사용하며, 이용자가 `모두 허용`을 선택한 경우에만 활성화합니다.
- 이용자에게 쿠키 선택을 다시 열어야 할 때는 [`components/cookie-consent-button.tsx`](./components/cookie-consent-button.tsx) 또는 [`components/cookie-consent-provider.tsx`](./components/cookie-consent-provider.tsx)의 `openConsentSettings`를 사용합니다.
- NextAuth가 관리하는 로그인/보안 쿠키는 필수 쿠키로 취급합니다.

## 개미인생 설정

로그인과 내 프로필은 상단 계정 영역이나 헤더의 **메뉴**에서 엽니다. 가입 완료 회원은 **내 프로필**에서 잔액과 내공 등급을 확인합니다. **내 프로필 → 포인트 관리** 또는 **메뉴 → 내 포인트 → 내역 보기**로 이동하면 지급·차감 내역과 전체 등급표를 볼 수 있습니다.

메뉴에서 광장·심리 전장·개미극장과 게시판·곡소리방으로 이동하고 개미 색상, 감정 표현, 효과음, 등락률 색상을 설정합니다. 등락률 색상은 가격과 지수의 상승·하락 표시에만 적용합니다. 출처와 수집 기준, 서비스 안내, 정책과 쿠키 설정은 메뉴 하단에 있습니다.

## 환경 변수

기본 예시는 [`.env.example`](./.env.example) 에 있습니다.

다음 값이 필요합니다.

- `SUPABASE_URL` (서버 전용, 기존 `NEXT_PUBLIC_SUPABASE_URL`은 마이그레이션 기간에만 fallback 지원)
- `SUPABASE_SERVICE_ROLE_KEY`
- `NEXTAUTH_SECRET`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `DETECTOR_WRITE_TOKEN`
- `CRON_SECRET` (주가 업다운 정산 크론 인증)
- `ADMIN_EMAIL`

Vercel에서는 Production과 Preview에 각각 해당 환경용 값을 설정합니다. Preview에 production `SUPABASE_SERVICE_ROLE_KEY`를 복제하지 않습니다.

다음 값은 선택 사항입니다.

- `DEFAULT_TIMEZONE`
- `CHAT_TOKEN_SECRET`
- `CHAT_WS_BASE_URL`

## 운영 메모

- Pierrot 워커가 detector status로 보낸 `robots.txt` / 이용약관 확인 결과를 footer 출처 목록에 반영합니다. 수집 비허용 출처는 목록에서 지우지 않고 취소선으로 표시합니다.

## 성능 / 안정성 작업 메모

- 곡소리방 목록은 글 row와 `reply_count`를 먼저 가져오고, 덧글 본문은 사용자가 덧글 영역을 열 때 `/api/goksorry-room/replies`에서 lazy load합니다.
- `reply_count`는 Supabase trigger로 유지하며, 곡소리방 덧글 최대 길이는 160자입니다.
- 로그인 세션 안정성을 위해 NextAuth session cookie 감지는 chunked cookie(`next-auth.session-token.0`, `__Secure-next-auth.session-token.0`)까지 포함합니다.
- 데스크톱 채팅 사이드바와 모바일 채팅 독은 사용자가 열 때만 `LiveChat` 번들과 chat session/WebSocket 초기화를 시작합니다.
- 정책 변경 배너 조회는 60초 cache를 사용하고, 관리자 정책 저장 시 cache tag를 무효화합니다.

## 로컬 실행

```bash
npm install
npm run dev
npm run test:e2e
```

기본 개발 주소는 `http://localhost:3000`입니다. 가입·거래·등급과 화면 검증에는 [포인트 로컬 검증](docs/points.md#로컬-검증)의 임시 PostgreSQL과 `npm run test:points`를 사용합니다.

## DB / Migration Workflow

- Supabase CLI를 사용합니다.
- 기본 작업 디렉터리는 repo root 기준 `npx supabase ... --workdir .` 입니다.
- 링크된 프로젝트 ref는 `kfgqobuusbleqqhstllv` 입니다.
- CLI 적용 경로는 `supabase/migrations` 입니다.
- 리포의 숫자 기반 SQL 히스토리는 `db/migrations` 에 함께 유지합니다.
- 장기 스키마 기준 파일은 `db/schema.sql` 입니다.
- 웹을 배포하기 전에 [포인트 정책과 계좌](docs/points.md#공지와-적용-순서), [주가 업다운](docs/updown.md#정책-문서와-적용-순서)을 포함한 스키마를 적용하고 `CRON_SECRET`을 설정합니다.

## 실시간 채팅 메모

- 채팅 UI는 `/chat` 입니다.
- 웹 앱은 `POST /api/chat/session` 에서 member/guest 세션을 발급합니다.
- 계정 생성 전 상태(`profile_setup_required = true`)에서는 채팅 진입 UI를 숨깁니다.
- 실시간 WebSocket 허브는 별도 Cloudflare Worker/Durable Object를 전제로 합니다.
- 최근 7일 이내의 메시지를 최대 30개까지 유지합니다. 광장과 심리 전장에서는 같은 장면·방에 있는 접속자의 위치도 공유합니다. 메시지와 위치 공유에 등급, 잔액, 거래 내역을 싣지 않습니다.

## API 요약

### 공개 곡소리 지수

외부 개발자에게 문서화하는 API는 `GET /api/overview` 하나입니다. `/docs`, `/docs.txt`, `/openapi.json`의 응답 설명은 `goksorry_index`, `generated_at`, `ttl_sec` 세 필드로 한정합니다. `goksorry_index`는 0~10 사이의 표시용 점수이며 높을수록 곡소리가 큽니다.

### 회원 본인의 포인트

[`GET /api/profile/points`](docs/points.md#회원-조회와-공개-등급)는 로그인한 가입 완료 회원의 잔액과 등급, 최근 거래를 반환합니다. 상단 계정 영역과 메뉴, 내 프로필은 `?summary=1` 조회 결과를 공유합니다. 거래 내역은 포인트 관리 페이지(`/profile/points`)에서만 요청합니다. 모든 응답은 개인 전용이며 캐시하지 않습니다. 포인트 변경은 서버에서 처리합니다.

### 수집 워커

워커는 `DETECTOR_WRITE_TOKEN`을 사용해 `POST /api/ingest`로 허용된 제목·링크, `POST /api/v1/detector/register`로 집계와 상태, `POST /api/v1/analysis/report`로 분석 리포트를 전송합니다. 이 요청은 회원 포인트를 변경하지 않습니다.
