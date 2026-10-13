import { test, expect } from "@playwright/test";
import type { Room } from "../src/api";

for (const width of [320, 1280]) {
  test(`twenty players and twenty questions fit and progress correctly at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() =>
      localStorage.setItem("game:language", "zh-CN"),
    );
    const rid = "11111111-1111-4111-8111-111111111111";
    const room: Room = {
      id: rid,
      title: "二十人朋友局",
      language: "zh-CN",
      room_code: "TWENTY",
      game_mode: "most_likely",
      gameplay: "每题选择一位朋友。",
      status: "WAITING",
      mode_phase: null,
      version: 1,
      host_participant_id: "p1",
      participants: Array.from({ length: 20 }, (_, index) => ({
        id: `p${index + 1}`,
        nickname: `玩家${index + 1}`,
        is_host: index === 0,
        status: "ACTIVE",
      })),
      questions: Array.from({ length: 20 }, (_, index) => ({
        id: `q${index + 1}`,
        content: `谁最可能在第${index + 1}次旅行中主动安排路线？`,
        order: index + 1,
        type: "player_vote",
        options: [],
      })),
      question_count: 20,
      finished_count: 0,
      min_participants: 2,
      max_participants: 20,
      me: {
        id: "p1",
        is_host: true,
        status: "ACTIVE",
        phase_complete: false,
        answers: [],
      },
    };
    const snapshot = () => ({
      ...room,
      questions: room.status === "WAITING" ? [] : room.questions,
    });
    await page.route(`**/api/rooms/${rid}`, (route) =>
      route.fulfill({ json: snapshot() }),
    );
    await page.route(`**/api/rooms/${rid}/start`, (route) => {
      room.status = "PLAYING";
      room.mode_phase = "ANSWERING";
      room.version++;
      return route.fulfill({ json: snapshot() });
    });
    await page.route(`**/api/rooms/${rid}/answers`, (route) => {
      const answer = route.request().postDataJSON();
      expect(answer.question_id).toBe(`q${room.me!.answers.length + 1}`);
      room.me!.answers.push({
        ...answer,
        selected_option_id: null,
        subject_participant_id: null,
      });
      room.version++;
      if (room.me!.answers.length === 20) {
        room.me!.phase_complete = true;
        room.me!.status = "FINISHED";
        room.finished_count = 1;
      }
      return route.fulfill({ json: snapshot() });
    });
    await page.goto(`/room/${rid}`);
    await expect(page.locator(".count-badge")).toHaveText("20 / 20");
    await expect(page.locator(".member-list .member")).toHaveCount(20);
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
    await page.getByRole("button", { name: "开始游戏", exact: true }).click();
    await expect(page).toHaveURL(`/play/${rid}`);
    for (let index = 0; index < 20; index++) {
      await expect(page.locator(".progress-caption")).toContainText(
        `第 ${index + 1} / 20 题`,
      );
      await expect(page.locator(".answer-option")).toHaveCount(20);
      await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
      await page.locator(".answer-option").last().click();
    }
    await expect(
      page.getByRole("heading", { name: "已完成，等待其他人" }),
    ).toBeVisible();
    await expect(page.locator(".finished-counter")).toContainText("/ 20");
  });
}

for (const language of ["zh-CN", "en", "ja", "ko"]) {
  test(`updated limits fit the mobile composer in ${language}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.addInitScript(
      (language) => localStorage.setItem("game:language", language),
      language,
    );
    await page.goto("/app");
    await expect(page.locator(".composer-bottom")).toContainText("20");
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 320);
  });
}
