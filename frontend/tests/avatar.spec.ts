import { test, expect } from "@playwright/test";

test("account photos remain visible from room to voting and waiting, with safe image fallbacks", async ({
  page,
}) => {
  const id = "a2222222-2222-4222-8222-222222222222";
  const photo = "https://avatars.example.test/alex.svg";
  const broken = "https://avatars.example.test/broken.svg";
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: { id: "u1", nickname: "Alex", avatar_url: photo, email: null },
        google_enabled: true,
      },
    }),
  );
  await page.route(photo, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#91b2f4"/></svg>',
    }),
  );
  await page.route(broken, (route) => route.fulfill({ status: 404, body: "" }));
  const room = {
    id,
    title: "Avatar check",
    room_code: "AVATAR",
    language: "en",
    game_mode: "most_likely",
    gameplay: "Vote for a friend.",
    status: "WAITING",
    mode_phase: "ANSWERING",
    version: 1,
    host_participant_id: "p1",
    min_participants: 2,
    max_participants: 8,
    question_count: 1,
    finished_count: 0,
    participants: [
      {
        id: "p1",
        nickname: "Alex",
        avatar_url: photo,
        is_host: true,
        status: "ACTIVE",
      },
      {
        id: "p2",
        nickname: "Sam",
        avatar_url: null,
        is_host: false,
        status: "ACTIVE",
      },
      {
        id: "p3",
        nickname: "Riley",
        avatar_url: broken,
        is_host: false,
        status: "ACTIVE",
      },
    ],
    questions: [
      {
        id: "q1",
        type: "player_vote",
        content: "Who will plan the trip?",
        order: 1,
        options: [],
      },
    ],
    me: {
      id: "p1",
      is_host: true,
      status: "ACTIVE",
      phase_complete: false,
      answers: [] as object[],
    },
  };
  await page.route(`**/api/rooms/${id}`, (route) =>
    route.fulfill({ json: room }),
  );
  await page.routeWebSocket(`**/ws/rooms/${id}`, () => {});
  await page.goto(`/room/${id}`);
  await expect(page.locator(".member .avatar img").first()).toHaveAttribute(
    "src",
    photo,
  );

  room.status = "PLAYING";
  await page.goto(`/play/${id}`);
  const options = page.locator(".answer-option");
  await expect(options).toHaveCount(3);
  const image = options.nth(0).locator(".avatar img");
  await expect(image).toHaveAttribute("src", photo);
  await expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  for (const index of [1, 2]) {
    await expect(options.nth(index).locator(".avatar img")).toHaveCount(0);
    await expect(
      options.nth(index).locator(".avatar > svg:not(.pick-rays)"),
    ).toBeVisible();
    await expect(options.nth(index).locator(".character-face")).toHaveCount(0);
  }
  await page.route(`**/api/rooms/${id}/answers`, (route) => {
    expect(route.request().postDataJSON().target_participant_id).toBe("p2");
    room.me.phase_complete = true;
    room.me.answers = [{ question_id: "q1", target_participant_id: "p2" }];
    room.finished_count = 1;
    room.version++;
    return route.fulfill({ json: room });
  });
  await options.nth(1).click();
  await expect(
    page.locator(".waiting-avatars .avatar img").first(),
  ).toHaveAttribute("src", photo);
});
