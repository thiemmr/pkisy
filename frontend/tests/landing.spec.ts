import { test, expect } from "@playwright/test";

function draft(mode: string) {
  return {
    draft_id: "11111111-1111-4111-8111-111111111111",
    draft_token: "a".repeat(64),
    expires_at: Math.floor(Date.now() / 1000) + 7200,
    summary: {
      title: "Our game",
      description: "A game for our group",
      language: "en",
      game_mode: mode,
      gameplay: "Answer together and reveal your results",
      min_participants: 2,
      max_participants: mode === "knows_me" ? 2 : 8,
      question_count: 8,
      tone: "friendly",
      adaptation_note: null,
    },
  };
}

for (const width of [1280, 390, 320]) {
  test(`homepage opens input only after Start Playing at ${width}px`, async ({
    page,
  }) => {
    const height = width === 1280 ? 900 : 844;
    await page.setViewportSize({ width, height });
    const { modes } = await (await page.request.get("/api/game-modes")).json();
    await page.goto("/");
    await expect(page.locator(".landing-hero h1")).toHaveText(
      "You bring the idea.We'll bring the fun.",
    );
    await expect(page.locator("#game-prompt")).toHaveCount(0);
    await expect(page.locator('#pricing, .landing-pricing, .pk-pricing')).toHaveCount(0);
    await expect(page.locator('.platform-nav a[href*="pricing"]')).toHaveCount(0);
    await expect(page.locator(".game-mode-card")).toHaveCount(modes.length);
    for (const mode of modes)
      await expect(page.locator(`[data-mode="${mode.id}"] h3`)).toHaveText(
        mode.names.en,
      );
    await expect(page.locator(".game-mode-card a")).toHaveCount(0);
    await expect(page.locator(".pk-steps article")).toHaveCount(3);
    expect(await page.locator("body").innerText()).not.toMatch(
      /\bAI\b|Artificial Intelligence|AI-generated|AI-powered|Choose a game mode/i,
    );
    await expect(
      page.locator('a[href*="/games"], a[href*="?mode="]'),
    ).toHaveCount(0);
    const button = page
      .locator(".landing-actions")
      .getByRole("link", { name: "Start Playing" });
    const bounds = await button.boundingBox();
    expect(bounds!.y + bounds!.height).toBeLessThan(height);
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
    await page.screenshot({
      path: `../artifacts/unified-home-${width}.png`,
      fullPage: true,
    });
    await page.getByRole("link", { name: "See how it works" }).click();
    await expect(page).toHaveURL(/\/#how-it-works$/);
    await page
      .locator(".landing-final-cta")
      .getByRole("link", { name: "Start Playing" })
      .click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.locator("#game-prompt")).toBeVisible();
  });
}

for (const scenario of [
  { mode: "most_likely", prompt: "Funny group questions for my roommates." },
  {
    mode: "knows_me",
    prompt: "A couples night: how well do we know each other?",
  },
  {
    mode: "role_test",
    prompt: "Our team is starting a business. What roles do we play?",
  },
])
  test(`unified creation can return ${scenario.mode} without a client mode`, async ({
    page,
  }) => {
    let requests = 0;
    await page.route("**/api/ai/games/generate", async (route) => {
      const body = route.request().postDataJSON();
      requests++;
      expect(body.user_prompt).toBe(scenario.prompt);
      expect(body).not.toHaveProperty("game_mode");
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(draft(scenario.mode)),
      });
    });
    await page.goto("/");
    await page
      .locator(".landing-actions")
      .getByRole("link", { name: "Start Playing" })
      .click();
    await page.locator("#game-prompt").fill(scenario.prompt);
    await page.locator(".designer-composer .button.primary").click();
    await expect(page).toHaveURL(/\/create\/preview$/);
    await expect(
      page.getByRole("heading", { name: "Our game", exact: true }),
    ).toBeVisible();
    expect(requests).toBe(1);
    const saved = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem("designer:draft")!),
    );
    expect(saved.summary.game_mode).toBe(scenario.mode);
    expect(saved.summary).not.toHaveProperty("questions");
  });

test("retry and adjustment use the latest input without locking the previous mode", async ({
  page,
}) => {
  const inputs: string[] = [];
  await page.route("**/api/ai/games/generate", async (route) => {
    const body = route.request().postDataJSON();
    expect(body).not.toHaveProperty("game_mode");
    inputs.push(body.user_prompt);
    if (inputs.length === 1)
      return route.fulfill({
        status: 504,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Please try again" }),
      });
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(
        draft(body.user_prompt.includes("couple") ? "knows_me" : "role_test"),
      ),
    });
  });
  await page.goto("/");
  await page
    .locator(".landing-actions")
    .getByRole("link", { name: "Start Playing" })
    .click();
  await page.locator("#game-prompt").fill("A game about our team roles.");
  await page.locator(".designer-composer .button.primary").click();
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page).toHaveURL(/\/create\/preview$/);
  await page.getByRole("button", { name: "Regenerate", exact: true }).click();
  await expect(page).toHaveURL(/\/create\/preview$/);
  await page
    .getByRole("button", { name: "Adjust request", exact: true })
    .click();
  await page.locator("#edited-prompt").fill("A game for a couple.");
  await page.getByRole("button", { name: "Generate with new request" }).click();
  await expect(page).toHaveURL(/\/create\/preview$/);
  expect(inputs).toEqual([
    "A game about our team roles.",
    "A game about our team roles.",
    "A game about our team roles.",
    "A game for a couple.",
  ]);
  expect(
    await page.evaluate(
      () =>
        JSON.parse(sessionStorage.getItem("designer:draft")!).summary.game_mode,
    ),
  ).toBe("knows_me");
});

test("sample cards respond and reset without creating or selecting a real game", async ({
  page,
}) => {
  const mutations: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/") && request.method() === "POST")
      mutations.push(request.url());
  });
  await page.goto("/");
  for (const mode of ["most_likely", "knows_me", "role_test"]) {
    const card = page.locator(`[data-mode="${mode}"]`);
    for (let round = 0; round < 3; round++) {
      const question = await card.locator(".pk-question").innerText();
      const hint = await card.getByRole("status").innerText();
      const options = card.getByRole("group").getByRole("button");
      const feedbacks = new Set<string>();
      for (let i = 0; i < (await options.count()); i++) {
        await options.nth(i).click();
        await expect(options.nth(i)).toHaveAttribute("aria-pressed", "true");
        await expect(card.getByRole("status")).not.toHaveText(hint);
        await expect(card.getByRole("status")).not.toContainText(
          /Sample (reaction|answer|role)/,
        );
        const feedback = await card.getByRole("status").innerText();
        // A different voter name alone is not a different reaction.
        feedbacks.add(mode === "most_likely" ? feedback.replace(/^[^:]+: /, "") : feedback);
      }
      expect(feedbacks.size).toBe(await options.count());
      await card.getByRole("button", { name: "Another question" }).click();
      await expect(card.locator(".pk-question")).not.toHaveText(question);
      await expect(card.locator('[aria-pressed="true"]')).toHaveCount(0);
    }
  }
  await expect(page).toHaveURL(/\/$/);
  expect(mutations).toEqual([]);
});

test("dark homepage keeps the original logo and fits a small phone", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("game:language", "en");
    localStorage.setItem("piksy:theme", "dark");
  });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");
  await expect(page.locator(".game-mode-card")).toHaveCount(3);
  await expect(page.locator(".brand-wordmark")).toHaveAttribute(
    "src",
    /piksy-wordmark-dark/,
  );
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 320);
  await page.screenshot({
    path: "../artifacts/refined-home-dark-mobile.png",
    fullPage: true,
  });
});

test("old in-flight requests drop the removed mode lock", async ({ page }) => {
  await page.route("**/api/ai/games/generate", async (route) => {
    expect(route.request().postDataJSON()).not.toHaveProperty("game_mode");
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(draft("knows_me")),
    });
  });
  await page.goto("/");
  await page.evaluate(() =>
    sessionStorage.setItem(
      "designer:work",
      JSON.stringify({
        request_id: "22222222-2222-4222-8222-222222222222",
        user_prompt: "How well do we know each other?",
        language: "en",
        game_mode: "role_test",
      }),
    ),
  );
  await page.goto("/create/generating");
  await expect(page).toHaveURL(/\/create\/preview$/);
});

test("sign in and refresh preserve the unified input context", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .locator(".landing-actions")
    .getByRole("link", { name: "Start Playing" })
    .click();
  await page.locator("#game-prompt").fill("Weekend with old friends.");
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/login\?return_to=%2Fapp$/);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Continue with Google" }),
  ).toHaveAttribute("href", "/api/auth/google?return_to=%2Fapp");
  await page.reload();
  await expect(page.locator(".designer-composer")).toBeVisible();
  await page.getByRole("button", { name: "Continue as a guest" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.locator("#game-prompt")).toHaveValue(
    "Weekend with old friends.",
  );
});

test("all languages preserve read-only modes and mobile layout without technology copy", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { modes } = await (await page.request.get("/api/game-modes")).json();
  await page.goto("/");
  for (const language of ["en", "zh-CN", "ja", "ko"]) {
    await page.locator(".settings-button").click();
    const picker = page.locator(".language-picker select");
    await expect(picker.locator("option").first()).toHaveText("English");
    await picker.selectOption(language);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    for (const mode of modes)
      await expect(page.locator(`[data-mode="${mode.id}"] h3`)).toHaveText(
        mode.names[language],
      );
    expect(await page.locator("body").innerText()).not.toMatch(
      /\bAI\b|Artificial Intelligence|AI-generated|AI-powered/i,
    );
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 390);
    await expect(page.locator("#game-prompt")).toHaveCount(0);
  }
});

test("catalog failures do not block Start Playing", async ({ page }) => {
  let fail = true;
  await page.route("**/api/game-modes", async (route) =>
    fail ? route.fulfill({ status: 503, body: "{}" }) : route.continue(),
  );
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("Games couldn't load");
  await page
    .locator(".landing-actions")
    .getByRole("link", { name: "Start Playing" })
    .click();
  await expect(page).toHaveURL(/\/app$/);
  await page.locator("#game-prompt").fill("Friends at a party.");
  await expect(
    page.locator(".designer-composer .button.primary"),
  ).toBeEnabled();
  await page.goto("/");
  await expect(page.getByRole("alert")).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.locator(".game-mode-card")).toHaveCount(3);
});
