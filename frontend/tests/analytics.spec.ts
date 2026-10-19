import { test, expect } from "@playwright/test";

function fixture(days = 30) {
  const modes = { most_likely: 14, knows_me: 7, role_test: 4 };
  const zero = { amounts: [], missing: 0 };
  const financial = {
    payment: {
      amounts: [
        { currency: "USD", minor: 2495 },
        { currency: "JPY", minor: 1200 },
      ],
      missing: 1,
    },
    refund: zero,
    pack_sales: 5,
    new_plus: 2,
    unmatched_refunds: 0,
  };
  const series = Array.from({ length: days }, (_, index) => ({
    date: `2026-10-${String(index + 1).padStart(2, "0")}`,
    users: index % 5,
    games: index % 8,
    modes,
  }));
  return {
    timezone: "Asia/Shanghai",
    as_of: "2026-10-19T02:30:00Z",
    days,
    environment: "production",
    today: { ...series.at(-1), users: 12, games: 25 },
    total_users: 1234,
    active_plus: 18,
    series,
    modes,
    today_financial: financial,
    financial,
    coverage: { since: "2026-10-19T01:00:00Z", legacy_orders: 3 },
  };
}

for (const width of [390, 1280]) {
  test(`admin area has separate navigation and accurate metric formatting at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({
        json: {
          user: { id: "admin", nickname: "Admin", avatar_url: null },
          is_admin: true,
        },
      }),
    );
    await page.route("**/api/admin/analytics?*", (route) => {
      const url = new URL(route.request().url());
      return route.fulfill({
        json: fixture(Number(url.searchParams.get("days"))),
      });
    });
    await page.goto("/");
    await page.locator(".account-trigger").click();
    await expect(
      page.getByRole("group", { name: "Administration", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: "Manage blog" }),
    ).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Admin dashboard" }).click();
    await expect(page).toHaveURL(/\/admin\/analytics$/);
    const nav = page.getByRole("navigation", { name: "Admin navigation" });
    await expect(
      nav.getByRole("link", { name: "Analytics", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".analytics-kpi").nth(1)).toContainText("1,234");
    await expect(page.locator(".analytics-kpi").nth(3)).toContainText("24.95");
    await expect(page.locator(".analytics-kpi").nth(3)).toContainText("1,200");
    await expect(page.locator(".analytics-trends tbody tr")).toHaveCount(30);
    await page
      .getByRole("combobox", { name: "Date range", exact: true })
      .selectOption("7");
    await expect(page.locator(".analytics-trends tbody tr")).toHaveCount(7);
    const requested = page.waitForRequest((request) =>
      request.url().includes("/admin/analytics?days=7&environment=test"),
    );
    await page
      .getByRole("combobox", { name: "Payment environment", exact: true })
      .selectOption("test");
    await requested;
    await expect(page.locator(".analytics-revenue")).toContainText(
      "Test payments",
    );
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
    await page.screenshot({
      path: `../artifacts/analytics-${width}.png`,
      fullPage: true,
    });
    await nav.getByRole("link", { name: "Grant benefits" }).click();
    await expect(page.getByLabel("Email or user ID")).toBeVisible();
    await nav.getByRole("link", { name: "Manage blog" }).click();
    await expect(
      page.getByRole("heading", { name: "Publish post", exact: true }),
    ).toBeVisible();
  });
}

test("analytics request failure is retryable and empty data is not demo data", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: { user: { id: "admin", nickname: "Admin" }, is_admin: true },
    }),
  );
  let fail = true;
  await page.route("**/api/admin/analytics?*", (route) => {
    if (fail)
      return route.fulfill({
        status: 503,
        json: { detail: "Data unavailable" },
      });
    const data = fixture(7);
    data.today.users =
      data.today.games =
      data.total_users =
      data.active_plus =
        0;
    data.today_financial.payment = { amounts: [], missing: 1 };
    return route.fulfill({ json: data });
  });
  await page.goto("/admin");
  await expect(page.getByRole("alert")).toContainText("Data unavailable");
  await expect(page.locator(".analytics-kpi")).toHaveCount(0);
  fail = false;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(
    page.locator(".analytics-kpi").first().locator("strong"),
  ).toHaveText("0");
  await expect(
    page.locator(".analytics-kpi").nth(3).locator("strong"),
  ).toHaveText("—");
});

test("non-admin and anonymous users cannot load the analytics API", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/admin/analytics*", (route) => {
    calls++;
    return route.fulfill({ status: 403 });
  });
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: { user: { id: "member", nickname: "Member" }, is_admin: false },
    }),
  );
  await page.goto("/admin/analytics");
  await expect(
    page.getByText("This account does not have administrator access."),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Admin navigation" }),
  ).toHaveCount(0);
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: null, is_admin: false } }),
  );
  await page.reload();
  await expect(
    page.getByText("Sign in with an administrator account."),
  ).toBeVisible();
  expect(calls).toBe(0);
});
