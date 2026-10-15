import { test, expect } from "@playwright/test";

test("pricing stays readable on mobile in both themes and purchases remain unavailable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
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
  await page.goto("/price");
  await expect(page.locator(".price-page .pricing-card")).toHaveCount(3);
  await expect(page.locator(".price-page")).toContainText("$4.99");
  await expect(page.locator(".price-page")).toContainText("$9.99");
  await expect(
    page
      .locator(".price-page")
      .getByRole("button", { name: "Purchases coming soon" })
      .first(),
  ).toBeDisabled();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.evaluate(() => {
    localStorage.setItem("piksy:theme", "dark");
  });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".price-page .pricing-card")).toHaveCount(3);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("one guest trial then Google unlocks two more credits without losing the game", async ({
  page,
}) => {
  test.skip(
    process.env.RUN_ACCOUNT_TESTS !== "1",
    "Requires the isolated signed Google test server, not the production provider.",
  );
  await page.goto("/");
  await expect
    .poll(async () => (await page.request.get("/api/auth/me")).status())
    .toBe(200);
  const token = "q" + Math.random().toString(16).slice(2).padEnd(40, "q");
  let first = "";
  for (let i = 0; i < 1; i++) {
    const response = await page.request.post("/api/rooms", {
      data: {
        title: "Quota browser test",
        nickname: "Host",
        session_token: token + i,
      },
    });
    expect(response.status()).toBe(201);
    if (!i) first = (await response.json()).room.id;
  }
  const repeated = await page.request.post("/api/rooms", {
    data: {
      title: "Quota browser test",
      nickname: "Host",
      session_token: token + 0,
    },
  });
  expect((await repeated.json()).room.id).toBe(first);
  await page.goto("/create");
  await expect(page.locator(".credits-note")).toContainText(
    "Your free trial is used up",
  );
  await page.getByLabel("Game name").fill("Keep my title");
  await page.getByLabel("Your nickname").fill("Alex");
  await page.getByRole("button", { name: "Create room", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Sign in", exact: true });
  await expect(page).toHaveURL(/\/login\?return_to=%2Fcreate$/);
  await expect(dialog).toBeVisible();
  await expect(page.locator(".billing-dialog")).not.toBeVisible();
  await expect(
    dialog.getByRole("link", { name: "Continue with Google" }),
  ).toHaveAttribute("href", "/api/auth/google?return_to=%2Fcreate");
  await expect(
    dialog.getByRole("button", { name: "Purchases coming soon" }),
  ).toHaveCount(0);
  await dialog
    .getByRole("button", { name: "Close sign in", exact: true })
    .click();
  await expect(page.getByLabel("Game name")).toHaveValue("Keep my title");
  expect(
    (await (await page.request.get("/api/billing")).json()).remaining,
  ).toBe(0);
  // Local signed Google fixture: exercise the real callback and guest claim.
  await page.context().route("**/api/auth/google?**", async (route) => {
    const started = await page.request.get(route.request().url(), {
      maxRedirects: 0,
    });
    expect(started.status()).toBe(303);
    const authorized = new URL(started.headers().location);
    const callback = new URL(authorized.searchParams.get("redirect_uri")!);
    callback.searchParams.set("state", authorized.searchParams.get("state")!);
    callback.searchParams.set(
      "code",
      `trial-${token}:${authorized.searchParams.get("state")}`,
    );
    await route.fulfill({
      status: 302,
      headers: { location: callback.href },
      body: "",
    });
  });
  await page.getByRole("button", { name: "Create room", exact: true }).click();
  await dialog.getByRole("link", { name: "Continue with Google" }).click();
  await expect(page).toHaveURL(/\/create$/);
  const claimed = await (await page.request.get("/api/billing")).json();
  expect(claimed.free_total).toBe(3);
  expect(claimed.free_used).toBe(1);
  expect(claimed.free_remaining).toBe(2);
  expect(
    (await (await page.request.get("/api/me/history")).json()).created[0]
      .latest_room_id,
  ).toBe(first);
  for (let i = 0; i < 2; i++) {
    expect(
      (
        await page.request.post("/api/rooms", {
          data: {
            title: "Account free game",
            nickname: "Host",
            session_token: `${token}-extra-${i}`,
          },
        })
      ).status(),
    ).toBe(201);
  }
  expect(
    (
      await page.request.post("/api/rooms", {
        data: { title: "No fourth free game", nickname: "Host" },
      })
    ).status(),
  ).toBe(402);
  await page.goto(`/room/${first}`);
  await expect(
    page.getByRole("heading", { name: "Quota browser test" }),
  ).toBeVisible();
});

test("nonmember replay waits for confirmation; cancellation never creates a room", async ({
  page,
}) => {
  const balance = {
    free_remaining: 2,
    free_used: 1,
    pack_remaining: 0,
    remaining: 2,
    plus_active: false,
    plus_until: null,
    cancel_at_period_end: false,
    can_create: true,
  };
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: {
          id: "test-user",
          nickname: "Alex",
          email: "alex@example.test",
          avatar_url: null,
        },
        google_enabled: true,
        billing: balance,
      },
    }),
  );
  await page.route("**/api/billing", (route) =>
    route.fulfill({ json: { ...balance, checkout_enabled: false } }),
  );
  await page.route("**/api/me/history?*", (route) =>
    route.fulfill({
      json: {
        page: 1,
        has_more: false,
        has_more_by_tab: { created: false, joined: false, results: false },
        created: [
          {
            game_id: "game-test",
            title: "Replay demo",
            game_mode: "most_likely",
            created_at: "2026-09-30T10:00:00Z",
            question_count: 8,
            latest_room_id: "room-test",
            latest_room_status: "FINISHED",
            participant_count: 4,
          },
        ],
        played: [],
        results: [],
      },
    }),
  );
  let requests = 0;
  await page.route("**/api/me/games/game-test/replay", (route) => {
    requests++;
    return route.fulfill({
      status: 402,
      headers: { "X-Error-Code": "creation_credit_required" },
      json: { detail: "Trial exhausted" },
    });
  });
  await page.goto("/me?tab=created");
  await page
    .getByRole("button", { name: "Play again with the same questions" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Create a new room?" });
  await expect(dialog).toContainText("1 game credit");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(requests).toBe(0);
  await page
    .getByRole("button", { name: "Play again with the same questions" })
    .click();
  await dialog
    .getByRole("button", { name: "Create room", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "My game credits" }),
  ).toBeVisible();
  expect(requests).toBe(1);
});
