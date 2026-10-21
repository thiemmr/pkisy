import { expect, test } from "@playwright/test";

test("homepage content and navigation are visible with JavaScript disabled", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    baseURL,
  });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.locator("#pk-home-title")).toHaveText(
    "You bring the idea.We'll bring the fun.",
  );
  await expect(page.locator(".game-mode-card")).toHaveCount(3);
  for (const description of await page.locator(".pk-mode-description").all()) {
    await expect(description).toBeVisible();
    expect((await description.innerText()).length).toBeGreaterThan(40);
  }
  await expect(page.locator(".pk-steps")).toBeVisible();
  await expect(page.locator(".header-blog")).toHaveAttribute("href", "/blog");
  await expect(page.locator(".footer-support")).toBeVisible();
  // A real link still navigates to the existing application entry without JS.
  await page.locator(".landing-actions .primary").click();
  await expect(page).toHaveURL(/\/app$/);
  await context.close();
});

for (const language of ["en", "zh-CN", "ja", "ko"]) {
  test(`hydration preserves DOM then restores ${language}, dark theme and account`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.addInitScript((language) => {
      localStorage.setItem("game:language", language);
      localStorage.setItem("piksy:theme", "dark");
      const observer = new MutationObserver(() => {
        const heading = document.querySelector("#pk-home-title");
        if (heading) {
          (window as any).__originalHeading = heading;
          observer.disconnect();
        }
      });
      observer.observe(document, { childList: true, subtree: true });
    }, language);
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({
        json: {
          user: {
            id: "seo-test-user",
            nickname: "SEO Tester",
            email: null,
            avatar_url: null,
          },
          google_enabled: true,
        },
      }),
    );
    await page.goto("/?campaign=seo#games");
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(
      page.getByRole("button", { name: "SEO Tester", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".brand-wordmark")).toHaveAttribute(
      "src",
      /piksy-wordmark-dark/,
    );
    expect(
      await page.evaluate(
        () =>
          (window as any).__originalHeading ===
          document.querySelector("#pk-home-title"),
      ),
    ).toBe(true);
    const card = page.locator('[data-mode="most_likely"]');
    await card.getByRole("group").getByRole("button").first().click();
    await expect(
      card.getByRole("group").getByRole("button").first(),
    ).toHaveAttribute("aria-pressed", "true");
    await page.locator(".landing-actions .primary").click();
    await expect(page.locator("#game-prompt")).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    await page.locator(".brand").click();
    await expect(page.locator(".game-mode-card")).toHaveCount(3);
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await expect(
      page.getByRole("button", { name: "SEO Tester", exact: true }),
    ).toBeVisible();
    const canonical = page.locator('link[rel="canonical"]');
    // Production builds have a canonical; explicit local builds intentionally don't.
    if (await canonical.count())
      await expect(canonical).toHaveAttribute("href", /^https:\/\/[^/]+\/$/);
    expect(errors).toEqual([]);
  });
}

test("direct SPA entry can return home, switch language and open login", async ({
  page,
}) => {
  await page.goto("/app");
  await expect(page.locator("#root")).not.toHaveAttribute(
    "data-prerendered",
    "home",
  );
  await page.locator(".brand").click();
  await expect(page.locator(".game-mode-card")).toHaveCount(3);
  await page.locator(".settings-button").click();
  await page.locator(".language-picker select").selectOption("zh-CN");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await page.locator(".language-picker select").selectOption("en");
  await page.locator(".settings-button").click();
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Continue as a guest" }).click();
  await expect(page.locator("#pk-home-title")).toBeVisible();
});

test("blocked browser storage still allows hydration and account restoration", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() =>
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Storage disabled", "SecurityError");
      },
    }),
  );
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: {
          id: "seo-test-user",
          nickname: "Cookie User",
          email: null,
          avatar_url: null,
        },
        google_enabled: true,
      },
    }),
  );
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Cookie User", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".game-mode-card")).toHaveCount(3);
  expect(errors).toEqual([]);
});
