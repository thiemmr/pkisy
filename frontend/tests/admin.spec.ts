import { test, expect } from "@playwright/test";

for (const width of [390, 1280]) {
  test(`administrator can review gifts and retry safely at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const id = "b1111111-1111-4111-8111-111111111111";
    const billing = {
      free_remaining: 0,
      free_used: 3,
      pack_remaining: 0,
      remaining: 0,
      plus_active: false,
      plus_until: null as number | null,
      can_create: false,
      cancel_at_period_end: false,
      gift_plus_until: null as number | null,
      subscription_plus_until: null,
    };
    const target = {
      id,
      email: "recipient@example.com",
      nickname: "Recipient",
      status: "ACTIVE",
      billing,
    };
    const requests: any[] = [],
      grants: any[] = [];
    let failOnce = true;
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({
        json: {
          user: {
            id: "admin",
            nickname: "Admin",
            email: "admin@example.com",
            avatar_url: null,
          },
          is_admin: true,
          google_enabled: true,
        },
      }),
    );
    await page.route("**/api/admin/users?*", (route) =>
      route.fulfill({ json: { users: [target] } }),
    );
    await page.route("**/api/admin/grants?*", (route) =>
      route.fulfill({ json: { grants } }),
    );
    await page.route("**/api/admin/grants", (route) => {
      const body = route.request().postDataJSON();
      requests.push(body);
      if (failOnce) {
        failOnce = false;
        return route.fulfill({ status: 503, json: { detail: "Try again" } });
      }
      if (body.kind === "games") {
        billing.pack_remaining += body.amount;
        billing.remaining += body.amount;
      } else {
        billing.gift_plus_until =
          Math.floor(Date.now() / 1000) + body.amount * 86400;
        billing.plus_until = billing.gift_plus_until;
        billing.plus_active = true;
      }
      const entry = {
        id: body.request_id,
        admin_user_id: "admin",
        user_id: id,
        kind: body.kind,
        amount: body.amount,
        reason: body.reason,
        created_at: new Date().toISOString(),
        after_balance: { ...billing },
      };
      grants.unshift(entry);
      return route.fulfill({ json: { grant: entry, replayed: false } });
    });
    await page.goto("/");
    await page.locator(".account-trigger").click();
    await page.getByRole("menuitem", { name: "Admin dashboard" }).click();
    await page
      .getByRole("navigation", { name: "Admin navigation" })
      .getByRole("link", { name: "Grant benefits" })
      .click();
    await expect(page).toHaveURL(/\/admin\/grants$/);
    await page.getByLabel("Email or user ID").fill(target.email);
    await page.getByRole("button", { name: "Find account" }).click();
    await page.getByLabel("Reason", { exact: true }).fill("Thanks for testing");
    await page
      .getByRole("button", { name: "Review grant", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(target.email);
    await dialog.getByRole("button", { name: "Confirm and grant" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Try again");
    await dialog.getByRole("button", { name: "Confirm and grant" }).click();
    await expect(dialog).toBeHidden();
    expect(requests[0].request_id).toBe(requests[1].request_id);
    await expect(page.getByRole("status")).toContainText("Granted · 10 Games");
    await expect(page.locator(".admin-balance")).toContainText(
      "Games remaining 10",
    );
    await page
      .getByRole("combobox", { name: "Benefit", exact: true })
      .selectOption("plus");
    await page.getByLabel("Amount", { exact: true }).fill("7");
    await page.getByLabel("Reason", { exact: true }).fill("A week of Plus");
    await page
      .getByRole("button", { name: "Review grant", exact: true })
      .click();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(requests).toHaveLength(2);
    await page
      .getByRole("button", { name: "Review grant", exact: true })
      .click();
    await dialog.getByRole("button", { name: "Confirm and grant" }).click();
    await expect(page.getByRole("status")).toContainText(
      "Granted · 7 Plus days",
    );
    await expect(page.locator(".admin-history article")).toHaveCount(2);
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
    await page.screenshot({
      path: `../artifacts/admin-${width}.png`,
      fullPage: true,
    });
  });
}

test("normal accounts cannot use the administration page or see its menu entry", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: { id: "regular", nickname: "Friend", avatar_url: null },
        is_admin: false,
        google_enabled: true,
      },
    }),
  );
  await page.route("**/api/admin/**", (route) => {
    calls++;
    return route.fulfill({ status: 403, json: { detail: "Forbidden" } });
  });
  await page.goto("/admin");
  await expect(
    page.getByText("This account does not have administrator access."),
  ).toBeVisible();
  await page.locator(".account-trigger").click();
  await expect(
    page.getByRole("menuitem", { name: "Admin dashboard" }),
  ).toHaveCount(0);
  expect(calls).toBe(0);
});

test("gifted Plus appears in the user's balance without subscription cancellation controls", async ({
  page,
}) => {
  const until = Math.floor(Date.now() / 1000) + 7 * 86400;
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: { id: "gift-recipient", nickname: "Recipient", avatar_url: null },
        is_admin: false,
        google_enabled: true,
        billing: {
          free_remaining: 0,
          free_used: 3,
          pack_remaining: 10,
          remaining: 10,
          plus_active: true,
          plus_until: until,
          gift_plus_until: until,
          subscription_plus_until: null,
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
  await page.goto("/me");
  await expect(
    page.getByText("Gifted Plus. No automatic renewal."),
  ).toBeVisible();
  await expect(
    page.locator(".billing-details .billing-text-button"),
  ).toHaveCount(0);
  await expect(page.locator(".games-benefits")).toContainText("10");
});
