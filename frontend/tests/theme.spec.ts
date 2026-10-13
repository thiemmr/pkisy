import { test, expect } from "@playwright/test";

for (const width of [390, 1280]) {
  test(`theme persists across game, create and login pages at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() =>
      localStorage.setItem("game:language", "zh-CN"),
    );
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.locator(".settings-button").click();
    await expect(
      page.getByRole("button", { name: "浅色主题", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "深色主题", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("html")).toHaveCSS(
      "background-color",
      "rgb(11, 16, 37)",
    );
    await page
      .locator(".brand-mark")
      .evaluate((element: HTMLImageElement) => element.decode());
    await page.screenshot({
      path: `../artifacts/theme-dark-home-${width}.png`,
      fullPage: true,
    });
    await page.locator(".settings-button").click();
    await page.locator(".landing-actions .primary").click();
    await expect(page).toHaveURL(/\/app$/);
    await page.locator("#game-prompt").fill("主题切换时保留这段内容");
    await page.locator(".settings-button").click();
    await page.getByRole("button", { name: "浅色主题", exact: true }).click();
    await expect(page.locator("#game-prompt")).toHaveValue(
      "主题切换时保留这段内容",
    );
    await page.getByRole("button", { name: "深色主题", exact: true }).click();
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      "content",
      "#0B1025",
    );
    expect(await page.evaluate(() => localStorage.getItem("piksy:theme"))).toBe(
      "dark",
    );
    await page.goto("/create");
    // The landing illustration has its own CTA treatment. Check the shared
    // game action's brand contrast independently of that presentation.
    await expect(page.locator(".create-form .primary")).toHaveCSS(
      "color",
      "rgb(22, 35, 95)",
    );
    await expect(page.locator(".create-form")).toHaveCSS(
      "background-color",
      "rgb(19, 27, 53)",
    );
    await expect(page.getByLabel("游戏名称")).toHaveCSS(
      "color",
      "rgb(233, 238, 255)",
    );
    await page.goto("/login?return_to=/app");
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCSS(
      "background-color",
      "rgb(19, 27, 53)",
    );
    await expect(page.locator(".google-sign-in")).toHaveCSS(
      "color",
      "rgb(233, 238, 255)",
    );
    await page.screenshot({
      path: `../artifacts/theme-dark-login-${width}.png`,
    });
    await page.getByRole("button", { name: "暂时不登录", exact: true }).click();
    await page.locator(".settings-button").click();
    await page.getByRole("button", { name: "浅色主题", exact: true }).click();
    await expect(page.locator("html")).toHaveCSS(
      "background-color",
      "rgb(250, 246, 237)",
    );
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
  });
}

test("theme choice syncs across tabs without changing language or game input", async ({
  context,
  page,
}) => {
  await page.goto("/app");
  const second = await context.newPage();
  await second.goto("/app");
  await second.locator("#game-prompt").fill("Keep this idea");
  await page.locator(".settings-button").click();
  await page.getByRole("button", { name: "Dark theme", exact: true }).click();
  await expect(second.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(second.locator("html")).toHaveAttribute("lang", "en");
  await expect(second.locator("#game-prompt")).toHaveValue("Keep this idea");
  await second.evaluate(() => localStorage.removeItem("piksy:theme"));
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await second.reload();
  await expect(second.locator("html")).toHaveAttribute("data-theme", "light");
});

test("theme controls follow all interface languages", async ({ page }) => {
  await page.goto("/");
  for (const [language, dark, light] of [
    ["zh-CN", "深色主题", "浅色主题"],
    ["en", "Dark theme", "Light theme"],
    ["ja", "ダークテーマ", "ライトテーマ"],
    ["ko", "다크 테마", "라이트 테마"],
  ]) {
    await page.locator(".settings-button").click();
    await page.locator(".language-picker select").selectOption(language);
    await page.getByRole("button", { name: dark, exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByRole("button", { name: light, exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.locator(".settings-button").click();
  }
});
