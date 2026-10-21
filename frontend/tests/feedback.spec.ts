import { test, expect } from "@playwright/test";

for (const width of [320, 390, 1280]) {
  test(`homepage feedback sits before Blog and opens the shared dialog at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({ json: { user: null, google_enabled: true } }),
    );
    await page.goto("/");
    await expect(page.locator("footer .footer-support")).toHaveAttribute(
      "href",
      "mailto:support@piksy.party",
    );
    const feedback = page.locator(".header-feedback");
    const blog = page.locator(".header-blog");
    await expect(feedback).toHaveText("Send feedback");
    const feedbackBox = (await feedback.boundingBox())!;
    const blogBox = (await blog.boundingBox())!;
    expect(feedbackBox.x + feedbackBox.width).toBeLessThanOrEqual(blogBox.x);
    expect(Math.abs(feedbackBox.y - blogBox.y)).toBeLessThan(2);
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
    await feedback.click();
    const dialog = page.getByRole("dialog", {
      name: "Send feedback",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(".feedback-contact a")).toHaveText(
      "support@piksy.party",
    );
    await expect(dialog.locator(".feedback-contact a")).toHaveAttribute(
      "href",
      "mailto:support@piksy.party",
    );
    await expect(page.locator(".feedback-dialog")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(feedback).toBeFocused();
    await expect(page).toHaveURL(/\/$/);
    for (const [language, label] of [
      ["zh-CN", "意见反馈"],
      ["ja", "フィードバック"],
      ["ko", "의견 보내기"],
    ]) {
      await page.evaluate(
        (language) => localStorage.setItem("game:language", language),
        language,
      );
      await page.reload();
      await expect(feedback).toHaveText(label);
      await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
    }
  });
}

for (const [path, width] of [
  ["/result/feedback-room", 1280],
  ["/share/feedback-room", 390],
] as const) {
  test(`result footer opens the existing feedback form at ${path}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({ json: { user: null, google_enabled: false } }),
    );
    await page.route("**/api/rooms/feedback-room/*", (route) =>
      route.fulfill({
        json: {
          room_id: "feedback-room",
          title: "Friends on a mission",
          game_mode: "role_test",
          language: "en",
          room_status: "FINISHED",
          participant_count: 2,
          question_count: 8,
          public_view: path.startsWith("/share"),
          saved_to_account: false,
          analysis: {
            status: "completed",
            data: {
              group_summary: {
                headline: "Your group story",
                description: "A memorable game together.",
              },
              participant_results: [],
              interesting_findings: [],
            },
          },
          participants: [],
          dimension_definitions: [],
          dimension_ranges: {},
          group_patterns: {
            averages: {},
            highest_group_dimensions: [],
            lowest_group_dimensions: [],
            similar_profiles: false,
          },
        },
      }),
    );
    let payload: { page_path: string; message: string } | undefined;
    await page.route("**/api/feedback", (route) => {
      payload = route.request().postDataJSON();
      return route.fulfill({ status: 201, json: { status: "received" } });
    });
    await page.goto(path);
    const link = page.locator(".result-feedback-link");
    await expect(link).toHaveText("Send feedback");
    expect(
      await link.evaluate((element) =>
        Boolean(
          element.closest(".results-page")?.lastElementChild?.contains(element),
        ),
      ),
    ).toBe(true);
    await link.click();
    const dialog = page.getByRole("dialog", {
      name: "Send feedback",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await expect(page.locator(".feedback-dialog")).toHaveCount(1);
    await dialog
      .getByLabel("Your feedback", { exact: true })
      .fill("A suggestion about this analysis");
    await page.keyboard.press("Escape");
    await expect(link).toBeFocused();
    // Both entry points share one form and preserve the unfinished message.
    await page.locator(".settings-button").click();
    await page.locator(".settings-feedback").click();
    await expect(
      dialog.getByLabel("Your feedback", { exact: true }),
    ).toHaveValue("A suggestion about this analysis");
    await page.keyboard.press("Escape");
    await expect(page.locator(".settings-button")).toBeFocused();
    await link.click();
    await dialog
      .getByRole("button", { name: "Send feedback", exact: true })
      .click();
    await expect(dialog.getByRole("status")).toHaveText(
      "Thanks! Your feedback has been received.",
    );
    expect(payload?.page_path).toBe(path);
    expect(payload?.message).toBe("A suggestion about this analysis");
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await expect(link).toBeFocused();
    await expect(page).toHaveURL(path);
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
  });
}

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
  await expect(page.locator(".feedback-dialog").getByRole("alert")).toHaveText(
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
