import { test, expect } from "@playwright/test";

for (const [width, language, theme, visible] of [
  [320, "zh-CN", "light", undefined],
  [390, "ja", "light", false],
  [390, "ko", "dark", false],
  [1280, "en", "dark", false],
] as const) {
  test(`email entry stays hidden on login and old routes in ${language} at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(
      ({ language, theme }) => {
        localStorage.setItem("game:language", language);
        localStorage.setItem("piksy:theme", theme);
      },
      { language, theme },
    );
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({
        json: {
          user: null,
          google_enabled: true,
          email_login_visible: visible,
          email_enabled: true,
          password_enabled: true,
          email_registration_enabled: true,
        },
      }),
    );
    let writes = 0;
    await page.route(
      /\/api\/auth\/(login|request-code|verify-code|reset-password|verify-reset-code)(?:\?|$)/,
      (route) => {
        writes += 1;
        return route.fulfill({
          status: 503,
          json: { detail: "Unexpected email request" },
        });
      },
    );
    for (const path of ["/login", "/register", "/reset-password"]) {
      await page.goto(`${path}?return_to=%2Fprice`);
      await expect(page).toHaveURL(/\/login\?return_to=%2Fprice$/);
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog.locator("input")).toHaveCount(0);
      await expect(
        dialog.locator('a[href*="/register"], a[href*="/reset-password"]'),
      ).toHaveCount(0);
      await expect(dialog.locator(".auth-divider, .auth-switch")).toHaveCount(
        0,
      );
      await expect(dialog.locator(".google-sign-in")).toHaveAttribute(
        "href",
        "/api/auth/google?return_to=%2Fprice",
      );
      await expect(dialog.locator(".auth-guest")).toBeVisible();
    }
    await page.reload();
    await expect(page.getByRole("dialog").locator("input")).toHaveCount(0);
    await expect(page.locator(".google-sign-in")).toBeVisible();
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
    await page.screenshot({
      path: `../artifacts/login-google-only-${language}-${width}.png`,
      fullPage: true,
    });
    await page.locator(".auth-guest").click();
    await expect(page).toHaveURL(/\/price$/);
    expect(writes).toBe(0);
  });
}

test("hidden email sign-in never offers password recovery after an OAuth error", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("game:language", "zh-CN"),
  );
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: null,
        google_enabled: true,
        email_login_visible: false,
        email_enabled: true,
        password_enabled: true,
      },
    }),
  );
  await page.goto(
    "/login?error=email_verification_required&return_to=%2Fprice",
  );
  await expect(page.getByRole("alert")).toHaveText(
    "Google 登录未完成，请再试一次。",
  );
  await expect(page.getByRole("dialog").locator("input")).toHaveCount(0);
  await expect(page.getByRole("dialog")).not.toContainText("忘记密码");
  await expect(page.locator(".google-sign-in")).toBeVisible();
});

test("anonymous access remains available when Google is unconfigured and email entry is hidden", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("game:language", "zh-CN"),
  );
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: null,
        google_enabled: false,
        email_login_visible: false,
        email_enabled: true,
        password_enabled: true,
      },
    }),
  );
  await page.goto("/login?return_to=%2Fapp");
  await expect(
    page.getByText("Google 登录尚未配置，匿名游戏可以照常进行。"),
  ).toBeVisible();
  await expect(page.getByRole("dialog").locator("input")).toHaveCount(0);
  await page.locator(".auth-guest").click();
  await expect(page).toHaveURL(/\/app$/);
});
