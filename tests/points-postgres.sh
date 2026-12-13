#!/usr/bin/env bash
# Disposable local PostgreSQL only. Optional browser pass uses a local PostgREST container.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ${1:-} != --isolated ]]; then
  exec pg_virtualenv -t bash tests/points-postgres.sh --isolated "$@"
fi
shift
[[ $PGHOST == localhost && $PGDATABASE == postgres && $PG_CLUSTER_CONF_ROOT == /tmp/pg_virtualenv.*/* ]]
export PGOPTIONS="-c client_min_messages=warning"
sql() { psql -Xq -v ON_ERROR_STOP=1 "$@"; }
cmp db/migrations/037_ant_points_policies.sql supabase/migrations/*_ant_points_policies.sql
cmp db/migrations/038_ant_points.sql supabase/migrations/*_ant_points.sql
cmp db/migrations/039_updown_policies.sql supabase/migrations/*_updown_policies.sql
cmp db/migrations/040_updown.sql supabase/migrations/*_updown.sql
for file in db/migrations/{037_ant_points_policies,038_ant_points,039_updown_policies,040_updown}.sql; do
  # Keep the fresh schema identical even after another migration is appended.
  cmp "$file" <(grep -F -x -A "$(wc -l < "$file")" -- "-- ${file##*/}" db/schema.sql | tail -n +2)
done
sql -1 -f tests/support/points-roles.sql
for suite in policy retention aggregate world; do
  sql -f "tests/$suite-schema.sql" >/dev/null
done
echo "Policy history, retention, aggregate and world schema checks passed."
createdb -T postgres points_upgrade
sed '/^-- 037_ant_points_policies.sql/,$d' db/schema.sql | sql -d points_upgrade -1 -f - >/dev/null
sql -d points_upgrade -1 -f tests/points-schema.sql
echo "Upgrade, replay, privileges, transaction rollback, withdrawal and rejoin passed."
sql -1 -f db/schema.sql -f db/migrations/037_ant_points_policies.sql -f db/migrations/038_ant_points.sql \
  -f db/migrations/039_updown_policies.sql -f db/migrations/040_updown.sql >/dev/null
echo "Single-transaction bootstrap and migration replay passed."
sql -f tests/updown-schema.sql
echo "Updown schedule, stake limits, settlement, streaks, refunds, relief and withdrawal passed."

# Race two independent connections with one unit of spending power.
member=00000000-0000-4000-8000-000000000001
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
for i in 1 2; do
  sql -d points_upgrade -Atc "set role service_role; select apply_point_transaction('$member','price_entry',-700,'concurrent$i')" >"$tmp/$i" 2>&1 &
  pids[i]=$!
done
successes=0
for i in 1 2; do
  if wait "${pids[i]}"; then
    grep -qx 300 "$tmp/$i"
    successes=$((successes+1))
  else
    grep -q 'Insufficient points' "$tmp/$i"
  fi
done
[[ $successes == 1 ]]
for i in 1 2 3 4; do
  sql -d points_upgrade -Atc "set role service_role; select apply_point_transaction('$member','prediction_reward',80,'same-reward')" >"$tmp/$i" &
  pids[i]=$!
done
for i in 1 2 3 4; do wait "${pids[i]}"; grep -qx 380 "$tmp/$i"; done
[[ $(sql -d points_upgrade -Atc "select balance from point_accounts where profile_id='$member'") == 380 ]]
[[ $(sql -d points_upgrade -Atc "select count(*) from point_transactions where profile_id='$member'") == 3 ]]
echo "Concurrent debits and idempotent parallel rewards passed."

# Upgrade the points-only database, then race two maximum stakes on one balance.
sql -d points_upgrade -1 -f db/migrations/039_updown_policies.sql -f db/migrations/040_updown.sql \
  -f db/migrations/039_updown_policies.sql -f db/migrations/040_updown.sql
racer=00000000-0000-4000-8000-000000000002
sql -d points_upgrade -c "insert into updown_rounds(target, round_date, closes_at, settles_at)
  values ('kospi', '2026-01-05', now() + interval '1 hour', now() + interval '2 hours'),
         ('kosdaq', '2026-01-05', now() + interval '1 hour', now() + interval '2 hours')"
for i in 1 2; do
  sql -d points_upgrade -Atc "set role service_role; select updown_place_entry('$racer', (select id from updown_rounds order by id offset $((i-1)) limit 1), 'up', 200)" >"$tmp/$i" 2>&1 &
  pids[i]=$!
done
successes=0
for i in 1 2; do
  if wait "${pids[i]}"; then
    grep -qx 800 "$tmp/$i"
    successes=$((successes+1))
  else
    grep -q 'Updown stake or side is not allowed' "$tmp/$i"
  fi
done
[[ $successes == 1 ]]
[[ $(sql -d points_upgrade -Atc "select count(*) from updown_entries where profile_id='$racer'") == 1 ]]
echo "Updown upgrade, replay and concurrent stake limits passed."

if [[ ${1:-} == --browser ]]; then
  shift
  # Serve the real temporary schema to Next.js. Bind only to loopback and
  # mint a one-off local service token. No linked project or OAuth credentials.
  export PGRST_DB_URI="postgresql://$PGUSER:$PGPASSWORD@127.0.0.1:$PGPORT/postgres"
  export PGRST_DB_ANON_ROLE=anon PGRST_SERVER_HOST=127.0.0.1 PGRST_SERVER_PORT=3117
  PGRST_JWT_SECRET=$(openssl rand -hex 32)
  export PGRST_JWT_SECRET
  POINT_TEST_KEY=$(node --input-type=module <<'JS'
import { createHmac } from "node:crypto";
const part = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
const token = part({ alg: "HS256", typ: "JWT" }) + "." + part({ role: "service_role", exp: Math.floor(Date.now() / 1000) + 3600 });
console.log(token + "." + createHmac("sha256", process.env.PGRST_JWT_SECRET).update(token).digest("base64url"));
JS
  )
  export POINT_TEST_KEY
  container=$(docker run --rm -d --network host -e PGRST_DB_URI -e PGRST_DB_ANON_ROLE -e PGRST_JWT_SECRET \
    -e PGRST_SERVER_HOST -e PGRST_SERVER_PORT "${POSTGREST_IMAGE:-postgrest/postgrest:v12.2.3}")
  trap 'docker stop -t 2 "$container" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
  unset PGRST_JWT_SECRET PGRST_DB_URI
  curl -fs --retry 10 --retry-delay 1 --retry-connrefused "http://127.0.0.1:3117/" -o /dev/null
  # No previous Next.js fetch-cache entries or writes to the working build.
  export POINT_TEST_APP="$tmp/app"
  mkdir -p "$POINT_TEST_APP"
  tar --exclude=.next/cache -cf - .next package.json next.config.mjs | tar -C "$POINT_TEST_APP" -xf -
  ln -s "$PWD/node_modules" "$PWD/public" "$POINT_TEST_APP/"
  npx playwright test --config playwright.points.config.ts "$@"
fi
