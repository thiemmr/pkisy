import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { unlinkSync } from "node:fs";

// Run only against an isolated loopback server with local mail previews.
// Never request real emails or touch the normal product database.
test.skip(
  process.env.RUN_LOCAL_PASSWORD_TESTS !== "1",
  "Requires isolated preview server",
);

test("real guest game, registration, password login and cross-device history", async ({
  page,
  browser,
  baseURL,
}) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  const state = await (await page.request.get("/api/auth/me")).json();
  expect(state.email_delivery).toBe("preview");
  expect(state.password_enabled).toBe(true);
  await page.addInitScript(() =>
    localStorage.setItem("game:language", "zh-CN"),
  );
  const email = `password-${randomUUID()}@example.com`;
  const password = `Friends-${randomUUID()}`;
  const title = "Password login verification";
  const created = await page.request.post("/api/rooms", {
    data: { title, nickname: "Host", language: "en" },
  });
  expect(created.status()).toBe(201);
  const host = (await created.json()).room;
  const roomId = host.id;
  const friend = await browser.newContext({ baseURL });
  try {
    const joined = await friend.request.post(
      `/api/rooms/${roomId}/participants`,
      { data: { nickname: "Friend" } },
    );
    expect(joined.status()).toBe(201);
    const guest = (await joined.json()).room;
    const started = await (
      await page.request.post(`/api/rooms/${roomId}/start`)
    ).json();
    for (const [client, target] of [
      [friend.request, guest.me.id],
      [page.request, host.me.id],
    ] as const) {
      for (const question of started.questions) {
        const response = await client.post(`/api/rooms/${roomId}/answers`, {
          data: { question_id: question.id, target_participant_id: target },
        });
        expect(response.status()).toBe(200);
      }
    }
    await page.goto(`/result/${roomId}`);
    await page.getByRole("link", { name: "保存这次结果", exact: true }).click();
    await page
      .locator(".auth-switch")
      .getByRole("link", { name: "注册", exact: true })
      .click();
    await page.getByLabel("邮箱地址", { exact: true }).fill(email);
    await page.getByLabel("密码", { exact: true }).fill(password);
    await page.getByLabel("确认密码", { exact: true }).fill(password);
    const sent = page.waitForResponse((response) =>
      response.url().endsWith("/api/auth/request-code"),
    );
    await page.getByRole("button", { name: "创建账号", exact: true }).click();
    const delivery = await sent;
    expect(delivery.status()).toBe(200);
    const challenge = (await delivery.json()).challenge_id;
    const file = resolve("../backend/mail-preview", `${challenge}.eml`);
    const python =
      process.env.PYTHON_EXE ||
      resolve(
        "../.venv",
        process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
      );
    const code = execFileSync(
      python,
      [
        "-c",
        "from email import policy; from email.parser import BytesParser; import pathlib,re,sys; m=BytesParser(policy=policy.default).parsebytes(pathlib.Path(sys.argv[1]).read_bytes()); print(re.search(r'\\b[0-9]{6}\\b',m.get_content()).group())",
        file,
      ],
      { encoding: "utf8" },
    ).trim();
    unlinkSync(file);
    await page.getByLabel("验证码", { exact: true }).fill(code);
    await page.getByRole("button", { name: "注册并继续", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/result/${roomId}$`));
    const user = (await (await page.request.get("/api/auth/me")).json()).user;
    expect(user.email).toBe(email);
    const history = await (await page.request.get("/api/me/history")).json();
    expect(history.created).toHaveLength(1);
    expect(history.results).toHaveLength(1);
    expect(
      (await (await page.request.get(`/api/rooms/${roomId}/result`)).json())
        .saved_to_account,
    ).toBe(true);
    await page.reload();
    expect(
      (await (await page.request.get("/api/auth/me")).json()).user.id,
    ).toBe(user.id);
    await page.request.post("/api/auth/logout");
    await page.goto(
      `/login?return_to=${encodeURIComponent(`/result/${roomId}`)}`,
    );
    await page.getByLabel("邮箱地址", { exact: true }).fill(email);
    await page.getByLabel("密码", { exact: true }).fill(password);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/result/${roomId}$`));
    const other = await browser.newContext({ baseURL });
    try {
      const response = await other.request.post("/api/auth/login", {
        data: { email, password, return_to: "/me" },
      });
      expect(response.status()).toBe(200);
      expect(
        (await (await other.request.get("/api/auth/me")).json()).user.id,
      ).toBe(user.id);
      expect(
        (await (await other.request.get("/api/me/history")).json()).results,
      ).toHaveLength(1);
      expect(
        (await (await other.request.get("/api/auth/me")).json()).billing
          .free_remaining,
      ).toBe(2);
      expect(
        (await other.request.get(`/api/rooms/${roomId}/result`)).status(),
      ).toBe(200);
      // Reset in the real browser, keeping the other device signed in until
      // the final password update revokes its server session.
      await page.request.post("/api/auth/logout");
      await page.goto(
        `/login?return_to=${encodeURIComponent(`/result/${roomId}`)}`,
      );
      await page.getByRole("link", { name: "忘记密码？", exact: true }).click();
      await expect(page.locator('input[type="password"]')).toHaveCount(0);
      await page.getByLabel("邮箱地址", { exact: true }).fill(email);
      const resetMail = page.waitForResponse((response) =>
        response.url().endsWith("/api/auth/request-code"),
      );
      await page
        .getByRole("button", { name: "发送验证码", exact: true })
        .click();
      const resetDelivery = await resetMail;
      expect(resetDelivery.status()).toBe(200);
      const resetChallenge = (await resetDelivery.json()).challenge_id;
      const resetFile = resolve(
        "../backend/mail-preview",
        `${resetChallenge}.eml`,
      );
      // The generic acknowledgement returns before mail delivery finishes.
      let resetCode = "";
      await expect
        .poll(() => {
          try {
            resetCode = execFileSync(
              python,
              [
                "-c",
                "from email import policy; from email.parser import BytesParser; import pathlib,re,sys; m=BytesParser(policy=policy.default).parsebytes(pathlib.Path(sys.argv[1]).read_bytes()); print(re.search(r'\\b[0-9]{6}\\b',m.get_content()).group())",
                resetFile,
              ],
              { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
            ).trim();
            return true;
          } catch {
            return false;
          }
        })
        .toBe(true);
      unlinkSync(resetFile);
      await expect(page.locator('input[type="password"]')).toHaveCount(0);
      await page.getByLabel("验证码", { exact: true }).fill(resetCode);
      await page
        .getByRole("button", { name: "验证并继续", exact: true })
        .click();
      expect(
        (await (await other.request.get("/api/auth/me")).json()).user.id,
      ).toBe(user.id);
      const nextPassword = `Changed-${randomUUID()}`;
      await page.getByLabel("新密码", { exact: true }).fill(nextPassword);
      await page.getByLabel("确认密码", { exact: true }).fill(nextPassword);
      await page.getByRole("button", { name: "重置密码", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "密码修改成功" }),
      ).toBeVisible();
      expect(
        (await (await other.request.get("/api/auth/me")).json()).user,
      ).toBeNull();
      expect(
        (
          await page.request.post("/api/auth/login", {
            data: { email, password },
          })
        ).status(),
      ).toBe(401);
      await page
        .getByRole("dialog")
        .getByRole("link", { name: "登录", exact: true })
        .click();
      await page.getByLabel("邮箱地址", { exact: true }).fill(email);
      await page.getByLabel("密码", { exact: true }).fill(nextPassword);
      await page.getByRole("button", { name: "登录", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/result/${roomId}$`));
      expect(
        (await (await page.request.get("/api/me/history")).json()).results,
      ).toHaveLength(1);
    } finally {
      await other.close();
    }
  } finally {
    await friend.close();
  }
});
