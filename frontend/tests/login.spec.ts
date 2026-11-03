import { test, expect } from "@playwright/test";

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() =>
    localStorage.setItem("game:language", "zh-CN"),
  );
});

for (const width of [320, 1280]) {
  test(`closed email registration preserves login and Google at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({
        json: {
          user: null,
          google_enabled: true,
          email_login_visible: true,
          email_enabled: true,
          password_enabled: true,
          email_registration_enabled: false,
        },
      }),
    );
    let registrationRequests = 0;
    page.on("request", (request) => {
      if (request.url().includes("/api/auth/request-code"))
        registrationRequests++;
    });
    await page.goto("/login?return_to=%2Fprice");
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("link", { name: "注册", exact: true }),
    ).toHaveCount(0);
    await expect(dialog.getByLabel("邮箱地址", { exact: true })).toBeEnabled();
    await expect(dialog.getByLabel("密码", { exact: true })).toBeEnabled();
    await expect(
      dialog.getByRole("link", { name: "忘记密码？", exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("link", { name: "使用 Google 继续", exact: true }),
    ).toBeVisible();
    await page.goto("/register?return_to=%2Fprice");
    await expect(
      dialog.getByText("邮箱注册暂时关闭，请使用 Google 登录或已有账号登录。", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(dialog.getByLabel("邮箱地址", { exact: true })).toHaveCount(0);
    await expect(
      dialog.getByRole("link", { name: "使用 Google 继续", exact: true }),
    ).toHaveAttribute("href", "/api/auth/google?return_to=%2Fprice");
    await dialog.getByRole("link", { name: "登录", exact: true }).click();
    await expect(page).toHaveURL(/\/login\?return_to=%2Fprice$/);
    expect(registrationRequests).toBe(0);
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
  });
}

for (const width of [390, 1280]) {
  test(`Google and email login keep the guest return path at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({
        json: {
          user: null,
          google_enabled: true,
          email_login_visible: true,
          email_enabled: true,
          email_delivery: "preview",
        },
      }),
    );
    let emailRequests = 0;
    page.on("request", (request) => {
      if (/\/auth\/(request-code|verify-code)$/.test(request.url()))
        emailRequests++;
    });
    await page.goto("/login?return_to=/app");
    await expect(
      page.getByRole("heading", { name: "登录", exact: true }),
    ).toBeVisible();
    const google = page.getByRole("link", {
      name: "使用 Google 继续",
      exact: true,
    });
    await expect(google).toBeVisible();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.locator(".designer-home")).toBeVisible();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe(
      "hidden",
    );
    await expect(google).toHaveAttribute(
      "href",
      "/api/auth/google?return_to=%2Fapp",
    );
    await expect(page.getByLabel("邮箱地址", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "登录", exact: true }),
    ).toBeEnabled();
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
    const card = await page.locator(".auth-login").boundingBox();
    expect(Math.abs(card!.x + card!.width / 2 - width / 2)).toBeLessThan(2);
    await expect(
      page.getByRole("button", { name: "关闭登录", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: `../artifacts/login-modal-${width}.png`,
      fullPage: true,
    });
    expect(emailRequests).toBe(0);
    await page.reload();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.locator(".designer-home")).toBeVisible();
    await page.getByRole("button", { name: "暂时不登录", exact: true }).click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.locator(".auth-dialog")).toHaveCount(0);
    await expect(page.locator(".account-entry")).toBeVisible();
  });
}

test("Google unavailable and cancelled states keep email and anonymous access", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: null,
        google_enabled: false,
        email_login_visible: true,
        email_enabled: true,
      },
    }),
  );
  await page.goto("/login?return_to=/app");
  await expect(
    page.getByText("Google 登录尚未配置，匿名游戏可以照常进行。", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByLabel("邮箱地址", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "暂时不登录", exact: true }),
  ).toBeVisible();
  await page.goto("/login?error=cancelled&return_to=/app");
  await expect(page.getByRole("alert")).toHaveText(
    "登录已取消，你可以继续匿名玩。",
  );
});

test("homepage login preserves the composer and supports keyboard, backdrop and browser dismissal", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: null,
        google_enabled: true,
        email_login_visible: true,
        email_enabled: false,
      },
    }),
  );
  await page.goto("/app");
  const prompt = page.locator("#game-prompt");
  await prompt.fill("四个朋友，一起玩一局");
  await prompt.evaluate((element) => {
    (window as any).originalComposer = element;
  });
  const open = async () => {
    await page.locator(".account-entry").click();
    await expect(page.getByRole("dialog")).toBeVisible();
  };
  const restored = async () => {
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(prompt).toHaveValue("四个朋友，一起玩一局");
    expect(
      await prompt.evaluate(
        (element) => element === (window as any).originalComposer,
      ),
    ).toBe(true);
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
  };
  await open();
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(
        () =>
          document
            .querySelector("dialog[open]")!
            .contains(document.activeElement) ||
          document.activeElement === document.body,
      ),
    ).toBe(true);
  }
  await page.keyboard.press("Escape");
  await restored();
  await expect(page.locator(".account-entry")).toBeFocused();
  await open();
  await page.mouse.click(5, 5);
  await restored();
  await open();
  await page.goBack();
  await restored();
  await page.goForward();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "关闭登录", exact: true }).click();
  await restored();
});

test("email and password login restores the requested page without sending a code", async ({
  page,
}) => {
  const user = {
    id: "email-user",
    email: "friend@example.com",
    nickname: "friend",
    avatar_url: null,
  };
  let signedIn = false;
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: signedIn ? user : null,
        google_enabled: true,
        email_login_visible: true,
        email_enabled: true,
        email_delivery: "resend",
      },
    }),
  );
  await page.route("**/api/auth/login", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      email: user.email,
      password: "Friends party 2026!",
      return_to: "/price",
    });
    signedIn = true;
    await route.fulfill({ json: { return_to: "/price" } });
  });
  let emailRequests = 0;
  page.on("request", (request) => {
    if (/\/auth\/(request-code|verify-code)$/.test(request.url()))
      emailRequests++;
  });
  await page.goto("/login?return_to=%2Fprice");
  await page.getByLabel("邮箱地址", { exact: true }).fill(user.email);
  await page.getByLabel("密码", { exact: true }).fill("Friends party 2026!");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(/\/price$/);
  await expect(page.locator(".account-entry")).toHaveAccessibleName(
    user.nickname,
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(emailRequests).toBe(0);
});

test("unconfigured email delivery cannot send codes", async ({ page }) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: null,
        google_enabled: true,
        email_login_visible: true,
        email_enabled: false,
        email_registration_enabled: true,
        email_delivery: "disabled",
      },
    }),
  );
  await page.goto("/register?return_to=/app");
  await expect(page.getByLabel("邮箱地址", { exact: true })).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "创建账号", exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole("status")).toHaveText(
    "邮箱发信尚未配置，仍可使用 Google 或匿名试玩。",
  );
  await expect(
    page.getByRole("link", { name: "使用 Google 继续", exact: true }),
  ).toBeVisible();
});

test("separate registration dialog keeps email first and preserves the composer", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: null,
        google_enabled: true,
        email_login_visible: true,
        email_enabled: true,
        email_delivery: "resend",
      },
    }),
  );
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/app");
    const prompt = page.locator("#game-prompt");
    await prompt.fill("朋友聚会，还没有提交的主题");
    await page.locator(".account-entry").click();
    await expect(
      page.getByRole("heading", { name: "登录", exact: true }),
    ).toBeVisible();
    const emailBox = await page
      .getByLabel("邮箱地址", { exact: true })
      .boundingBox();
    const googleBox = await page.locator(".google-sign-in").boundingBox();
    expect(emailBox!.y + emailBox!.height).toBeLessThan(googleBox!.y);
    await page
      .locator(".auth-switch")
      .getByRole("link", { name: "注册", exact: true })
      .click();
    await expect(page).toHaveURL(/\/register\?return_to=%2Fapp$/);
    await expect(
      page.getByRole("heading", { name: "注册", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".auth-switch")).toContainText("已有账号？");
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
    await page.screenshot({
      path: `../artifacts/register-modal-${width}.png`,
      fullPage: true,
    });
    await page
      .locator(".auth-switch")
      .getByRole("link", { name: "登录", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "登录", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "暂时不登录", exact: true }).click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(prompt).toHaveValue("朋友聚会，还没有提交的主题");
  }
});

test("registration verifies email and returns to the original page after a reload", async ({
  page,
}) => {
  let signedIn = false;
  const user = {
    id: "registered-user",
    email: "new@example.com",
    nickname: "new",
    avatar_url: null,
  };
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: signedIn ? user : null,
        google_enabled: true,
        email_login_visible: true,
        email_enabled: true,
        email_delivery: "resend",
      },
    }),
  );
  const challenge = "22222222-2222-4222-8222-222222222222";
  await page.route("**/api/auth/request-code", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      email: user.email,
      return_to: "/price",
      intent: "register",
      password: "Friends party 2026!",
    });
    await route.fulfill({ json: { challenge_id: challenge, retry_after: 60 } });
  });
  await page.route("**/api/auth/verify-code", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      challenge_id: challenge,
      code: "123456",
      password: "Friends party 2026!",
    });
    signedIn = true;
    await route.fulfill({ json: { user, return_to: "/price" } });
  });
  await page.goto("/register?return_to=%2Fprice");
  await page.reload();
  await expect(page.locator(".price-page")).toBeVisible();
  await page.getByLabel("邮箱地址", { exact: true }).fill(user.email);
  await page.getByLabel("密码", { exact: true }).fill("Friends party 2026!");
  await page
    .getByLabel("确认密码", { exact: true })
    .fill("Friends party 2026!");
  await page.getByRole("button", { name: "创建账号", exact: true }).click();
  await page.getByLabel("验证码", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "注册并继续", exact: true }).click();
  await expect(page).toHaveURL(/\/price$/);
  await expect(page.locator(".account-entry")).toHaveAccessibleName(
    user.nickname,
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("forgot password checks the code before showing passwords and returns to sign in", async ({
  page,
}) => {
  const user = {
    id: "existing-user",
    email: "friend@example.com",
    nickname: "friend",
    avatar_url: null,
  };
  let signedIn = false;
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: signedIn ? user : null,
        google_enabled: true,
        email_login_visible: true,
        email_enabled: true,
        password_enabled: true,
        email_delivery: "resend",
      },
    }),
  );
  const challenge = "33333333-3333-4333-8333-333333333333";
  await page.route("**/api/auth/request-code", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      email: user.email,
      return_to: "/price",
      intent: "reset_password",
    });
    await route.fulfill({ json: { challenge_id: challenge, retry_after: 60 } });
  });
  await page.route("**/api/auth/verify-code", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      challenge_id: challenge,
      code: "654321",
    });
    await route.fulfill({
      json: { reset_token: "x".repeat(43), expires_in: 300 },
    });
  });
  await page.route("**/api/auth/reset-password", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      challenge_id: challenge,
      reset_token: "x".repeat(43),
      password: "A new password!",
      confirm_password: "A new password!",
    });
    signedIn = false;
    await route.fulfill({
      json: { message: "Password updated successfully.", return_to: "/price" },
    });
  });
  await page.goto("/login?return_to=%2Fprice");
  await page.getByRole("link", { name: "忘记密码？", exact: true }).click();
  await expect(page).toHaveURL(/\/reset-password\?return_to=%2Fprice$/);
  await expect(
    page.getByRole("heading", { name: "重置密码", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".google-sign-in")).toHaveCount(0);
  await expect(page.locator(".price-page")).toBeVisible();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.getByLabel("邮箱地址", { exact: true }).fill(user.email);
  await page.getByRole("button", { name: "发送验证码", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("status")).toHaveText(
    "如果此邮箱存在账号，我们将发送验证码。",
  );
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^重新发送/ })).toBeDisabled();
  await page.getByLabel("验证码", { exact: true }).fill("654321");
  await page.getByRole("button", { name: "验证并继续", exact: true }).click();
  await expect(page.getByRole("heading", { name: "创建新密码" })).toBeVisible();
  await page.getByLabel("新密码", { exact: true }).fill("A new password!");
  await page.getByLabel("确认密码", { exact: true }).fill("A new password!");
  await page.getByRole("button", { name: "重置密码", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "密码修改成功" }),
  ).toBeVisible();
  expect(signedIn).toBe(false);
  await page
    .getByRole("dialog")
    .getByRole("link", { name: "登录", exact: true })
    .click();
  await expect(page).toHaveURL(/\/login\?return_to=%2Fprice$/);
  await expect(page.getByLabel("密码", { exact: true })).toBeVisible();
});

test("unknown email gets the same reset acknowledgement in English", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("game:language", "en"));
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: null,
        email_login_visible: true,
        email_enabled: true,
        password_enabled: true,
      },
    }),
  );
  await page.route("**/api/auth/request-code", (route) =>
    route.fulfill({
      json: {
        challenge_id: "44444444-4444-4444-8444-444444444444",
        retry_after: 60,
      },
    }),
  );
  await page.goto("/reset-password");
  await page
    .getByLabel("Email address", { exact: true })
    .fill("unknown@example.com");
  await page.getByRole("button", { name: "Send code", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText(
    "If an account exists for this email, we'll send a verification code.",
  );
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
});

test("registration checks matching passwords before requesting an email", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: null,
        google_enabled: true,
        email_login_visible: true,
        email_enabled: true,
        password_enabled: true,
      },
    }),
  );
  let sends = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/auth/request-code")) sends++;
  });
  await page.goto("/register?return_to=/app");
  await page.getByLabel("邮箱地址", { exact: true }).fill("friend@example.com");
  await page.getByLabel("密码", { exact: true }).fill("First password!");
  await page.getByLabel("确认密码", { exact: true }).fill("Other password!");
  await page.getByRole("button", { name: "创建账号", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("两次输入的密码不一致。");
  expect(sends).toBe(0);
});

test("registered email shows a login prompt before asking for a verification code", async ({
  page,
}) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: null,
        google_enabled: true,
        email_login_visible: true,
        email_enabled: true,
        password_enabled: true,
      },
    }),
  );
  await page.route("**/api/auth/request-code", (route) =>
    route.fulfill({
      status: 409,
      json: { detail: "邮箱已注册，请登录或设置密码" },
    }),
  );
  let verifications = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/auth/verify-code")) verifications++;
  });
  await page.goto("/register?return_to=%2Fprice");
  await page.getByLabel("邮箱地址", { exact: true }).fill("friend@example.com");
  await page.getByLabel("密码", { exact: true }).fill("Friends party 2026!");
  await page
    .getByLabel("确认密码", { exact: true })
    .fill("Friends party 2026!");
  await page.getByRole("button", { name: "创建账号", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "邮箱已注册，请登录或设置密码",
  );
  await expect(page.getByLabel("验证码", { exact: true })).toHaveCount(0);
  expect(verifications).toBe(0);
  await page
    .locator(".auth-switch")
    .getByRole("link", { name: "登录", exact: true })
    .click();
  await expect(page).toHaveURL(/\/login\?return_to=%2Fprice$/);
  await expect(page.getByLabel("密码", { exact: true })).toBeVisible();
});
