import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { POINT_GRADES } from "../lib/points";
import { prepareWorld } from "./world-fixture";

const origin = "http://localhost:3116";
const rest = "http://127.0.0.1:3117";
const profilePath = "/api/profile/points";
const headers = { Origin: origin };
const member = "10000000-0000-4000-8000-000000000001";
const author = "10000000-0000-4000-8000-000000000002";
const newcomer = "10000000-0000-4000-8000-000000000003";
const post = "20000000-0000-4000-8000-000000000001";
const entry = "30000000-0000-4000-8000-000000000001";
const email = (id: string) => `test-${id.slice(-4)}@example.invalid`;
const signup = { nickname: "처음개미", age_confirmed: true, terms_agreed: true, privacy_agreed: true };
// The current versions: the updown release, which keeps the points notices.
const pointPolicies = {
  terms: "7f1fdb6a-5b95-4fd0-a214-2abc9def79cc",
  privacy: "8525232f-e9c3-4be0-a739-416b1eb6bcb3"
};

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

test.beforeAll(() => {
  if (sql(`select count(*) from profiles where id='${member}'`) === "1") return;
  sql(`
    insert into profiles(id, email, google_sub, nickname, created_at, nickname_confirmed_at, age_confirmed_at, terms_agreed_at, privacy_agreed_at)
    values ('${member}', '${email(member)}', '${member}', '씨앗수집가', now()-interval '1 day', now(),now(),now(),now()),
           ('${author}', '${email(author)}', '${author}', '오래된개미', now()-interval '1 day', now(),now(),now(),now());
    select apply_point_transaction('${author}','prediction_reward',9223372036854774807,'big-win');
    insert into community_posts(id,board_id,author_id,title,content)
      select '${post}',id,'${author}','오늘의 이야기','같이 이야기해요.' from boards where slug = 'free';
    insert into community_comments(post_id,author_id,content) values ('${post}','${member}','반갑습니다.');
    insert into goksorry_room_entries(id,author_kind,author_id,author_label,content)
      values ('${entry}','member','${author}','오래된개미','광장에 오신 걸 환영합니다.');
    insert into goksorry_room_entries(author_kind,guest_owner_hash,author_label,content)
      values ('guest','isolated-guest','손님','처음 왔어요.');
    insert into goksorry_room_replies(entry_id,author_kind,author_id,author_label,content)
      values ('${entry}','member','${member}','씨앗수집가','안녕하세요.');
  `);
});

test.beforeEach(async ({ page }) => {
  await page.context().addCookies([{ name: "goksorry-cookie-consent", value: "v1:essential", url: origin }]);
  await page.route("https://**/*", (route) => route.abort());
});

test("only a completed owner sees exact balances, no public write endpoint", async ({ page }) => {
  const { request } = page;
  expect((await request.get(profilePath)).status()).toBe(401);
  expect((await request.get(rest + "/point_accounts")).ok()).toBe(false);
  expect((await request.post(rest + "/rpc/apply_point_transaction", { data: {
    p_profile_id: member, p_kind: "prediction_reward", p_amount: 100, p_request_key: "client"
  } })).ok()).toBe(false);
  await login(page, member);
  const own = await request.get(profilePath + "?profile_id=" + author);
  expect(own.status(), await own.text()).toBe(200);
  expect(own.headers()["cache-control"]).toContain("no-store");
  expect(await own.json()).toEqual({
    balance: "1000", grade: 2, next_cursor: null,
    transactions: [{ id: expect.any(String), amount: "1000", kind: "signup", balance_after: "1000", created_at: expect.any(String) }]
  });
  expect(await (await request.get(profilePath + "?summary=1")).json()).toEqual({ balance: "1000", grade: 2 });
  for (const cursor of ["0", "-1", "9223372036854775808", "10,or.()"]) {
    expect((await request.get(profilePath + "?before=" + cursor)).status()).toBe(400);
  }
  expect((await request.post(profilePath, { headers, data: { amount: 9999 } })).status()).toBe(405);
  await login(page, author);
  expect(await (await request.get(profilePath)).json()).toMatchObject({ balance: "9223372036854775807", grade: 20 });
});

test("setup gate, double submit, stale session after withdrawal, and rejoin", async ({ page }) => {
  await login(page, newcomer);
  const { request } = page;
  expect((await request.get(profilePath)).status()).toBe(403);
  await page.goto("/profile/points");
  await expect(page).toHaveURL(/\/profile\?next=/);
  expect(new URL(page.url()).searchParams.get("next")).toBe("/profile/points");
  await expect(page.getByRole("heading", { name: "계정 생성" })).toBeVisible();
  await expect(page.locator(".point-welcome")).toContainText("1,000P");
  await expect(page.locator(".point-badge, .header-points")).toHaveCount(0);
  const missing = await request.patch("/api/profile", { headers, data: { ...signup, privacy_agreed: false } });
  expect(missing.status(), await missing.text()).toBe(400);
  expect(sql(`select count(*) from point_accounts where profile_id='${newcomer}'`)).toBe("0");
  const submit = () => request.patch("/api/profile", { headers, data: { ...signup, balance: 50000, grade: 20 } });
  const results = await Promise.all([submit(), submit()]);
  expect(results.map((response) => response.status())).toEqual([200, 200]);
  const check = async () => expect(await (await request.get(profilePath)).json()).toMatchObject({
    balance: "1000", grade: 2, transactions: [{ kind: "signup", amount: "1000" }]
  });
  await check();
  expect((await request.delete("/api/profile", { headers })).status()).toBe(200);
  expect((await request.get(profilePath)).status()).toBe(403);
  const hold = () => sql(`select withdrawn_at from withdrawn_accounts where email='${email(newcomer)}'`);
  const firstWithdrawal = hold();
  expect(firstWithdrawal).toBeTruthy();
  expect((await request.delete("/api/profile", { headers })).status()).toBe(200);
  expect(hold()).toEqual(firstWithdrawal);
  expect((await submit()).status()).toBe(403);
  expect(sql(`select count(*) from point_transactions where profile_id='${newcomer}'`)).toBe("0");
  sql(`update withdrawn_accounts set withdrawn_at = now() - interval '7 days' where email='${email(newcomer)}'`);
  expect((await submit()).status()).toBe(200);
  await check();
});

test("database author grades agree with profile at every boundary", async () => {
  const bounds = POINT_GRADES.map((grade) => grade.minimum);
  const points = bounds.flatMap((start, index) => [start, (bounds[index + 1] ?? 10_000_000_010) - 1]);
  const expected = points.map((_, index) => Math.floor(index / 2) + 1);
  const actual = sql(`
    begin;
    insert into profiles (email,nickname,nickname_confirmed_at,age_confirmed_at,terms_agreed_at,privacy_agreed_at)
      select 'tier'||n||'@example.invalid','tier'||n,now(),now(),now(),now() from generate_series(1,40) n;
    update point_accounts a set balance = (array[${points}]::bigint[])[substring(p.nickname from 5)::integer]
      from profiles p where a.profile_id = p.id and p.nickname like 'tier%';
    select grade from point_author_grades(array(select id from profiles where nickname like 'tier%'),array[${bounds}]::bigint[])
      join point_accounts using (profile_id) order by balance;
    rollback;
  `);
  expect(actual.split("\n").map(Number)).toEqual(expected);
});

async function checkLayout(page: Page, label: string) {
  await page.evaluate(() => document.fonts.ready);
  const overflow = await page.evaluate(() => {
    const elements = document.querySelectorAll("html, .world-topbar, .header-points, .point-badge, .point-card, .point-grade-dialog, .point-grades, .point-history, .header-auth-shell");
    const failures = [...elements].filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
      .map((el) => [el.className || el.tagName, el.scrollWidth, el.clientWidth]);
    for (const child of document.querySelectorAll(".header-points > span, .point-badge")) {
      const rect = child.getBoundingClientRect();
      if (rect.width && child.matches(".point-badge")) {
        const ant = child.querySelector(".point-ant")!.getBoundingClientRect();
        const style = getComputedStyle(child);
        if (ant.width < 5 || ant.height < 8 || style.color !== "rgb(22, 34, 41)") {
          failures.push([child.parentElement!.className, style.color, ant.width, ant.height]);
        }
      }
      if (!rect.width || child.closest(".world-wall-copy")) continue;
      const parent = child.closest(".header-profile-link") ?? child.parentElement!;
      const box = parent.getBoundingClientRect();
      if (rect.left < box.left - 1 || rect.right > box.right + 1 || rect.right > innerWidth + 1 || rect.left < -1) {
        failures.push([child.className, rect.left, rect.right, box.left, box.right]);
      }
    }
    return failures;
  });
  if (process.env.POINT_SCREENSHOT_DIR) {
    await page.screenshot({ path: `${process.env.POINT_SCREENSHOT_DIR}/${label}.png`, fullPage: true });
  }
  expect(overflow, label).toEqual([]);
}

test("menu prompts guests to sign in and lets a member retry a failed balance lookup", async ({ page }) => {
  await prepareWorld(page);
  await page.unroute("**/api/auth/session");
  let reads = 0;
  await page.route("**/api/profile/points?summary=1", route => {
    reads++;
    return reads === 1 ? route.fulfill({ status: 503, json: {} }) : route.continue();
  });
  const trigger = page.getByRole("button", { name: "메뉴", exact: true });
  const points = page.locator(".menu-points");
  await page.goto("/");
  await expect(page.locator(".hd2d-stage")).toHaveAttribute("data-renderer", /^(webgl|unsupported)$/);
  await trigger.click();
  await expect(points).toContainText("로그인 후 확인");
  expect(reads).toBe(0);
  await login(page, member);
  await page.reload();
  await expect(page.locator(".hd2d-stage")).toHaveAttribute("data-renderer", /^(webgl|unsupported)$/);
  await trigger.click();
  await expect(points).toContainText("조회 실패");
  await expect(points).not.toContainText("0P");
  await points.getByRole("button", { name: "다시 시도" }).click();
  await expect(points).toContainText("1,000P");
  await expect(page.locator(".world-account .header-points")).toContainText("1,000P");
  expect(reads).toBe(2);
});

test("old history links reach the points page, and guests see only the login prompt", async ({ page }) => {
  const reads: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === profilePath) reads.push(request.url());
  });
  await page.goto("/profile?points=history");
  await expect(page).toHaveURL("/profile/points");
  await expect(page.getByRole("heading", { name: "포인트 관리" })).toBeVisible();
  await expect(page.locator("main").getByRole("button", { name: /로그인/ })).toBeVisible();
  await expect(page.locator(".point-balance, .point-history, .point-grades")).toHaveCount(0);
  expect(reads).toEqual([]);
  await login(page, member);
  await page.goto("/profile?points=history");
  await expect(page).toHaveURL("/profile/points");
  await expect(page.locator(".point-history li")).toContainText("가입 축하");
  await page.locator("main").getByRole("link", { name: "내 프로필" }).click();
  await expect(page).toHaveURL("/profile");
  await expect(page.locator(".point-summary .point-balance")).toHaveText("1,000 P");
  await expect(page.locator(".point-history")).toHaveCount(0);
});

test("admins see their own points alongside profile and moderation links", async ({ page }) => {
  const admin = "10000000-0000-4000-8000-000000000007";
  sql(`insert into profiles(id,email,google_sub,nickname,role,nickname_confirmed_at,age_confirmed_at,terms_agreed_at,privacy_agreed_at)
       values ('${admin}', '${email(admin)}', '${admin}', '관리개미', 'admin', now(), now(), now(), now())`);
  await login(page, admin);
  await prepareWorld(page);
  await page.unroute("**/api/auth/session");
  await page.goto("/");
  await expect(page.locator(".world-account .header-points")).toContainText("1,000P");
  await page.getByRole("button", { name: "메뉴", exact: true }).click();
  const menu = page.getByRole("dialog", { name: "메뉴", exact: true });
  await expect(menu.getByRole("link", { name: "내 프로필" })).toHaveAttribute("href", "/profile");
  await expect(menu.getByRole("link", { name: /내 포인트/ })).toContainText("1,000P");
  await expect(menu.getByRole("navigation", { name: "관리자" }).getByRole("link")).toHaveCount(4);
});

for (const width of [1366, 390]) {
  test(`profile, board, comments, room, and ant world at ${width}px`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: 844 });
    await login(page, member);
    const reads: string[] = [];
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.pathname === profilePath) reads.push(url.search);
    });
    await page.goto("/profile");
    await expect(page.locator(".header-points:visible .point-badge")).toHaveAccessibleName("2단 씨앗개미");
    const card = page.locator(".point-card");
    await expect(card.locator(".point-balance")).toHaveText("1,000 P");
    await expect(card.locator(".point-badge")).toHaveAccessibleName("2단 씨앗개미");
    await expect(page.locator(".point-history, .point-grade-dialog, .point-meter, .point-next")).toHaveCount(0);
    await checkLayout(page, `summary-${width}`);
    expect(reads).toEqual(["?summary=1"]);
    await card.getByRole("link", { name: "포인트 관리" }).click();
    await expect(page).toHaveURL("/profile/points");
    await expect(page.getByRole("heading", { name: "포인트 관리" })).toBeVisible();
    await expect(page.locator("main form")).toHaveCount(0);
    await expect(card.locator(".point-history li")).toContainText("가입 축하");
    expect(reads).toEqual(["?summary=1", ""]);
    await expect(card.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    await expect(card).toContainText("다음 등급 새싹개미까지 1P");
    await checkLayout(page, `management-${width}`);
    const openGrades = page.getByRole("button", { name: "전체 등급표" });
    const grades = page.getByRole("dialog", { name: "전체 등급표" });
    await openGrades.click();
    const close = grades.getByRole("button", { name: "등급표 닫기" });
    await expect(close).toBeFocused();
    await expect(grades.getByRole("listitem")).toHaveCount(20);
    await expect(grades.locator("[aria-current]")).toContainText("씨앗개미");
    await expect(grades.locator("[aria-current]")).toBeInViewport();
    await expect(grades.getByRole("listitem").last()).toContainText("100억P 이상");
    await checkLayout(page, `grades-${width}`);
    await page.keyboard.press("Tab");
    await expect(grades.getByRole("list")).toBeFocused();
    await page.keyboard.press("End");
    await expect(grades.getByRole("listitem").last()).toBeInViewport();
    await expect(close).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(grades).toBeHidden();
    await expect(openGrades).toBeFocused();
    await openGrades.click();
    await expect(grades.locator("[aria-current]")).toBeInViewport();
    await page.mouse.click(4, 4);
    await expect(grades).toBeHidden();
    await expect(page).toHaveURL("/profile/points");
    await expect(card.locator(".point-history li")).toContainText("가입 축하");
    await expect(card.locator(".point-history time")).toHaveAttribute("datetime", /T/);
    await expect(card.locator(".point-history li")).toContainText("+1,000P잔액 1,000P");
    await checkLayout(page, `transactions-${width}`);
    // Let same-origin Next.js link prefetches finish before replacing the document.
    await page.waitForLoadState("networkidle");

    for (const path of ["/community", "/community/free", `/community/free/${post}`]) {
      const response = await page.goto(path);
      expect(await response!.text()).not.toContain("9223372036854775807");
      await expect(page.locator("main").getByRole("img", { name: "20단 전설개미" })).toBeVisible();
      await expect(page.locator(".header-points:visible")).toContainText("1,000P");
      await checkLayout(page, `board-${path.split("/").length}-${width}`);
      await page.waitForLoadState("networkidle");
    }
    await expect(page.locator(".community-comment-meta .point-badge").first()).toHaveAccessibleName("2단 씨앗개미");
    await page.goto("/goksorry-room");
    const topic = page.locator(".goksorry-room-entry").filter({ hasText: "광장에 오신 걸" });
    await expect(topic.locator(".goksorry-room-entry-main .point-badge")).toHaveAccessibleName("20단 전설개미");
    await expect(page.locator(".goksorry-room-entry").filter({ hasText: "손님" }).locator(".point-badge")).toHaveCount(0);
    await topic.getByRole("button", { name: /덧글/ }).click();
    await expect(topic.locator(".goksorry-room-reply .point-badge").first()).toHaveAccessibleName("2단 씨앗개미");
    await checkLayout(page, `room-${width}`);
    await page.waitForLoadState("networkidle");

    await prepareWorld(page);
    await page.unroute("**/api/auth/session");
    await page.unroute("**/api/goksorry-room*");
    await page.goto("/");
    await expect(page.locator(".world-account .point-badge")).toHaveAccessibleName("2단 씨앗개미");
    await expect(page.locator(".world-account .header-points")).toContainText("1,000P");
    await expect(page.locator(".hd2d-stage")).toHaveAttribute("data-renderer", /^(webgl|unsupported)$/);
    if (width < 600) {
      await page.locator('.world-wall-arrow[data-dir="left"]').click();
      await expect(page.locator(".world-root")).toHaveAttribute("data-wall-section", "0");
      await expect.poll(() => page.locator('[data-wall-panel="room"]').evaluate((el) =>
        Math.abs(el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2 - innerWidth / 2))).toBeLessThan(3);
    }
    // In the static portrait layout the other wall sections are truly hidden.
    await expect(page.locator('[data-wall-panel="room"] .point-badge').first()).toHaveAccessibleName("20단 전설개미");
    await checkLayout(page, `world-${width}`);
    await page.locator('[data-wall-panel="room"] button').click();
    await expect(page.locator(".world-panel .goksorry-room-entry-main .point-badge").first()).toHaveAccessibleName("20단 전설개미");
    await checkLayout(page, `world-room-${width}`);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "메뉴", exact: true }).click();
    const menu = page.getByRole("dialog", { name: "메뉴", exact: true });
    await expect(menu.getByRole("link", { name: "내 프로필" })).toHaveAttribute("href", "/profile");
    await expect(menu.locator(".menu-identity")).toContainText("씨앗수집가");
    await expect(menu.getByRole("img", { name: "2단 씨앗개미" })).toBeVisible();
    const points = menu.getByRole("link", { name: /내 포인트/ });
    await expect(points).toBeInViewport();
    await expect(points).toContainText("1,000P");
    await checkLayout(page, `menu-member-${width}`);
    await points.click();
    await expect(page).toHaveURL("/profile/points");
    await expect(page.getByRole("heading", { name: "포인트 내역" })).toBeVisible();
    await expect(page.locator(".point-history li").first()).toContainText("가입 축하");
    expect(errors).toEqual([]);
  });
}

test("public reads and newly posted responses expose only the current grade", async ({ page }) => {
  const { request } = page;
  const room = await (await request.get("/api/goksorry-room")).json();
  expect(room.entries).toEqual(expect.arrayContaining([
    expect.objectContaining({ author_kind: "member", author_grade: 20 }),
    expect.objectContaining({ author_kind: "guest", author_grade: null })
  ]));
  expect(JSON.stringify(room)).not.toMatch(/balance|point_transactions|request_key|9223372036854775807|author_id/);
  const replies = await (await request.get(`/api/goksorry-room/replies?entry_id=${entry}`)).json();
  expect(replies.replies[0]).toMatchObject({ author_grade: 2 });
  expect(JSON.stringify(replies)).not.toMatch(/balance|point_transactions|request_key|author_id/);
  await page.goto("/community");
  await expect(page.locator(".header-points")).toHaveCount(0);
  await expect(page.locator(".community-post-author .point-badge")).toHaveAccessibleName("20단 전설개미");
  await login(page, member);
  for (const [path, values, key] of [
    ["/api/community/comments", { post_id: post }, "comment"],
    ["/api/goksorry-room/entries", {}, "entry"],
    ["/api/goksorry-room/replies", { entry_id: entry }, "reply"]
  ] as const) {
    const res = await request.post(path, { headers, data: { ...values, content: "바로 쓴 글", author_grade: 20 } });
    expect(res.status(), await res.text()).toBe(200);
    expect((await res.json())[key]).toMatchObject({ author_grade: 2 });
    expect(await res.text()).not.toMatch(/balance|point_transactions|request_key|author_id/);
  }
});

test("visible balance, promotion, demotion, history paging and top rank on narrow screens", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await login(page, member);
  await page.goto("/profile/points");
  const card = page.locator(".point-card");
  await expect(card.locator(".point-standing .point-badge")).toHaveAccessibleName("2단 씨앗개미");
  sql(`select apply_point_transaction('${member}','prediction_reward',1,'promote')`);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(card.locator(".point-standing .point-badge")).toHaveAccessibleName("3단 새싹개미");
  await expect(page.locator(".header-points:visible .point-badge")).toHaveAccessibleName("3단 새싹개미");
  sql(`select apply_point_transaction('${member}','updown_entry',-1001,'spend')`);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(card.locator(".point-standing .point-badge")).toHaveAccessibleName("1단 꼬마개미");
  await expect(card.locator(".point-balance")).toHaveText("0 P");
  sql(`select apply_point_transaction('${member}','prediction_reward',1,'win-'||n) from generate_series(1,20) n`);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(card.locator(".point-balance")).toHaveText("20 P");
  await expect(card.locator(".point-history li")).toHaveCount(20);
  await card.getByRole("button", { name: "이전 내역 더 보기" }).click();
  await expect(card.locator(".point-history li")).toHaveCount(23);
  const openGrades = card.getByRole("button", { name: "전체 등급표" });
  const dialog = page.getByRole("dialog", { name: "전체 등급표" });
  await page.evaluate(() => window.scrollTo(0, 80));
  // Use pointer coordinates so Playwright does not scroll the trigger into view before clicking.
  const box = (await openGrades.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "등급표 닫기" }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => window.scrollY)).toBe(80);
  await expect(card.locator(".point-history li")).toHaveCount(23);
  await expect(card.locator(".point-history li").nth(20)).toContainText("-1,001P잔액 0P");
  await expect(card.locator(".point-history li").last()).toContainText("가입 축하");
  await checkLayout(page, "history-360");
  await page.goto(`/community/free/${post}`);
  await expect(page.locator(".community-comment-meta .point-badge").first()).toHaveAccessibleName("1단 꼬마개미");
  sql(`select apply_point_transaction('${member}','prediction_reward',980,'restore')`);
  await page.reload();
  await expect(page.locator(".community-comment-meta .point-badge").first()).toHaveAccessibleName("2단 씨앗개미");
  await login(page, author);
  await page.goto("/profile/points");
  await expect(card.locator(".point-balance")).toContainText("9,223,372,036,854,775,807");
  await expect(card.locator(".point-next")).toContainText("최고 등급");
  await expect(card.locator(".point-history li").first()).toContainText("9,223,372,036,854,775,807P");
  await checkLayout(page, "max-history-360");
  await page.setViewportSize({ width: 320, height: 568 });
  await openGrades.click();
  await expect(dialog.locator("[aria-current]")).toContainText("전설개미");
  await expect(dialog.locator("[aria-current]")).toBeInViewport({ ratio: .95 });
  await checkLayout(page, "grades-320");
  await dialog.getByRole("button", { name: "등급표 닫기" }).click();
});

test("real signup form gives exactly one welcome receipt and updates the account slot", async ({ page }) => {
  const applicant = "10000000-0000-4000-8000-000000000004";
  await login(page, applicant);
  await page.goto("/profile/points");
  await expect(page.getByRole("heading", { name: "계정 생성" })).toBeVisible();
  await page.getByRole("textbox", { name: "닉네임", exact: true }).fill("가입테스트");
  await page.getByRole("button", { name: "닉네임 중복확인" }).click();
  await page.getByText("필수 사항 전체 동의").click();
  await page.getByRole("button", { name: "가입 완료" }).click();
  await expect(page).toHaveURL("/profile/points");
  await expect(page.locator(".point-history li")).toContainText("가입 축하");
  await expect(page.locator(".point-balance")).toHaveText("1,000 P");
  await expect(page.locator(".header-points:visible .point-badge")).toHaveAccessibleName("2단 씨앗개미");
  await expect(page.locator(".point-welcome")).toHaveCount(0);
  expect(sql(`select count(*) from point_transactions where profile_id = '${applicant}'`)).toBe("1");
  await page.locator("main").getByRole("link", { name: "내 프로필" }).click();
  await expect(page.locator(".point-summary .point-balance")).toHaveText("1,000 P");
  await page.getByRole("button", { name: "회원탈퇴" }).click();
  await page.getByRole("button", { name: "정말 탈퇴합니다" }).click();
  await expect.poll(() => sql(`select count(*) from point_accounts where profile_id='${applicant}'`)).toBe("0");
});

test("largest balance fits mobile account slots and the profile", async ({ page }) => {
  await login(page, author);
  await prepareWorld(page);
  await page.unroute("**/api/auth/session");
  await page.unroute("**/api/goksorry-room*");
  await page.goto("/");
  await expect(page.locator(".world-account .point-badge")).toHaveAccessibleName("20단 전설개미");
  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByRole("button", { name: "메뉴", exact: true }).click();
  await expect(page.locator(".menu-points")).toContainText("9,223,372,036,854,775,807P");
  await checkLayout(page, "menu-largest");
  expect(await page.locator(".world-panel-body").evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await page.keyboard.press("Escape");
  for (const width of [320, 350, 360, 375, 380, 390, 412, 430, 431, 768, 960, 1091, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await checkLayout(page, `topbar-${width}`);
  }
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/profile");
    await expect(page.locator(".point-card .point-badge")).toHaveAccessibleName("20단 전설개미");
    await expect(page.locator(".header-points:visible").first()).toBeVisible();
    await checkLayout(page, `profile-${width}`);
  }
});

test("new comments, room posts and replies render the member badge immediately", async ({ page }) => {
  await login(page, member);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/community/free/${post}`);
  await expect(page.locator(".header-points:visible")).toBeVisible();
  await page.getByLabel("댓글 작성").fill("새 댓글의 작성자");
  const submitted = page.waitForResponse((res) => res.url().endsWith("/api/community/comments") && res.request().method() === "POST");
  await page.getByRole("button", { name: "댓글 등록" }).click();
  expect((await submitted).status()).toBe(200);
  const comment = page.locator(".community-comment-card").filter({ hasText: "새 댓글의 작성자" });
  await expect(comment.locator(".point-badge")).toHaveAccessibleName("2단 씨앗개미");
  // The comment form also refreshes the parent server component after posting.
  await page.waitForLoadState("networkidle");
  await expect(comment).toHaveCount(1);
  await page.goto("/goksorry-room");
  await expect(page.locator(".header-points:visible")).toBeVisible();
  await page.getByLabel("한줄 의견").fill("새 글의 작성자");
  await page.locator(".goksorry-room-entry-form button[type=submit]").click();
  const topic = page.locator(".goksorry-room-entry").filter({ hasText: "새 글의 작성자" });
  await expect(topic.locator(".goksorry-room-entry-main .point-badge")).toHaveAccessibleName("2단 씨앗개미");
  expect(await topic.locator(".goksorry-room-entry-main .goksorry-room-author-name").evaluate(
    (node) => node.scrollWidth <= node.clientWidth + 1
  )).toBe(true);
  await topic.getByRole("button", { name: /덧글/ }).click();
  await topic.getByLabel("덧글", { exact: true }).fill("새 답글의 작성자");
  await topic.locator(".goksorry-room-reply-form button[type=submit]").click();
  await expect(topic.locator(".goksorry-room-reply .point-badge")).toHaveAccessibleName("2단 씨앗개미");
  await checkLayout(page, "new-reply-375");
});

test("failed summary and history reads can be retried and signing out clears the balance", async ({ page }) => {
  await login(page, member);
  await page.route("**/api/profile/points?summary=1", (route) => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await page.goto("/profile");
  await expect(page.locator(".header-points")).toHaveCount(0);
  await page.getByRole("button", { name: "다시 시도" }).click();
  await expect(page.locator(".point-balance")).toHaveText("1,000 P");
  await page.route("**/api/profile/points", (route) => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await page.getByRole("link", { name: "포인트 관리" }).click();
  await page.getByRole("button", { name: "다시 시도" }).click();
  await expect(page.locator(".point-history li").first()).toContainText("잔액 1,000P");
  await page.getByRole("button", { name: "로그아웃" }).first().click();
  await expect(page.locator(".point-card, .header-points")).toHaveCount(0);
  await expect.poll(async () => (await page.request.get(profilePath)).status()).toBe(401);
});

test("a rename preserves the balance and forced withdrawal removes the account but keeps the hold", async ({ page }) => {
  const user = "10000000-0000-4000-8000-000000000005";
  const admin = "10000000-0000-4000-8000-000000000006";
  const { request } = page;
  sql(`
    insert into profiles(id,email,google_sub,nickname,role,nickname_confirmed_at,age_confirmed_at,terms_agreed_at,privacy_agreed_at)
    values ('${user}', '${email(user)}','${user}','닉네임변경전','user',now(),now(),now(),now()),
           ('${admin}', '${email(admin)}','${admin}','관리자','admin',now(),now(),now(),now());
    select apply_point_transaction('${user}', 'price_entry', -956, 'rename-play');
  `);
  await login(page, user);
  const nickname = "긴닉네임을".repeat(6);
  const rename = await request.patch("/api/profile", { headers, data: { nickname, balance: 9999999 } });
  expect(rename.status(), await rename.text()).toBe(200);
  expect(await (await request.get(profilePath)).json()).toMatchObject({
    balance: "44", grade: 1, transactions: [{ kind: "price_entry" }, { kind: "signup" }]
  });
  await page.goto("/profile");
  await expect(page.locator(".point-card .point-badge")).toHaveAccessibleName("1단 꼬마개미");
  for (const width of [320, 390, 768, 960, 1091, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    await checkLayout(page, `long-nickname-${width}`);
  }
  const path = "/api/admin/members/" + user;
  expect((await request.delete(path, { headers })).status()).toBe(403);
  await login(page, admin);
  const detail = await request.get(path);
  expect(detail.status(), await detail.text()).toBe(200);
  expect((await detail.json()).member.nickname).toBe(nickname);
  expect(await detail.text()).not.toMatch(/balance|point_transactions|request_key/);
  expect((await request.delete(path, { headers })).status()).toBe(200);
  expect(sql(`select count(*) from point_accounts where profile_id='${user}'`)).toBe("0");
  expect(sql(`select count(*) from point_transactions where profile_id='${user}'`)).toBe("0");
  expect(sql(`select reason from withdrawn_accounts where google_sub='${user}' and email='${email(user)}'`)).toBe("admin_forced_withdrawal");
  await login(page, user);
  expect((await request.patch("/api/profile", { headers, data: { ...signup, nickname } })).status()).toBe(403);
});

test("member badges stay readable in the board and room", async ({ page }) => {
  await login(page, author);
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    for (const [route, selector, label] of [
      ["/community", ".community-post-author", "board"],
      [`/community/free/${post}`, ".community-comment-meta", "comment"],
      ["/goksorry-room", ".goksorry-room-entry-main", "room"]
    ]) {
      await page.goto(route);
      await expect(page.locator(selector + " .point-badge").first()).toBeVisible();
      await expect(page.locator(".header-points:visible").first()).toBeVisible();
      await checkLayout(page, `${label}-${width}`);
    }
  }
});

test("the current policies explain points immediately and keep their version links", async ({ page }) => {
  const legal = page.locator(".legal-page");
  for (const [type, id] of Object.entries(pointPolicies)) {
    await page.goto("/" + type);
    await expect(page.locator(".policy-change-banner")).toHaveCount(0);
    await expect(legal.locator("aside")).toHaveCount(0);
    await expect(legal.locator("p strong").first()).toHaveText("현재 적용 중");
    await expect(legal).toContainText("정확한 잔액과 거래 내역은 본인만 조회");
    await expect(legal).toContainText("비회원과 실시간 채팅에는 등급을 표시하지 않습니다");
    if (type === "terms") {
      await expect(legal.getByRole("link", { name: "내 프로필" })).toHaveAttribute("href", "/profile");
      await expect(legal).toContainText("1,000P");
    } else {
      await expect(legal).toContainText("탈퇴 시 계정과 함께 삭제");
      await expect(legal).toContainText("7일 이내의 최근 30건");
    }
    await legal.locator(".legal-history summary").click();
    await legal.locator(`a[href="/${type}?version=${id}"]`).click();
    await expect(page).toHaveURL(`/${type}?version=${id}`);
    await expect(legal.locator("p strong").first()).toHaveText("현재 적용 중");
    await expect(legal).toContainText("개미의 내공");
  }
});
