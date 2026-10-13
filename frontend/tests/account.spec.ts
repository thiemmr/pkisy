import { test, expect, type BrowserContext, type Page } from "@playwright/test";

// Only the isolated Python test server accepts these codes and test signing keys.
test.skip(
  process.env.RUN_ACCOUNT_TESTS !== "1",
  "Run against backend/tests/account_browser_server.py, not the real Google provider.",
);

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() =>
    localStorage.setItem("game:language", "zh-CN"),
  );
});

async function googleSignIn(
  page: Page,
  context: BrowserContext,
  subject = "account-a",
) {
  await context.route("**/api/auth/google?**", async (route) => {
    const started = await context.request.get(route.request().url(), {
      maxRedirects: 0,
    });
    expect(started.status()).toBe(303);
    const url = new URL(started.headers().location);
    const callback = new URL(url.searchParams.get("redirect_uri")!);
    callback.searchParams.set("state", url.searchParams.get("state")!);
    callback.searchParams.set(
      "code",
      subject + ":" + url.searchParams.get("state")!,
    );
    await route.fulfill({
      status: 302,
      headers: { location: callback.href },
      body: "",
    });
  });
  await page
    .getByRole("link", { name: "使用 Google 继续", exact: true })
    .click();
}

test("guest result is claimed on Google login, history survives another browser, and friends remain anonymous", async ({
  browser,
}) => {
  const hostContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const guestContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const secondDevice = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  for (const context of [hostContext, guestContext, secondDevice]) {
    await context.addInitScript(() =>
      localStorage.setItem("game:language", "zh-CN"),
    );
  }
  try {
    const subject = "account-" + Date.now();
    const host = await hostContext.newPage(),
      guest = await guestContext.newPage(),
      second = await secondDevice.newPage();
    await host.goto("/app");
    await host.goto("/create");
    await host.getByLabel("游戏名称").fill("账号归属验收局");
    await host.getByLabel("你的昵称").fill("小王");
    await host.getByRole("button", { name: "创建房间", exact: true }).click();
    await expect(host).toHaveURL(/\/room\//);
    const roomId = host.url().split("/").pop()!;
    await guest.goto(`/room/${roomId}`);
    await guest.getByLabel("你叫什么？").fill("小李");
    await guest
      .getByRole("button", { name: "加入这一局", exact: true })
      .click();
    await expect(
      host.locator(".member-name").filter({ hasText: "小李" }),
    ).toBeVisible();
    await host.getByRole("button", { name: "开始游戏", exact: true }).click();
    for (const page of [host, guest]) {
      await expect(page).toHaveURL(/\/play\//);
      for (let i = 0; i < 8; i++) {
        await expect(
          page.getByText(`第 ${i + 1} / 8 题`, { exact: true }),
        ).toBeVisible();
        await page.getByRole("button", { name: /小王/ }).click();
      }
    }
    await expect(host).toHaveURL(`/result/${roomId}`);
    await expect(
      host.getByRole("link", { name: "保存这次结果", exact: true }),
    ).toBeVisible();
    expect((await host.request.get("/api/auth/me")).ok()).toBeTruthy();
    expect(
      (await (await guest.request.get("/api/auth/me")).json()).user,
    ).toBeNull();
    // Guest and participant credentials cannot be read through JS.
    const keys = await host.evaluate(() => Object.keys(localStorage));
    expect(
      keys.some((key) => /^most-likely:[0-9a-f-]{36}$/.test(key)),
    ).toBeFalsy();
    const cookies = await hostContext.cookies();
    expect(cookies.find((c) => c.name === "sg_guest")?.httpOnly).toBeTruthy();
    await host.getByRole("link", { name: "保存这次结果", exact: true }).click();
    await expect(host).toHaveURL(/\/login\?/);
    await googleSignIn(host, hostContext, subject);
    await expect(host).toHaveURL(`/result/${roomId}`);
    await expect(
      host.getByText("已保存到我的记录", { exact: true }),
    ).toBeVisible();
    expect(
      (await hostContext.cookies()).find((c) => c.name === "sg_session")
        ?.httpOnly,
    ).toBeTruthy();
    expect(await host.evaluate(() => document.cookie)).not.toContain(
      "sg_session",
    );
    await host.goto("/me");
    for (const label of ["我创建的", "我参与的", "我的结果"]) {
      await host.getByRole("tab", { name: label, exact: true }).click();
      await expect(host.getByRole("tabpanel")).toHaveCount(1);
      await expect(
        host.locator(".history-section:not([hidden]) .history-card"),
      ).toHaveCount(1);
    }
    await expect(
      host
        .locator(".history-section:not([hidden]) .history-card")
        .filter({ hasText: "账号归属验收局" }),
    ).toHaveCount(1);
    await host.reload();
    await expect(
      host
        .locator(".history-section:not([hidden]) .history-card")
        .filter({ hasText: "账号归属验收局" }),
    ).toHaveCount(1);
    await expect(host.locator("body")).toHaveJSProperty("scrollWidth", 390);
    await host.screenshot({
      path: "../artifacts/account-history-mobile.png",
      fullPage: true,
    });
    await second.goto("/login?return_to=/me");
    await googleSignIn(second, secondDevice, subject);
    await expect(second).toHaveURL("/me");
    await expect(
      second
        .locator(".history-section:not([hidden]) .history-card")
        .filter({ hasText: "账号归属验收局" }),
    ).toHaveCount(1);
    await second.getByRole("tab", { name: "我的结果", exact: true }).click();
    await second.getByRole("link", { name: "查看结果", exact: true }).click();
    await expect(second).toHaveURL(`/result/${roomId}`);
    await expect(second.locator(".result-card")).toHaveCount(2);
    await second.getByRole("link", { name: "返回上一页", exact: true }).click();
    await expect(second).toHaveURL("/me?tab=results");
    await second.getByRole("tab", { name: "我创建的", exact: true }).click();
    await second
      .getByRole("button", { name: "按原题再来一局", exact: true })
      .click();
    await second
      .getByRole("dialog", { name: "创建新房间？" })
      .getByRole("button", { name: "创建房间", exact: true })
      .click();
    await expect(second).toHaveURL(/\/room\//);
    const replayId = second.url().split("/").pop()!;
    expect(replayId).not.toBe(roomId);
    await second.getByRole("link", { name: "返回上一页", exact: true }).click();
    expect(
      (await (await second.request.get(`/api/rooms/${replayId}`)).json()).me
        .status,
    ).toBe("ACTIVE");
    await second
      .locator(".history-section:not([hidden]) .history-card")
      .filter({
        has: second.getByRole("link", { name: "返回房间", exact: true }),
      })
      .getByRole("link", { name: "返回房间", exact: true })
      .click();
    await guest.goto(`/room/${replayId}`);
    await guest.getByLabel("你叫什么？").fill("匿名好友");
    await guest
      .getByRole("button", { name: "加入这一局", exact: true })
      .click();
    await expect(
      second.locator(".member-name").filter({ hasText: "匿名好友" }),
    ).toBeVisible();
    expect(
      (await (await guest.request.get("/api/auth/me")).json()).user,
    ).toBeNull();
    await second.goto("/me");
    await second.locator(".account-trigger").click();
    await second
      .getByRole("menuitem", { name: "退出账号", exact: true })
      .click();
    await expect(second).toHaveURL("/");
    expect(
      (await second.request.get(`/api/rooms/${roomId}/result`)).status(),
    ).toBe(401);
    await second.goto(`/share/${roomId}`);
    await expect(second.locator(".result-card")).toHaveCount(2);
  } finally {
    await Promise.all(
      [hostContext, guestContext, secondDevice].map((c) => c.close()),
    );
  }
});

test("older browser bearer credentials migrate before sign-in", async ({
  page,
  context,
}) => {
  const created = await page.request.post("/api/rooms", {
    data: { title: "旧凭证兼容", nickname: "旧玩家" },
  });
  const data = await created.json(),
    roomId = data.room.id;
  // Same browser's old credential remains valid while migration swaps it for a cookie.
  await page.goto("/app");
  await page.evaluate(
    ({ roomId, token }) => localStorage.setItem("most-likely:" + roomId, token),
    { roomId, token: data.session_token },
  );
  await page.reload();
  await expect
    .poll(() =>
      page.evaluate((id) => localStorage.getItem("most-likely:" + id), roomId),
    )
    .toBeNull();
  await page.goto(`/room/${roomId}`);
  await expect(
    page.getByRole("button", { name: "开始游戏", exact: true }),
  ).toBeVisible();
  await page.goto("/login?return_to=/me");
  await googleSignIn(page, context, "legacy-" + Date.now());
  await expect(page).toHaveURL("/me");
  await expect(
    page
      .locator(".history-section:not([hidden]) .history-card")
      .filter({ hasText: "旧凭证兼容" }),
  ).toHaveCount(1);
});
