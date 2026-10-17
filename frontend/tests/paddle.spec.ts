import { test, expect, type Page } from "@playwright/test";

// These are explicitly mocked browser integration tests, not real Paddle payments.
const config = {
  environment: "sandbox",
  client_token: "test_browser_fixture",
  price_ids: { pack: "pri_test_pack", plus: "pri_test_plus" },
  country_code: null as string | null,
  preview_enabled: true,
  checkout_enabled: true,
};
const quota = (paid = false) => ({
  free_remaining: 3,
  free_used: 0,
  pack_remaining: paid ? 10 : 0,
  remaining: paid ? 13 : 3,
  plus_active: false,
  plus_until: null,
  cancel_at_period_end: false,
  can_create: true,
});

async function mockPaddle(
  page: Page,
  country: string | null = null,
  environment = "sandbox",
  clientToken = environment === "sandbox"
    ? "test_browser_fixture"
    : "live_browser_fixture",
) {
  await page.route("**/api/billing/config", (route) =>
    route.fulfill({
      json: {
        ...config,
        country_code: country,
        environment,
        client_token: clientToken,
      },
    }),
  );
  await page.addInitScript(() => {
    const state = {
      initializes: 0,
      previews: [] as unknown[],
      checkouts: [] as unknown[],
      environment: "",
      token: "",
    };
    Object.assign(window, { paddleTest: state });
    const paddle = {
      Initialized: false,
      Environment: {
        set: (value: string) => {
          state.environment = value;
        },
      },
      Initialize: (options: {
        token: string;
        eventCallback: (event: { name: string }) => void;
      }) => {
        state.initializes++;
        state.token = options.token;
        paddle.Initialized = true;
        Object.assign(window, {
          mockComplete: () =>
            options.eventCallback({ name: "checkout.completed" }),
        });
      },
      PricePreview: async (request: {
        items: { priceId: string }[];
        address?: { countryCode: string };
      }) => {
        state.previews.push(request);
        return {
          data: {
            details: {
              lineItems: request.items.map((item, i) => ({
                price: { id: item.priceId },
                formattedTotals: {
                  total:
                    request.address?.countryCode === "JP"
                      ? ["¥731", "¥1,463"][i]
                      : request.address?.countryCode === "KR"
                        ? ["₩6,879", "₩13,772"][i]
                        : ["€4,71", "€9,42"][i],
                },
              })),
            },
          },
        };
      },
      Checkout: {
        open: (options: unknown) => {
          state.checkouts.push(options);
          const element = document.createElement("div");
          element.id = "mock-paddle";
          element.textContent = "Mock Paddle checkout";
          document.body.appendChild(element);
        },
      },
    };
    Object.assign(window, { PaddleBillingV1: paddle });
  });
}

async function account(page: Page, paid: () => boolean = () => false) {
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
        billing: quota(paid()),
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

for (const environment of ["sandbox", "production"]) {
  for (const country of [null, "JP", "KR"]) {
    test(`${environment} uses Paddle formatted totals without reformatting (${country || "IP"})`, async ({
      page,
    }) => {
      await mockPaddle(page, country, environment);
      await page.goto("/price");
      await expect(page.locator('[data-price-source="paddle"]')).toHaveCount(2);
      await expect(page.locator(".price-page")).toContainText(
        country === "JP" ? "¥731" : country === "KR" ? "₩6,879" : "€4,71",
      );
      const state = await page.evaluate(
        () =>
          (
            window as unknown as {
              paddleTest: {
                initializes: number;
                previews: { address?: { countryCode: string } }[];
                environment: string;
                token: string;
              };
            }
          ).paddleTest,
      );
      expect(state.initializes).toBe(1);
      expect(state.environment).toBe(environment);
      expect(state.token).toBe(
        environment === "sandbox"
          ? "test_browser_fixture"
          : "live_browser_fixture",
      );
      expect(state.previews).toHaveLength(1);
      if (country) expect(state.previews[0].address?.countryCode).toBe(country);
      else expect(state.previews[0]).not.toHaveProperty("address");
    });
  }

  for (const kind of ["pack", "plus"] as const) {
    test(`${environment} ${kind} opens the matching server transaction, overlay and one-page with email`, async ({
      page,
    }) => {
      await mockPaddle(page, null, environment);
      await account(page);
      await page.route("**/api/billing/checkout", (route) => {
        expect(route.request().postDataJSON()).toMatchObject({
          kind,
          price_id: config.price_ids[kind],
        });
        return route.fulfill({
          json: {
            completed: false,
            transaction_id: "txn_test_" + kind,
            purchase_id: "order_" + kind,
            price_id: config.price_ids[kind],
            email: "alex@example.test",
          },
        });
      });
      await page.goto("/price");
      await expect(page.locator('[data-price-source="paddle"]')).toHaveCount(2);
      await page.goto("/me");
      await page.getByRole("link", { name: "Credits and plans" }).click();
      await expect(page).toHaveURL(/\/price$/);
      await page
        .getByRole("button", {
          name: kind === "pack" ? "Get 10 Games" : "Get Plus",
          exact: true,
        })
        .click();
      await expect(page.locator("#mock-paddle")).toBeVisible();
      const state = await page.evaluate(
        () =>
          (
            window as unknown as {
              paddleTest: { initializes: number; checkouts: unknown[] };
            }
          ).paddleTest,
      );
      expect(state.initializes).toBe(1);
      expect(state.checkouts[0]).toMatchObject({
        transactionId: "txn_test_" + kind,
        customer: { email: "alex@example.test" },
        settings: { displayMode: "overlay", variant: "one-page" },
      });
      expect(JSON.stringify(state.checkouts[0])).toContain(
        "/me?purchase=order_" + kind,
      );
    });
  }
}

for (const [environment, token] of [
  ["production", "test_wrong_environment"],
  ["sandbox", "live_wrong_environment"],
  ["typo", "live_fixture"],
]) {
  test(`rejects ${environment} with ${token} before loading Paddle`, async ({
    page,
  }) => {
    await mockPaddle(page, null, environment, token);
    await account(page);
    await page.goto("/price");
    await expect(page.locator(".price-page").getByRole("status")).toContainText(
      "Prices are unavailable",
    );
    await expect(page.locator('[data-price-source="paddle"]')).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Purchases coming soon" }).first(),
    ).toBeDisabled();
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { paddleTest: { initializes: number } })
            .paddleTest.initializes,
      ),
    ).toBe(0);
  });
}

test("success redirects to existing account page; only confirmed server order grants UI success", async ({
  page,
}) => {
  let paid = false;
  await account(page, () => paid);
  await mockPaddle(page);
  await page.route("**/api/billing/checkout", (route) =>
    route.fulfill({
      json: {
        completed: false,
        transaction_id: "txn_test_pack",
        purchase_id: "order_pack",
        price_id: config.price_ids.pack,
        email: "alex@example.test",
      },
    }),
  );
  await page.route("**/api/billing/purchases/order_pack", (route) =>
    route.fulfill({
      json: {
        kind: "pack",
        fulfilled: paid,
        status: paid ? "COMPLETED" : "READY",
      },
    }),
  );
  await page.goto("/price");
  await page.getByRole("button", { name: "Get 10 Games", exact: true }).click();
  await page.evaluate(() =>
    (window as unknown as { mockComplete: () => void }).mockComplete(),
  );
  await expect(page).toHaveURL(/\/me\?purchase=order_pack/);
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

test("failed preview offers retry and never opens checkout at a fallback price", async ({
  page,
}) => {
  await mockPaddle(page);
  await account(page);
  await page.addInitScript(() => {
    const windowWithPaddle = window as unknown as {
      PaddleBillingV1: { PricePreview: () => Promise<unknown> };
    };
    windowWithPaddle.PaddleBillingV1.PricePreview = async () => {
      throw new Error("offline");
    };
  });
  await page.goto("/price");
  await expect(page.locator(".price-page").getByRole("status")).toContainText(
    "Prices are unavailable",
  );
  await expect(
    page.getByRole("button", { name: "Purchases coming soon" }).first(),
  ).toBeDisabled();
  await expect(page.locator('[data-price-source="paddle"]')).toHaveCount(0);
});
