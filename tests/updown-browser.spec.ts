import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import type { UpdownState } from "../lib/updown";
import { prepareWorld } from "./world-fixture";

const origin = "http://localhost:3116";
const rest = "http://127.0.0.1:3117";
const headers = { Origin: origin };
const apiMember = "40000000-0000-4000-8000-000000000001";
const player = "40000000-0000-4000-8000-000000000002";
const broke = "40000000-0000-4000-8000-000000000003";
const email = (id: string) => `updown-${id.slice(-4)}@example.invalid`;

function sql(source: string) {
  if (!process.env.PG_CLUSTER_CONF_ROOT?.includes("/pg_virtualenv.") || process.env.PGHOST !== "localhost") {
    throw new Error("Test requires the throw-away cluster in tests/points-postgres.sh");
  }
  return execFileSync("psql", ["-XqAt", "-v", "ON_ERROR_STOP=1", "-c", source], { encoding: "utf8" }).trim();
}

async function login(page: Page, id: string) {
  const value = await encode({
    secret: "local-points-test-only",
    token: { email: email(id), googleSub: id, appUserId: id, name: "테스트", profileSetupRequired: true }
  });
  await page.context().addCookies([{ name: "next-auth.session-token", value, url: origin }]);
}

// Move a member's round into the past and settle it there, in one statement,
// so the server never sees a due round and never asks the quote source.
// Later calls pass fewer `daysAgo`, so their rounds stay the most recent.
function settle(member: string, target: string, daysAgo: number, basis: number, result: number) {
  return sql(`
    with moved as (
      update updown_rounds r set round_date = r.round_date - ${daysAgo}, closes_at = now() - interval '2 hours', settles_at = now() - interval '1 hour'
      from updown_entries e where e.round_id = r.id and e.profile_id = '${member}' and e.status = 'pending' and r.target = '${target}'
      returning r.id)
    select updown_settle_round(id, ${basis}, ${result}) from moved`);
}

async function openWorld(page: Page) {
  await prepareWorld(page);
  await page.unroute("**/api/auth/session");
  await page.goto("/");
  await expect(page.locator(".hd2d-stage")).toHaveAttribute("data-renderer", /^(webgl|unsupported)$/);
}

test.beforeAll(() => {
  sql(`insert into profiles(id, email, google_sub, nickname, created_at, nickname_confirmed_at, age_confirmed_at, terms_agreed_at, privacy_agreed_at)
    select id, 'updown-' || right(id::text, 4) || '@example.invalid', id::text, '오르내림' || right(id::text, 1), now() - interval '1 day', now(), now(), now(), now()
    from unnest(array['${apiMember}', '${player}', '${broke}']::uuid[]) id
    on conflict (id) do nothing`);
});

test.beforeEach(async ({ page }) => {
  await page.context().addCookies([{ name: "goksorry-cookie-consent", value: "v1:essential", url: origin }]);
  await page.route("https://**/*", (route) => route.abort());
});

test("only a completed member can read or place entries, and the server enforces every rule", async ({ page }) => {
  const { request } = page;
  expect((await request.get("/api/updown")).status()).toBe(401);
  expect((await request.post("/api/updown", { headers, data: { action: "relief" } })).status()).toBe(401);
  for (const path of ["/updown_rounds", "/updown_entries"]) expect((await request.get(rest + path)).ok()).toBe(false);
  for (const [name, data] of Object.entries({
    updown_open_rounds: {}, claim_point_relief: { p_profile_id: apiMember },
    updown_settle_round: { p_round_id: 1, p_basis: 1, p_result: 2 },
    updown_place_entry: { p_profile_id: apiMember, p_round_id: 1, p_side: "up", p_stake: 10 }
  })) expect((await request.post(`${rest}/rpc/${name}`, { data })).ok(), name).toBe(false);
  expect((await request.get("/api/internal/updown/settle")).status()).toBe(401);
  expect((await request.get("/api/internal/updown/settle", { headers: { Authorization: "Bearer wrong-cron-test-only" } })).status()).toBe(401);
  const cron = await request.get("/api/internal/updown/settle", { headers: { Authorization: "Bearer local-cron-test-only" } });
  expect(await cron.json()).toEqual({ settled: [] });

  await login(page, apiMember);
  const read = await request.get("/api/updown");
  expect(read.headers()["cache-control"]).toContain("no-store");
  const state: UpdownState = await read.json();
  expect(state).toMatchObject({ balance: "1000", relief: null, relief_claimed_today: false });
  expect(state.targets.map((target) => [target.id, target.entry, target.streak, Date.parse(target.round!.closes_at) > Date.now()]))
    .toEqual([["kospi", null, 0, true], ["kosdaq", null, 0, true], ["nasdaq", null, 0, true], ["usdkrw", null, 0, true]]);
  const round = state.targets[0].round!.id;

  expect((await request.post("/api/updown", { data: { round_id: round, side: "up", stake: "10" } })).status()).toBe(403);
  for (const data of [{}, { round_id: round, side: "up", stake: 10 }, { round_id: round, side: "flat", stake: "10" },
    { round_id: round, side: "up", stake: "-10" }, { round_id: "1 or 1=1", side: "up", stake: "10" }]) {
    expect((await request.post("/api/updown", { headers, data })).status(), JSON.stringify(data)).toBe(400);
  }
  for (const stake of ["9", "201", "999999999999999999"]) {
    const refused = await request.post("/api/updown", { headers, data: { round_id: round, side: "up", stake } });
    expect([refused.status(), await refused.json()]).toEqual([400, { error: "걸 수 있는 포인트 범위를 벗어났어요." }]);
  }
  expect((await request.post("/api/updown", { headers, data: { round_id: "999999", side: "up", stake: "10" } })).status()).toBe(409);
  const relief = await request.post("/api/updown", { headers, data: { action: "relief" } });
  expect([relief.status(), await relief.json()]).toEqual([409, { error: "잔액이 100P 미만일 때만 받을 수 있어요." }]);

  const placed = await request.post("/api/updown", { headers, data: { round_id: round, side: "up", stake: "200" } });
  expect(placed.status(), await placed.text()).toBe(200);
  const after: UpdownState = await placed.json();
  expect(after.balance).toBe("800");
  expect(after.targets[0].entry).toMatchObject({ side: "up", stake: "200", status: "pending", payout: "0" });
  const again = await request.post("/api/updown", { headers, data: { round_id: round, side: "down", stake: "10" } });
  expect([again.status(), await again.json()]).toEqual([409, { error: "이미 참여한 회차예요." }]);
  // The limit follows the reduced balance.
  const second = state.targets[1].round!.id;
  expect((await request.post("/api/updown", { headers, data: { round_id: second, side: "down", stake: "161" } })).status()).toBe(400);
  expect((await request.post("/api/updown", { headers, data: { round_id: second, side: "down", stake: "160" } })).status()).toBe(200);
  expect(sql(`select string_agg(kind || amount, ',' order by id) from point_transactions where profile_id='${apiMember}'`))
    .toBe("signup1000,updown_entry-200,updown_entry-160");
  // Nothing about another member appears in the response.
  expect(JSON.stringify(after)).not.toMatch(/profile|request_key|4000-8000/);
});

test("a member enters from the top bar without the dialog changing size and sees the result after settlement", async ({ page }) => {
  await login(page, player);
  await openWorld(page);
  const toggle = page.getByRole("button", { name: /^업다운/ });
  await expect(toggle.locator("i")).toHaveText("4");
  await toggle.click();
  const dialog = page.getByRole("dialog", { name: "주가 업다운" });
  await expect(dialog.locator(".updown-balance")).toContainText("1,000P");
  await expect(dialog.locator(".updown-row")).toHaveCount(4);
  const kosdaq = dialog.locator(".updown-row", { has: page.getByRole("heading", { name: "코스닥" }) });
  await expect(kosdaq.locator(".updown-when")).toContainText("남음");
  const stakes = dialog.getByRole("group", { name: "한 번에 걸 포인트" });
  await expect(stakes.getByRole("button")).toHaveText(["최소10P", "5%50P", "10%100P", "최대200P"]);
  await expect(stakes.getByRole("button", { name: "최소" })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.locator(".updown-hint")).toContainText("변경하거나 취소할 수 없어요");
  // Choosing an amount, arming a side and entering never move or resize anything.
  const layout = () => dialog.evaluate((node) => [node.getBoundingClientRect(), ...[...node.querySelectorAll(".updown-row")]
    .map((row) => row.getBoundingClientRect())].map((box) => [box.x, box.y, box.width, box.height].map(Math.round).join()).join(" "));
  const before = await layout();
  await stakes.getByRole("button", { name: "최대" }).click();
  await kosdaq.getByRole("button", { name: "상승" }).click();
  const confirm = kosdaq.getByRole("button", { name: "상승에 200P 확정" });
  await expect(confirm).toBeVisible();
  await expect(kosdaq.getByRole("button", { name: "하락" })).toBeVisible();
  expect(await layout()).toBe(before);
  // The other side takes over the armed state. Nothing is entered until the second press.
  await kosdaq.getByRole("button", { name: "하락" }).click();
  await expect(kosdaq.getByRole("button", { name: "하락에 200P 확정" })).toBeVisible();
  await expect(confirm).toHaveCount(0);
  await kosdaq.getByRole("button", { name: "상승" }).click();
  await confirm.click();
  await expect(kosdaq.locator(".updown-mine")).toContainText("▲ 상승에 200P");
  await expect(kosdaq.locator(".updown-when")).toContainText("참여 완료");
  await expect(kosdaq.getByRole("button")).toHaveCount(0);
  await expect(dialog.locator(".updown-balance")).toContainText("800P");
  await expect(stakes.getByRole("button")).toHaveText(["최소10P", "5%40P", "10%80P", "최대160P"]);
  expect(await layout()).toBe(before);
  await dialog.getByRole("button", { name: "주가 업다운 닫기" }).click();
  await expect(toggle.locator("i")).toHaveText("3");
  await expect(page.locator(".world-account .header-points")).toContainText("800P");

  // A win pays twice the stake. The result opens before the entries, once.
  const results = dialog.getByRole("region", { name: "지난 결과" });
  const next = results.getByRole("button", { name: "다음 회차 보기" });
  expect(settle(player, "kosdaq", 30, 700, 701)).toBe("settled");
  await page.reload();
  await expect(toggle.locator("i")).toHaveText("4");
  await page.getByRole("button", { name: "메뉴", exact: true }).click();
  await page.getByRole("button", { name: /주가 업다운/ }).click();
  await expect(results.getByRole("heading")).toHaveText("적중했어요!");
  await expect(results.locator("li")).toHaveText(/코스닥\d+\/\d+\(.\) · 상승에 200P적중\+400P/);
  await expect(results.locator(".updown-results-hero strong")).toHaveText("400P");
  await expect(dialog.locator(".updown-row")).toHaveCount(0);
  await next.click();
  await expect(results).toHaveCount(0);
  await expect(dialog).toBeFocused();
  await expect(dialog.locator(".updown-balance")).toContainText("1,200P");
  await expect(kosdaq.getByRole("button", { name: "하락" })).toBeEnabled();
  await expect(page.locator(".world-account .header-points")).toContainText("1,200P");

  // A loss and a refund on the following rounds, then the history page names each change.
  await stakes.getByRole("button", { name: "최소" }).click();
  await kosdaq.getByRole("button", { name: "하락" }).click();
  await kosdaq.getByRole("button", { name: "하락에 10P 확정" }).click();
  await expect(kosdaq.locator(".updown-mine")).toContainText("▼ 하락에 10P");
  const kospi = dialog.locator(".updown-row", { has: page.getByRole("heading", { name: "코스피" }) });
  await kospi.getByRole("button", { name: "상승" }).click();
  await kospi.getByRole("button", { name: "상승에 10P 확정" }).click();
  await expect(kospi.locator(".updown-mine")).toBeVisible();
  expect(settle(player, "kosdaq", 20, 700, 701)).toBe("settled");
  expect(settle(player, "kospi", 20, 700, 701)).toBe("settled");
  // Several new results share one view. The win already shown is not among them.
  await page.reload();
  await expect(toggle.locator("i")).toHaveText("4");
  await toggle.click();
  await expect(results.getByRole("heading")).toHaveText("2개 중 1개 적중!");
  await expect(results.locator("li")).toHaveText([/코스피.*적중\+20P/, /코스닥.*실패−10P/]);
  if (process.env.POINT_SCREENSHOT_DIR) {
    await page.waitForTimeout(450);
    await page.screenshot({ path: `${process.env.POINT_SCREENSHOT_DIR}/updown-results-burst.png` });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${process.env.POINT_SCREENSHOT_DIR}/updown-results.png` });
  }
  await next.click();
  await expect(dialog.locator(".updown-row")).toHaveCount(4);
  if (process.env.POINT_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.POINT_SCREENSHOT_DIR}/updown-entries.png` });
  // Seen results stay out of the way on the next opening and can be replayed.
  await dialog.getByRole("button", { name: "주가 업다운 닫기" }).click();
  await toggle.click();
  await expect(dialog.locator(".updown-row")).toHaveCount(4);
  await expect(results).toHaveCount(0);
  await dialog.getByRole("button", { name: "지난 결과" }).click();
  await expect(results.locator("li")).toHaveCount(2);
  await next.click();
  await kosdaq.getByRole("button", { name: "상승" }).click();
  await kosdaq.getByRole("button", { name: "상승에 10P 확정" }).click();
  await expect(kosdaq.locator(".updown-mine")).toBeVisible();
  expect(settle(player, "kosdaq", 10, 700, 700)).toBe("cancelled");
  await page.goto("/profile/points");
  await expect(page.locator(".point-card .point-balance")).toHaveText("1,200 P");
  await expect(page.locator(".point-history li")).toContainText([
    "경기 취소 환불", "주가 업다운 참여", "예측 성공 보상", "주가 업다운 참여", "주가 업다운 참여", "예측 성공 보상", "주가 업다운 참여", "가입 축하"
  ]);
});

test("guests see the rules, and a member below 100P is topped up once a day on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await openWorld(page);
  const toggle = page.getByRole("button", { name: /^업다운/ });
  await expect(toggle.locator("i")).toHaveCount(0);
  await toggle.click();
  const dialog = page.getByRole("dialog", { name: "주가 업다운" });
  await expect(dialog.getByRole("button", { name: "구글 로그인" })).toBeVisible();
  await expect(dialog.locator(".updown-rules")).toHaveAttribute("open", "");
  await expect(dialog.locator(".updown-rules li")).toHaveCount(5);
  await expect(dialog.locator(".updown-row")).toHaveCount(0);
  await expect(dialog.locator(".world-footnote")).toContainText("투자 권유가 아닙니다");

  sql(`select apply_point_transaction('${broke}', 'price_entry', -970, 'spend')`);
  await login(page, broke);
  await page.reload();
  await expect(page.locator(".hd2d-stage")).toHaveAttribute("data-renderer", /^(webgl|unsupported)$/);
  await expect(page.locator(".world-account .header-points")).toBeVisible();
  // Four actions and the account still fit the narrow top bar.
  const bar = await page.locator(".world-topbar").evaluate((node) => ({
    overflow: node.scrollWidth - node.clientWidth,
    outside: [...node.querySelectorAll("button, a")].filter((item) => {
      const box = item.getBoundingClientRect();
      return box.width > 0 && (box.left < 0 || box.right > window.innerWidth);
    }).length
  }));
  expect(bar).toEqual({ overflow: 0, outside: 0 });
  await expect(toggle.locator("i")).toHaveCount(0);
  await toggle.click();
  await expect(dialog.locator(".updown-row").first()).toContainText("50P 이상 있어야 참여할 수 있어요");
  await expect(dialog.getByRole("button", { name: "상승" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "70P 받기" }).click();
  await expect(dialog.locator(".updown-balance")).toContainText("100P");
  await expect(dialog.locator(".updown-relief")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "상승" })).toHaveCount(4);
  expect(await dialog.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  if (process.env.POINT_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.POINT_SCREENSHOT_DIR}/updown-narrow.png` });

  // Spending below the floor again the same day shows that the relief is used.
  const row = dialog.locator(".updown-row").first();
  await expect(dialog.getByRole("group", { name: "한 번에 걸 포인트" }).getByRole("button")).toHaveText(["최소10P", "최대20P"]);
  await dialog.getByRole("button", { name: "최대" }).click();
  await row.getByRole("button", { name: "상승" }).click();
  await row.getByRole("button", { name: "상승에 20P 확정" }).click();
  await expect(dialog.locator(".updown-balance")).toContainText("80P");
  await expect(dialog.locator(".updown-relief")).toContainText("오늘의 빈손 구제는 이미 받았어요");
  await expect(dialog.getByRole("button", { name: /받기/ })).toHaveCount(0);
  expect(sql(`select string_agg(kind || amount, ',' order by id) from point_transactions where profile_id='${broke}'`))
    .toBe("signup1000,price_entry-970,relief70,updown_entry-20");
});

test("an entry due for settlement holds the dialog until its result arrives, on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await login(page, apiMember);
  const settlesAt = (offset: number) => new Date(Date.now() + offset).toISOString();
  const entry = { round_date: "2026-12-11", settles_at: settlesAt(-60_000), side: "up", stake: "200", status: "pending", payout: "0" };
  const state = (settled: boolean) => ({
    balance: "800", relief: null, relief_claimed_today: false,
    targets: [["kospi", "코스피"], ["kosdaq", "코스닥"], ["nasdaq", "나스닥"], ["usdkrw", "달러/원"]].map(([id, label], index) => ({
      id, label, entry: null, streak: 0,
      round: { id: String(index + 1), round_date: "2026-12-14", closes_at: settlesAt(3_600_000), settles_at: settlesAt(7_200_000) },
      waiting: index === 0 && !settled ? [entry] : [], results: index === 0 && settled ? [{ ...entry, status: "lost" }] : []
    }))
  });
  let release = () => {};
  const settled = new Promise<void>((resolve) => { release = resolve; });
  let opened = false;
  await page.route("**/api/updown", async (route) => {
    const fresh = opened;
    if (fresh) await settled;
    await route.fulfill({ json: state(fresh) }).catch(() => {});
  });
  await openWorld(page);
  const toggle = page.getByRole("button", { name: /^업다운/ });
  await expect(toggle.locator("i")).toHaveText("4");
  opened = true;
  await toggle.click();
  const dialog = page.getByRole("dialog", { name: "주가 업다운" });
  await expect(dialog.getByRole("status")).toHaveText("결과를 확인하는 중…");
  await expect(dialog.locator(".updown-row")).toHaveCount(0);
  release();
  const results = dialog.getByRole("region", { name: "지난 결과" });
  await expect(results.getByRole("heading")).toHaveText("이번엔 빗나갔어요");
  await expect(results.locator("li")).toHaveText(/코스피.*실패−200P/);
  if (process.env.POINT_SCREENSHOT_DIR) {
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${process.env.POINT_SCREENSHOT_DIR}/updown-lost.png` });
  }
  await results.getByRole("button", { name: "다음 회차 보기" }).click();
  await dialog.getByRole("button", { name: "최대" }).click();
  await dialog.getByRole("button", { name: "하락" }).first().click();
  await expect(dialog.getByRole("button", { name: "하락에 160P 확정" })).toBeVisible();
  if (process.env.POINT_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.POINT_SCREENSHOT_DIR}/updown-armed.png` });
});
