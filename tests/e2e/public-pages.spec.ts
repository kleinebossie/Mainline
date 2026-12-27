import { expect, test } from "@playwright/test";

import { expectNoOverflow, playMove } from "./fixtures/page";

const PUBLIC_PAGES = [
  "/",
  "/about",
  "/training-plan",
  "/training-plan/1200-1600",
  "/signin",
];

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]) {
  test(`public pages render at ${viewport.width}px without errors`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize(viewport);
    for (const path of PUBLIC_PAGES) {
      await page.goto(path);
      await expect(page).toHaveURL(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expectNoOverflow(page);
    }
    expect(errors).toEqual([]);
  });
}

test("the landing page offers a playable puzzle and a username search", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("textbox", { name: "Your username" }),
  ).toBeVisible();

  // Black's rook move plays first. Then White gives the check that starts the mate.
  const board = page.locator('[id^="landing-puzzle"]').first();
  await expect(board).toBeVisible();
  await expect(page.locator('[data-square="b8"] svg')).toHaveCount(0);
  await playMove(page, "h5", "e8");
  await expect(page.locator('[data-square="e8"] svg')).toBeVisible();
});

test("a username that does not exist gets an answer next to the field", async ({
  page,
}) => {
  await page.route("**/api/trpc/connections.add**", (route) =>
    route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify([
        {
          error: {
            json: {
              message: "No such account.",
              code: -32004,
              data: { code: "NOT_FOUND", httpStatus: 404 },
            },
          },
        },
      ]),
    }),
  );
  await page.goto("/");
  const username = page.getByRole("textbox", { name: "Your username" });
  await username.fill("nobody");
  await username.press("Enter");
  await expect(page.locator("#username-error")).toHaveText("No such account.");
  await expect(username).toHaveAttribute("aria-invalid", "true");
  await expect(username).toBeEnabled();
});

test("training plans are linked, explained, and in the sitemap", async ({
  page,
  request,
}) => {
  await page.goto("/training-plan");
  const links = page.locator('main a[href^="/training-plan/"]');
  await expect(links).toHaveCount(6);
  await links.first().click();
  await expect(page).toHaveURL(/\/training-plan\/under-800$/);

  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("/training-plan/1200-1600");
  expect(sitemap).not.toContain("/today");
  expect((await request.get("/training-plan/9000")).status()).toBe(404);
});

test("old addresses still lead somewhere useful", async ({ page }) => {
  for (const [from, to] of [
    ["/connections", /\/settings#accounts$/],
    ["/onboarding/constraints", /\/onboarding$/],
    ["/onboarding/reveal", /\/today$/],
    ["/train", /\/today$/],
  ] as const) {
    await page.goto(from);
    await expect(page).toHaveURL(to);
  }
});

test("sign-in names the failure and answers the click at once", async ({
  page,
}) => {
  await page.goto("/signin?error=AccessDenied");
  await expect(
    page.getByRole("alert").filter({ hasText: /another account/i }),
  ).toBeVisible();

  await page.route("**/*", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await route.abort();
  });
  const submit = page.locator('button[name="provider"][value="lichess"]');
  await submit.click({ noWaitAfter: true });
  await expect(submit).toHaveText("Opening Lichess…", { timeout: 500 });
});
