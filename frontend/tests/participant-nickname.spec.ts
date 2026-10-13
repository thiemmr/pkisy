import { test, expect, type Page } from "@playwright/test";

const roomId = "11111111-1111-4111-8111-111111111111";
const draft = {
  draft_id: roomId,
  draft_token: "test-draft-token",
  expires_at: Math.floor(Date.now() / 1000) + 7200,
  summary: {
    title: "朋友局",
    language: "zh-CN",
    description: "一起玩一局",
    game_mode: "most_likely",
    gameplay: "每道题选一位朋友",
    tone: "friendly",
    question_count: 8,
    min_participants: 2,
    max_participants: 20,
    adaptation_note: null,
  },
};

async function prepare(page: Page, nickname: string | null = "账号昵称") {
  let restoreAccount!: () => void;
  const restored = new Promise<void>((resolve) => { restoreAccount = resolve; });
  await page.addInitScript((initial) => {
    localStorage.setItem("game:language", "zh-CN");
    sessionStorage.setItem("designer:draft", JSON.stringify(initial));
    sessionStorage.setItem("designer:nickname", "之前的匿名昵称");
  }, draft);
  // No real generation, room creation or account writes in these checks.
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me") {
      await restored;
      return route.fulfill({ json: {
        user: nickname === null ? null : {
          id: "test-user", nickname, email: null, avatar_url: null,
        },
        google_enabled: true,
      } });
    }
    if (path === `/api/ai/games/drafts/${roomId}`)
      return route.fulfill({ json: draft });
    if (path === `/api/rooms/${roomId}`)
      return route.fulfill({ json: {
        id: roomId, title: "朋友局", language: "zh-CN", room_code: "123456",
        game_mode: "most_likely", gameplay: "每道题选一位朋友", status: "WAITING",
        version: 1, host_participant_id: "test-host", mode_phase: null,
        participants: [{ id: "test-host", nickname: "房主", is_host: true, status: "JOINED" }],
        questions: [], question_count: 8, finished_count: 0,
        min_participants: 2, max_participants: 20,
      } });
    return route.fulfill({ status: 404, json: { detail: "Test endpoint not mocked" } });
  });
  await page.routeWebSocket("**/ws/rooms/*", (socket) => socket.close());
  return restoreAccount;
}

for (const form of [
  { path: "/create/preview", label: "你的昵称", fallback: "之前的匿名昵称" },
  { path: "/create", label: "你的昵称", fallback: "" },
  { path: `/room/${roomId}`, label: "你叫什么？", fallback: "" },
]) {
  test(`account name fills ${form.path} after restoration and reload`, async ({ page }) => {
    const restore = await prepare(page);
    await page.goto(form.path);
    const input = page.getByLabel(form.label, { exact: true });
    await expect(input).toHaveValue(form.fallback);
    restore();
    await expect(input).toHaveValue("账号昵称");
    await input.fill("本局用的昵称");
    await expect(input).toHaveValue("本局用的昵称");
    await page.reload();
    await expect(input).toHaveValue("账号昵称");
  });
}

for (const manualNickname of ["我自己填的名字", ""]) {
  test(`late account restoration preserves manual edit ${JSON.stringify(manualNickname)}`, async ({ page }) => {
    const restore = await prepare(page);
    await page.goto("/create/preview");
    const input = page.getByLabel("你的昵称", { exact: true });
    await expect(input).toHaveValue("之前的匿名昵称");
    await input.fill(manualNickname);
    restore();
    await expect(page.locator(".account-trigger")).toBeVisible();
    await expect(input).toHaveValue(manualNickname);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(input).toHaveValue(manualNickname);
  });
}

test("anonymous preview retains its saved nickname", async ({ page }) => {
  const restore = await prepare(page, null);
  restore();
  await page.goto("/create/preview");
  await expect(page.getByLabel("你的昵称", { exact: true })).toHaveValue("之前的匿名昵称");
});

test("account default respects the participant nickname length limit", async ({ page }) => {
  const restore = await prepare(page, "这是一个超过游戏昵称限制二十个字符的账号名称测试");
  restore();
  await page.goto("/create/preview");
  await expect(page.getByLabel("你的昵称", { exact: true })).toHaveValue(
    "这是一个超过游戏昵称限制二十个字符的账号名称测试".slice(0, 20),
  );
});
