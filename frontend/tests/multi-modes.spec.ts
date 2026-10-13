import { expect, test } from "@playwright/test";

const cases = [
  {
    mode: "most_likely",
    prompt: "我们宿舍四个人看看谁最容易创业，生成八道题。",
    count: 4,
  },
  {
    mode: "knows_me",
    prompt: "我和女朋友想看看谁更了解谁，轻松一点，生成八道题。",
    count: 2,
  },
  {
    mode: "role_test",
    prompt: "我们宿舍四个人如果一起创业，看看分别是什么角色，生成八道题。",
    count: 4,
  },
];

for (const scenario of cases)
  test(`real ${scenario.mode}: generate, play, analyze and share across browsers`, async ({
    browser,
  }) => {
    test.skip(
      process.env.RUN_LIVE_AI_TESTS !== "1",
      "Requires the configured provider: one generation and one analysis per mode.",
    );
    test.setTimeout(180000);
    const contexts = await Promise.all(
      Array.from({ length: scenario.count }, (_, i) =>
        browser.newContext({
          viewport:
            i === 0
              ? { width: 1280, height: 900 }
              : { width: 390, height: 844 },
        }),
      ),
    );
    const pages = await Promise.all(contexts.map((c) => c.newPage()));
    const host = pages[0],
      errors: string[] = [];
    let generationRequests = 0;
    for (const page of pages)
      page.on("pageerror", (e) => errors.push(e.message));
    host.on("request", (r) => {
      if (r.url().endsWith("/api/ai/games/generate")) generationRequests++;
    });
    try {
      await host.goto("/app");
      await host
        .getByLabel("告诉 AI，你们是谁，想玩什么")
        .fill(scenario.prompt);
      const generated = host.waitForResponse(
        (r) => r.url().endsWith("/api/ai/games/generate"),
        { timeout: 115000 },
      );
      await host.getByRole("button", { name: "生成游戏", exact: true }).click();
      const response = await generated;
      expect(response.status(), await response.text()).toBe(200);
      const draft = await response.json();
      expect(draft.summary.game_mode).toBe(scenario.mode);
      expect(draft.summary.question_count).toBe(8);
      for (const secret of [
        '"questions"',
        '"options"',
        '"scores"',
        '"dimensions"',
      ])
        expect(JSON.stringify(draft)).not.toContain(secret);
      await expect(host).toHaveURL(/\/create\/preview$/);
      await expect(host.locator(".game-summary-details")).toContainText(
        draft.summary.gameplay,
      );
      await host.reload();
      await expect(
        host.getByRole("heading", { name: draft.summary.title, exact: true }),
      ).toBeVisible();
      await host.getByLabel("你的昵称", { exact: true }).fill("开发验证甲");
      await host.getByRole("button", { name: "创建房间", exact: true }).click();
      await expect(host).toHaveURL(/\/room\//);
      const rid = host.url().split("/").pop()!;
      await expect(host.locator(".room-rules")).toContainText(
        draft.summary.gameplay,
      );
      for (let i = 1; i < pages.length; i++) {
        await pages[i].goto(`/room/${rid}`);
        await pages[i]
          .getByLabel("你叫什么？")
          .fill(["开发验证甲", "开发验证乙", "开发验证丙", "开发验证丁"][i]);
        await pages[i].getByRole("button", { name: "加入这一局" }).click();
        await expect(
          host.locator(".member-list .member:not(.empty-member)"),
        ).toHaveCount(i + 1);
      }
      await host.screenshot({
        path: `../artifacts/stage4-${scenario.mode}-room.png`,
        fullPage: true,
      });
      await host.getByRole("button", { name: "开始游戏", exact: true }).click();
      await Promise.all(pages.map((p) => expect(p).toHaveURL(/\/play\//)));
      const answerOnePhase = async (phase: string | null) => {
        for (let i = 0; i < pages.length; i++) {
          const page = pages[i];
          for (let j = 0; j < 8; j++) {
            await expect(page.locator(".progress-caption")).toContainText(
              `第 ${j + 1} / 8 题`,
            );
            const token = await page.evaluate(
              (id) => localStorage.getItem("most-likely:" + id),
              rid,
            );
            const stateResponse = await page.request.get(`/api/rooms/${rid}`, {
              headers: { Authorization: `Bearer ${token}` },
            });
            const state = await stateResponse.json();
            if (phase) expect(state.mode_phase).toBe(phase);
            for (const secret of [
              '"scores"',
              '"config"',
              '"dimensions"',
              '"actual_option"',
              '"correct"',
            ])
              expect(JSON.stringify(state)).not.toContain(secret);
            if (scenario.mode === "knows_me" && phase === "GUESS_OTHER")
              await expect(page.locator(".choice-caption")).toContainText(
                "会怎么选",
              );
            await page
              .locator(".answer-grid .answer-option")
              .nth(
                (i + j) %
                  (scenario.mode === "most_likely"
                    ? scenario.count
                    : state.questions[j].options.length),
              )
              .click();
          }
          if (i < pages.length - 1) {
            await expect(page.locator(".finished-panel")).toBeVisible();
            await page.reload();
            await expect(page.locator(".finished-panel")).toBeVisible();
          }
        }
      };
      if (scenario.mode === "knows_me") {
        await expect(host.locator(".phase-label")).toContainText("回答自己");
        await answerOnePhase("SELF_ANSWER");
        await Promise.all(
          pages.map((p) =>
            expect(p.locator(".phase-label")).toContainText("猜猜对方"),
          ),
        );
        await host.screenshot({
          path: "../artifacts/stage4-knows_me-guess.png",
          fullPage: true,
        });
        await answerOnePhase("GUESS_OTHER");
      } else await answerOnePhase("ANSWERING");
      await Promise.all(
        pages.map((p) => expect(p).toHaveURL(/\/result\//, { timeout: 20000 })),
      );
      await expect(host.locator(".ai-role ul").first()).toBeVisible({
        timeout: 85000,
      });
      const token = await host.evaluate(
        (id) => localStorage.getItem("most-likely:" + id),
        rid,
      );
      const result = await (
        await host.request.get(`/api/rooms/${rid}/result`, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).json();
      expect(result.game_mode).toBe(scenario.mode);
      expect(result.analysis.status).toBe("completed");
      if (scenario.mode === "knows_me") {
        await expect(
          host.getByRole("heading", { name: "彼此了解的领域" }),
        ).toBeVisible();
        expect(
          result.participants.every(
            (p: { knowledge_of_other: { total: number } }) =>
              p.knowledge_of_other.total === 8,
          ),
        ).toBe(true);
      }
      if (scenario.mode === "role_test") {
        await expect(
          host.getByRole("heading", { name: "整个团队的组合特点" }),
        ).toBeVisible();
        for (const p of result.participants)
          for (const value of Object.values(p.dimensions)) {
            expect(Number(value)).toBeGreaterThanOrEqual(0);
            expect(Number(value)).toBeLessThanOrEqual(100);
          }
      }
      await pages[1].screenshot({
        path: `../artifacts/stage4-${scenario.mode}-result-mobile.png`,
        fullPage: true,
      });
      expect(
        await pages[1].evaluate(() => document.documentElement.scrollWidth),
      ).toBe(390);
      await host.reload();
      await expect(host.locator(".ai-role").first()).toBeVisible();
      expect(generationRequests).toBe(1);
      const visitor = await browser.newContext({
        viewport: { width: 390, height: 844 },
      });
      try {
        const share = await visitor.newPage();
        await share.goto(`/share/${rid}`);
        await expect(share.locator(".ai-role").first()).toBeVisible();
        expect(
          await share.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(390);
        const publicResult = await (
          await share.request.get(`/api/rooms/${rid}/share`)
        ).json();
        expect(JSON.stringify(publicResult)).not.toContain("actual_option");
        expect(JSON.stringify(publicResult)).not.toContain(
          "selected_option_id",
        );
        expect(JSON.stringify(publicResult)).not.toContain("fun_fact");
        await share.screenshot({
          path: `../artifacts/stage4-${scenario.mode}-share-mobile.png`,
          fullPage: true,
        });
        await share
          .getByRole("button", { name: "创建同款游戏", exact: true })
          .click();
        await expect(share).toHaveURL(/\/create\/preview$/);
        await expect(
          share.getByRole("heading", {
            name: draft.summary.title,
            exact: true,
          }),
        ).toBeVisible();
        expect(
          JSON.stringify(
            await share.evaluate(() =>
              JSON.parse(sessionStorage.getItem("designer:draft")!),
            ),
          ),
        ).not.toContain('"questions"');
      } finally {
        await visitor.close();
      }
      expect(errors).toEqual([]);
      console.log(`Stage 4 ${scenario.mode} share: /share/${rid}`);
    } finally {
      await Promise.all(contexts.map((c) => c.close()));
    }
  });
