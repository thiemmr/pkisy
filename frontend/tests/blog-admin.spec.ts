import { test, expect } from "@playwright/test";
import type { BlogPost } from "../src/blogContent";

test.beforeEach(async ({ page, request }) => {
  // API fixtures must not be mixed with the real database's prerendered posts.
  // Actual SSR and hydration are exercised separately in blog-seo.spec.ts.
  const shell = await (await request.get("/app")).text();
  await page.route(/\/blog(?:\/[^?]*)?(?:\?.*)?$/, (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    return route.fulfill({ contentType: "text/html", body: shell });
  });
});

for (const width of [390, 1280]) {
  test(`administrator publishes, reads and deletes a story at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let posts: BlogPost[] = [];
    let failPublish = true,
      failDelete = true,
      deletes = 0;
    const slugs: string[] = [];
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({
        json: {
          user: { id: "admin", nickname: "Admin", avatar_url: null },
          is_admin: true,
        },
      }),
    );
    await page.route("**/api/blog/posts", (route) =>
      route.fulfill({ json: { posts } }),
    );
    await page.route("**/api/admin/blog/posts", (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({ json: { posts } });
      const body = route.request().postDataJSON();
      slugs.push(body.slug);
      if (failPublish) {
        failPublish = false;
        return route.fulfill({
          status: 503,
          json: { detail: "Please retry publishing" },
        });
      }
      const copy = (text: string): [string, string, string, string] => [
        text,
        text,
        text,
        text,
      ];
      const post: BlogPost = {
        slug: body.slug,
        title: copy(body.title),
        category: copy(""),
        description: copy(body.description),
        theme: "yellow",
        sections: [
          {
            title: copy(""),
            body: copy(body.body),
            body_html: copy(
              "<h2>Markdown heading</h2><p><strong>Bold text</strong></p><ul><li>First item</li></ul><p>&lt;script&gt;window.blogInjected = true&lt;/script&gt;</p>",
            ),
          },
        ],
      };
      posts = [post];
      return route.fulfill({ status: 201, json: { post } });
    });
    await page.route("**/api/admin/blog/posts/*", (route) => {
      deletes++;
      if (failDelete) {
        failDelete = false;
        return route.fulfill({
          status: 503,
          json: { detail: "Please retry deletion" },
        });
      }
      posts = [];
      return route.fulfill({ json: { deleted: true } });
    });
    await page.goto("/");
    await page.locator(".account-trigger").click();
    await page.getByRole("menuitem", { name: "Admin dashboard" }).click();
    await page
      .getByRole("navigation", { name: "Admin navigation" })
      .getByRole("link", { name: "Manage blog" })
      .click();
    await page
      .getByLabel("Post title", { exact: true })
      .fill("A new gathering");
    await expect(page.getByLabel("Category", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Card color", { exact: true })).toHaveCount(0);
    await page
      .getByLabel("Summary", { exact: true })
      .fill("Ideas for a fun evening.");
    const content =
      "## Markdown heading\n\n**Bold text**\n\n- First item\n\n<script>window.blogInjected = true</script>";
    await page
      .getByRole("textbox", { name: "Body", exact: true })
      .fill(content);
    await page
      .getByRole("button", { name: "Publish post", exact: true })
      .click();
    await expect(page.getByRole("alert")).toHaveText("Please retry publishing");
    await expect(
      page.getByRole("textbox", { name: "Body", exact: true }),
    ).toHaveValue(content);
    await page
      .getByRole("button", { name: "Publish post", exact: true })
      .click();
    await expect(page.getByRole("status")).toHaveText("Published");
    expect(slugs[0]).toBe(slugs[1]);
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
    await page.screenshot({
      path: `../artifacts/blog-admin-${width}.png`,
      fullPage: true,
    });
    await page.getByRole("link", { name: "View post" }).click();
    await expect(
      page.getByRole("heading", { name: "A new gathering", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".blog-prose h2")).toHaveText("Markdown heading");
    await expect(page.locator(".blog-prose strong")).toHaveText("Bold text");
    await expect(page.locator(".blog-prose li")).toHaveText("First item");
    await expect(page.locator(".blog-prose script")).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".blog-prose h2")).toHaveText("Markdown heading");
    await expect(page.locator(".blog-prose strong")).toHaveText("Bold text");
    await expect(page.locator(".blog-prose li")).toHaveText("First item");
    await page.goto("/admin/blog");
    await page
      .getByRole("button", { name: "Delete post", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("A new gathering");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(deletes).toBe(0);
    await page
      .getByRole("button", { name: "Delete post", exact: true })
      .click();
    await dialog
      .getByRole("button", { name: "Confirm delete", exact: true })
      .click();
    await expect(dialog.getByRole("alert")).toHaveText("Please retry deletion");
    await dialog
      .getByRole("button", { name: "Confirm delete", exact: true })
      .click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("status")).toHaveText("Deleted");
    await expect(page.getByText("No posts yet", { exact: true })).toBeVisible();
    await page.goto(`/blog/${slugs[0]}`);
    await expect(
      page.getByRole("heading", { name: "This story isn't here yet." }),
    ).toBeVisible();
    await page.goto("/blog");
    await expect(page.getByText("No posts yet", { exact: true })).toBeVisible();
  });
}

test("normal accounts cannot access blog management", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: { id: "regular", nickname: "Friend", avatar_url: null },
        is_admin: false,
      },
    }),
  );
  await page.route("**/api/admin/blog/**", (route) => {
    requests++;
    return route.fulfill({ status: 403, json: { detail: "Forbidden" } });
  });
  await page.goto("/admin/blog");
  await expect(
    page.getByText("This account does not have administrator access."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish post" })).toHaveCount(
    0,
  );
  await page.locator(".account-trigger").click();
  await expect(
    page.getByRole("menuitem", { name: "Admin dashboard" }),
  ).toHaveCount(0);
  expect(requests).toBe(0);
});

test("public blog distinguishes a failed load from a missing article and allows retry", async ({
  page,
}) => {
  let fail = true;
  await page.route("**/api/blog/posts", (route) =>
    fail
      ? route.fulfill({ status: 503, json: { detail: "Blog unavailable" } })
      : route.fulfill({ json: { posts: [] } }),
  );
  await page.goto("/blog/missing");
  await expect(page.getByRole("alert")).toHaveText("Blog unavailable");
  await expect(
    page.getByRole("heading", { name: "This story isn't here yet." }),
  ).toHaveCount(0);
  fail = false;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "This story isn't here yet." }),
  ).toBeVisible();
});
