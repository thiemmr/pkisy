import { test, expect } from "@playwright/test";

for (const width of [320, 390, 1280]) {
  test(`account dropdown keeps page context and supports keyboard and sign out at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let signedIn = true,
      logoutRequests = 0;
    const plusActive = width !== 390;
    const avatarUrl = width === 1280 ? "/test-account-avatar.svg" : null;
    await page.route("**/test-account-avatar.svg", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="20" fill="green"/></svg>',
      }),
    );
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({
        json: {
          user: signedIn
            ? {
                id: "test-user",
                nickname: "小王",
                email: null,
                avatar_url: avatarUrl,
              }
            : null,
          google_enabled: true,
          billing: {
            free_remaining: 3,
            free_used: 0,
            pack_remaining: 0,
            remaining: 3,
            plus_active: plusActive,
            plus_until: null,
            cancel_at_period_end: false,
            can_create: true,
          },
        },
      }),
    );
    await page.route("**/api/me/history?*", (route) =>
      route.fulfill({
        json: {
          created: [],
          played: [],
          results: [],
          has_more: false,
          has_more_by_tab: { created: false, joined: false, results: false },
        },
      }),
    );
    await page.route("**/api/auth/logout", (route) => {
      expect(route.request().method()).toBe("POST");
      signedIn = false;
      logoutRequests++;
      return route.fulfill({ json: { ok: true } });
    });
    await page.route("**/api/billing/config", (route) =>
      route.fulfill({
        json: {
          environment: "sandbox",
          client_token: null,
          price_ids: { pack: "", plus: "" },
          preview_enabled: false,
          checkout_enabled: false,
        },
      }),
    );
    await page.goto("/");
    const trigger = page.locator(".account-trigger");
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveText("");
    await expect(trigger).toHaveAccessibleName("小王");
    await expect(trigger.getByRole("img", { name: "小王" })).toBeVisible();
    await expect(page.locator(".platform-nav")).toHaveCount(0);
    await expect(page.getByRole("menu")).toBeHidden();
    await trigger.click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("menu")).toBeVisible();
    const profile = page.locator(".account-dropdown-profile");
    await expect(profile.locator("strong")).toHaveText("小王");
    await expect(profile.getByRole("img", { name: "小王" })).toBeVisible();
    await expect(profile.locator(".account-plus-badge")).toHaveCount(
      plusActive ? 1 : 0,
    );
    if (plusActive)
      await expect(profile.locator(".account-plus-badge")).toHaveText("Plus");
    if (avatarUrl) {
      await expect(trigger.locator("img")).toHaveAttribute("src", avatarUrl);
      await expect(profile.locator("img")).toHaveAttribute("src", avatarUrl);
      await expect
        .poll(() =>
          profile
            .locator("img")
            .evaluate((img: HTMLImageElement) => img.naturalWidth),
        )
        .toBeGreaterThan(0);
    }
    await page.keyboard.press("ArrowDown");
    await expect(
      page.getByRole("menuitem", { name: "Sign out" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await page.locator(".settings-button").click();
    await expect(page.getByRole("menu")).toBeHidden();
    await page.locator(".settings-button").click();
    await trigger.click();
    await expect(page.getByRole("menuitem", { name: "Pricing" })).toHaveCount(0);
    // On small screens the expanded menu overlays the header navigation.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toBeHidden();
    await page.locator(".header-pricing").click();
    await expect(page).toHaveURL(/\/price$/);
    await expect(page.getByRole("menu")).toBeHidden();
    await expect(page.locator(".pricing-card")).toHaveCount(3);
    await trigger.click();
    await expect(
      page.getByRole("menuitem", { name: "Pricing" }),
    ).toHaveCount(0);
    await page.getByRole("menuitem", { name: "My Games" }).click();
    await expect(page).toHaveURL(/\/me$/);
    await expect(page.getByRole("menu")).toBeHidden();
    await expect(page.locator(".account-profile button")).toHaveCount(0);
    await trigger.click();
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
    await page.screenshot({
      path: `../artifacts/account-dropdown-${width}.png`,
    });
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.locator(".header").getByRole("link", { name: "Sign in", exact: true }),
    ).toBeVisible();
    expect(logoutRequests).toBe(1);
  });
}

test("failed sign out keeps the account and allows retry without losing game input", async ({
  page,
}) => {
  let signedIn = true,
    fail = true;
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: signedIn
          ? { id: "test-user", nickname: "Alex", avatar_url: null, email: null }
          : null,
        google_enabled: true,
      },
    }),
  );
  await page.route("**/api/auth/logout", (route) => {
    if (fail)
      return route.fulfill({
        status: 503,
        json: { detail: "Try again later" },
      });
    signedIn = false;
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/app");
  await page.locator("#game-prompt").fill("Keep my game idea");
  await page.locator(".account-trigger").click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("alert")).toHaveText("Try again later");
  await expect(page.locator(".account-trigger")).toBeVisible();
  fail = false;
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(
    page.locator(".header").getByRole("link", { name: "Sign in", exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.locator("#game-prompt")).toHaveValue("Keep my game idea");
});
