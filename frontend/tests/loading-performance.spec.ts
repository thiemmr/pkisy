import { test, expect } from "@playwright/test";

test("price amounts are readable without JavaScript or payment requests", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/price");
  await expect(page.locator(".plan-price")).toHaveText([
    "$0",
    "$4.99",
    "$9.99",
  ]);
  await context.close();
});

test("blog navigation reuses the published data and account bootstrap", async ({
  page,
}) => {
  let blogRequests = 0;
  let accountRequests = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/blog/posts")) blogRequests++;
    if (request.url().endsWith("/api/auth/me")) accountRequests++;
  });
  await page.goto("/blog");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  // A client-side click confirms hydration, then exercises the cache.
  await page.locator(".blog-card h2 a").first().click();
  await expect(page.locator(".blog-article h1")).toBeVisible();
  await page.goBack();
  await expect(page.locator(".blog-grid")).toBeVisible();
  expect(blogRequests).toBe(0);
  expect(accountRequests).toBe(1);
});
