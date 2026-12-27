import { describe, expect, it } from "vitest";

import { consumeGuestCall } from "@/server/guest-rate-limit";

describe("guest rate limit", () => {
  it("blocks one address after its allowance and frees it when the window ends", () => {
    const calls = Array.from({ length: 41 }, () =>
      consumeGuestCall("203.0.113.1", "platform", 0),
    );
    expect(calls.filter(Boolean)).toHaveLength(40);
    expect(calls.at(-1)).toBe(false);
    expect(consumeGuestCall("203.0.113.2", "platform", 0)).toBe(true);
    expect(consumeGuestCall("203.0.113.1", "compute", 0)).toBe(true);
    expect(consumeGuestCall("203.0.113.1", "platform", 10 * 60_000)).toBe(true);
  });
});
