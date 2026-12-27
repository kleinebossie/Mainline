import { randomUUID } from "node:crypto";

import { PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";

import { expectNoOverflow, playMove } from "./fixtures/page";
import { requireDisposablePlaywrightDatabaseUrl } from "./setup/database";

const STORAGE_KEY = "mainline_guest_session_data";
const nav = (page: Page) =>
  page.getByRole("navigation", { name: "Primary navigation" });

const stored = (page: Page) =>
  page.evaluate(
    (key) => JSON.parse(window.localStorage.getItem(key) ?? "null"),
    STORAGE_KEY,
  );

/** Answer the setup questions the way a new visitor does. */
async function setUp(page: Page) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "30 minutes" }).click();
  await page.getByRole("button", { name: /^Rapid/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/step=account$/);
  await expect(page.locator("#lichess-username")).toBeVisible();
}

test("a visitor goes from setup to a planned session", async ({ page }) => {
  await setUp(page);
  await page.goto("/today");
  const blocks = page.locator("main ol > li");
  await expect(blocks.first()).toBeVisible();

  const session = await stored(page);
  expect(session.constraints.minutesPerDay).toBe(30);
  expect(session.constraints.formatPrefs.formats).toEqual(["rapid"]);
  const minutes = session.program.items.reduce(
    (sum: number, item: { estMinutes: number }) => sum + item.estMinutes,
    0,
  );
  expect(minutes).toBeGreaterThan(0);
  expect(minutes).toBeLessThanOrEqual(30);

  // The landing page now sends this visitor back to the plan.
  await page.goto("/");
  await expect(page).toHaveURL(/\/today$/);
});

test("skipping a block, undoing it, and changing the time keep the plan consistent", async ({
  page,
}) => {
  await page.goto("/today");
  const first = page.locator("main ol > li").first();
  await expect(first).toBeVisible();
  const more = first.getByRole("button", { name: /^More for/ });

  await more.click();
  await page.getByRole("menuitem", { name: "Skip", exact: true }).click();
  await expect
    .poll(async () => (await stored(page)).program.items[0].status)
    .toBe("skipped");
  await more.click();
  await page.getByRole("menuitem", { name: "Undo skip" }).click();
  await expect
    .poll(async () => (await stored(page)).program.items[0].status)
    .toBe("pending");

  await page.getByRole("button", { name: "Change time" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "45", exact: true })
    .click();
  await page.getByRole("dialog").locator('button[type="submit"]').click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const session = await stored(page);
  expect(session.constraints.minutesPerDay).toBe(45);
  expect(session.planStale).toBe(false);
});

test("a visitor trains a block, and the result counts", async ({ page }) => {
  const db = new PrismaClient({
    datasourceUrl: requireDisposablePlaywrightDatabaseUrl(),
  });
  const theme = `guest-${randomUUID()}`;
  const puzzleId = `${theme}-1`;
  await db.lichessPuzzle.create({
    data: {
      puzzleId,
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      moves: "e2e4 c7c5",
      rating: 1500,
      ratingDeviation: 70,
      popularity: 100,
      nbPlays: 100,
      themes: [theme],
      openingTags: [],
    },
  });

  try {
    await page.goto("/today");
    await expect(page.locator("main ol > li").first()).toBeVisible();
    // Point the first block at the puzzle above. The planner picks themes by itself.
    const itemId = await page.evaluate(
      ({ key, theme }) => {
        const session = JSON.parse(window.localStorage.getItem(key)!);
        const [item] = session.program.items;
        Object.assign(item, {
          activityType: "puzzle_theme",
          params: { theme, track: "pattern", targetRating: 1500, count: 1 },
          dueItemRefs: [],
          delivery: "internal",
          url: `/train/${item.id}`,
        });
        window.localStorage.setItem(key, JSON.stringify(session));
        return item.id as string;
      },
      { key: STORAGE_KEY, theme },
    );

    await page.goto(`/train/${itemId}`);
    // The button turns on when it is the visitor's move.
    const ready = page.getByRole("button", { name: "Show solution" });
    await expect(ready).toBeEnabled();
    // A wrong move first: it is taken back, and the position returns at the end.
    await playMove(page, "a7", "a6");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Not that move",
    );
    await expect(ready).toBeEnabled();
    await playMove(page, "c7", "c5");
    await page.getByRole("button", { name: "Next" }).click();
    await expect(ready).toBeEnabled();
    await playMove(page, "c7", "c5");
    await page.getByRole("button", { name: "Finish block" }).click();

    await expect
      .poll(async () => {
        const session = await stored(page);
        return session.program.items.find(
          (item: { id: string }) => item.id === itemId,
        ).status;
      })
      .toBe("done");
    const { activityEvents } = await stored(page);
    expect(
      activityEvents.filter(
        (event: { type: string }) => event.type === "puzzle_attempt",
      ),
    ).toMatchObject([{ payload: { ref: puzzleId, correct: false } }]);
  } finally {
    await db.lichessPuzzle.deleteMany({ where: { puzzleId } });
    await db.$disconnect();
  }
});

test("a pasted game is scanned by Stockfish and its mistake is replayed", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/analysis");
  await page.locator("main button").last().click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("PGN text").fill(`[White "Rival"]
[Black "Visitor"]
[Result "1-0"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0`);
  await sheet.getByRole("button", { name: "Continue" }).click();
  await sheet.getByRole("button", { name: /Visitor/ }).click();
  await sheet.getByRole("button", { name: "Add game" }).click();
  await expect(sheet).toBeHidden();

  await page.locator('main a[href^="/analysis/"]').first().click();
  // Stockfish reads the whole game in the browser before the question appears.
  await expect(page.locator("#reflection")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /^Replay/ }).click();

  // 3...Nf6 allowed mate in one. 3...g6 stops it.
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Nf6");
  await expect(page.getByText("You are black.")).toBeVisible({
    timeout: 30_000,
  });
  await playMove(page, "g7", "g6");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("g6", {
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "Finish review" }).click();
  await expect(
    page.locator("main").getByRole("link", { name: "Back to Analysis" }),
  ).toBeVisible();

  const { activityEvents } = await stored(page);
  expect(activityEvents.at(-1)).toMatchObject({ type: "game_analysed" });
});

for (const viewport of [
  { name: "phone", width: 390, height: 844 },
  { name: "desktop", width: 1280, height: 800 },
]) {
  test(`every section works on a ${viewport.name}`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize(viewport);
    await page.goto("/today");
    const phone = page.getByRole("navigation", { name: "Mobile navigation" });
    await expect(nav(page)).toBeVisible({
      visible: viewport.name === "desktop",
    });
    await expect(phone).toBeVisible({ visible: viewport.name === "phone" });

    const tabs = viewport.name === "phone" ? phone : nav(page);
    for (const name of ["Analysis", "Library", "Progress", "Today"]) {
      await tabs.getByRole("link", { name }).click();
      await expect(page).toHaveURL(new RegExp(`/${name.toLowerCase()}$`));
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      await expectNoOverflow(page);
    }
    await page.goto("/settings");
    await expect(
      page.getByRole("heading", { level: 1, name: "Settings" }),
    ).toBeVisible();
    await expectNoOverflow(page);
    expect(errors).toEqual([]);
  });
}

test("a recommendation explains itself, and the theme can change", async ({
  page,
}) => {
  await page.goto("/today");
  await page
    .locator("main ol > li")
    .first()
    .getByRole("button", { name: /^More for/ })
    .click();
  await page.getByRole("menuitem", { name: "Why this?" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("Source:");
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  for (const theme of ["Dark", "Light"]) {
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: theme, exact: true }).click();
    await expect(page.locator("html")).toHaveClass(
      new RegExp(theme.toLowerCase()),
    );
  }
});
