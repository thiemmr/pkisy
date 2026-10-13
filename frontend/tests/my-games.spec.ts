import { test, expect, type Page } from "@playwright/test";

const date = "2026-09-30T08:00:00Z";
const modes = ["most_likely", "knows_me", "role_test"];
const record = (index: number) => ({
  room_id: `room-${index}`,
  participant_id: `player-${index}`,
  title: `Friday game ${index}`,
  game_mode: modes[index % 3],
  joined_at: date,
  room_created_at: date,
  result_created_at: date,
  status: index === 0 ? "WAITING" : index === 1 ? "PLAYING" : "FINISHED",
  participant_count: 4,
  friends: ["Jamie", "Sam", "Robin"],
  result_available: index > 1,
  role: index > 1 ? "Group spark" : null,
  score:
    index % 3 === 0
      ? { votes: 18 }
      : index % 3 === 1
        ? { correct: 6, total: 8, ratio: 0.75 }
        : { courage: 80 },
  score_labels: { courage: "Courage" },
  summary: index > 1 ? "You bring the group together." : null,
});
const created = (index: number) => ({
  ...record(index),
  game_id: `game-${index}`,
  created_at: date,
  question_count: 8,
  latest_room_id: `room-${index}`,
  latest_room_status: record(index).status,
  latest_room_created_at: date,
});
function room(id: string, status: string) {
  return {
    id,
    title: "Friday game",
    language: "en",
    room_code: "ABC123",
    game_mode: "most_likely",
    gameplay: "Vote together",
    status,
    version: 1,
    mode_phase: "ANSWERING",
    question_count: 8,
    participants: [
      { id: "self", nickname: "Alex", is_host: true, status: "ACTIVE" },
    ],
    host_participant_id: "self",
    min_participants: 2,
    max_participants: 8,
    finished_count: 0,
    questions: [
      {
        id: "q1",
        type: "player_vote",
        content: "Who's most likely?",
        order: 1,
        options: [],
      },
    ],
    me: {
      id: "self",
      is_host: true,
      status: "ACTIVE",
      phase_complete: false,
      answers: [],
    },
  };
}
function result(id: string) {
  // A real result shape, with no generated decoration needed for history.
  return {
    room_id: id,
    title: "Friday game",
    game_mode: "role_test",
    language: "en",
    participant_count: 2,
    question_count: 8,
    room_status: "FINISHED",
    public_view: false,
    saved_to_account: true,
    analysis: { status: "not_generated", data: null },
    participants: [],
    dimension_definitions: [],
    dimension_ranges: {},
    group_patterns: {
      averages: {},
      highest_group_dimensions: [],
      lowest_group_dimensions: [],
      similar_profiles: false,
    },
  };
}
async function fixtures(page: Page, total = 40, delay = 0) {
  let signedIn = true,
    roomStatus = "WAITING",
    mutations = 0;
  const removed = new Set<string>();
  const deleted = new Set<string>();
  const trashRecords = () =>
    [...removed]
      .filter((key) => !deleted.has(key))
      .map((key) => {
        const [section, record_id] = key.split(":");
        const index = Number(record_id.split("-").pop());
        return {
          section,
          record_id,
          title: record(index).title,
          game_mode: record(index).game_mode,
          removed_at: date,
        };
      });
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: signedIn
          ? {
              id: "history-user",
              nickname: "Alex",
              avatar_url: null,
              email: null,
            }
          : null,
        google_enabled: true,
      },
    }),
  );
  await page.route("**/api/me/history?*", async (route) => {
    const pageNumber = Number(
      new URL(route.request().url()).searchParams.get("page"),
    );
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    const all = Array.from({ length: total }, (_, i) => i);
    const lists = {
      created: all
        .filter((i) => !removed.has(`created:game-${i}`))
        .map(created),
      joined: all.filter((i) => !removed.has(`joined:player-${i}`)).map(record),
      results: all
        .filter((i) => i > 1 && !removed.has(`results:player-${i}`))
        .map(record),
    };
    const offset = (pageNumber - 1) * 12;
    await route.fulfill({
      json: {
        created: lists.created.slice(offset, offset + 12),
        played: lists.joined.slice(offset, offset + 12),
        results: lists.results.slice(offset, offset + 12),
        has_more: true,
        created_total: total,
        trash_count: trashRecords().length,
        counts: Object.fromEntries(
          Object.entries(lists).map(([key, values]) => [key, values.length]),
        ),
        has_more_by_tab: Object.fromEntries(
          Object.entries(lists).map(([key, values]) => [
            key,
            values.length > offset + 12,
          ]),
        ),
      },
    });
  });
  await page.route("**/api/me/history/*/*/hide", (route) => {
    const parts = new URL(route.request().url()).pathname.split("/");
    removed.add(`${parts[4]}:${parts[5]}`);
    return route.fulfill({ json: { hidden: true } });
  });
  await page.route("**/api/me/trash?*", (route) => {
    const pageNumber = Number(
      new URL(route.request().url()).searchParams.get("page"),
    );
    const records = trashRecords();
    const offset = (pageNumber - 1) * 12;
    return route.fulfill({
      json: {
        records: records.slice(offset, offset + 12),
        total: records.length,
        has_more: records.length > offset + 12,
      },
    });
  });
  await page.route("**/api/me/history/*/*/restore", (route) => {
    const parts = new URL(route.request().url()).pathname.split("/");
    const key = `${parts[4]}:${parts[5]}`;
    if (deleted.has(key))
      return route.fulfill({
        status: 409,
        json: { detail: "Cannot restore a permanently deleted record" },
      });
    removed.delete(key);
    return route.fulfill({ json: { restored: true, section: parts[4] } });
  });
  await page.route("**/api/me/history/*/*/delete", (route) => {
    const parts = new URL(route.request().url()).pathname.split("/");
    const key = `${parts[4]}:${parts[5]}`;
    if (!removed.has(key))
      return route.fulfill({
        status: 404,
        json: { detail: "Record not in Recycle Bin" },
      });
    deleted.add(key);
    return route.fulfill({ json: { deleted: true } });
  });
  await page.route("**/api/rooms/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const id = path.split("/")[3];
    if (route.request().method() !== "GET") mutations++;
    return route.fulfill({
      json:
        path.endsWith("/result") || path.endsWith("/share")
          ? result(id)
          : room(id, roomStatus),
    });
  });
  return {
    seedTrash: (section: string, count: number) => {
      for (let index = 0; index < count; index++)
        removed.add(
          `${section}:${section === "created" ? "game" : "player"}-${index}`,
        );
    },
    setUser: (value: boolean) => {
      signedIn = value;
    },
    setRoomStatus: (value: string) => {
      roomStatus = value;
    },
    mutations: () => mutations,
  };
}

for (const browserBack of [false, true]) {
  test(`archive tabs and pagination do not add history entries with ${browserBack ? "browser back" : "page back"}`, async ({
    page,
  }) => {
    await fixtures(page, 26);
    await page.goto("/blog");
    await page.locator(".account-trigger").click();
    await page.locator('.account-dropdown a[href="/me"]').click();
    await expect(
      page.locator("#games-panel-created .history-pagination"),
    ).toContainText("Page 1 of 3");
    const entryIndex = await page.evaluate(() => window.history.state.idx);
    await page.getByRole("tab", { name: "Joined", exact: true }).click();
    await expect(
      page.locator("#games-panel-joined .history-pagination"),
    ).toContainText("Page 1 of 3");
    await page.getByRole("tab", { name: "Results", exact: true }).click();
    await expect(
      page.locator("#games-panel-results .history-pagination"),
    ).toContainText("Page 1 of 2");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page).toHaveURL(/\/me\?tab=results&page=2$/);
    await expect(
      page.locator("#games-panel-results .history-pagination"),
    ).toContainText("Page 2 of 2");
    expect(await page.evaluate(() => window.history.state.idx)).toBe(
      entryIndex,
    );
    await page.reload();
    await expect(
      page.getByRole("tab", { name: "Results", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    if (browserBack) await page.goBack();
    else await page.locator(".history-page > .back-link").click();
    await expect(page).toHaveURL(/\/blog$/);
    await page.goForward();
    await expect(page).toHaveURL(/\/me\?tab=results&page=2$/);
    await expect(
      page.getByRole("tab", { name: "Results", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
  });
}

for (const refresh of [false, true]) {
  test(`plans return to the same archive tab, page and scroll${refresh ? " after refresh" : ""}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await fixtures(page, 40, 100);
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({
        json: {
          user: {
            id: "history-user",
            nickname: "Alex",
            avatar_url: null,
            email: null,
          },
          google_enabled: true,
          billing: {
            free_total: 3,
            free_remaining: 2,
            free_used: 1,
            pack_remaining: 0,
            remaining: 2,
            plus_active: false,
            plus_until: null,
            cancel_at_period_end: false,
            can_create: true,
          },
        },
      }),
    );
    await page.route("**/api/billing/config", (route) =>
      route.fulfill({
        json: {
          environment: "sandbox",
          client_token: null,
          price_ids: { pack: "", plus: "" },
          preview_enabled: false,
          checkout_enabled: false,
        },
      }),
    );
    await page.goto("/me?tab=joined&page=2");
    await expect(page.locator("#games-panel-joined .history-card")).toHaveCount(
      12,
    );
    const plans = page.locator(".games-plans");
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    await plans.evaluate((element) =>
      element.scrollIntoView({ block: "center" }),
    );
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(0);
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(0);
    await plans.click();
    await expect(page).toHaveURL(/\/price$/);
    if (refresh) await page.reload();
    await page
      .getByRole("link", { name: "Back to previous page", exact: true })
      .click();
    await expect(page).toHaveURL(/\/me\?tab=joined&page=2$/);
    await expect(
      page.getByRole("tab", { name: "Joined", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#games-panel-joined .history-card")).toHaveCount(
      12,
    );
    await expect
      .poll(async () =>
        Math.abs((await page.evaluate(() => window.scrollY)) - before),
      )
      .toBeLessThan(3);
  });
}

test("direct plans visit has a safe home return", async ({ page }) => {
  await page.goto("/price");
  await page.locator(".price-page > .back-link").click();
  await expect(page).toHaveURL(/\/$/);
});

for (const width of [1280, 390]) {
  test(`switching archive tabs keeps the screen still at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 650 });
    let historyRequests = 0;
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/me/history")
        historyRequests++;
    });
    await fixtures(page, 8, 150);
    await page.goto("/me?tab=created");
    await expect(
      page.locator("#games-panel-created .history-card"),
    ).toHaveCount(8);
    // Inactive lists are ready before the first click, without another request.
    await expect(page.locator("#games-panel-joined .history-card")).toHaveCount(
      8,
    );
    await expect(
      page.locator("#games-panel-results .history-card"),
    ).toHaveCount(6);
    await page
      .getByRole("tab", { name: "Created", exact: true })
      .scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => ({
      y: window.scrollY,
      height: document.documentElement.scrollHeight,
      toolbar: document
        .querySelector(".games-list-toolbar")!
        .getBoundingClientRect().top,
    }));
    for (const label of ["Joined", "Results", "Created", "Results", "Joined"]) {
      await page.getByRole("tab", { name: label, exact: true }).click();
      await expect(
        page.getByRole("tab", { name: label, exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      const after = await page.evaluate(async () => {
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        return {
          y: window.scrollY,
          height: document.documentElement.scrollHeight,
          toolbar: document
            .querySelector(".games-list-toolbar")!
            .getBoundingClientRect().top,
        };
      });
      expect(after).toEqual(before);
      await expect(page.getByRole("tabpanel")).toHaveCount(1);
      await expect(
        page.getByText("Loading your history…", { exact: true }),
      ).not.toBeVisible();
    }
    expect(historyRequests).toBe(1);
  });
}

for (const [timezoneId, expectedHour] of [
  ["Asia/Shanghai", "16:00"],
  ["Asia/Tokyo", "17:00"],
  ["UTC", "08:00"],
]) {
  test(`history timestamps use the device timezone in ${timezoneId}`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ timezoneId });
    try {
      const page = await context.newPage();
      await page.addInitScript(() => {
        localStorage.setItem("game:language", "zh-CN");
      });
      await fixtures(page, 3);
      await page.goto("/me?tab=created");
      for (const tab of ["created", "joined", "results"]) {
        if (tab !== "created") await page.goto(`/me?tab=${tab}`);
        await expect(
          page
            .locator(".history-section:not([hidden]) .history-card time")
            .first(),
        ).toContainText(expectedHour);
        await expect(
          page
            .locator(".history-section:not([hidden]) .history-card time")
            .first(),
        ).toHaveAttribute("datetime", date);
      }
    } finally {
      await context.close();
    }
  });
}

for (const width of [1280, 390, 320]) {
  test(`one accessible panel and consistent cards at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await fixtures(page, 8);
    await page.goto("/me?tab=joined");
    await expect(
      page.getByRole("heading", { name: "My Games", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("tab", { name: "Joined", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel")).toHaveCount(1);
    await expect(
      page.locator(".history-section:not([hidden]) .history-card"),
    ).toHaveCount(8);
    await expect(
      page
        .locator(".history-section:not([hidden]) .history-card")
        .first()
        .getByRole("link", { name: "Return to room" }),
    ).toBeVisible();
    await expect(
      page
        .locator(".history-section:not([hidden]) .history-card")
        .nth(1)
        .getByRole("link", { name: "Continue playing" }),
    ).toBeVisible();
    await expect(
      page
        .locator(".history-section:not([hidden]) .history-card")
        .nth(2)
        .getByRole("link", { name: "View results" }),
    ).toBeVisible();
    const columns = await page
      .locator(".history-section:not([hidden]) .history-grid")
      .evaluate(
        (e) => getComputedStyle(e).gridTemplateColumns.split(" ").length,
      );
    expect(columns).toBe(width === 1280 ? 3 : 1);
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
    await page.getByRole("tab", { name: "Joined", exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("tab", { name: "Results", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/me\?tab=results$/);
    await expect(
      page.locator(".history-section:not([hidden]) .history-card"),
    ).toHaveCount(6);
    await expect(
      page.locator(".history-section:not([hidden]) .history-role").first(),
    ).toHaveText("Group spark");
    await expect(
      page.locator(".history-section:not([hidden]) .history-card time").first(),
    ).toContainText("2026");
    await expect(
      page
        .locator(".history-section:not([hidden]) .history-card")
        .filter({ hasText: "Courage" }),
    ).not.toHaveCount(0);
    await page.screenshot({
      path: `../artifacts/my-games-results-${width}.png`,
      fullPage: true,
    });
    await page.getByRole("tab", { name: "Created", exact: true }).click();
    await expect(
      page.locator(".history-section:not([hidden]) .history-card"),
    ).toHaveCount(8);
    await expect(
      page.getByRole("button", { name: "Play again with the same questions" }),
    ).toHaveCount(8);
  });
}

for (const [tab, label] of [
  ["created", "Created"],
  ["joined", "Joined"],
  ["results", "Results"],
]) {
  test(`result opened from ${tab} retains source through refresh`, async ({
    page,
  }) => {
    await fixtures(page, 5);
    await page.goto(`/me?tab=${tab}`);
    await page
      .getByRole("link", { name: "View results", exact: true })
      .first()
      .click();
    await expect(page).toHaveURL(/\/result\//);
    await expect(
      page.getByRole("link", { name: "Back to previous page", exact: true }),
    ).toBeVisible();
    await page.reload();
    await page
      .getByRole("link", { name: "Back to previous page", exact: true })
      .click();
    await expect(page).toHaveURL(`/me?tab=${tab}`);
    await expect(
      page.getByRole("tab", { name: label, exact: true }),
    ).toHaveAttribute("aria-selected", "true");
  });
}

test("async paginated list restores scroll on explicit return and browser back/forward", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixtures(page, 45, 150);
  await page.goto("/me?tab=results");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page).toHaveURL("/me?tab=results&page=2");
  const card = page
    .locator(".history-section:not([hidden]) .history-card")
    .nth(7);
  await card.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(800);
  await card.getByRole("link", { name: "View results", exact: true }).click();
  await page
    .getByRole("link", { name: "Back to previous page", exact: true })
    .click();
  await expect(
    page.locator(".history-section:not([hidden]) .history-card"),
  ).toHaveCount(12);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(before - 50);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeLessThan(before + 50);
  await page.goForward(); // the return moved back to the original list entry
  await expect(page).toHaveURL(/\/result\//);
  await page.goBack();
  await expect(page).toHaveURL("/me?tab=results&page=2");
  await expect(
    page.locator(".history-section:not([hidden]) .history-card"),
  ).toHaveCount(12);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(before - 50);
  await page.goForward();
  await expect(
    page.getByRole("link", { name: "Back to previous page", exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL("/me?tab=results&page=2");
  await expect(
    page.locator(".history-section:not([hidden]) .history-card"),
  ).toHaveCount(12);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(before - 50);
  await page.reload();
  await expect(
    page.locator(".history-section:not([hidden]) .history-card"),
  ).toHaveCount(12);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(before - 50);
  await page.getByRole("tab", { name: "Joined", exact: true }).click();
  await expect(page).toHaveURL("/me?tab=joined");
  await page.getByRole("tab", { name: "Results", exact: true }).click();
  await expect(page).toHaveURL("/me?tab=results&page=2");
});

test("return navigation never leaves a room and source survives room/play/result transitions", async ({
  page,
}) => {
  const state = await fixtures(page, 5);
  await page.goto("/me?tab=joined");
  await page.getByRole("link", { name: "Return to room", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Back to previous page", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Back to previous page", exact: true })
    .click();
  expect(state.mutations()).toBe(0);
  await page.getByRole("link", { name: "Return to room", exact: true }).click();
  state.setRoomStatus("PLAYING");
  await page.reload();
  await expect(page).toHaveURL("/play/room-0");
  await expect(
    page.getByRole("link", { name: "Back to previous page", exact: true }),
  ).toBeVisible();
  state.setRoomStatus("FINISHED");
  await page.reload();
  await expect(page).toHaveURL("/result/room-0");
  await page
    .getByRole("link", { name: "Back to previous page", exact: true })
    .click();
  await expect(page).toHaveURL("/me?tab=joined");
});

test("direct links use account or anonymous fallback without forcing sign-in", async ({
  page,
}) => {
  const state = await fixtures(page);
  await page.goto("/room/direct");
  await expect(page.locator(".room-page > .back-link")).toHaveText("My Games");
  await expect(page.locator(".room-page > .back-link")).toHaveAttribute(
    "href",
    "/me",
  );
  await page.goto("/result/direct");
  await expect(page.locator(".results-page > .back-link")).toHaveAttribute(
    "href",
    "/me",
  );
  state.setUser(false);
  await page.goto("/share/direct");
  await expect(page.locator(".results-page > .back-link")).toHaveAttribute(
    "href",
    "/",
  );
  await page.goto("/room/direct");
  await expect(page.locator(".room-page > .back-link")).toHaveAttribute(
    "href",
    "/",
  );
  await expect(page).toHaveURL("/room/direct");
});

test("ellipsis removal affects only the chosen list and remains removed after refresh", async ({
  page,
}) => {
  await fixtures(page, 5);
  await page.goto("/me?tab=results");
  await expect(
    page.locator(".history-section:not([hidden]) .history-card"),
  ).toHaveCount(3);
  await expect(
    page.getByRole("menuitem", { name: "Move to Recycle Bin" }),
  ).toHaveCount(0);
  await page
    .locator(".history-section:not([hidden]) .history-card")
    .first()
    .getByRole("button", { name: /Record options/ })
    .click();
  await page.getByRole("menuitem", { name: "Move to Recycle Bin" }).click();
  await page
    .getByRole("dialog", { name: "Move to Recycle Bin?" })
    .getByRole("button", { name: "Move to Recycle Bin", exact: true })
    .click();
  await expect(
    page.locator(".history-section:not([hidden]) .history-card"),
  ).toHaveCount(2);
  await expect(
    page.getByText("Removed from this list. The game and results are kept."),
  ).toHaveCount(0);
  await page.reload();
  await expect(
    page.locator(".history-section:not([hidden]) .history-card"),
  ).toHaveCount(2);
  await page.getByRole("tab", { name: "Joined", exact: true }).click();
  await expect(
    page.locator(".history-section:not([hidden]) .history-card"),
  ).toHaveCount(5);
});

async function requestFirstRemoval(page: Page) {
  await page
    .locator(".history-section:not([hidden]) .history-card")
    .first()
    .getByRole("button", { name: /Record options/ })
    .click();
  await page.getByRole("menuitem", { name: "Move to Recycle Bin" }).click();
}

test("removal cancellation and Escape keep records and do not save the skip preference", async ({
  page,
}) => {
  await fixtures(page, 5);
  let writes = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/hide")) writes++;
  });
  await page.goto("/me?tab=results");
  await requestFirstRemoval(page);
  const dialog = page.getByRole("dialog", {
    name: "Move to Recycle Bin?",
  });
  await expect(dialog).toContainText("move from Results to the Recycle Bin");
  await expect(
    dialog.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeFocused();
  await dialog.getByRole("checkbox", { name: "Don't remind me again" }).check();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("#games-panel-results .history-card")).toHaveCount(
    3,
  );
  await requestFirstRemoval(page);
  await expect(
    dialog.getByRole("checkbox", { name: "Don't remind me again" }),
  ).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(
    page
      .locator("#games-panel-results .history-card")
      .first()
      .getByRole("button", { name: /Record options/ }),
  ).toBeFocused();
  expect(writes).toBe(0);
  expect(
    await page.evaluate(() =>
      localStorage.getItem("piksy:history-trash-warning:history-user"),
    ),
  ).toBeNull();
});

test("successful removal can skip reminders after refresh and the preference is account scoped", async ({
  page,
}) => {
  await fixtures(page, 5);
  await page.goto("/me?tab=results");
  await requestFirstRemoval(page);
  const dialog = page.getByRole("dialog", {
    name: "Move to Recycle Bin?",
  });
  await dialog.getByRole("checkbox", { name: "Don't remind me again" }).check();
  await dialog
    .getByRole("button", { name: "Move to Recycle Bin", exact: true })
    .click();
  await expect(page.locator("#games-panel-results .history-card")).toHaveCount(
    2,
  );
  await page.reload();
  await requestFirstRemoval(page);
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("#games-panel-results .history-card")).toHaveCount(
    1,
  );
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: {
          id: "another-user",
          nickname: "Robin",
          avatar_url: null,
          email: null,
        },
        google_enabled: true,
      },
    }),
  );
  await page.reload();
  await requestFirstRemoval(page);
  await expect(dialog).toBeVisible();
});

test("failed removal keeps the dialog and does not save a skip preference until a successful retry", async ({
  page,
}) => {
  await fixtures(page, 5);
  let first = true;
  await page.route("**/api/me/history/*/*/hide", async (route) => {
    if (!first) return route.fallback();
    first = false;
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.fulfill({ status: 503, json: { detail: "Please try again" } });
  });
  await page.goto("/me?tab=results");
  await requestFirstRemoval(page);
  const dialog = page.getByRole("dialog", {
    name: "Move to Recycle Bin?",
  });
  await dialog.getByRole("checkbox", { name: "Don't remind me again" }).check();
  await dialog
    .getByRole("button", { name: "Move to Recycle Bin", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("Please try again");
  await expect(page.locator("#games-panel-results .history-card")).toHaveCount(
    3,
  );
  expect(
    await page.evaluate(() =>
      localStorage.getItem("piksy:history-trash-warning:history-user"),
    ),
  ).toBeNull();
  await dialog
    .getByRole("button", { name: "Move to Recycle Bin", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("#games-panel-results .history-card")).toHaveCount(
    2,
  );
  expect(
    await page.evaluate(() =>
      localStorage.getItem("piksy:history-trash-warning:history-user"),
    ),
  ).toBe("skip");
});

for (const [language, width, theme] of [
  ["zh-CN", 320, "light"],
  ["en", 1280, "dark"],
  ["ja", 390, "light"],
  ["ko", 390, "dark"],
] as const) {
  test(`removal dialog fits ${language} at ${width}px in ${theme} theme`, async ({
    page,
  }) => {
    await fixtures(page, 5);
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(
      ({ language, theme }) => {
        localStorage.setItem("game:language", language);
        localStorage.setItem("piksy:theme", theme);
      },
      { language, theme },
    );
    await page.goto("/me?tab=results");
    await page
      .locator("#games-panel-results .history-menu-trigger")
      .first()
      .click();
    await page.locator('.history-menu-panel [role="menuitem"]').click();
    const dialog = page.locator(".history-removal-dialog");
    await expect(dialog).toBeVisible();
    const bounds = (await dialog.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await expect(dialog.getByRole("checkbox")).not.toBeChecked();
    await page.screenshot({
      path: `../artifacts/history-removal-${width}-${language}-${theme}.png`,
    });
  });
}

for (const [section, label, count] of [
  ["created", "Created", 5],
  ["joined", "Joined", 5],
  ["results", "Results", 3],
] as const) {
  test(`Recycle Bin restores a ${section} record to its original list`, async ({
    page,
  }) => {
    await fixtures(page, 5);
    await page.goto(`/me?tab=${section}`);
    const title = await page
      .locator(`#games-panel-${section} .history-card h2`)
      .first()
      .innerText();
    await requestFirstRemoval(page);
    await page
      .getByRole("dialog", { name: "Move to Recycle Bin?" })
      .getByRole("button", { name: "Move to Recycle Bin", exact: true })
      .click();
    await expect(
      page.locator(`#games-panel-${section} .history-card`),
    ).toHaveCount(count - 1);
    await page.locator(".games-trash-link").click();
    await expect(page).toHaveURL(/\/me\/trash$/);
    await expect(page.locator(".trash-card")).toHaveCount(1);
    await expect(page.locator(".trash-card h2")).toHaveText(title);
    await expect(page.locator(".trash-card .history-badges")).toContainText(
      label,
    );
    await page.reload();
    await page
      .getByRole("button", { name: "Restore to original list", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Your Recycle Bin is empty",
        exact: true,
      }),
    ).toBeVisible();
    await page.locator(".trash-page > .back-link").click();
    await expect(page).toHaveURL(`/me?tab=${section}`);
    await expect(
      page.locator(`#games-panel-${section} .history-card`),
    ).toHaveCount(count);
    await expect(
      page.locator(`#games-panel-${section} .history-card h2`).first(),
    ).toHaveText(title);
  });
}

test("permanent deletion has an independent confirmation and skip preference", async ({
  page,
}) => {
  const state = await fixtures(page, 5);
  state.seedTrash("created", 3);
  await page.goto("/me?tab=created");
  await page.evaluate(() =>
    localStorage.setItem("piksy:history-trash-warning:history-user", "skip"),
  );
  await page.locator(".games-trash-link").click();
  const dialog = page.getByRole("dialog", {
    name: "Permanently remove this record?",
  });
  let deletes = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/delete")) deletes++;
  });
  await page.locator(".trash-delete").first().click();
  await expect(dialog).toContainText("cannot be restored");
  await dialog.getByRole("checkbox", { name: "Don't remind me again" }).check();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator(".trash-card")).toHaveCount(3);
  expect(deletes).toBe(0);
  await page.locator(".trash-delete").first().click();
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.locator(".trash-delete").first().click();
  await dialog.getByRole("checkbox").check();
  await dialog
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(page.locator(".trash-card")).toHaveCount(2);
  await page.reload();
  await page.locator(".trash-delete").first().click();
  await expect(page.locator(".trash-card")).toHaveCount(1);
  await expect(dialog).toHaveCount(0);
  expect(deletes).toBe(2);
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: { id: "other-user", nickname: "Robin", avatar_url: null },
        google_enabled: true,
      },
    }),
  );
  await page.reload();
  await page.locator(".trash-delete").first().click();
  await expect(dialog).toBeVisible();
});

test("failed permanent deletion stays retryable and does not save a preference", async ({
  page,
}) => {
  const state = await fixtures(page, 5);
  state.seedTrash("results", 1);
  let first = true;
  await page.route("**/api/me/history/*/*/delete", async (route) => {
    if (!first) return route.fallback();
    first = false;
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.fulfill({ status: 503, json: { detail: "Please try again" } });
  });
  await page.goto("/me/trash");
  await page.locator(".trash-delete").click();
  const dialog = page.getByRole("dialog", {
    name: "Permanently remove this record?",
  });
  await dialog.getByRole("checkbox").check();
  await dialog
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("alert")).toContainText("Please try again");
  expect(
    await page.evaluate(() =>
      localStorage.getItem("piksy:history-delete-warning:history-user"),
    ),
  ).toBeNull();
  await dialog
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(page.locator(".trash-card")).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      localStorage.getItem("piksy:history-delete-warning:history-user"),
    ),
  ).toBe("skip");
});

test("Recycle Bin handles a failed restore and its last paginated record without adding history", async ({
  page,
}) => {
  const state = await fixtures(page, 40);
  state.seedTrash("created", 14);
  let first = true;
  await page.route("**/api/me/history/*/*/restore", (route) => {
    if (!first) return route.fallback();
    first = false;
    return route.fulfill({
      status: 503,
      json: { detail: "Restore failed, retry" },
    });
  });
  await page.goto("/me?tab=joined");
  await expect(page.locator(".games-list-footer .games-trash-link")).toHaveText(
    "Recycle Bin",
  );
  await page.locator(".games-trash-link").click();
  await expect(page.locator(".trash-page .history-pagination")).toContainText(
    "Page 1 of 2",
  );
  await expect(page.locator(".trash-page .my-games-heading p")).toHaveCount(0);
  const entryIndex = await page.evaluate(() => window.history.state.idx);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page).toHaveURL(/\/me\/trash\?page=2$/);
  await page.reload();
  await expect(page.locator(".trash-card")).toHaveCount(2);
  await expect(page.locator(".trash-page .history-pagination")).toContainText(
    "Page 2 of 2",
  );
  await page
    .getByRole("button", { name: "Restore to original list", exact: true })
    .first()
    .click();
  await expect(page.getByRole("alert")).toContainText("Restore failed");
  await expect(page.locator(".trash-card")).toHaveCount(2);
  await page
    .getByRole("button", { name: "Restore to original list", exact: true })
    .first()
    .click();
  await expect(page.locator(".trash-card")).toHaveCount(1);
  await page.locator(".trash-delete").click();
  await page
    .getByRole("dialog", { name: "Permanently remove this record?" })
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(page).toHaveURL(/\/me\/trash$/);
  await expect(page.locator(".trash-card")).toHaveCount(12);
  await expect(page.locator(".trash-page .history-pagination")).toContainText(
    "Page 1 of 1",
  );
  expect(await page.evaluate(() => window.history.state.idx)).toBe(entryIndex);
  await page.locator(".trash-page > .back-link").click();
  await expect(page).toHaveURL(/\/me\?tab=joined$/);
});

for (const [language, width, theme] of [
  ["zh-CN", 320, "light"],
  ["en", 1280, "dark"],
  ["ja", 390, "light"],
  ["ko", 390, "dark"],
] as const) {
  test(`Recycle Bin and permanent deletion fit ${language} at ${width}px in ${theme}`, async ({
    page,
  }) => {
    const state = await fixtures(page, 5);
    state.seedTrash("created", 1);
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(
      ({ language, theme }) => {
        localStorage.setItem("game:language", language);
        localStorage.setItem("piksy:theme", theme);
      },
      { language, theme },
    );
    await page.goto("/me/trash");
    await expect(page.locator(".trash-card")).toHaveCount(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `../artifacts/trash-${language}-${width}-${theme}.png`,
    });
    await page.locator(".trash-delete").click();
    const dialog = page.locator(".history-removal-dialog");
    await expect(dialog).toBeVisible();
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `../artifacts/trash-delete-${language}-${width}-${theme}.png`,
    });
  });
}

test("same-question replay retains Created as return target and does not generate", async ({
  page,
}) => {
  await fixtures(page, 4);
  let requests = 0;
  await page.route("**/api/ai/games/generate", () => {
    throw new Error("Replay must not generate");
  });
  await page.route("**/api/me/games/game-0/replay", (route) => {
    requests++;
    expect(route.request().postDataJSON()).toHaveProperty("request_token");
    return route.fulfill({ json: { room: room("replay-room", "WAITING") } });
  });
  await page.goto("/me?tab=created");
  await page
    .getByRole("button", { name: "Play again with the same questions" })
    .first()
    .click();
  await page
    .getByRole("dialog", { name: "Create a new room?" })
    .getByRole("button", { name: "Create room", exact: true })
    .click();
  await expect(page).toHaveURL("/room/replay-room");
  await page
    .getByRole("link", { name: "Back to previous page", exact: true })
    .click();
  await expect(page).toHaveURL("/me?tab=created");
  expect(requests).toBe(1);
});
