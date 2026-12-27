import { describe, expect, it, vi } from "vitest";

import { createResultQueue, type ResultQueueState } from "@/lib/result-queue";

describe("result queue", () => {
  it("sends results one at a time, in order", async () => {
    const log: string[] = [];
    const queue = createResultQueue<string>(async (job) => {
      log.push(`start ${job}`);
      await Promise.resolve();
      log.push(`end ${job}`);
    }, vi.fn());
    queue.push("a");
    queue.push("b");
    await vi.waitFor(() => expect(log).toHaveLength(4));
    expect(log).toEqual(["start a", "end a", "start b", "end b"]);
  });

  it("keeps a failed result and sends the same one again on retry", async () => {
    const states: ResultQueueState[] = [];
    const failure = new Error("offline");
    const send = vi
      .fn<(job: string) => Promise<void>>()
      .mockRejectedValueOnce(failure)
      .mockResolvedValue(undefined);
    const queue = createResultQueue(send, (state) => states.push(state));

    queue.push("a");
    queue.push("b");
    await vi.waitFor(() =>
      expect(states.at(-1)).toEqual({ pending: 2, error: failure }),
    );
    expect(send).toHaveBeenCalledTimes(1);

    queue.retry();
    await vi.waitFor(() =>
      expect(states.at(-1)).toEqual({ pending: 0, error: null }),
    );
    expect(send.mock.calls.map(([job]) => job)).toEqual(["a", "a", "b"]);
  });
});
