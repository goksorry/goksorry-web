import { expect, test, type Page } from "@playwright/test";

const CHAT_LAYOUT_ENABLED = Boolean(process.env.CHAT_WS_BASE_URL);

const preparePage = async (page: Page) => {
  await page.context().addCookies([
    { name: "goksorry-cookie-consent", value: "v1:essential", domain: "127.0.0.1", path: "/" }
  ]);
};

const mockGuestChatSession = async (page: Page, onRequest?: () => void) => {
  await page.route("**/api/chat/session", async (route) => {
    onRequest?.();
    const chatBaseUrl = process.env.CHAT_WS_BASE_URL ?? "ws://127.0.0.1:8787/ws";
    const separator = chatBaseUrl.includes("?") ? "&" : "?";

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ws_url: `${chatBaseUrl}${separator}token=playwright-chat-token`,
        viewer: {
          kind: "guest",
          display_name: "guest",
          can_filter_guests: false,
          can_send: true,
          default_filter: "all"
        },
        expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString()
      })
    });
  });
};

const buildRoomEntry = (id: string, index: number) => ({
  id,
  content: `무한 스크롤 테스트 의견 ${index}`,
  author_kind: "guest",
  author_label: "테스터",
  created_at: new Date(Date.UTC(2026, 4, 17, 0, index, 0)).toISOString(),
  reply_count: 0,
  can_delete: false,
  is_mine: false,
  replies: []
});


test.describe("site header, room and chat", () => {
  test("header share button is mobile-only", async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 760 });
    await preparePage(page);
    await page.goto("/auth/login");

    const defaultShareButton = page.locator(".header .header-share-button");
    await expect(defaultShareButton).toHaveCount(1);
    await expect(defaultShareButton).toBeHidden();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(defaultShareButton).toBeVisible();
  });

  test("mobile sharing preserves the query and hash without adding display options", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: async (data: ShareData) => {
          (window as Window & { __lastSharedUrl?: string }).__lastSharedUrl = data.url;
        }
      });
    });
    await preparePage(page);
    await page.goto("/community?sort=recent#board");

    await expect
      .poll(async () => {
        const url = new URL(page.url());
        return {
          sort: url.searchParams.get("sort"),
          theme: url.searchParams.get("theme"),
          hash: url.hash
        };
      })
      .toEqual({
        sort: "recent",
        theme: null,
        hash: "#board"
      });

    const shareButton = page.locator(".header-share-button");
    await expect(shareButton).toBeVisible();
    await shareButton.click();

    await expect
      .poll(async () => page.evaluate(() => (window as Window & { __lastSharedUrl?: string }).__lastSharedUrl ?? null))
      .toBe("https://goksorry.com/community?sort=recent#board");
  });

  test("goksorry room guest nickname is required and reused for entries and replies", async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 760 });
    await preparePage(page);

    let entryPostBody: Record<string, unknown> | null = null;
    let replyPostBody: Record<string, unknown> | null = null;
    await page.route("**/api/goksorry-room**", async (route) => {
      const request = route.request();
      const requestUrl = new URL(request.url());
      const method = request.method();

      if (requestUrl.pathname.endsWith("/api/goksorry-room/entries") && method === "POST") {
        entryPostBody = JSON.parse(request.postData() ?? "{}") as Record<string, unknown>;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            entry: {
              id: "entry-created",
              content: entryPostBody.content,
              author_kind: "guest",
              author_label: entryPostBody.guest_nickname,
              created_at: "2026-05-18T01:00:00.000Z",
              reply_count: 0,
              can_delete: true,
              is_mine: true,
              replies: []
            }
          })
        });
        return;
      }

      if (requestUrl.pathname.endsWith("/api/goksorry-room/replies") && method === "POST") {
        replyPostBody = JSON.parse(request.postData() ?? "{}") as Record<string, unknown>;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            reply: {
              id: "reply-created",
              entry_id: replyPostBody.entry_id,
              content: replyPostBody.content,
              author_kind: "guest",
              author_label: replyPostBody.guest_nickname,
              created_at: "2026-05-18T01:01:00.000Z",
              can_delete: true,
              is_mine: true
            }
          })
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          viewer: { kind: "guest" },
          entries: [
            {
              id: "entry-base",
              content: "기존 익명 의견",
              author_kind: "guest",
              author_label: "기존닉",
              created_at: "2026-05-18T00:00:00.000Z",
              reply_count: 0,
              can_delete: false,
              is_mine: false,
              replies: []
            }
          ],
          next_cursor: null
        })
      });
    });

    await page.goto("/goksorry-room");
    const entryForm = page.locator(".goksorry-room-entry-form");
    await expect(entryForm.locator(".goksorry-room-nickname-label input")).toBeVisible();
    await expect(entryForm.locator(".goksorry-room-nickname-label input")).toHaveAttribute("maxlength", "10");
    await entryForm.locator(".goksorry-room-input-label input").fill("익명 글");
    await expect(entryForm.locator("button[type='submit']")).toBeDisabled();
    await entryForm.locator(".goksorry-room-nickname-label input").fill("개미");
    await expect(entryForm.locator("button[type='submit']")).toBeEnabled();
    await entryForm.locator("button[type='submit']").click();

    await expect.poll(() => entryPostBody).toEqual({
      content: "익명 글",
      guest_nickname: "개미"
    });
    const createdEntry = page.locator(".goksorry-room-entry").first();
    await expect(createdEntry.locator(".goksorry-room-author-name")).toHaveText("개미");
    await expect(createdEntry.locator(".goksorry-room-guest-marker")).toHaveText("*");
    const createdAuthorWeight = await createdEntry
      .locator(".goksorry-room-author-name")
      .evaluate((element) => Number.parseInt(window.getComputedStyle(element).fontWeight, 10));
    expect(createdAuthorWeight).toBeGreaterThanOrEqual(700);
    await expect
      .poll(async () =>
        page.evaluate((cookieName) => {
          const entry = document.cookie
            .split(";")
            .map((part) => part.trim())
            .find((part) => part.startsWith(`${cookieName}=`));
          return entry ? decodeURIComponent(entry.slice(cookieName.length + 1)) : null;
        }, "goksorry_guest_chat_nickname")
      )
      .toBe("개미");

    await createdEntry.getByRole("button", { name: "덧글 0" }).click();
    const replyForm = createdEntry.locator(".goksorry-room-reply-form");
    await replyForm.locator(".goksorry-room-input-label input").fill("익명 덧글");
    await replyForm.locator("button[type='submit']").click();
    await expect.poll(() => replyPostBody).toEqual({
      entry_id: "entry-created",
      content: "익명 덧글",
      guest_nickname: "개미"
    });
    await expect(createdEntry.locator(".goksorry-room-reply .goksorry-room-author-name")).toHaveText("개미");
    await expect(createdEntry.locator(".goksorry-room-reply .goksorry-room-guest-marker")).toHaveText("*");
  });

  test("goksorry room guest nickname defaults from chat nickname payload", async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 760 });
    await preparePage(page);

    const entryPostBodies: Record<string, unknown>[] = [];
    await page.route("**/api/goksorry-room**", async (route) => {
      const request = route.request();
      const requestUrl = new URL(request.url());
      const method = request.method();

      if (requestUrl.pathname.endsWith("/api/goksorry-room/entries") && method === "POST") {
        const entryPostBody = JSON.parse(request.postData() ?? "{}") as Record<string, unknown>;
        entryPostBodies.push(entryPostBody);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            entry: {
              id: `entry-created-${entryPostBodies.length}`,
              content: entryPostBody.content,
              author_kind: "guest",
              author_label: entryPostBody.guest_nickname,
              created_at: "2026-05-18T01:00:00.000Z",
              reply_count: 0,
              can_delete: true,
              is_mine: true,
              replies: []
            }
          })
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          viewer: {
            kind: "guest",
            default_guest_nickname: "채팅닉"
          },
          entries: [],
          next_cursor: null
        })
      });
    });

    await page.goto("/goksorry-room");
    const entryForm = page.locator(".goksorry-room-entry-form");
    const nicknameInput = entryForm.locator(".goksorry-room-nickname-label input");
    const contentInput = entryForm.locator(".goksorry-room-input-label input");
    const submitButton = entryForm.locator("button[type='submit']");

    await expect(nicknameInput).toHaveValue("채팅닉");
    await contentInput.fill("기본 닉 글");
    await expect(submitButton).toBeEnabled();
    await submitButton.click();
    await expect.poll(() => entryPostBodies[0]).toEqual({
      content: "기본 닉 글",
      guest_nickname: "채팅닉"
    });

    await nicknameInput.fill("수정닉");
    await contentInput.fill("수정 닉 글");
    await submitButton.click();
    await expect.poll(() => entryPostBodies[1]).toEqual({
      content: "수정 닉 글",
      guest_nickname: "수정닉"
    });
  });

  test("goksorry room author markers distinguish guest, owner, and admin-delete rows", async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 760 });
    await preparePage(page);
    await page.route("**/api/goksorry-room**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          viewer: { kind: "member" },
          entries: [
            {
              id: "entry-admin-delete",
              content: "관리자는 삭제할 수 있지만 내 글은 아닙니다.",
              author_kind: "guest",
              author_label: "손님",
              created_at: "2026-05-18T00:00:00.000Z",
              reply_count: 0,
              can_delete: true,
              is_mine: false,
              replies: []
            },
            {
              id: "entry-mine",
              content: "내 회원 글입니다.",
              author_kind: "member",
              author_label: "내닉",
              created_at: "2026-05-18T00:01:00.000Z",
              reply_count: 0,
              can_delete: true,
              is_mine: true,
              replies: []
            }
          ],
          next_cursor: null
        })
      });
    });

    await page.goto("/goksorry-room");
    await expect(page.locator(".goksorry-room-nickname-label")).toHaveCount(0);
    await expect(page.locator(".goksorry-room-entry")).toHaveCount(2);
    const guestEntry = page.locator(".goksorry-room-entry").first();
    const mineEntry = page.locator(".goksorry-room-entry").nth(1);
    await expect(guestEntry.locator(".goksorry-room-guest-marker")).toHaveText("*");
    await expect(guestEntry.getByRole("button", { name: "삭제" })).toBeVisible();
    await expect(mineEntry.locator(".goksorry-room-guest-marker")).toHaveCount(0);

    const weights = await page.evaluate(() => {
      const read = (selector: string) =>
        Number.parseInt(window.getComputedStyle(document.querySelector(selector) as HTMLElement).fontWeight, 10);
      return {
        guest: read(".goksorry-room-entry:first-child .goksorry-room-author-name"),
        mine: read(".goksorry-room-entry:nth-child(2) .goksorry-room-author-name")
      };
    });
    expect(weights.mine).toBeGreaterThanOrEqual(700);
    expect(weights.guest).toBeLessThan(weights.mine);
  });

  test("goksorry room infinite scroll appends entries inside the list region on the board", async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 760 });
    await preparePage(page);
    await page.route("**/api/goksorry-room**", async (route) => {
      const requestUrl = new URL(route.request().url());
      const cursor = requestUrl.searchParams.get("cursor");
      const entries =
        cursor === "cursor-2"
          ? Array.from({ length: 3 }, (_, index) => buildRoomEntry(`page-2-${index + 1}`, index + 41))
          : Array.from({ length: 40 }, (_, index) => buildRoomEntry(`page-1-${index + 1}`, index + 1));

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          entries,
          next_cursor: cursor === "cursor-2" ? null : "cursor-2"
        })
      });
    });

    await page.goto("/goksorry-room");
    const entrySelector = ".goksorry-room-entry";
    const listRegion = page.locator(".goksorry-room-list-region").first();
    await expect(page.locator(entrySelector)).toHaveCount(40);
    await expect(listRegion).toBeVisible();

    const listMetrics = await listRegion.evaluate((element) => ({
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      windowScrollHeight: document.documentElement.scrollHeight,
      windowClientHeight: document.documentElement.clientHeight
    }));
    expect(listMetrics.scrollHeight).toBeGreaterThan(listMetrics.clientHeight);

    await listRegion.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(page.locator(entrySelector)).toHaveCount(43);
  });

  test("goksorry room mobile puts entry and reply content above meta rows on the board", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await preparePage(page);
    const entryContent =
      "모바일 곡소리방 긴 의견은 첫 번째 줄 영역에서 여러 줄로 자연스럽게 이어지고 작성자와 날짜와 버튼들은 아래 줄에 모여야 합니다.";
    const replyContent =
      "모바일 답글도 긴 문장이 내용 영역에서 여러 줄로 표시되고 작성자와 날짜와 삭제 버튼은 그 아래 줄에 표시되어야 합니다.";

    await page.route("**/api/goksorry-room**", async (route) => {
      const requestUrl = new URL(route.request().url());
      if (requestUrl.pathname.endsWith("/api/goksorry-room/replies")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            replies: [
              {
                id: "reply-mobile-1",
                entry_id: "entry-mobile-1",
                content: replyContent,
                author_kind: "guest",
                author_label: "답글작성자",
                created_at: "2026-05-17T01:01:00.000Z",
                can_delete: true
              }
            ]
          })
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          entries: [
            {
              id: "entry-mobile-1",
              content: entryContent,
              author_kind: "guest",
              author_label: "작성자",
              created_at: "2026-05-17T01:00:00.000Z",
              reply_count: 1,
              can_delete: true,
              replies: []
            }
          ],
          next_cursor: null
        })
      });
    });

    const readEntryMobileLayout = async () =>
      page.locator(".goksorry-room-entry").first().evaluate((entry) => {
        const content = entry.querySelector(".goksorry-room-entry-main > p") as HTMLElement;
        const meta = entry.querySelector(".goksorry-room-entry-main .goksorry-room-meta") as HTMLElement;
        const actions = entry.querySelector(".goksorry-room-actions") as HTMLElement;
        const time = meta.querySelector("time") as HTMLElement;
        const contentRect = content.getBoundingClientRect();
        const metaRect = meta.getBoundingClientRect();
        const actionsRect = actions.getBoundingClientRect();
        const contentStyle = window.getComputedStyle(content);
        const range = document.createRange();
        range.selectNodeContents(content);
        const contentLineCount = Array.from(range.getClientRects()).filter(
          (rect) => rect.width > 0 && rect.height > 0
        ).length;
        range.detach();

        return {
          contentLineCount,
          contentWhiteSpace: contentStyle.whiteSpace,
          contentTextOverflow: contentStyle.textOverflow,
          contentBottom: contentRect.bottom,
          metaTop: metaRect.top,
          actionsTop: actionsRect.top,
          metaCenterY: metaRect.top + metaRect.height / 2,
          actionsCenterY: actionsRect.top + actionsRect.height / 2,
          timeDisplay: window.getComputedStyle(time).display,
          scrollWidth: entry.scrollWidth,
          clientWidth: entry.clientWidth
        };
      });
    const readReplyMobileLayout = async () =>
      page.locator(".goksorry-room-reply").first().evaluate((reply) => {
        const content = reply.querySelector("p") as HTMLElement;
        const meta = reply.querySelector(".goksorry-room-meta") as HTMLElement;
        const time = meta.querySelector("time") as HTMLElement;
        const contentRect = content.getBoundingClientRect();
        const metaRect = meta.getBoundingClientRect();
        const contentStyle = window.getComputedStyle(content);
        const range = document.createRange();
        range.selectNodeContents(content);
        const contentLineCount = Array.from(range.getClientRects()).filter(
          (rect) => rect.width > 0 && rect.height > 0
        ).length;
        range.detach();

        return {
          contentLineCount,
          contentWhiteSpace: contentStyle.whiteSpace,
          contentTextOverflow: contentStyle.textOverflow,
          contentBottom: contentRect.bottom,
          metaTop: metaRect.top,
          timeDisplay: window.getComputedStyle(time).display,
          scrollWidth: reply.scrollWidth,
          clientWidth: reply.clientWidth
        };
      });

    await page.goto("/goksorry-room");
    await expect(page.locator(".goksorry-room-entry")).toHaveCount(1);
    await page
      .locator(".goksorry-room-actions")
      .getByRole("button", { name: "덧글 1" })
      .click();
    await expect(page.locator(".goksorry-room-reply")).toHaveCount(1);

    const entryLayout = await readEntryMobileLayout();
    expect(entryLayout.contentWhiteSpace).not.toBe("nowrap");
    expect(entryLayout.contentTextOverflow).not.toBe("ellipsis");
    expect(entryLayout.contentLineCount).toBeGreaterThanOrEqual(2);
    expect(Math.min(entryLayout.metaTop, entryLayout.actionsTop)).toBeGreaterThanOrEqual(entryLayout.contentBottom - 1);
    expect(Math.abs(entryLayout.metaCenterY - entryLayout.actionsCenterY)).toBeLessThanOrEqual(14);
    expect(entryLayout.timeDisplay).not.toBe("none");
    expect(entryLayout.scrollWidth).toBeLessThanOrEqual(entryLayout.clientWidth + 1);

    const replyLayout = await readReplyMobileLayout();
    expect(replyLayout.contentWhiteSpace).not.toBe("nowrap");
    expect(replyLayout.contentTextOverflow).not.toBe("ellipsis");
    expect(replyLayout.contentLineCount).toBeGreaterThanOrEqual(2);
    expect(replyLayout.metaTop).toBeGreaterThanOrEqual(replyLayout.contentBottom - 1);
    expect(replyLayout.timeDisplay).not.toBe("none");
    expect(replyLayout.scrollWidth).toBeLessThanOrEqual(replyLayout.clientWidth + 1);
  });

  test("goksorry room load-more errors wait for manual retry instead of looping", async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 760 });
    await preparePage(page);
    let cursorRequests = 0;

    await page.route("**/api/goksorry-room**", async (route) => {
      const requestUrl = new URL(route.request().url());
      const cursor = requestUrl.searchParams.get("cursor");

      if (cursor === "cursor-2") {
        cursorRequests += 1;
        if (cursorRequests === 1) {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "일시 실패" })
          });
          return;
        }
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          entries:
            cursor === "cursor-2"
              ? Array.from({ length: 3 }, (_, index) => buildRoomEntry(`retry-page-2-${index + 1}`, index + 31))
              : Array.from({ length: 30 }, (_, index) => buildRoomEntry(`retry-page-1-${index + 1}`, index + 1)),
          next_cursor: cursor === "cursor-2" ? null : "cursor-2"
        })
      });
    });

    await page.goto("/goksorry-room");
    await expect(page.locator(".goksorry-room-entry")).toHaveCount(30);

    const listRegion = page.locator(".goksorry-room-list-region").first();
    await listRegion.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(page.getByText("일시 실패")).toBeVisible();
    expect(cursorRequests).toBe(1);

    await page.waitForTimeout(250);
    expect(cursorRequests).toBe(1);

    await page.getByRole("button", { name: "다시 시도" }).click();
    await expect(page.locator(".goksorry-room-entry")).toHaveCount(33);
    expect(cursorRequests).toBe(2);
  });

  // Home overview geometry is covered by home-browser.spec.ts.

  // Home overview geometry is covered by home-browser.spec.ts.

  test("chat moves to an open desktop right sidebar when chat env is enabled", async ({ page }) => {
    test.skip(!CHAT_LAYOUT_ENABLED, "desktop chat sidebar requires CHAT_WS_BASE_URL in the test server env");
    await mockGuestChatSession(page);

    await page.setViewportSize({ width: 1180, height: 760 });
    await preparePage(page);
    // Use a page long enough to scroll independently of the chat sidebar.
    await page.goto("/docs");

    await expect(page.getByRole("link", { name: "채팅" })).toHaveCount(0);
    const sidebar = page.getByTestId("desktop-chat-sidebar");
    await expect(sidebar).toBeVisible();
    await expect(sidebar).toHaveAttribute("data-state", "open");
    await expect(sidebar.getByText("전체 채팅")).toBeVisible();
    await expect(page.locator(".chat-sidebar-live .chat-input-wrap textarea")).toHaveCount(0);
    await expect(page.locator(".chat-sidebar-live .chat-input-wrap input")).toHaveAttribute("maxlength", "100");
    await expect(page.locator(".chat-sidebar-live .chat-nickname-wrap input")).toHaveAttribute("maxlength", "10");
    await expect(page.locator(".chat-sidebar-live .chat-form-footer")).toContainText("0/100");

    const chatScroll = await page.evaluate(() => {
      const sidebar = document.querySelector("[data-testid='desktop-chat-sidebar']") as HTMLElement;
      const panel = document.querySelector(".chat-sidebar-panel") as HTMLElement;
      const live = document.querySelector(".chat-sidebar-live") as HTMLElement;
      const log = document.querySelector(".chat-sidebar-live .chat-log") as HTMLElement;

      return {
        sidebarOverflowY: window.getComputedStyle(sidebar).overflowY,
        panelOverflowY: window.getComputedStyle(panel).overflowY,
        liveOverflowY: window.getComputedStyle(live).overflowY,
        logOverflowY: window.getComputedStyle(log).overflowY,
        liveHeight: live.getBoundingClientRect().height,
        logHeight: log.getBoundingClientRect().height
      };
    });
    expect(chatScroll.sidebarOverflowY).toBe("hidden");
    expect(chatScroll.panelOverflowY).toBe("hidden");
    expect(chatScroll.liveOverflowY).toBe("hidden");
    expect(chatScroll.logOverflowY).toBe("auto");
    expect(chatScroll.logHeight).toBeGreaterThan(0);
    expect(chatScroll.logHeight).toBeLessThan(chatScroll.liveHeight);

    const layoutSeparation = await page.evaluate(() => {
      const sidebar = document.querySelector("[data-testid='desktop-chat-sidebar']") as HTMLElement;

      const workspace = document.querySelector(".default-chat-workspace") as HTMLElement;
      const content = document.querySelector(".default-chat-content") as HTMLElement;
      const scrollingElement = document.scrollingElement as HTMLElement;
      const sidebarTopBefore = sidebar.getBoundingClientRect().top;
      scrollingElement.scrollTop = Math.min(400, scrollingElement.scrollHeight - scrollingElement.clientHeight);
      content.scrollTop = Math.min(400, content.scrollHeight - content.clientHeight);
      const sidebarTopAfter = sidebar.getBoundingClientRect().top;

      return {
        contentContainsSidebar: content.contains(sidebar),
        sidebarParentIsWorkspace: sidebar.parentElement === workspace,
        documentScrollable: scrollingElement.scrollHeight > scrollingElement.clientHeight + 1,
        documentScrollTopAfter: scrollingElement.scrollTop,
        contentScrollable: content.scrollHeight > content.clientHeight + 1,
        contentScrollTopAfter: content.scrollTop,
        workspaceOverflowY: window.getComputedStyle(workspace).overflowY,
        contentOverflowY: window.getComputedStyle(content).overflowY,
        sidebarTopDelta: sidebarTopAfter - sidebarTopBefore
      };
    });
    expect(layoutSeparation.contentContainsSidebar).toBe(false);
    expect(layoutSeparation.sidebarParentIsWorkspace).toBe(true);
    expect(layoutSeparation.documentScrollable).toBe(false);
    expect(layoutSeparation.documentScrollTopAfter).toBe(0);
    expect(layoutSeparation.contentScrollable).toBe(true);
    expect(layoutSeparation.contentScrollTopAfter).toBeGreaterThan(0);
    expect(layoutSeparation.workspaceOverflowY).toBe("hidden");
    expect(layoutSeparation.contentOverflowY).toBe("auto");
    expect(Math.abs(layoutSeparation.sidebarTopDelta)).toBeLessThanOrEqual(1);
    await sidebar.getByRole("button", { name: "채팅 사이드바 닫기" }).click({ force: true });
    await expect(sidebar).toHaveAttribute("data-state", "collapsed");
    await expect
      .poll(async () => page.evaluate(() => window.localStorage.getItem("goksorry-chat-sidebar-state")))
      .toBe("collapsed");
    await page.reload();
    await expect(page.getByTestId("desktop-chat-sidebar")).toHaveAttribute("data-state", "collapsed");

    await sidebar.getByRole("button", { name: "채팅 사이드바 열기" }).click({ force: true });
    await expect(page.getByTestId("desktop-chat-sidebar")).toHaveAttribute("data-state", "open");
    await expect
      .poll(async () => page.evaluate(() => window.localStorage.getItem("goksorry-chat-sidebar-state")))
      .toBe("open");
    await page.reload();
    await expect(page.getByTestId("desktop-chat-sidebar")).toHaveAttribute("data-state", "open");
  });

  test("chat keeps an opaque bottom fab overlay on mobile", async ({ page }) => {
    test.skip(!CHAT_LAYOUT_ENABLED, "mobile chat dock requires CHAT_WS_BASE_URL in the test server env");
    await mockGuestChatSession(page);

    await page.setViewportSize({ width: 390, height: 844 });
    await preparePage(page);

    await page.goto("/auth/login");
    await expect(page.getByTestId("desktop-chat-sidebar")).toHaveCount(0);
    const chatToggle = page.getByRole("button", { name: "실시간 채팅" });
    await expect(chatToggle).toBeVisible();
    await expect(chatToggle).toHaveText("💬");

    const chatToggleMetrics = await chatToggle.evaluate((button) => {
      const bounds = button.getBoundingClientRect();
      const style = window.getComputedStyle(button);

      return {
        width: bounds.width,
        height: bounds.height,
        rightOffset: window.innerWidth - bounds.right,
        bottomOffset: window.innerHeight - bounds.bottom,
        borderRadius: Number.parseFloat(style.borderTopLeftRadius),
        position: style.position
      };
    });
    expect(Math.abs(chatToggleMetrics.width - chatToggleMetrics.height)).toBeLessThanOrEqual(1);
    expect(chatToggleMetrics.width).toBeLessThanOrEqual(56);
    expect(chatToggleMetrics.borderRadius).toBeGreaterThanOrEqual(chatToggleMetrics.width / 2);
    expect(chatToggleMetrics.rightOffset).toBeGreaterThan(0);
    expect(chatToggleMetrics.bottomOffset).toBeGreaterThan(0);
    expect(chatToggleMetrics.position).toBe("fixed");

    await chatToggle.click();
    await expect(page.locator("#global-chat-dock")).toBeVisible();
    await expect(page.locator("#global-chat-dock").getByText("전체 채팅")).toBeVisible();
    await expect(page.locator(".chat-dock-live .chat-input-wrap textarea")).toHaveCount(0);
    await expect(page.locator(".chat-dock-live .chat-input-wrap input")).toHaveAttribute("maxlength", "100");
    await expect(page.locator(".chat-dock-live .chat-nickname-wrap input")).toHaveAttribute("maxlength", "10");
    await expect(page.locator(".chat-dock-live .chat-form-footer")).toContainText("0/100");

    const mobileChatScroll = await page.evaluate(() => {
      const panel = document.querySelector("#global-chat-dock") as HTMLElement;
      const live = document.querySelector(".chat-dock-live") as HTMLElement;
      const log = document.querySelector(".chat-dock-live .chat-log") as HTMLElement;
      const panelStyle = window.getComputedStyle(panel);
      const backgroundColor = panelStyle.backgroundColor;
      const backgroundChannels = backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [];

      return {
        panelBackgroundColor: backgroundColor,
        panelBackgroundAlpha: backgroundChannels.length >= 4 ? backgroundChannels[3] : 1,
        panelOverflowY: panelStyle.overflowY,
        liveOverflowY: window.getComputedStyle(live).overflowY,
        logOverflowY: window.getComputedStyle(log).overflowY,
        panelHeight: panel.getBoundingClientRect().height,
        logHeight: log.getBoundingClientRect().height
      };
    });
    expect(mobileChatScroll.panelBackgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(mobileChatScroll.panelBackgroundAlpha).toBe(1);
    expect(mobileChatScroll.panelOverflowY).toBe("hidden");
    expect(mobileChatScroll.liveOverflowY).toBe("hidden");
    expect(mobileChatScroll.logOverflowY).toBe("auto");
    expect(mobileChatScroll.logHeight).toBeGreaterThan(0);
    expect(mobileChatScroll.logHeight).toBeLessThan(mobileChatScroll.panelHeight);
  });
});
