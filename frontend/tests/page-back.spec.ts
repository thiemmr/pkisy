import { test, expect, type Page } from "@playwright/test";

async function setup(page: Page, language = "en") {
  await page.addInitScript(
    (value) => localStorage.setItem("game:language", value),
    language,
  );
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: {
          id: "test-admin",
          nickname: "Alex",
          email: null,
          avatar_url: null,
        },
        is_admin: true,
        google_enabled: true,
      },
    }),
  );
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
}

for (const [language, label] of [
  ["en", "Back to previous page"],
  ["zh-CN", "返回上一页"],
  ["ja", "前のページに戻る"],
  ["ko", "이전 페이지로 돌아가기"],
]) {
  test(`FAQ and plans return one page at a time after refresh in ${language}`, async ({
    page,
  }) => {
    await setup(page, language);
    await page.goto("/blog");
    await page.locator(".account-trigger").click();
    await page.locator('.account-dropdown a[href="/price"]').click();
    await page.locator('.price-help a[href="/faq"]').click();
    await page.reload();
    await expect(page.locator(".faq-page > .back-link")).toHaveText(label);
    await page.locator(".faq-page > .back-link").click();
    await expect(page).toHaveURL(/\/price$/);
    await page.locator(".price-page > .back-link").click();
    await expect(page).toHaveURL(/\/blog$/);
  });
}

test("related article returns to the previous article, then the blog and homepage", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/");
  await page.locator(".header-blog").click();
  await page.locator(".blog-card h2 a").first().click();
  const first = page.url();
  await page.locator(".blog-related .blog-card h2 a").first().click();
  expect(page.url()).not.toBe(first);
  await page.reload();
  await page.locator(".blog-page > .back-link").click();
  await expect(page).toHaveURL(first);
  await page.locator(".blog-page > .back-link").click();
  await expect(page).toHaveURL(/\/blog$/);
  await page.locator(".blog-page > .back-link").click();
  await expect(page).toHaveURL(/\/$/);
});

test("game creation pages return to the blog that opened them", async ({
  page,
}) => {
  await setup(page);
  await page.route("**/api/ai/games/generate", (route) =>
    route.fulfill({
      status: 502,
      json: { detail: "Generation failed for navigation test" },
    }),
  );
  await page.goto("/blog");
  await page.locator('.blog-cta a[href="/app"]').click();
  await page
    .locator("#game-prompt")
    .fill("Four friends playing a travel-themed game.");
  await page.locator(".designer-composer button.primary").click();
  await page.locator('.classic-fallback[href="/create"]').click();
  await page.locator(".narrow-page > .back-link").click();
  await expect(page).toHaveURL(/\/create\/generating$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/app$/);
  await page.locator("main > .back-link").click();
  await expect(page).toHaveURL(/\/blog$/);
});

test("admin returns to its actual source page without making grants", async ({
  page,
}) => {
  await setup(page);
  let writes = 0;
  page.on("request", (request) => {
    if (request.method() !== "GET") writes++;
  });
  await page.goto("/price");
  await page.locator(".account-trigger").click();
  await page.locator('.account-dropdown a[href="/admin/analytics"]').click();
  await page.locator(".admin-main > .back-link").click();
  await expect(page).toHaveURL(/\/price$/);
  expect(writes).toBe(0);
});
