import { test, expect } from "@playwright/test";

test("real DeepSeek designs and regenerates a game, then four browsers play and share it", async ({
  browser,
}) => {
  test.skip(
    process.env.RUN_LIVE_AI_TESTS !== "1",
    "Set RUN_LIVE_AI_TESTS=1 to make three real, billable model requests against the configured backend.",
  );
  test.setTimeout(210000);
  const contexts = await Promise.all(
    Array.from({ length: 4 }, (_, i) =>
      browser.newContext({
        viewport:
          i < 2 ? { width: 1280, height: 900 } : { width: 390, height: 844 },
      }),
    ),
  );
  const pages = await Promise.all(contexts.map((c) => c.newPage()));
  const host = pages[0];
  const prompt = "我们宿舍四个人认识五年了，测测谁最可能创业，要搞笑一点";
  const names = ["小王", "小李", "小张", "小陈"];
  const generationRequests: string[] = [];
  const pageErrors: string[] = [];
  host.on("request", (request) => {
    if (request.url().endsWith("/api/ai/games/generate"))
      generationRequests.push(request.postData() || "");
  });
  for (const page of pages)
    page.on("pageerror", (error) => pageErrors.push(error.message));
  await host.goto("/app");
  await host.screenshot({
    path: "../artifacts/stage2-home-desktop.png",
    fullPage: true,
  });
  await pages[3].goto("/app");
  await pages[3].screenshot({
    path: "../artifacts/stage2-home-mobile.png",
    fullPage: true,
  });
  await expect(pages[3].locator("body")).toHaveJSProperty("scrollWidth", 390);
  await host.getByLabel("告诉 AI，你们是谁，想玩什么").fill(prompt);
  const firstResponse = host.waitForResponse((r) =>
    r.url().endsWith("/api/ai/games/generate"),
  );
  await host.getByRole("button", { name: "生成游戏", exact: true }).click();
  await expect(
    host.getByRole("heading", { name: "正在为你们准备一局" }),
  ).toBeVisible();
  await host.screenshot({
    path: "../artifacts/stage2-generating.png",
    fullPage: true,
  });
  const first = await firstResponse;
  expect(first.status()).toBe(200);
  const firstDraft = await first.json();
  expect(firstDraft.summary.question_count).toBe(8);
  expect(firstDraft.summary.tone).toBe("funny");
  await expect(host).toHaveURL(/\/create\/preview$/);
  await expect(host.locator(".preview-question-list")).toHaveCount(0);
  await expect(host.locator(".game-summary-details")).toContainText("8 道");
  expect(generationRequests).toHaveLength(1);
  await host.reload();
  await expect(host.locator(".preview-question-list")).toHaveCount(0);
  await expect(host.locator(".game-summary-details")).toContainText("8 道");
  expect(generationRequests).toHaveLength(1);
  const secondResponse = host.waitForResponse((r) =>
    r.url().endsWith("/api/ai/games/generate"),
  );
  await host.getByRole("button", { name: "重新生成", exact: true }).click();
  const second = await secondResponse;
  expect(second.status()).toBe(200);
  const secondDraft = await second.json();
  await expect(host).toHaveURL(/\/create\/preview$/);
  await expect(host.locator(".preview-question-list")).toHaveCount(0);
  await expect(host.locator(".game-summary-details")).toContainText("8 道");
  expect(generationRequests).toHaveLength(2);
  const regenerationRequest = JSON.parse(generationRequests[1]);
  expect(regenerationRequest.previous_draft_id).toBe(firstDraft.draft_id);
  expect(regenerationRequest.previous_draft_token).toBe(firstDraft.draft_token);
  expect(regenerationRequest).not.toHaveProperty("avoid_questions");
  expect(firstDraft).not.toHaveProperty("game");
  expect(secondDraft).not.toHaveProperty("game");
  expect(JSON.stringify(firstDraft)).not.toContain('"questions"');
  expect(JSON.stringify(secondDraft)).not.toContain('"questions"');
  expect(
    await host.evaluate(() => sessionStorage.getItem("designer:draft")),
  ).not.toContain('"questions"');
  await host.screenshot({
    path: "../artifacts/stage2-preview-desktop.png",
    fullPage: true,
  });
  await host.setViewportSize({ width: 390, height: 844 });
  await host.screenshot({
    path: "../artifacts/stage2-preview-mobile.png",
    fullPage: true,
  });
  await expect(host.locator("body")).toHaveJSProperty("scrollWidth", 390);
  await host.setViewportSize({ width: 1280, height: 900 });
  await host.getByLabel("你的昵称").fill(names[0]);
  const saving = host.waitForResponse((r) => r.url().endsWith("/api/games"));
  await host.getByRole("button", { name: "创建房间", exact: true }).click();
  const savedResponse = await saving;
  expect(savedResponse.status()).toBe(201);
  expect(await savedResponse.json()).not.toHaveProperty("questions");
  await expect(host).toHaveURL(/\/room\//);
  const roomUrl = host.url(),
    roomId = roomUrl.split("/").pop()!;
  await expect(
    host.getByRole("heading", { name: secondDraft.summary.title, exact: true }),
  ).toBeVisible();
  for (let i = 1; i < 4; i++) {
    await pages[i].goto(roomUrl);
    await pages[i].getByLabel("你叫什么？").fill(names[i]);
    await pages[i].getByRole("button", { name: "加入这一局" }).click();
    await expect(
      pages[i].getByRole("button", { name: "等待房主开始" }),
    ).toBeVisible();
    await expect(
      host.locator(".member-name").filter({ hasText: names[i] }),
    ).toBeVisible();
  }
  const waiting = await host.request.get(`/api/rooms/${roomId}`);
  expect((await waiting.json()).questions).toEqual([]);
  const startedResponse = host.waitForResponse((r) =>
    r.url().endsWith(`/api/rooms/${roomId}/start`),
  );
  await host.getByRole("button", { name: "开始游戏" }).click();
  const started = await (await startedResponse).json();
  expect(started.questions).toHaveLength(8);
  expect(generationRequests).toHaveLength(2);
  for (const page of pages) {
    await expect(page).toHaveURL(/\/play\//);
    await expect(
      page.getByRole("heading", {
        name: started.questions[0].content,
        exact: true,
      }),
    ).toBeVisible();
  }
  for (let pi = 0; pi < 4; pi++) {
    for (let qi = 0; qi < 8; qi++) {
      const page = pages[pi];
      await expect(
        page.getByText(`第 ${qi + 1} / 8 题`, { exact: true }),
      ).toBeVisible();
      if (pi === 0 && qi === 2) {
        await page.reload();
        await expect(
          page.getByText("第 3 / 8 题", { exact: true }),
        ).toBeVisible();
      }
      await page
        .getByRole("button", {
          name: new RegExp(qi === 0 ? names[0] : names[pi]),
        })
        .click();
    }
    if (pi < 3) {
      await expect(
        pages[pi].getByRole("heading", { name: "已完成，等待其他人" }),
      ).toBeVisible();
      await expect(pages[pi].locator(".finished-counter")).toHaveText(
        `${pi + 1}/ 4 人已完成`,
      );
    }
  }
  for (const page of pages) await expect(page).toHaveURL(/\/result\//);
  await expect(host.locator(".total-votes strong")).toHaveText([
    "11",
    "7",
    "7",
    "7",
  ]);
  await expect(host.locator(".consensus-number strong")).toHaveText("4 / 4");
  await expect
    .poll(
      async () => {
        const data = await (
          await host.request.get(`/api/rooms/${roomId}/share`)
        ).json();
        return ["completed", "failed"].includes(data.analysis.status);
      },
      { timeout: 90000 },
    )
    .toBe(true);
  const publicData = await (
    await host.request.get(`/api/rooms/${roomId}/share`)
  ).json();
  expect(publicData.analysis.status).toBe("completed");
  await expect(host.locator(".ai-role")).toHaveCount(4);
  expect(JSON.stringify(publicData)).not.toContain('"choices"');
  expect(JSON.stringify(publicData)).not.toContain('"voter_id"');
  expect(JSON.stringify(publicData)).not.toContain('"fun_fact"');
  const beforeRefresh = publicData.analysis.data;
  await host.reload();
  await expect(host.locator(".ai-role")).toHaveCount(4);
  expect(
    (await (await host.request.get(`/api/rooms/${roomId}/share`)).json())
      .analysis.data,
  ).toEqual(beforeRefresh);
  await expect(host.locator(".ai-share-text")).toHaveText(beforeRefresh.share_text);
  const downloading = host.waitForEvent("download");
  await host.getByRole("button", { name: "保存分享卡", exact: true }).click();
  await (await downloading).saveAs("../artifacts/stage3-share-card.png");
  await host.screenshot({
    path: "../artifacts/stage3-result-desktop.png",
    fullPage: true,
  });
  await pages[3].screenshot({
    path: "../artifacts/stage3-result-mobile.png",
    fullPage: true,
  });
  const publicContext = await browser.newContext();
  const publicPage = await publicContext.newPage();
  await publicPage.goto(`/share/${roomId}`);
  await expect(publicPage.locator(".result-card")).toHaveCount(4);
  await expect(publicPage.locator(".result-hero")).toContainText(
    secondDraft.summary.title,
  );
  await expect(publicPage.locator(".ai-role")).toHaveCount(4);
  await expect(
    publicPage.locator(
      ".fun-fact,.choices-list,.detail-choices,.question-detail",
    ),
  ).toHaveCount(0);
  await publicPage.setViewportSize({ width: 390, height: 844 });
  await expect(publicPage.locator("body")).toHaveJSProperty("scrollWidth", 390);
  await publicPage.screenshot({
    path: "../artifacts/stage3-share-mobile.png",
    fullPage: true,
  });
  const remixing = publicPage.waitForResponse((r) =>
    r.url().endsWith(`/api/rooms/${roomId}/remix`),
  );
  await publicPage
    .getByRole("button", { name: "创建同款游戏", exact: true })
    .click();
  const remix = await (await remixing).json();
  expect(remix.draft.summary.title).toBe(secondDraft.summary.title);
  expect(JSON.stringify(remix)).not.toContain('"questions"');
  await expect(publicPage).toHaveURL(/\/create\/preview$/);
  await publicPage.getByLabel("你的昵称").fill("复玩房主");
  await publicPage
    .getByRole("button", { name: "创建房间", exact: true })
    .click();
  await expect(publicPage).toHaveURL(/\/room\//);
  expect(generationRequests).toHaveLength(2);
  expect(pageErrors).toEqual([]);
  console.log(`Verified public result: http://localhost:8000/share/${roomId}`);
  await publicContext.close();
  await Promise.all(contexts.map((c) => c.close()));
});
