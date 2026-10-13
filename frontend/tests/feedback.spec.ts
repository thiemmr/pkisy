import { test, expect } from "@playwright/test";

for (const width of [390, 1280]) {
  test(`anonymous feedback is saved without interrupting the game at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem("game:language", "zh-CN");
      localStorage.setItem("piksy:theme", "dark");
    });
    await page.goto("/app");
    await page.locator("#game-prompt").fill("保留我的游戏要求");
    await page.locator(".settings-button").click();
    await page.getByRole("button", { name: "意见反馈", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "意见反馈" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveCSS("background-color", "rgb(19, 27, 53)");
    await page.getByLabel("反馈内容", { exact: true }).fill("手机端测试意见");
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(page.locator(".settings-button")).toBeFocused();
    await expect(page.locator("#game-prompt")).toHaveValue("保留我的游戏要求");
    await page.locator(".settings-button").click();
    await page.getByRole("button", { name: "意见反馈", exact: true }).click();
    await expect(page.getByLabel("反馈内容", { exact: true })).toHaveValue(
      "手机端测试意见",
    );
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
    await page.screenshot({ path: `../artifacts/feedback-${width}.png` });
    const response = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/feedback") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "提交反馈", exact: true }).click();
    expect((await response).status()).toBe(201);
    await expect(dialog.getByRole("status")).toHaveText("反馈已收到，谢谢你！");
    expect(
      (await (await page.request.get("/api/auth/me")).json()).user,
    ).toBeNull();
    await page.getByRole("button", { name: "完成", exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.locator("#game-prompt")).toHaveValue("保留我的游戏要求");
  });
}

test("feedback retries keep the same submission ID and support all languages", async ({
  page,
}) => {
  const payloads: any[] = [];
  await page.route("**/api/feedback", (route) => {
    payloads.push(route.request().postDataJSON());
    return payloads.length === 1
      ? route.fulfill({ status: 503, json: { detail: "Unavailable" } })
      : route.fulfill({
          status: 201,
          json: { id: payloads[1].request_id, status: "received" },
        });
  });
  await page.goto("/");
  for (const [language, label] of [
    ["ja", "フィードバック"],
    ["ko", "의견 보내기"],
    ["zh-CN", "意见反馈"],
    ["en", "Send feedback"],
  ]) {
    await page.locator(".settings-button").click();
    await page.locator(".language-picker select").selectOption(language);
    await page.locator(".settings-feedback").click();
    await expect(page.locator("#feedback-heading")).toHaveText(label);
    await page.keyboard.press("Escape");
  }
  await page.locator(".settings-button").click();
  await page.locator(".settings-feedback").click();
  await page
    .locator("#feedback-message")
    .fill("Please improve the mobile buttons");
  await page.locator("#feedback-email").fill("player@example.com");
  await page.locator(".feedback-dialog button[type=submit]").click();
  await expect(page.getByRole("alert")).toHaveText(
    "Couldn't submit. Please try again.",
  );
  await expect(page.locator("#feedback-message")).toHaveValue(
    "Please improve the mobile buttons",
  );
  await page.locator(".feedback-dialog button[type=submit]").click();
  await expect(page.locator(".feedback-success")).toBeVisible();
  expect(payloads[0]).toEqual(payloads[1]);
  expect(payloads[0].page_path).toBe("/");
});
