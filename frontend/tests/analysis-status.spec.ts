import { test, expect, type Page } from "@playwright/test";

const roomId = "11111111-1111-4111-8111-111111111112";
const question = {
  question_id: "q1",
  content: "谁最可能突然去旅行？",
  winner_ids: ["p1"],
  winner_names: ["小王"],
  max_votes: 2,
  total_votes: 2,
  entropy: 0,
  counts: [
    { participant_id: "p1", nickname: "小王", votes: 2 },
    { participant_id: "p2", nickname: "小李", votes: 0 },
  ],
};
const data = {
  group_summary: {
    headline: "自动到来的朋友故事",
    description: "这一局的共同记忆。",
    evidence_ids: ["f1"],
  },
  participant_results: [],
  interesting_findings: [],
  share_text: "这局故事已揭晓。",
  share_evidence_ids: ["f1"],
};
function snapshot(status: string, publicView: boolean) {
  return {
    room_id: roomId,
    title: "同步测试局",
    language: "zh-CN",
    game_mode: "most_likely",
    participant_count: 2,
    question_count: 1,
    room_status: ["pending", "processing"].includes(status)
      ? "ANALYZING"
      : "FINISHED",
    public_view: publicView,
    analysis: {
      status,
      analysis_version: "test",
      data: status === "completed" ? data : null,
    },
    summary_names: ["小王"],
    participants: [
      {
        participant_id: "p1",
        nickname: "小王",
        total_votes: 2,
        tags: [],
        won_questions: [],
      },
      {
        participant_id: "p2",
        nickname: "小李",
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
  };
}
async function openResult(page: Page, publicView = false) {
  await page.goto(`/${publicView ? "share" : "result"}/${roomId}`);
  await expect(
    page.getByRole("heading", { name: "同步测试局", exact: true }),
  ).toBeVisible();
}

test("initial processing automatically becomes commentary without reloading", async ({
  page,
}) => {
  let status = "processing";
  await page.route(`**/api/rooms/${roomId}/result`, (route) =>
    route.fulfill({ json: snapshot(status, false) }),
  );
  await page.route(`**/api/rooms/${roomId}/events`, (route) =>
    route.fulfill({ status: 202, json: {} }),
  );
  await openResult(page);
  await expect(
    page.getByText("本局已结算，正在写你们的角色故事…", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("本局结果已揭晓，AI 解说这次没赶上", { exact: true }),
  ).toHaveCount(0);
  status = "completed";
  await expect(
    page.getByRole("heading", { name: data.group_summary.headline }),
  ).toBeVisible({ timeout: 7000 });
  await expect(page.locator(".analysis-status")).toHaveCount(0);
});

test("another player's retry updates an already failed private and public page", async ({
  context,
  page,
}) => {
  let status = "failed",
    retries = 0;
  await context.route(`**/api/rooms/${roomId}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/analysis/retry")) {
      retries += 1;
      status = "processing";
      return route.fulfill({ status: 202, json: { status: "pending" } });
    }
    if (path.endsWith("/result") || path.endsWith("/share")) {
      return route.fulfill({ json: snapshot(status, path.endsWith("/share")) });
    }
    return route.fulfill({ status: 202, json: {} });
  });
  const shared = await context.newPage();
  const player = await context.newPage();
  await openResult(page);
  await openResult(shared, true);
  await openResult(player);
  const failed = "本局结果已揭晓，AI 解说这次没赶上";
  for (const p of [page, shared, player])
    await expect(p.getByText(failed, { exact: true })).toBeVisible();
  await expect(
    shared.getByRole("button", { name: "重新生成 AI 分析" }),
  ).toHaveCount(0);
  // Retrying in a different tab must update both existing result views.
  await player.getByRole("button", { name: "重新生成 AI 分析" }).click();
  await expect(
    player.getByText("本局已结算，正在写你们的角色故事…", { exact: true }),
  ).toBeVisible();
  status = "completed";
  for (const p of [page, shared, player]) {
    await expect(
      p.getByRole("heading", { name: data.group_summary.headline }),
    ).toBeVisible({ timeout: 16000 });
    await expect(p.locator(".analysis-status")).toHaveCount(0);
  }
  expect(retries).toBe(1);
});

test("real analysis appears on the first result visit without refresh or retry", async ({
  browser,
  request,
}) => {
  test.skip(
    process.env.RUN_LIVE_AI_TESTS !== "1",
    "Uses one real, billable room analysis.",
  );
  test.setTimeout(90000);
  const created = await request.post("/api/rooms", {
    data: { title: "首次解说回归测试", nickname: "小王" },
  });
  expect(created.ok()).toBeTruthy();
  const host = await created.json();
  const rid = host.room.id;
  const players = [host];
  for (const nickname of ["小李", "小张", "小陈"]) {
    const joined = await request.post(`/api/rooms/${rid}/participants`, {
      data: { nickname },
    });
    expect(joined.ok()).toBeTruthy();
    players.push(await joined.json());
  }
  const started = await request.post(`/api/rooms/${rid}/start`, {
    headers: { Authorization: "Bearer " + host.session_token },
  });
  const room = await started.json();
  for (let pi = 0; pi < players.length; pi++) {
    for (let qi = 0; qi < room.questions.length; qi++) {
      const response = await request.post(`/api/rooms/${rid}/answers`, {
        headers: { Authorization: "Bearer " + players[pi].session_token },
        data: {
          question_id: room.questions[qi].id,
          target_participant_id: players[qi === 0 ? 0 : pi].room.me.id,
        },
      });
      expect(response.ok()).toBeTruthy();
    }
  }
  const contexts = await Promise.all(players.map(() => browser.newContext()));
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const states: string[] = [];
  try {
    for (let i = 0; i < pages.length; i++) {
      await pages[i].goto("/app");
      await pages[i].evaluate(
        ({ roomId, token }) =>
          localStorage.setItem("most-likely:" + roomId, token),
        {
          roomId: rid,
          token: players[i].session_token,
        },
      );
      pages[i].on("response", async (response) => {
        if (
          response.url().endsWith(`/api/rooms/${rid}/result`) &&
          response.ok()
        ) {
          states.push((await response.json()).analysis.status);
        }
      });
      await pages[i].goto(`/result/${rid}`);
    }
    for (const page of pages) {
      await expect(page.locator(".ai-role")).toHaveCount(4, { timeout: 70000 });
      await expect(page.locator(".analysis-status")).toHaveCount(0);
    }
    expect(states).toContain("completed");
    expect(states).not.toContain("failed");
    const result = await request.get(`/api/rooms/${rid}/share`);
    expect((await result.json()).analysis.status).toBe("completed");
    console.log(JSON.stringify({ room_id: rid, statuses: states }));
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
