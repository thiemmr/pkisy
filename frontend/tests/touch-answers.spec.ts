import { test, expect, type Page } from "@playwright/test";

type Mode = "most_likely" | "knows_me" | "role_test";

async function game(page: Page, mode: Mode) {
  const id = "touch-answer-room";
  const type =
    mode === "most_likely"
      ? "player_vote"
      : mode === "knows_me"
        ? "self_choice"
        : "scenario_choice";
  const room = {
    id,
    title: "Touch answers",
    room_code: "TOUCH",
    language: "en",
    game_mode: mode,
    status: "PLAYING",
    version: 1,
    mode_phase: mode === "knows_me" ? "SELF_ANSWER" : "ANSWERING",
    host_participant_id: "p1",
    min_participants: 2,
    max_participants: 6,
    question_count: 3,
    finished_count: 0,
    participants: [
      { id: "p1", nickname: "Alex", is_host: true, status: "ACTIVE" },
      { id: "p2", nickname: "Sam", is_host: false, status: "ACTIVE" },
    ],
    questions: [1, 2, 3].map((n) => ({
      id: `q${n}`,
      type,
      content: `Question ${n}`,
      order: n,
      options:
        mode === "most_likely"
          ? []
          : [
              { id: "A", text: "First choice" },
              { id: "B", text: "Second choice" },
            ],
    })),
    me: {
      id: "p1",
      is_host: true,
      status: "ACTIVE",
      phase_complete: false,
      answers: [] as { question_id: string }[],
    },
  };
  let release: (() => void) | null = null;
  let fail = false;
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: null, google_enabled: false } }),
  );
  await page.routeWebSocket(`**/ws/rooms/${id}`, () => {});
  await page.route(`**/api/rooms/${id}`, (route) =>
    route.fulfill({ json: room }),
  );
  await page.route(`**/api/rooms/${id}/answers`, async (route) => {
    const answer = route.request().postDataJSON();
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    release = null;
    if (fail) {
      fail = false;
      await route.fulfill({ status: 503, json: { detail: "Please retry" } });
      return;
    }
    room.me.answers.push(answer);
    room.version++;
    await route.fulfill({ json: room });
  });
  await page.goto(`/play/${id}`);
  await expect(
    page.getByRole("heading", { name: "Question 1", exact: true }),
  ).toBeVisible();
  return {
    async complete() {
      await expect.poll(() => Boolean(release)).toBe(true);
      release!();
    },
    failNext() {
      fail = true;
    },
    async guessPhase() {
      room.mode_phase = "GUESSING";
      room.me.answers = [];
      room.questions.forEach((q) => {
        q.type = "guess_choice";
        q.content = `Guess ${q.id}`;
      });
      room.version++;
      // Same question and option IDs, a different authoritative phase.
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await expect(
        page.getByRole("heading", { name: "Guess q1", exact: true }),
      ).toBeVisible();
    },
  };
}

const colors = (page: Page) =>
  page.locator(".answer-option").evaluateAll((buttons) =>
    buttons.map((button) => {
      const style = getComputedStyle(button);
      return [style.backgroundColor, style.borderColor, style.boxShadow];
    }),
  );

for (const mode of ["most_likely", "knows_me", "role_test"] as const) {
  for (const theme of ["light", "dark"]) {
    test(`touch selection never carries to the next ${mode} question in ${theme}`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      });
      try {
        await context.addInitScript((theme) => {
          localStorage.setItem("game:language", "en");
          localStorage.setItem("piksy:theme", theme);
        }, theme);
        const page = await context.newPage();
        const state = await game(page, mode);
        expect(
          await page.evaluate(() => matchMedia("(hover: none)").matches),
        ).toBe(true);
        const neutral = await colors(page);
        for (const [step, index] of [1, 0].entries()) {
          const option = page.locator(".answer-option").nth(index);
          await option.tap();
          await expect(option).toHaveAttribute("aria-pressed", "true");
          await expect(option).toBeDisabled();
          await state.complete();
          await expect(
            page.getByRole("heading", {
              name: `Question ${step + 2}`,
              exact: true,
            }),
          ).toBeVisible();
          await expect(
            page.locator(
              '.answer-option[aria-pressed="true"], .answer-option.selected',
            ),
          ).toHaveCount(0);
          await expect.poll(() => colors(page)).toEqual(neutral);
        }
        if (mode === "knows_me") {
          await state.guessPhase();
          await expect(
            page.locator(
              '.answer-option[aria-pressed="true"], .answer-option.selected',
            ),
          ).toHaveCount(0);
          await expect.poll(() => colors(page)).toEqual(neutral);
        }
      } finally {
        await context.close();
      }
    });
  }
}

test("failed touch submission clears its highlight and permits another answer", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    const state = await game(page, "most_likely");
    const neutral = await colors(page);
    state.failNext();
    await page.locator(".answer-option").first().tap();
    await state.complete();
    await expect(page.getByRole("alert")).toHaveText("Please retry");
    await expect(
      page.locator('.answer-option[aria-pressed="true"]'),
    ).toHaveCount(0);
    await expect.poll(() => colors(page)).toEqual(neutral);
    await page.locator(".answer-option").last().tap();
    await state.complete();
    await expect(
      page.getByRole("heading", { name: "Question 2", exact: true }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

test("mouse hover and keyboard focus remain visible on desktop", async ({
  page,
}) => {
  await game(page, "most_likely");
  const neutral = await colors(page);
  const option = page.locator(".answer-option").first();
  await option.hover();
  await expect.poll(() => colors(page)).not.toEqual(neutral);
  await page.mouse.move(0, 0);
  await page.keyboard.press("Tab");
  await option.focus();
  await expect(option).toBeFocused();
  expect(
    await option.evaluate((element) => getComputedStyle(element).outlineStyle),
  ).toBe("solid");
});
