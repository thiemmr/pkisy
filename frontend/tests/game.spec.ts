import { test, expect } from "@playwright/test";

test("four independent browsers complete the room, reconnect and share flow", async ({
  browser,
}) => {
  const contexts = await Promise.all(
    Array.from({ length: 4 }, (_, i) =>
      browser.newContext({
        viewport:
          i < 2 ? { width: 1280, height: 900 } : { width: 390, height: 844 },
      }),
    ),
  );
  const pages = await Promise.all(contexts.map((c) => c.newPage()));
  for (const context of contexts)
    await context.addInitScript(() =>
      localStorage.setItem("game:language", "zh-CN"),
    );
  const names = ["小王", "小李", "小张", "小陈"];
  const host = pages[0];
  await host.goto("/app");
  await expect(host.locator("#game-prompt")).toBeVisible();
  await host.screenshot({
    path: "../artifacts/home-desktop.png",
    fullPage: true,
  });
  await host.goto("/create");
  await host.getByLabel("游戏名称").fill("周五朋友快乐局");
  await host.getByLabel("你的昵称").fill(names[0]);
  await host.getByRole("button", { name: "创建房间" }).click();
  await expect(host).toHaveURL(/\/room\//);
  const roomUrl = host.url();
  const roomId = roomUrl.split("/").pop()!;
  await contexts[0].grantPermissions(["clipboard-read", "clipboard-write"]);
  await host.getByRole("button", { name: "复制链接", exact: true }).click();
  await expect(
    host.getByRole("button", { name: "已复制", exact: true }),
  ).toBeVisible();
  expect(await host.evaluate(() => navigator.clipboard.readText())).toBe(
    roomUrl,
  );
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
  await expect(pages[3].locator("body")).toHaveJSProperty("scrollWidth", 390);
  await pages[3].screenshot({
    path: "../artifacts/room-mobile.png",
    fullPage: true,
  });
  await host.getByRole("button", { name: "开始游戏" }).click();
  for (const page of pages) {
    await expect(page).toHaveURL(/\/play\//);
    await expect(page.getByText("第 1 / 8 题", { exact: true })).toBeVisible();
  }
  const targets = ["小王", "小李", "小张", "小陈"];
  for (let pi = 0; pi < 4; pi++) {
    const page = pages[pi];
    for (let qi = 0; qi < 8; qi++) {
      await expect(
        page.getByText(`第 ${qi + 1} / 8 题`, { exact: true }),
      ).toBeVisible();
      if (pi === 0 && qi === 3) {
        await page.reload();
        await expect(
          page.getByText("第 4 / 8 题", { exact: true }),
        ).toBeVisible();
      }
      if (pi === 2 && qi === 2)
        await page.screenshot({
          path: "../artifacts/play-mobile.png",
          fullPage: true,
        });
      await page
        .getByRole("button", {
          name: new RegExp(qi === 0 ? targets[0] : targets[pi]),
        })
        .click();
    }
    if (pi < 3) {
      await expect(
        page.getByRole("heading", { name: "已完成，等待其他人" }),
      ).toBeVisible();
      await expect(page.locator(".finished-counter")).toHaveText(
        `${pi + 1}/ 4 人已完成`,
      );
    }
  }
  for (const page of pages) {
    await expect(page).toHaveURL(/\/result\//);
    await expect(
      page.getByRole("heading", { name: "周五朋友快乐局" }),
    ).toBeVisible();
  }
  await expect(host.locator(".result-card")).toHaveCount(4);
  await expect(host.locator(".total-votes strong")).toHaveText([
    "11",
    "7",
    "7",
    "7",
  ]);
  await expect(host.locator(".consensus-number strong")).toHaveText("4 / 4");
  await expect(host.locator(".choices-list>div")).toHaveCount(0);
  await expect(host.locator(".disagreement .vote-row")).toHaveCount(4);
  await host.getByRole("button", { name: "复制结果链接" }).click();
  expect(await host.evaluate(() => navigator.clipboard.readText())).toBe(
    new URL(`/share/${roomId}`, roomUrl).href,
  );
  await host.screenshot({
    path: "../artifacts/result-desktop.png",
    fullPage: true,
  });
  await pages[3].screenshot({
    path: "../artifacts/result-mobile.png",
    fullPage: true,
  });
  const publicContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const publicPage = await publicContext.newPage();
  await publicPage.goto(`/share/${roomId}`);
  await expect(publicPage.locator(".result-card")).toHaveCount(4);
  await expect(publicPage.locator("body")).toHaveJSProperty("scrollWidth", 390);
  await expect(publicPage.locator(".question-detail")).toHaveCount(0);
  await expect(publicPage.locator(".choices-list,.detail-choices")).toHaveCount(
    0,
  );
  const shared = await (
    await publicPage.request.get(`/api/rooms/${roomId}/share`)
  ).json();
  expect(JSON.stringify(shared)).not.toContain('"choices"');
  expect(JSON.stringify(shared)).not.toContain('"voter_id"');
  await publicContext.close();
  await Promise.all(contexts.map((c) => c.close()));
});
