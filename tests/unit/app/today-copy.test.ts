import { describe, expect, it } from "vitest";

import {
  isClosedItem,
  itemSummary,
  minutesLabel,
  savesItself,
} from "@/app/today/today-copy";
import { loadMethodology } from "@/methodology";
import type { TodayItem } from "@/server/program";

const item = (overrides: Partial<TodayItem>) =>
  ({
    activityType: "puzzle_theme",
    delivery: "internal",
    params: {},
    reviewThemes: [],
    status: "pending",
    ...overrides,
  }) as TodayItem;

describe("Today copy", () => {
  it("rounds minutes and never shows zero", () => {
    expect(minutesLabel(null)).toBe("");
    expect(minutesLabel(0.2)).toBe("1 min");
    expect(minutesLabel(14.6)).toBe("15 min");
  });

  it("describes every activity and names the themes of a review", () => {
    for (const { activityType } of loadMethodology().activities) {
      expect(itemSummary(item({ activityType })).length).toBeGreaterThan(10);
    }
    expect(
      itemSummary(
        item({ activityType: "spaced_review", reviewThemes: ["Fork", "Pin"] }),
      ),
    ).toContain("Fork, Pin");
  });

  it("asks for a manual mark only when no trainer saves the work", () => {
    expect(savesItself(item({}))).toBe(true);
    expect(savesItself(item({ delivery: "external" }))).toBe(false);
    expect(savesItself(item({ activityType: "book" }))).toBe(false);
    expect(isClosedItem(item({ status: "skipped" }))).toBe(true);
    expect(isClosedItem(item({}))).toBe(false);
  });
});
