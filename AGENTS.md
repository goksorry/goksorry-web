# AGENTS.md (project: goksorry-web)

## Stack
- Next.js (App Router)
- Supabase (Postgres)
- NextAuth (Google OAuth)
- Supabase CLI for migration workflow
- Deploy target assumption: Vercel

## Required Environment Variables
- `SUPABASE_URL` (server-only; legacy `NEXT_PUBLIC_SUPABASE_URL` fallback during migration)
- `SUPABASE_SERVICE_ROLE_KEY` (server-only)
- `NEXTAUTH_SECRET` (server-only)
- `GOOGLE_CLIENT_ID` (server-only)
- `GOOGLE_CLIENT_SECRET` (server-only)
- `DETECTOR_WRITE_TOKEN` (server-only)
- `ADMIN_EMAIL` (server-only)
- `DEFAULT_TIMEZONE` (optional, default `Asia/Seoul`)
- `CHAT_TOKEN_SECRET` (optional)
- `CHAT_WS_BASE_URL` (optional)
- `CRON_SECRET` (server-only; required in production for updown settlement)

## Responsibilities
- [Service concept](docs/service-concept.md) for community sentiment, the ant world and shared member activities. The public 곡소리 지수 and personal 개미의 내공 have independent inputs.
- Ant world (`/`): full-viewport WebGL room in three scenes (`lib/world.ts` `WORLD_SCENES`): the plaza, whose back wall shows market indices, 곡소리방, Pierrot, 곡소리 지수, feed and the per-community board (panels open detail dialogs); 심리 전장 (hope/fear camps of a stock picked from the mention ranking); 개미극장 (replay). Old `?scene=ecosystem` / `?scene=broadcast` links resolve to battle / plaza (`MERGED_SCENES`)
- Community MVP (Google OAuth only)
- Account creation gate at `/profile`
- Each member uses one [points account](docs/points.md) across the ant world, community and profile. Completed signup grants a single welcome credit. The current balance determines the grade. Only the owner sees the exact balance and history. Board and 곡소리방 posts show the author's current grade. Live chat and ant presence have no grade.
- [주가 업다운](docs/updown.md): members stake points on whether the next close of KOSPI, KOSDAQ, NASDAQ or USD/KRW ends above the previous close. The database enforces deadlines, one entry per target and day, and the stake limit. Vercel Cron (`vercel.json`, `CRON_SECRET`) and member reads settle due rounds.
- Public API documentation covers `GET /api/overview` only. The session-bound `GET /api/profile/points` and `/api/updown` belong to the member UI.
- Editable legal documents via admin (`/admin/policies`)
- Worker integration APIs:
  - `POST /api/ingest` (idempotent upsert)
  - `POST /api/v1/detector/register` (aggregated snapshot)
  - `POST /api/v1/analysis/report` (analysis report)

## Auth and Profile Setup Model
- Google login creates an authenticated session first.
- A `profiles` row is created only after the user completes `/profile` and presses `가입 완료`.
- While `profile_setup_required = true`, the user is authenticated but not a completed member.
- In that setup-required state, community write actions, chat participation, and admin features must stay blocked.
- In that setup-required state, the chat nav link and chat dock should stay hidden.

## Policy Documents
- Terms and privacy documents are stored in `public.policy_document_versions`.
- Public pages `/terms` and `/privacy` render the current effective DB-backed version.
- Admin editing happens in `/admin/policies`.
- If `is_adverse = true`, the new version should be stored as pending for 7 days before taking effect.

## Database Workflow
- Use Supabase CLI from the repo root with `npx supabase ... --workdir .`.
- Linked project ref: `kfgqobuusbleqqhstllv` (Supabase region `ap-northeast-2`, Seoul).
- Index data (market indices, 곡소리 지수, world frame, feed summary) is cached through `lib/bounded-cache.ts` with the budget in `lib/index-cache-policy.ts`: a reload never shows it older than 10 minutes. Do not add another cache layer (fetch `next.revalidate`, bare `unstable_cache`, longer `s-maxage`) on that path without updating the budget.
- Vercel function region must stay `icn1` (Seoul), next to the database. Every server render makes sequential DB round trips, so a cross-region function adds hundreds of ms per page.
- Use `supabase/migrations` as the primary CLI migration path.
- Mirror durable repo-facing SQL history in `db/migrations`.
- Keep `db/schema.sql` aligned when migrations change long-lived schema or seeded bootstrap content.

## Skills
- `goksorry-web-supabase` — Project-specific Supabase CLI workflow for this repository. (file: `/home/jujin/workspace/projects/goksorry/goksorry-web/.codex/skills/goksorry-web-supabase/SKILL.md`)

## How to use skills
- Use `goksorry-web-supabase` for Supabase CLI setup/linking, migration creation or application, `db/schema.sql` sync, legal document seed changes, and deployment prep that depends on Supabase state.
- Open the skill's `SKILL.md` first and load extra files only when needed.
- Resolve relative skill paths from the skill directory before searching elsewhere.
- Keep `goksorry-web`-specific skill changes in this repository instead of editing `~/.codex/skills`, unless the user explicitly asks for a global change.

## Security Rules
- Never use anon key for privileged DB writes.
- Detector write APIs must return `401` when token is missing/invalid.
- Community input must be plain text only.
