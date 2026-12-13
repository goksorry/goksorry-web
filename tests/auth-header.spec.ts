import { expect, test } from "@playwright/test";

const COOKIE_CONSENT_COOKIE = "goksorry-cookie-consent";

test.describe("header auth state", () => {
  test("hydrates login state from the client session endpoint", async ({ page }) => {
    let sessionRequestCount = 0;

    await page.context().addCookies([
      {
        name: COOKIE_CONSENT_COOKIE,
        value: "v1:essential",
        domain: "127.0.0.1",
        path: "/"
      }
    ]);
    await page.route("**/api/auth/session", async (route) => {
      sessionRequestCount += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          expires: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
          user: {
            id: "test-user",
            email: "tester@example.com",
            nickname: "테스터",
            role: "user",
            profile_setup_required: false
          }
        })
      });
    });

    await page.goto("/");
    await expect(page.locator(".world-topbar")).toBeVisible();
    await expect.poll(async () => {
      // NextAuth broadcasts a storage event when a second tab signs in.
      await page.evaluate(() => window.dispatchEvent(new StorageEvent("storage", {
        key: "nextauth.message",
        newValue: JSON.stringify({ event: "session", data: { trigger: "getSession" } })
      })));
      return sessionRequestCount;
    }).toBeGreaterThan(0);

    await expect(page.getByRole("link", { name: "내 프로필" })).toBeVisible();
    await expect(page.locator(".header-profile-name")).toHaveText("테스터");
  });
});
