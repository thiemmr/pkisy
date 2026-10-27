import { test, expect, type Page } from "@playwright/test";

const config = {
  provider: "creem",
  environment: "production",
  client_token: null,
  price_ids: { pack: "prod_pack", plus: "prod_plus" },
  country_code: null,
  preview_enabled: true,
  checkout_enabled: true,
};

async function mock(page: Page, paid: () => boolean = () => false) {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: {
          id: "payer",
          nickname: "Alex",
          email: "alex@example.test",
          avatar_url: null,
        },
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
    route.fulfill({ json: config }),
  );
  await page.route("**/api/billing/prices", (route) =>
    route.fulfill({
      json: {
        prices: { prod_pack: "$4.99", prod_plus: "$9.99" },
      },
    }),
  );
  await page.route("**/api/me/history?*", (route) =>
    route.fulfill({
      json: {
        page: 1,
        has_more: false,
        has_more_by_tab: {},
        created: [],
        played: [],
        results: [],
      },
    }),
  );
}

for (const kind of ["pack", "plus"]) {
  test(`Creem ${kind} redirects to server checkout without loading Paddle`, async ({
    page,
  }) => {
    const sdkRequests: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes("cdn.paddle.com")) sdkRequests.push(req.url());
    });
    await mock(page);
    await page.route("**/api/billing/checkout", (route) => {
      expect(route.request().postDataJSON()).toMatchObject({
        kind,
        price_id: "prod_" + kind,
      });
      expect(
        route.request().postDataJSON().request_token.length,
      ).toBeGreaterThanOrEqual(32);
      return route.fulfill({
        json: {
          provider: "creem",
          completed: false,
          purchase_id: "order_fixture",
          price_id: "prod_" + kind,
          transaction_id: "ch_fixture",
          checkout_url: "https://www.creem.io/checkout/ch_fixture",
        },
      });
    });
    await page.route("https://www.creem.io/checkout/ch_fixture", (route) =>
      route.fulfill({ contentType: "text/html", body: "Mock Creem checkout" }),
    );
    await page.goto("/price");
    await expect(page.locator('[data-price-source="creem"]')).toHaveCount(2);
    await expect(page.locator(".pricing-provider-note")).toContainText("USD");
    await page
      .getByRole("button", {
        name: kind === "pack" ? "Get 10 Games" : "Get Plus",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL("https://www.creem.io/checkout/ch_fixture");
    expect(sdkRequests).toEqual([]);
  });
}

test("return parameters do not grant credits until server confirmation", async ({
  page,
}) => {
  let paid = false;
  await mock(page, () => paid);
  await page.route("**/api/billing/purchases/order_fixture", (route) =>
    route.fulfill({
      json: {
        kind: "pack",
        fulfilled: paid,
        status: paid ? "COMPLETED" : "READY",
      },
    }),
  );
  await page.goto(
    "/me?purchase=order_fixture&checkout_id=forged&signature=forged",
  );
  await expect(page.getByRole("status")).toContainText(
    "Confirming your payment",
  );
  await expect(page.locator(".games-pack .games-benefit-value")).toHaveText(
    "0",
  );
  paid = true;
  await expect(page.getByRole("status")).toContainText("Your plan is ready", {
    timeout: 8000,
  });
  await expect(page.locator(".games-pack .games-benefit-value")).toHaveText(
    "10",
  );
});

test("rejects untrusted checkout redirects", async ({ page }) => {
  await mock(page);
  await page.route("**/api/billing/checkout", (route) =>
    route.fulfill({
      json: {
        provider: "creem",
        completed: false,
        purchase_id: "order_fixture",
        price_id: "prod_pack",
        transaction_id: "ch_fixture",
        checkout_url: "https://creem.io.evil.test/steal",
      },
    }),
  );
  await page.goto("/price");
  await page.getByRole("button", { name: "Get 10 Games", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Checkout could not load",
  );
  await expect(page).toHaveURL(/\/price$/);
});

test("catalog failure keeps checkout disabled", async ({ page }) => {
  await mock(page);
  await page.route("**/api/billing/prices", (route) =>
    route.fulfill({ status: 503, json: { detail: "Unavailable" } }),
  );
  await page.goto("/price");
  await expect(page.getByRole("status")).toContainText(
    "Prices are unavailable",
  );
  await expect(
    page.getByRole("button", { name: "Purchases coming soon" }).first(),
  ).toBeDisabled();
});

test("missing credentials show disabled purchasing and usable page", async ({
  page,
}) => {
  await mock(page);
  await page.route("**/api/billing/config", (route) =>
    route.fulfill({
      json: {
        ...config,
        checkout_enabled: false,
        preview_enabled: false,
      },
    }),
  );
  await page.goto("/price");
  await expect(
    page.getByRole("button", { name: "Purchases coming soon" }).first(),
  ).toBeDisabled();
  await expect(page.locator(".price-page")).toBeVisible();
});

test("Plus reopens a recovered checkout after losing its browser token", async ({
  page,
}) => {
  await mock(page);
  const tokens: string[] = [];
  await page.route("**/api/billing/checkout", (route) => {
    const body = route.request().postDataJSON();
    expect(body.kind).toBe("plus");
    tokens.push(body.request_token);
    return route.fulfill({
      json: {
        provider: "creem",
        completed: false,
        purchase_id: "original_plus_order",
        price_id: "prod_plus",
        transaction_id: "ch_existing",
        checkout_url: "https://www.creem.io/checkout/ch_existing",
      },
    });
  });
  await page.route("https://www.creem.io/checkout/ch_existing", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "Unpaid checkout",
    }),
  );
  await page.goto("/price");
  await page.getByRole("button", { name: "Get Plus", exact: true }).click();
  await expect(page).toHaveURL("https://www.creem.io/checkout/ch_existing");
  // Returning with no session token simulates a new tab/browser session.
  await page.goto("/price");
  await page.evaluate(() => sessionStorage.clear());
  await page.getByRole("button", { name: "Get Plus", exact: true }).click();
  await expect(page).toHaveURL("https://www.creem.io/checkout/ch_existing");
  expect(tokens).toHaveLength(2);
  expect(tokens[0]).not.toBe(tokens[1]);
});

test("provider reports paid checkout but app still waits for signed fulfillment", async ({
  page,
}) => {
  await mock(page);
  await page.route("**/api/billing/checkout", (route) =>
    route.fulfill({
      json: {
        provider: "creem",
        completed: false,
        awaiting_confirmation: true,
        purchase_id: "order_fixture",
        price_id: "prod_pack",
      },
    }),
  );
  await page.route("**/api/billing/purchases/order_fixture", (route) =>
    route.fulfill({
      json: {
        kind: "pack",
        fulfilled: false,
        status: "READY",
      },
    }),
  );
  await page.goto("/price");
  await page.getByRole("button", { name: "Get 10 Games", exact: true }).click();
  await expect(page).toHaveURL(/\/me\?purchase=order_fixture$/);
  await expect(page.getByRole("status")).toContainText(
    "Confirming your payment",
  );
  await expect(page.locator(".games-pack .games-benefit-value")).toHaveText(
    "0",
  );
});
