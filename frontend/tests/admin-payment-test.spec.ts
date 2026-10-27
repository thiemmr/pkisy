import { test, expect, type Page } from "@playwright/test";

async function mock(
  page: Page,
  admin: boolean | null = true,
  enabled = true,
  paid = () => false,
) {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user:
          admin === null
            ? null
            : {
                id: "admin",
                nickname: "Admin",
                email: "admin@example.test",
                avatar_url: null,
              },
        is_admin: admin === true,
        google_enabled: true,
        billing: {
          free_remaining: 3,
          free_used: 0,
          pack_remaining: paid() ? 10 : 0,
          remaining: paid() ? 13 : 3,
          plus_active: false,
          plus_until: null,
          cancel_at_period_end: false,
          can_create: true,
        },
      },
    }),
  );
  await page.route("**/api/billing/config", (route) =>
    route.fulfill({
      json: {
        provider: "creem",
        environment: "production",
        price_ids: { pack: "prod_pack", plus: "prod_plus" },
        checkout_enabled: true,
        preview_enabled: true,
      },
    }),
  );
  await page.route("**/api/admin/payment-test", (route) =>
    route.fulfill({
      json: {
        enabled,
        environment: "production",
        product_id: enabled ? "prod_admintest" : null,
      },
    }),
  );
}

for (const admin of [false, null]) {
  test(`test entry hidden and no test API called for admin=${admin}`, async ({
    page,
  }) => {
    const requests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/admin/payment-test"))
        requests.push(request.url());
    });
    await mock(page, admin);
    await page.goto("/admin/payment-test");
    await expect(
      page.getByRole("heading", { name: "Admin dashboard" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Start free checkout test" }),
    ).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Payment test" })).toHaveCount(
      0,
    );
    expect(requests).toEqual([]);
  });
}

for (const width of [390, 1280]) {
  test(`admin checkout, idempotent retry, webhook confirmation at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    if (width === 390)
      await page.addInitScript(() =>
        localStorage.setItem("piksy:theme", "dark"),
      );
    let paid = false;
    await mock(page, true, true, () => paid);
    const bodies: { request_token: string }[] = [];
    await page.route("**/api/admin/payment-test/checkout", (route) => {
      bodies.push(route.request().postDataJSON());
      if (bodies.length === 1)
        return route.fulfill({ status: 503, json: { detail: "Please retry" } });
      return route.fulfill({
        json: {
          provider: "creem",
          price_id: "prod_admintest",
          purchase_id: "admin_order",
          completed: false,
          checkout_url: "https://www.creem.io/checkout/ch_admin",
        },
      });
    });
    await page.route("https://www.creem.io/checkout/ch_admin", (route) =>
      route.fulfill({ body: "Mock Creem checkout" }),
    );
    await page.route("**/api/billing/purchases/admin_order", (route) =>
      route.fulfill({
        json: {
          kind: "pack",
          is_admin_test: true,
          price_id: "prod_admintest",
          fulfilled: paid,
          status: paid ? "COMPLETED" : "READY",
        },
      }),
    );
    await page.goto("/admin/payment-test");
    await expect(
      page.getByRole("link", { name: "Payment test", exact: true }),
    ).toBeVisible();
    const button = page.getByRole("button", {
      name: "Start free checkout test",
    });
    await expect(button).toBeEnabled();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `../artifacts/admin-payment-test-${width}.png`,
      fullPage: true,
    });
    await button.click();
    await expect(page.getByRole("alert")).toHaveText("Please retry");
    await button.click();
    await expect(page).toHaveURL("https://www.creem.io/checkout/ch_admin");
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toEqual(bodies[1]);
    expect(Object.keys(bodies[0])).toEqual(["request_token"]);
    expect(bodies[0].request_token).toHaveLength(64);
    await page.goto(
      "/admin/payment-test?purchase=admin_order&status=completed",
    );
    await expect(page.getByRole("status")).toContainText(
      "Confirming your payment",
    );
    await expect(page.locator(".admin-test-card")).toContainText(
      "Current pack credits：0",
    );
    paid = true;
    await expect(page.getByRole("status")).toContainText("Your plan is ready", {
      timeout: 8000,
    });
    await expect(page.locator(".admin-test-card")).toContainText(
      "Current pack credits：10",
    );
    expect(
      await page.evaluate(() =>
        Object.keys(sessionStorage).filter((key) =>
          key.includes("admin-payment-test"),
        ),
      ),
    ).toEqual([]);
  });
}

test("unconfigured test product keeps button disabled", async ({ page }) => {
  await mock(page, true, false);
  await page.goto("/admin/payment-test");
  await expect(
    page.getByText("Test checkout is disabled.", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Start free checkout test" }),
  ).toBeDisabled();
});

test("untrusted test checkout redirect is rejected", async ({ page }) => {
  await mock(page);
  await page.route("**/api/admin/payment-test/checkout", (route) =>
    route.fulfill({
      json: {
        provider: "creem",
        price_id: "prod_admintest",
        purchase_id: "admin_order",
        completed: false,
        checkout_url: "https://creem.io.evil.test/checkout",
      },
    }),
  );
  await page.goto("/admin/payment-test");
  await page.getByRole("button", { name: "Start free checkout test" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Checkout could not load",
  );
  await expect(page).toHaveURL(/\/admin\/payment-test$/);
});

test("a completed provider checkout waits for server fulfillment without reopening Creem", async ({
  page,
}) => {
  await mock(page);
  await page.route("**/api/admin/payment-test/checkout", (route) =>
    route.fulfill({
      json: {
        provider: "creem",
        price_id: "prod_admintest",
        purchase_id: "waiting_order",
        completed: false,
        awaiting_confirmation: true,
        checkout_url: "https://www.creem.io/checkout/ch_admin",
      },
    }),
  );
  await page.route("**/api/billing/purchases/waiting_order", (route) =>
    route.fulfill({
      json: {
        kind: "pack",
        is_admin_test: true,
        price_id: "prod_admintest",
        fulfilled: false,
        status: "READY",
      },
    }),
  );
  await page.goto("/admin/payment-test");
  await page.getByRole("button", { name: "Start free checkout test" }).click();
  await expect(page).toHaveURL(
    /\/admin\/payment-test\?purchase=waiting_order$/,
  );
  await expect(page.getByRole("status")).toContainText(
    "Confirming your payment",
  );
  await expect(page.locator(".admin-test-card")).toContainText(
    "Current pack credits：0",
  );
});
