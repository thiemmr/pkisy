import { test, expect } from "@playwright/test";

const rootId = "11111111-1111-4111-8111-111111111111";
function draft(id: string, used: number) {
  return {
    draft_id: id,
    draft_token: "test-draft-token-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    expires_at: Math.floor(Date.now() / 1000) + 7200,
    regeneration_limit: 3,
    regenerations_used: used,
    regenerations_remaining: 3 - used,
    summary: {
      title: "测试预览：朋友局",
      description: "和朋友一起开始一局",
      language: "zh-CN",
      game_mode: "most_likely",
      gameplay: "每道题从在场朋友中选一个人，全部答完后揭晓。",
      min_participants: 2,
      max_participants: 6,
      tone: "friendly",
      question_count: 8,
      adaptation_note: null,
    },
  };
}

for (const width of [390, 1280]) {
  test(`three question regenerations including adjusted requirements exhaust the budget at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let used = 0;
    await page.addInitScript(
      (initial) => {
        localStorage.setItem("game:language", "zh-CN");
        sessionStorage.setItem("designer:draft", JSON.stringify(initial));
        sessionStorage.setItem("designer:prompt", "朋友聚会，谁最可能突然旅行");
      },
      draft(rootId, 0),
    );
    await page.route("**/api/ai/games/drafts/*", (route) =>
      route.fulfill({
        json: draft(
          new URL(route.request().url()).pathname.split("/").pop()!,
          used,
        ),
      }),
    );
    await page.route("**/api/ai/games/generate", (route) => {
      const body = route.request().postDataJSON();
      expect(body.previous_draft_id).toBeTruthy();
      expect(body.previous_draft_token).toBeTruthy();
      expect(body.game_mode).toBeUndefined();
      used += 1;
      return route.fulfill({
        json: draft(
          `11111111-1111-4111-8111-${String(used + 1).padStart(12, "0")}`,
          used,
        ),
      });
    });
    await page.goto("/create/preview");
    for (let i = 1; i <= 3; i += 1) {
      if (i === 3) {
        await page
          .getByRole("button", { name: "调整要求", exact: true })
          .click();
        await page
          .getByLabel("主题描述", { exact: true })
          .fill("朋友聚会，谁最可能创业");
        await page.getByRole("button", { name: "按新要求生成" }).click();
      } else
        await page
          .getByRole("button", { name: "重新生成", exact: true })
          .click();
      await expect(page).toHaveURL(/\/create\/preview$/);
      await expect(
        page.getByText(`剩余重试次数 ${3 - i}`, { exact: true }),
      ).toBeVisible();
    }
    await expect(
      page.getByRole("button", { name: "重新生成", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "调整要求", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "创建房间", exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("button", { name: "重新生成", exact: true }),
    ).toBeDisabled();
    expect(used).toBe(3);
  });
}

test("failed final regeneration disables retries and preserves the playable draft", async ({
  page,
}) => {
  let used = 2;
  await page.addInitScript(
    (initial) => {
      localStorage.setItem("game:language", "zh-CN");
      sessionStorage.setItem("designer:draft", JSON.stringify(initial));
      sessionStorage.setItem("designer:prompt", "朋友聚会，谁最可能旅行");
    },
    draft(rootId, used),
  );
  await page.route("**/api/ai/games/drafts/*", (route) =>
    route.fulfill({ json: draft(rootId, used) }),
  );
  await page.route("**/api/ai/games/generate", (route) => {
    used += 1;
    return route.fulfill({ status: 502, json: { detail: "生成失败，请重试" } });
  });
  await page.goto("/create/preview");
  await page.getByRole("button", { name: "重新生成", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "再试一次", exact: true }),
  ).toBeDisabled();
  await page.getByRole("link", { name: "返回上一页" }).click();
  await expect(
    page.getByRole("button", { name: "重新生成", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "创建房间", exact: true }),
  ).toBeVisible();
  expect(used).toBe(3);
});
