import { test, expect } from "@playwright/test";

test("blog list and full articles are navigable without JavaScript", async ({
  browser,
  request,
}) => {
  const { posts } = await (await request.get("/api/blog/posts")).json();
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  const response = await page.goto("/blog");
  expect(response?.status()).toBe(200);
  await expect(page.locator(".blog-grid .blog-card")).toHaveCount(posts.length);
  await page.locator(".blog-card h2 a").first().click();
  await expect(page.locator(".blog-article h1")).toHaveText(posts[0].title[0]);
  await expect(page.locator(".blog-prose p").first()).toHaveText(
    posts[0].sections[0].body[0],
  );
  await expect(page.locator(".blog-cta a")).toHaveAttribute("href", "/app");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    `https://www.piksy.party/blog/${posts[0].slug}`,
  );
  await context.close();
});

for (const language of ["en", "zh-CN", "ja", "ko"]) {
  test(`blog hydrates existing DOM and restores ${language}`, async ({
    page,
    request,
  }) => {
    const { posts } = await (await request.get("/api/blog/posts")).json();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.addInitScript((language) => {
      localStorage.setItem("game:language", language);
      localStorage.setItem("piksy:theme", "dark");
      const observer = new MutationObserver(() => {
        const h1 = document.querySelector(".blog-article h1");
        if (h1) {
          (window as any).originalBlogHeading = h1;
          observer.disconnect();
        }
      });
      observer.observe(document, { childList: true, subtree: true });
    }, language);
    await page.goto(`/blog/${posts[0].slug}`);
    const index = ["en", "zh-CN", "ja", "ko"].indexOf(language);
    await expect(page.locator(".blog-article h1")).toHaveText(
      posts[0].title[index],
    );
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
    expect(
      await page.evaluate(
        () =>
          (window as any).originalBlogHeading ===
          document.querySelector(".blog-article h1"),
      ),
    ).toBe(true);
    await page.locator(".blog-cta a").click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    await page.goBack();
    await expect(page.locator(".blog-article h1")).toHaveText(
      posts[0].title[index],
    );
    expect(errors).toEqual([]);
  });
}

test("missing article returns 404 and noindex before JavaScript", async ({
  page,
}) => {
  const response = await page.goto("/blog/no-such-published-article");
  expect(response?.status()).toBe(404);
  expect(response?.headers()["x-robots-tag"]).toBe("noindex");
  await expect(page.locator(".blog-missing")).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
});

test("list hydrates and a failed refresh preserves the published article", async ({
  page,
  request,
}) => {
  const { posts } = await (await request.get("/api/blog/posts")).json();
  const errors: string[] = [];
  await page.clock.install();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      const heading = document.querySelector("#blog-title");
      if (heading) {
        (window as any).originalBlogList = heading;
        observer.disconnect();
      }
    });
    observer.observe(document, { childList: true, subtree: true });
  });
  await page.goto("/blog");
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
  expect(
    await page.evaluate(
      () =>
        (window as any).originalBlogList ===
        document.querySelector("#blog-title"),
    ),
  ).toBe(true);
  await page.route("**/api/blog/posts", (route) =>
    route.fulfill({ status: 503, json: { detail: "Refresh unavailable" } }),
  );
  await page.clock.fastForward(31_000);
  await page.locator(`.blog-card h2 a[href="/blog/${posts[0].slug}"]`).click();
  await expect(page.getByRole("alert")).toHaveText("Refresh unavailable");
  await expect(page.locator(".blog-article h1")).toHaveText(posts[0].title[0]);
  expect(errors).toEqual([]);
});
