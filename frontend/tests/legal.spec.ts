import { test, expect } from "@playwright/test";

const titles = {
  "zh-CN": ["服务条款", "隐私政策", "退款政策"],
  en: ["Terms of Service", "Privacy Policy", "Refund Policy"],
  ja: ["利用規約", "プライバシーポリシー", "返金ポリシー"],
  ko: ["서비스 이용약관", "개인정보 처리방침", "환불 정책"],
};
const paths = ["/terms", "/privacy", "/refund"];

test.beforeEach(async ({ page }) => {
  // Public pages must work without login, live AI calls or checkout access.
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: { user: null, google_enabled: true, email_enabled: false },
    }),
  );
});

for (const language of Object.keys(titles) as (keyof typeof titles)[]) {
  for (const theme of ["light", "dark"]) {
    test(`public policies support ${language} and ${theme} on mobile`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 320, height: 844 });
      await page.addInitScript(
        ({ language, theme }) => {
          localStorage.setItem("game:language", language);
          localStorage.setItem("piksy:theme", theme);
        },
        { language, theme },
      );
      await page.goto(paths[0]);
      for (let i = 0; i < paths.length; i += 1) {
        if (i > 0)
          await page
            .locator(".legal-tabs")
            .getByRole("link", { name: titles[language][i], exact: true })
            .click();
        await expect(page).toHaveURL(new RegExp(`${paths[i]}$`));
        await expect(
          page.getByRole("heading", { name: titles[language][i], exact: true }),
        ).toBeVisible();
        await expect(page).toHaveTitle(`${titles[language][i]} | Piksy`);
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(
          page.locator(".legal-tabs [aria-current=page]"),
        ).toHaveText(titles[language][i]);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 320);
        await expect(page.locator("#contact a")).toHaveAttribute(
          "href",
          "mailto:m1285539569@gmail.com",
        );
        await page.locator('.legal-contents a[href="#contact"]').click();
        await expect(page.locator("#contact")).toBeInViewport();
      }
      await page.reload();
      await expect(
        page.getByRole("heading", { name: titles[language][2], exact: true }),
      ).toBeVisible();
      if (language === "zh-CN")
        await page.screenshot({
          path: `../artifacts/legal-refund-mobile-${theme}.png`,
          fullPage: true,
        });
    });
  }
}

test("homepage footer opens public policies and desktop table of contents works", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() =>
    localStorage.setItem("game:language", "zh-CN"),
  );
  await page.goto("/");
  await expect(page.locator("footer .legal-footer-links a")).toHaveCount(3);
  await page
    .locator("footer")
    .getByRole("link", { name: "隐私政策", exact: true })
    .click();
  await expect(page).toHaveURL(/\/privacy$/);
  await page.locator('.legal-contents a[href="#ai"]').click();
  await expect(page.locator("#ai h2")).toBeInViewport();
  await expect(page.locator("#ai")).toContainText("生成游戏时");
  await expect(page.locator("#ai")).not.toContainText("maas.qianwenaiapi.com");
  await expect(page.getByRole("link", { name: "DeepSeek Privacy Policy" })).toHaveCount(0);
  await expect(page.locator(".legal-pending")).toHaveCount(0);
  await expect(page.locator(".legal-meta")).toContainText("Piksy · 中国北京");
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 1280);
  await page.screenshot({
    path: "../artifacts/legal-privacy-desktop.png",
    fullPage: true,
  });
  await page
    .locator(".legal-tabs")
    .getByRole("link", { name: "退款政策", exact: true })
    .click();
  await expect(
    page.locator('#request a[href="https://paddle.net/"]'),
  ).toBeVisible();
});

test("changing language and signing in preserve policy context after refresh", async ({
  page,
}) => {
  await page.goto("/terms");
  await page.locator(".settings-button").click();
  await page.locator(".language-picker select").selectOption("zh-CN");
  await expect(
    page.getByRole("heading", { name: "服务条款", exact: true }),
  ).toBeVisible();
  await page.locator(".settings-button").click();
  await page.getByRole("link", { name: "登录", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.reload();
  await expect(page.locator(".legal-page")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "服务条款", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "暂时不登录", exact: true }).click();
  await expect(page).toHaveURL(/\/terms$/);
});
