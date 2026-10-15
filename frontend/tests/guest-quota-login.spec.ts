import { test, expect, type Page } from "@playwright/test";

async function guest(page: Page, canCreate: boolean) {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: null,
        google_enabled: true,
        email_login_visible: false,
        billing: {
          free_total: 1,
          free_used: canCreate ? 0 : 1,
          free_remaining: canCreate ? 1 : 0,
          pack_remaining: 0,
          remaining: canCreate ? 1 : 0,
          plus_active: false,
          plus_until: null,
          cancel_at_period_end: false,
          can_create: canCreate,
        },
      },
    }),
  );
}

async function loginWithoutPlans(page: Page, returnTo: string) {
  await expect(page).toHaveURL(
    `/login?return_to=${encodeURIComponent(returnTo)}`,
  );
  const login = page.getByRole("dialog", { name: "Sign in", exact: true });
  await expect(login).toBeVisible();
  await expect(
    login.getByRole("link", { name: "Continue with Google", exact: true }),
  ).toHaveAttribute(
    "href",
    `/api/auth/google?return_to=${encodeURIComponent(returnTo)}`,
  );
  await expect(page.locator(".billing-dialog")).not.toBeVisible();
  await expect(page.locator(".guest-trial-notice")).toHaveCount(0);
  return login;
}

for (const width of [390, 1280]) {
  test(`spent guest trial goes straight to sign-in and keeps the idea at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await guest(page, false);
    let generations = 0;
    await page.route("**/api/ai/games/generate", (route) => {
      generations++;
      return route.fulfill({ status: 402, json: { detail: "No credits" } });
    });
    await page.goto("/app");
    const prompt = "Friends on a trip, funny questions about our adventures";
    await page.locator("#game-prompt").fill(prompt);
    await page.locator(".designer-composer .button.primary").click();
    const login = await loginWithoutPlans(page, "/app");
    expect(generations).toBe(0);
    await login.locator(".auth-guest").click();
    await expect(page).toHaveURL("/app");
    await expect(page.locator("#game-prompt")).toHaveValue(prompt);
    await page.reload();
    await expect(page.locator("#game-prompt")).toHaveValue(prompt);
  });
}

test("server rejects a stale generation allowance directly into sign-in", async ({
  page,
}) => {
  await guest(page, true);
  await page.route("**/api/ai/games/generate", (route) =>
    route.fulfill({ status: 402, json: { detail: "Guest trial used up" } }),
  );
  await page.goto("/app");
  await page.locator("#game-prompt").fill("A funny night with old friends");
  await page.locator(".designer-composer .button.primary").click();
  await loginWithoutPlans(page, "/create/generating");
  expect(
    await page.evaluate(
      () => JSON.parse(sessionStorage.getItem("designer:work")!).user_prompt,
    ),
  ).toBe("A funny night with old friends");
});

test("room creation rejected by the server opens sign-in without a credits dialog", async ({
  page,
}) => {
  await guest(page, true);
  await page.route("**/api/rooms", (route) =>
    route.fulfill({ status: 402, json: { detail: "Guest trial used up" } }),
  );
  await page.goto("/create");
  await page.getByLabel("Game name").fill("My friend's party");
  await page.getByLabel("Your nickname").fill("Alex");
  await page.getByRole("button", { name: "Create room", exact: true }).click();
  const login = await loginWithoutPlans(page, "/create");
  await login.locator(".auth-guest").click();
  await expect(page.getByLabel("Game name")).toHaveValue("My friend's party");
});
