import { test, expect } from "@playwright/test";

test.skip(
  process.env.RUN_HOST_LEAVE_TESTS !== "1",
  "Uses the isolated browser test server.",
);

for (const theme of ["light", "dark"] as const) {
  for (const playing of [false, true]) {
    test(`host exit confirmation and room-wide termination: ${theme}, ${playing ? "playing" : "waiting"}`, async ({
      browser,
    }) => {
      const width = theme === "dark" ? 390 : 1280;
      const hostContext = await browser.newContext({
        viewport: { width, height: 900 },
      });
      const guestContext = await browser.newContext();
      try {
        for (const context of [hostContext, guestContext]) {
          await context.addInitScript((theme) => {
            localStorage.setItem("game:language", "zh-CN");
            localStorage.setItem("piksy:theme", theme);
          }, theme);
        }
        const host = await hostContext.newPage();
        const guest = await guestContext.newPage();
        const created = await host.request.post("/api/rooms", {
          data: { title: "退出确认测试", nickname: "房主" },
        });
        expect(created.status()).toBe(201);
        const { room } = await created.json();
        const rid = room.id;
        expect(
          (
            await guest.request.post(`/api/rooms/${rid}/participants`, {
              data: { nickname: "朋友" },
            })
          ).status(),
        ).toBe(201);
        await host.goto(`/room/${rid}`);
        await guest.goto(`/room/${rid}`);
        if (playing) {
          await host
            .getByRole("button", { name: "开始游戏", exact: true })
            .click();
          await expect(host).toHaveURL(`/play/${rid}`);
          await expect(guest).toHaveURL(`/play/${rid}`);
          await expect(
            guest.getByRole("button", { name: "退出游戏", exact: true }),
          ).toHaveCount(0);
        }
        let leaveRequests = 0;
        host.on("request", (request) => {
          if (request.url().endsWith(`/api/rooms/${rid}/leave`))
            leaveRequests++;
        });
        const opener = host.getByRole("button", {
          name: playing ? "退出游戏" : "退出房间",
          exact: true,
        });
        await opener.click();
        const dialog = host.getByRole("dialog", { name: "结束所有人的游戏？" });
        await expect(dialog).toBeVisible();
        await expect(
          dialog.getByRole("button", { name: "取消", exact: true }),
        ).toBeFocused();
        await expect(dialog).toHaveCSS(
          "background-color",
          theme === "dark" ? "rgb(19, 27, 53)" : "rgb(255, 253, 248)",
        );
        await dialog.getByRole("button", { name: "取消", exact: true }).click();
        await expect(dialog).toHaveCount(0);
        await expect(opener).toBeFocused();
        expect(leaveRequests).toBe(0);
        await opener.click();
        await host.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
        expect(leaveRequests).toBe(0);
        await opener.click();
        await host.mouse.click(2, 2);
        await expect(dialog).toHaveCount(0);
        expect(leaveRequests).toBe(0);
        await opener.click();
        await expect(host.locator("body")).toHaveJSProperty(
          "scrollWidth",
          width,
        );
        if (!playing)
          await host.screenshot({
            path: `../artifacts/host-leave-${theme}.png`,
          });
        if (playing && theme === "dark") {
          await host.route(`**/api/rooms/${rid}/leave`, (route) =>
            route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ detail: "暂时无法退出，请重试" }),
            }),
          );
          await dialog
            .getByRole("button", { name: "离开游戏", exact: true })
            .click();
          await expect(dialog.getByRole("alert")).toContainText("请重试");
          await expect(dialog).toBeVisible();
          expect((await host.request.get(`/api/rooms/${rid}`)).status()).toBe(
            200,
          );
          await host.unroute(`**/api/rooms/${rid}/leave`);
        }
        await dialog
          .getByRole("button", { name: "离开游戏", exact: true })
          .click();
        await expect(host).toHaveURL("/");
        await expect(
          guest.getByRole("heading", { name: "这局游戏已结束" }),
        ).toBeVisible();
        await expect(
          guest.getByRole("button", { name: "开始游戏", exact: true }),
        ).toHaveCount(0);
        const stopped = await (
          await guest.request.get(`/api/rooms/${rid}`)
        ).json();
        expect(stopped.status).toBe("CANCELLED");
        expect(stopped.host_participant_id).toBe(room.host_participant_id);
        expect(stopped.questions).toEqual([]);
        await guest.reload();
        await expect(
          guest.getByRole("heading", { name: "这局游戏已结束" }),
        ).toBeVisible();
      } finally {
        await hostContext.close();
        await guestContext.close();
      }
    });
  }
}
