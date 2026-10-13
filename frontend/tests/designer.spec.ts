import { test, expect } from "@playwright/test";

function previewDraft(index = 1) {
  return {
    draft_id: `11111111-1111-4111-8111-${String(index).padStart(12, "0")}`,
    draft_token: "test-draft-token-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    expires_at: Math.floor(Date.now() / 1000) + 7200,
    summary: {
      title: "朋友聚会",
      language: "zh-CN",
      description: "和朋友们一起玩",
      game_mode: "most_likely",
      gameplay: "每道题选择一位朋友。",
      tone: "friendly",
      question_count: 8,
      min_participants: 2,
      max_participants: 20,
      adaptation_note: null,
    },
  };
}

async function guestAccount(page: import("@playwright/test").Page) {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: { user: null, billing: null, google_enabled: false },
    }),
  );
  await page.route("**/api/billing/config", (route) =>
    route.fulfill({
      json: { checkout_enabled: false, preview_enabled: false },
    }),
  );
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("game:language", "zh-CN"),
  );
});

test("AI failures stay retryable and one click sequence only sends one request", async ({
  page,
}) => {
  let attempts = 0;
  const draft = {
    summary: {
      title: "测试预览：朋友局",
      description: "仅用于浏览器测试的草稿",
      game_mode: "most_likely",
      gameplay: "每道题从在场朋友中选一个人，全部答完后揭晓。",
      min_participants: 2,
      max_participants: 6,
      tone: "friendly",
      question_count: 6,
      adaptation_note: null,
    },
    draft_id: "11111111-1111-4111-8111-111111111111",
    expires_at: Math.floor(Date.now() / 1000) + 7200,
    draft_token: "test-draft-token-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  };
  await page.route("**/api/ai/games/generate", async (route) => {
    attempts++;
    if (attempts === 1)
      await route.fulfill({
        status: 504,
        contentType: "application/json",
        body: JSON.stringify({ detail: "这次生成超时了，再试一次吧" }),
      });
    else
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(draft),
      });
  });
  await page.goto("/app");
  await page.getByRole("textbox").fill("几个朋友玩一局");
  await page.getByRole("button", { name: "生成游戏", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("超时");
  expect(attempts).toBe(1);
  await page.getByRole("button", { name: "再试一次", exact: true }).click();
  await expect(page).toHaveURL(/\/create\/preview$/);
  await expect(
    page.getByRole("heading", { name: draft.summary.title }),
  ).toBeVisible();
  await expect(page.locator(".preview-question-list")).toHaveCount(0);
  await expect(page.locator(".game-summary-details")).toContainText("6 道");
  expect(attempts).toBe(2);
  expect(
    await page.evaluate(() => sessionStorage.getItem("designer:draft")),
  ).not.toContain("questions");
  await expect(
    page.getByRole("button", { name: "创建房间", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "重新生成", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: draft.summary.title }),
  ).toBeVisible();
  await expect(page.locator(".preview-question-list")).toHaveCount(0);
  await expect(page.locator(".game-summary-details")).toContainText("6 道");
  await page.getByRole("button", { name: "调整要求", exact: true }).click();
  await page
    .getByLabel("主题描述", { exact: true })
    .fill("我们是一起工作的同事，想玩旅行主题");
  await page.getByRole("button", { name: "按新要求生成" }).click();
  await expect(page).toHaveURL(/\/create\/preview$/);
  expect(attempts).toBe(3);
});

test("missing drafts return to home and quick examples fill the input", async ({
  page,
}) => {
  await page.goto("/create/preview");
  await expect(page).toHaveURL(/\/app$/);
  await expect(
    page.getByRole("button", { name: "生成游戏", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "我们四个舍友，测测谁最可能突然创业" })
    .click();
  await expect(page.getByRole("textbox")).toHaveValue(
    "我们四个舍友，测测谁最可能突然创业",
  );
  await expect(
    page.getByRole("button", { name: "生成游戏", exact: true }),
  ).toBeEnabled();
});

test("a previously completed preview returns to the composer without reopening its room", async ({
  page,
}) => {
  await guestAccount(page);
  await page.addInitScript((draft) => {
    if (sessionStorage.getItem("preview-test-seeded")) return;
    sessionStorage.setItem("preview-test-seeded", "yes");
    sessionStorage.setItem("designer:draft", JSON.stringify(draft));
    sessionStorage.setItem(
      "designer:saved",
      JSON.stringify({
        id: "old-game",
        draftRequestId: draft.draft_id,
        roomId: "closed-room",
      }),
    );
    sessionStorage.setItem(
      "designer:work",
      JSON.stringify({ request_id: "old-request" }),
    );
    sessionStorage.setItem("designer:prompt", "朋友聚会，轻松一点");
  }, previewDraft());
  const requests: string[] = [];
  await page.route("**/api/rooms**", (route) => {
    requests.push(route.request().url());
    return route.fulfill({ status: 404, json: { detail: "旧房间" } });
  });
  await page.goto("/create/preview");
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("textbox")).toHaveValue("朋友聚会，轻松一点");
  expect(
    await page.evaluate(() =>
      ["draft", "saved", "work"].map((key) =>
        sessionStorage.getItem("designer:" + key),
      ),
    ),
  ).toEqual([null, null, null]);
  await page.reload();
  await expect(page).toHaveURL(/\/app$/);
  expect(requests).toEqual([]);
});

test("creation consumes the preview and back starts a fresh game even after a late draft refresh", async ({
  page,
}) => {
  await guestAccount(page);
  let generated = 0;
  const gameDrafts: string[] = [];
  const roomTokens: string[] = [];
  let refreshFinished = 0;
  await page.route("**/api/ai/games/generate", (route) => {
    generated += 1;
    return route.fulfill({ json: previewDraft(generated) });
  });
  await page.route("**/api/ai/games/drafts/*", async (route) => {
    const index = generated;
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.fulfill({ json: previewDraft(index) });
    refreshFinished += 1;
  });
  await page.route("**/api/games", (route) => {
    gameDrafts.push(route.request().postDataJSON().draft_id);
    return route.fulfill({ json: { id: `game-${gameDrafts.length}` } });
  });
  const room = () => ({
    id: `room-${roomTokens.length}`,
    title: "朋友聚会",
    language: "zh-CN",
    room_code: "TEST",
    game_mode: "most_likely",
    status: "CANCELLED",
    version: 2,
    mode_phase: null,
    gameplay: "选择一位朋友",
    participants: [],
    questions: [],
    question_count: 8,
    finished_count: 0,
    min_participants: 2,
    max_participants: 20,
    host_participant_id: "host",
    me: {
      id: "host",
      is_host: true,
      status: "ACTIVE",
      phase_complete: false,
      answers: [],
    },
  });
  await page.route("**/api/rooms", (route) => {
    roomTokens.push(route.request().postDataJSON().session_token);
    return route.fulfill({
      json: { room: room(), session_token: roomTokens.at(-1) },
    });
  });
  await page.route("**/api/rooms/*", (route) =>
    route.fulfill({ json: room() }),
  );
  await page.goto("/app");
  await page.getByRole("textbox").fill("朋友聚会，轻松一点");
  for (let index = 1; index <= 2; index += 1) {
    await page.getByRole("button", { name: "生成游戏", exact: true }).click();
    await expect(page).toHaveURL(/\/create\/preview$/);
    await page.getByLabel("你的昵称", { exact: true }).fill("小林");
    await page.getByRole("button", { name: "创建房间", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/room/room-${index}$`));
    await expect(
      page.getByRole("heading", { name: "这局游戏已结束" }),
    ).toBeVisible();
    await expect.poll(() => refreshFinished).toBe(index);
    expect(
      await page.evaluate(() =>
        ["draft", "saved", "work"].map((key) =>
          sessionStorage.getItem("designer:" + key),
        ),
      ),
    ).toEqual([null, null, null]);
    if (index === 1)
      await page.locator(".ended-room .button").click();
    else await page.goBack();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole("textbox")).toHaveValue("朋友聚会，轻松一点");
  }
  expect(gameDrafts).toEqual([
    previewDraft(1).draft_id,
    previewDraft(2).draft_id,
  ]);
  expect(new Set(roomTokens).size).toBe(2);
});

test("a failed room creation preserves the saved game and retries without duplicating it", async ({
  page,
}) => {
  await guestAccount(page);
  await page.addInitScript((draft) => {
    sessionStorage.setItem("designer:draft", JSON.stringify(draft));
  }, previewDraft());
  await page.route("**/api/ai/games/drafts/*", (route) =>
    route.fulfill({ json: previewDraft() }),
  );
  let games = 0;
  const tokens: string[] = [];
  await page.route("**/api/games", (route) => {
    games += 1;
    return route.fulfill({ json: { id: "saved-game" } });
  });
  await page.route("**/api/rooms", (route) => {
    const body = route.request().postDataJSON();
    expect(body.game_id).toBe("saved-game");
    tokens.push(body.session_token);
    return route.fulfill({ status: 503, json: { detail: "房间创建暂时失败" } });
  });
  await page.goto("/create/preview");
  await page.getByLabel("你的昵称", { exact: true }).fill("小林");
  await page.getByRole("button", { name: "创建房间", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("暂时失败");
  await page.getByRole("button", { name: "重试创建房间", exact: true }).click();
  await expect.poll(() => tokens.length).toBe(2);
  expect(tokens[0]).toBe(tokens[1]);
  expect(games).toBe(1);
  expect(
    await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem("designer:saved")!),
    ),
  ).toMatchObject({ id: "saved-game" });
  expect(
    await page.evaluate(() => sessionStorage.getItem("designer:draft")),
  ).toBeTruthy();
});
