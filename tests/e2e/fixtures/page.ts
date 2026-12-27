import { expect, type Page } from "@playwright/test";

export async function expectNoOverflow(page: Page): Promise<void> {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
    `horizontal overflow on ${page.url()}`,
  ).toBe(true);
}

/** Click a piece, then its target. Works with either side at the bottom. */
export async function playMove(
  page: Page,
  from: string,
  to: string,
): Promise<void> {
  await page.locator(`[data-square="${from}"]`).click();
  await page.locator(`[data-square="${to}"]`).click();
}
