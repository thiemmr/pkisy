import { test, expect, type Page } from "@playwright/test";

async function selectLanguage(page: Page, language: string) {
  const picker = page.locator(".language-picker select");
  if (!(await picker.isVisible()))
    await page.locator(".settings-button").click();
  await picker.selectOption(language);
}

test("settings keep languages inside the menu and close on outside click and Escape", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() =>
    localStorage.setItem("game:language", "zh-CN"),
  );
  await page.goto("/app");
  const settings = page.getByRole("button", { name: "设置", exact: true });
  await expect(page.getByRole("combobox")).toBeHidden();
  await settings.click();
  await expect(settings).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.getByRole("combobox", { name: "语言", exact: true }),
  ).toBeVisible();
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 390);
  await page.locator("#game-prompt").click();
  await expect(settings).toHaveAttribute("aria-expanded", "false");
  await settings.click();
  await page.locator(".language-picker select").focus();
  await page.keyboard.press("Escape");
  await expect(settings).toBeFocused();
  await expect(page.getByRole("combobox")).toBeHidden();
});

test("room gameplay follows the selected interface language for all modes without changing game content", async ({
  page,
  request,
}) => {
  const { modes } = await (await request.get("/api/game-modes")).json();
  const id = "b1111111-1111-4111-8111-111111111111";
  let mode = modes[0];
  let mutations = 0;
  await page.addInitScript(() => {
    if (!localStorage.getItem("game:language"))
      localStorage.setItem("game:language", "zh-CN");
  });
  await page.route(`**/api/rooms/${id}`, (route) => {
    if (route.request().method() !== "GET") mutations++;
    return route.fulfill({
      json: {
        id,
        title: "原来的游戏标题",
        language: "zh-CN",
        room_code: "LANGTEST",
        game_mode: mode.id,
        gameplay: mode.descriptions["zh-CN"],
        gameplay_translations: mode.descriptions,
        status: "WAITING",
        version: 1,
        mode_phase: null,
        host_participant_id: null,
        participants: [],
        questions: [],
        question_count: 8,
        min_participants: 2,
        max_participants: mode.id === "knows_me" ? 2 : 8,
        finished_count: 0,
      },
    });
  });
  for (const item of modes) {
    mode = item;
    await page.goto(`/room/${id}`);
    await expect(page.locator(".room-rules .answer-privacy")).toHaveCount(0);
    for (const language of ["en", "ja", "ko", "zh-CN"]) {
      await selectLanguage(page, language);
      await expect(page.locator(".room-rules > p")).toHaveText(
        item.descriptions[language],
      );
      await expect(page.locator(".room-heading h1")).toHaveText(
        "原来的游戏标题",
      );
    }
    await selectLanguage(page, "en");
    await page.reload();
    await expect(page.locator(".room-rules > p")).toHaveText(
      item.descriptions.en,
    );
  }
  expect(mutations).toBe(0);
});

test("the latest manual choice survives generation, preview and reload", async ({
  page,
}) => {
  let releaseGeneration!: () => void;
  const ready = new Promise<void>((resolve) => {
    releaseGeneration = resolve;
  });
  await page.route("**/api/ai/games/generate", async (route) => {
    expect(route.request().postDataJSON().language).toBe("en");
    await ready;
    await route.fulfill({
      json: {
        draft_id: "11111111-1111-4111-8111-111111111111",
        draft_token: "test-draft-token-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        expires_at: Math.floor(Date.now() / 1000) + 7200,
        summary: {
          title: "English game",
          language: "en",
          description: "A game for friends",
          game_mode: "most_likely",
          gameplay: "Pick a friend for every question.",
          min_participants: 2,
          max_participants: 6,
          question_count: 8,
          tone: "friendly",
          adaptation_note: null,
        },
      },
    });
  });
  await page.goto("/app");
  await selectLanguage(page, "en");
  await page.locator("#game-prompt").fill("A game for friends");
  await page
    .getByRole("button", { name: "Generate game", exact: true })
    .click();
  await expect(page).toHaveURL(/\/create\/generating$/);
  await selectLanguage(page, "zh-CN");
  releaseGeneration();
  await expect(page).toHaveURL(/\/create\/preview$/);
  await expect(page.locator(".language-picker select")).toHaveValue("zh-CN");
  await expect(
    page.getByRole("heading", { name: "这一局，像不像你们？" }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator(".language-picker select")).toHaveValue("zh-CN");
  for (const language of ["ja", "ko", "en"]) {
    await selectLanguage(page, language);
    await page.goto("/app");
    await expect(page.locator(".language-picker select")).toHaveValue(language);
    await page.goto("/create/preview");
    await expect(page.locator(".language-picker select")).toHaveValue(language);
  }
});

test("changing the interface language survives room, play and public result pages", async ({
  page,
  request,
}) => {
  await page.goto("/app");
  await selectLanguage(page, "en");
  await page.goto("/create");
  await page.getByLabel("Your nickname").fill("Host");
  await page.getByRole("button", { name: "Create room", exact: true }).click();
  await expect(page).toHaveURL(/\/room\//);
  const roomId = page.url().split("/").pop()!;
  await selectLanguage(page, "zh-CN");
  await page.reload();
  await expect(page.locator(".language-picker select")).toHaveValue("zh-CN");
  const joined = await request.post(`/api/rooms/${roomId}/participants`, {
    data: { nickname: "Guest" },
  });
  expect(joined.ok()).toBeTruthy();
  await page.getByRole("button", { name: "开始游戏", exact: true }).click();
  await expect(page).toHaveURL(/\/play\//);
  await expect(page.locator(".language-picker select")).toHaveValue("zh-CN");
  await expect(page.locator(".question-heading h1")).toContainText(/^Who/);
  const question = {
    question_id: "q1",
    content: "Who is most likely to travel?",
    winner_ids: ["p1"],
    winner_names: ["Host"],
    max_votes: 2,
    total_votes: 2,
    entropy: 0,
    counts: [
      { participant_id: "p1", nickname: "Host", votes: 2 },
      { participant_id: "p2", nickname: "Guest", votes: 0 },
    ],
  };
  await page.route(`**/api/rooms/${roomId}/share`, (route) =>
    route.fulfill({
      json: {
        room_id: roomId,
        title: "English game",
        language: "en",
        game_mode: "most_likely",
        participant_count: 2,
        question_count: 1,
        room_status: "FINISHED",
        public_view: true,
        analysis: {
          status: "not_generated",
          analysis_version: null,
          data: null,
        },
        summary_names: ["Host"],
        participants: [
          {
            participant_id: "p1",
            nickname: "Host",
            total_votes: 2,
            tags: [],
            won_questions: [],
          },
          {
            participant_id: "p2",
            nickname: "Guest",
            total_votes: 0,
            tags: [],
            won_questions: [],
          },
        ],
        highest_consensus: question,
        highest_consensus_ties: [question],
        biggest_disagreement: question,
        biggest_disagreement_ties: [question],
        questions: [],
      },
    }),
  );
  await page.goto(`/share/${roomId}`);
  await expect(
    page.getByRole("heading", { name: "English game", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".language-picker select")).toHaveValue("zh-CN");
  await selectLanguage(page, "ko");
  await page.reload();
  await expect(page.locator(".language-picker select")).toHaveValue("ko");
  await page.goto("/app");
  await expect(page.locator(".language-picker select")).toHaveValue("ko");
});

for (const locale of [
  {
    code: "en",
    picker: "Language",
    classic: "Play classic questions",
    name: "Game name",
    nick: "Your nickname",
    create: "Create room",
    joinLabel: "What's your name?",
    join: "Join game",
    start: "Start game",
    question: /^Who/,
  },
  {
    code: "ja",
    picker: "言語",
    classic: "定番の質問で遊ぶ",
    name: "ゲーム名",
    nick: "ニックネーム",
    create: "ルームを作成",
    joinLabel: "お名前は？",
    join: "参加する",
    start: "ゲーム開始",
    question: /誰/,
  },
  {
    code: "ko",
    picker: "언어",
    classic: "기본 질문으로 시작",
    name: "게임 이름",
    nick: "닉네임",
    create: "방 만들기",
    joinLabel: "이름이 뭐예요?",
    join: "참가하기",
    start: "게임 시작",
    question: /누가/,
  },
  {
    code: "zh-CN",
    picker: "语言",
    classic: "直接玩经典题库",
    name: "游戏名称",
    nick: "你的昵称",
    create: "创建房间",
    joinLabel: "你叫什么？",
    join: "加入这一局",
    start: "开始游戏",
    question: /^谁/,
  },
] as const) {
  test(`${locale.code} room language follows the host across two browsers`, async ({
    browser,
  }) => {
    const hostContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const guestContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const host = await hostContext.newPage();
    const guest = await guestContext.newPage();
    await host.goto("/app");
    await selectLanguage(host, locale.code);
    await expect(host.locator(".language-picker select")).toHaveValue(
      locale.code,
    );
    await host.goto("/create");
    await host.getByLabel(locale.name).fill(`Friends ${locale.code}`);
    await host.getByLabel(locale.nick).fill("Host");
    await host.getByRole("button", { name: locale.create }).click();
    await expect(host).toHaveURL(/\/room\//);
    const roomId = host.url().split("/").pop()!;
    const snapshot = await host.request.get(`/api/rooms/${roomId}`);
    expect((await snapshot.json()).language).toBe(locale.code);
    await guest.goto(host.url());
    await expect(guest.locator(".language-picker select")).toHaveValue(
      locale.code,
    );
    await guest.getByLabel(locale.joinLabel).fill("Guest");
    const joined = guest.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`/api/rooms/${roomId}/participants`),
    );
    await guest.getByRole("button", { name: locale.join }).click();
    expect((await joined).status()).toBe(201);
    await expect(
      host.locator(".member-name").filter({ hasText: "Guest" }),
    ).toBeVisible();
    await host.getByRole("button", { name: locale.start }).click();
    await expect(host).toHaveURL(/\/play\//);
    await expect(guest).toHaveURL(/\/play\//);
    await expect(host.locator(".question-heading h1")).toContainText(
      locale.question,
    );
    await expect(guest.locator(".question-heading h1")).toHaveText(
      (await host.locator(".question-heading h1").textContent()) || "",
    );
    await expect(host.locator("body")).toHaveJSProperty("scrollWidth", 390);
    if (locale.code === "en")
      await host.screenshot({
        path: "../artifacts/language-en-play-mobile.png",
        fullPage: true,
      });
    await hostContext.close();
    await guestContext.close();
  });
}
