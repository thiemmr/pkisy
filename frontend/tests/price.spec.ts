import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/billing/config", (route) =>
    route.fulfill({
      json: {
        environment: "sandbox",
        client_token: null,
        price_ids: { pack: "", plus: "" },
        country_code: null,
        preview_enabled: false,
        checkout_enabled: false,
      },
    }),
  );
});

for (const width of [1280, 390, 320])
  test(`separate pricing page and homepage stay distinct at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.locator(".pricing-cards, #pricing")).toHaveCount(0);
    await expect(page.locator(".platform-nav")).toHaveCount(0);
    await page.goto("/price");
    await expect(page).toHaveURL(/\/price$/);
    await expect(
      page.getByRole("heading", { name: "Credits and Plans", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".platform-nav")).toHaveCount(0);
    await expect(page.locator(".pricing-card")).toHaveCount(3);
    await expect(
      page.getByRole("button", { name: "Purchases coming soon" }),
    ).toHaveCount(2);
    await expect(
      page.getByRole("button", { name: "Purchases coming soon" }).first(),
    ).toBeDisabled();
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
    await page.screenshot({
      path: `../artifacts/price-${width}.png`,
      fullPage: true,
    });
    await page.reload();
    await expect(page.locator(".pricing-card")).toHaveCount(3);
    await page.locator(".price-page .back-link").click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator(".pricing-cards")).toHaveCount(0);
  });

test("sign-in preserves the price page, including a reload and dismissal", async ({
  page,
}) => {
  await page.goto("/price");
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/login\?return_to=%2Fprice$/);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.reload();
  await expect(page.locator(".price-page")).toBeVisible();
  await page.getByRole("button", { name: "Continue as a guest" }).click();
  await expect(page).toHaveURL(/\/price$/);
});

test("price page supports four languages and dark mobile layout", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/price");
  for (const [language, heading] of [
    ["en", "Credits and Plans"],
    ["zh-CN", "额度与方案"],
    ["ja", "回数とプラン"],
    ["ko", "게임 횟수와 요금제"],
  ]) {
    await page.evaluate(
      ({ language }) => {
        localStorage.setItem("game:language", language);
        localStorage.setItem("piksy:theme", "dark");
      },
      { language },
    );
    await page.reload();
    await expect(
      page.getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible();
    await expect(page.locator(".pricing-card")).toHaveCount(3);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 390);
  }
});
