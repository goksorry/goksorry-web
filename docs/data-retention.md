# Data retention

## Member points

The [site-wide points account](service-concept.md) follows the member across the web and ant world views. The account balance, transaction IDs, timestamps, reasons, amounts, resulting balances and idempotency keys stay with the profile until withdrawal or service closure. The seven-day cleanup for snapshots and chat does not expire these transactions. [주가 업다운](updown.md) entries (round, side, stake, result, payout, streak and entry time) are kept the same way and are deleted with the account on withdrawal. Rounds hold no member data and are kept.

The web derives each author’s current grade from the balance when reading board and 곡소리방 posts or replies, including older posts. The grade reveals a balance range. Only the owner can read the exact balance and transaction history through the app. World snapshots, live chat messages and ant presence events carry no account balance, history or grade.

Voluntary and administrator-initiated withdrawal both delete the profile, cascading to the account and transactions. The seven-day rejoin hold keeps no point data. A completed signup after the hold creates a new account with a new 1,000P welcome credit. See [point transactions and rollout](points.md) and [database changes](../db/README.md).

## Other retention schedules

In PostgreSQL, pg_cron runs `goksorry_private.run_data_retention()` twice daily at 03:00 and 15:00 Asia/Seoul (06:00/18:00 UTC), independent of traffic and ingest. External posts and linked sentiment expire after 24 hours. Reports, snapshots, withdrawn identifiers and expired or revoked token rows expire after seven days. Active member/guest posts remain until deletion. Deleted posts and replies are physically removed, including dependent comments. Source previews are cleared and a constraint prevents future body storage.

The cleanup function uses invoker rights in a non-exposed schema. Neither public nor service-role clients can call it by RPC. Check `goksorry_private.retention_status`, `cron.job` and `cron.job_run_details` with a privileged connection. Investigate failed runs or a last-success age above 13 hours. Cron history expires after seven days. This change adds no alert delivery service.

The chat hub keeps at most 30 messages younger than seven days. Durable alarms expire idle history. `/admin/chat` lists/deletes messages via administrator-only routes and 60-second action-bound server tokens. Reconnect replaces history. Messages omit member IDs. Withdrawing an account does not automatically delete chat messages.

The worker runs cleanup independently at 03:00 and 15:00 KST under the shared lock, waiting up to ten minutes for an active collection run. Numeric buckets and title/link retries expire after six hours. URL hashes expire after 24 hours. Backups, scan reports and inactive logs expire after seven days. A stopped machine cleans up after restart.

The [earlier retention migration](../db/migrations/031_reduce_retention_cadence.sql) scheduled privacy revision `b782af64-6e13-4a1a-a38d-60ba8f48a9a2` for 2026-11-25 00:00 Asia/Seoul or later. The [subsequent public-title update](community-content-scope.md) superseded that schedule. The [points rollout](points.md#공지와-적용-순서) has a separate 168-hour notice for both terms and privacy.

GA retention and provider backups/logs remain unverified. Application deletion is not proof of immediate erasure of provider recovery copies or prior AI inputs.

Validation uses disposable PostgreSQL tests for retention, cascades and permissions, Python unit tests, workerd tests for alarms, restarts and authentication, a Next.js build and policy browser tests. Never run fixtures against production.

Ingest, snapshot writes and login no longer scan/delete expired records in bulk. A returning user can still clear their own expired withdrawal hold. The worker checks queued retries for freshness during collection. Expired records are physically removed on the next scheduled pass (up to about 12 hours later under normal operation).

## Public-title scope update (2026-11-17)

External title/URL records and their per-post results now use a 24-hour threshold with the same twice-daily cleanup. Bodies, author profiles and rewritten titles are not stored. Local raw analysis queues are retired; only a six-hour title/link delivery queue is retained. Numeric six-hour aggregates drive community indices independently of title display. See [community content scope](community-content-scope.md).

## Dedupe and sampling update — 2026-11-18

Worker URL hashes expire after 24 hours from classification; observing a duplicate does not renew that timestamp. Numeric index buckets and title/link retries still expire after six hours. Only numeric sampling cursor positions and per-run counts accompany this state; no body, preview or author profile is added. Cleanup applies the same independent expiry windows. Existing six-hour hash records are retained during rollout; previously expired hashes are not reconstructed.
