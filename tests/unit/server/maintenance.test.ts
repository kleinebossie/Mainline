import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

import { fixedClock } from "@/lib/clock";
import {
  enqueueDailyWork,
  pruneOperationalRows,
  retryFailedJob,
} from "@/server/maintenance";

describe("daily job queue", () => {
  it("prunes old successful and failed job rows", async () => {
    const deleteJobs = vi.fn().mockResolvedValue({ count: 4 });
    const db = {
      apiCallBudget: {
        deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
      jobRun: { deleteMany: deleteJobs },
    };

    await expect(
      pruneOperationalRows(
        db as never,
        fixedClock(Date.parse("2026-07-16T12:00:00.000Z")),
      ),
    ).resolves.toEqual({ prunedBudgetBuckets: 2, prunedJobRuns: 4 });
    expect(deleteJobs).toHaveBeenCalledWith({
      where: {
        status: { in: ["success", "error"] },
        createdAt: { lt: new Date("2026-06-16T00:00:00.000Z") },
      },
    });
  });

  it("persists every user's local jobs and every connection import in one batch", async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 5 });
    const db = {
      user: {
        findMany: vi.fn().mockResolvedValue([{ id: "u1" }, { id: "u2" }]),
      },
      platformConnection: {
        findMany: vi.fn().mockResolvedValue([{ id: "c1", userId: "u1" }]),
      },
      accountPurgeLedger: { findMany: vi.fn().mockResolvedValue([]) },
      jobRun: { createMany, findMany: vi.fn().mockResolvedValue([]) },
      $transaction: (work: (tx: unknown) => unknown) => work(db),
    };

    await expect(
      enqueueDailyWork(
        db as never,
        fixedClock(Date.parse("2026-07-11T12:00:00.000Z")),
      ),
    ).resolves.toEqual({ users: 2, connections: 1, enqueued: 5 });
    const jobs = createMany.mock.calls[0]?.[0].data as {
      kind: string;
      key: string;
      status: string;
      attempt: number;
    }[];
    expect(jobs).toHaveLength(5);
    expect(jobs.map((job) => job.kind)).toEqual([
      "daily_adaptation",
      "day_missed",
      "daily_adaptation",
      "day_missed",
      "import_sync",
    ]);
    expect(
      jobs.every((job) => job.status === "queued" && job.attempt === 0),
    ).toBe(true);
    expect(createMany.mock.calls[0]?.[0].skipDuplicates).toBe(true);
  });

  it("leaves out idle users and connections with an unfinished import", async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 0 });
    const findUsers = vi.fn().mockResolvedValue([]);
    const db = {
      user: { findMany: findUsers },
      platformConnection: {
        findMany: vi.fn().mockResolvedValue([
          { id: "c1", userId: "u1" },
          { id: "c2", userId: "u2" },
        ]),
      },
      accountPurgeLedger: { findMany: vi.fn().mockResolvedValue([]) },
      jobRun: {
        createMany,
        findMany: vi
          .fn()
          .mockResolvedValue([{ key: "import_sync:daily:2026-07-10:c1" }]),
      },
      $transaction: (work: (tx: unknown) => unknown) => work(db),
    };

    await enqueueDailyWork(
      db as never,
      fixedClock(Date.parse("2026-07-11T12:00:00.000Z")),
    );

    expect(JSON.stringify(findUsers.mock.calls)).toContain(
      "2026-06-11T00:00:00.000Z",
    );
    expect(
      createMany.mock.calls[0]?.[0].data.map((job: { key: string }) => job.key),
    ).toEqual(["import_sync:daily:2026-07-11:c2"]);
  });

  it("re-enqueues every incomplete purge ledger for recovery", async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 1 });
    const db = {
      user: { findMany: vi.fn().mockResolvedValue([]) },
      platformConnection: { findMany: vi.fn().mockResolvedValue([]) },
      accountPurgeLedger: {
        findMany: vi.fn().mockResolvedValue([{ token: "opaque" }]),
      },
      jobRun: { createMany, findMany: vi.fn().mockResolvedValue([]) },
      $transaction: (work: (tx: unknown) => unknown) => work(db),
    };

    await expect(
      enqueueDailyWork(db as never, fixedClock(1000)),
    ).resolves.toEqual({ users: 0, connections: 0, enqueued: 1 });
    expect(createMany.mock.calls[0]?.[0].data).toEqual([
      expect.objectContaining({
        kind: "account_purge",
        key: "account_purge:opaque",
        status: "queued",
        attempt: 0,
      }),
    ]);
  });

  it("dispatches a queued account purge through retry recovery", async () => {
    const uniqueConflict = new Prisma.PrismaClientKnownRequestError(
      "Unique constraint",
      { code: "P2002", clientVersion: "test" },
    );
    const tx = {
      user: { findUnique: vi.fn().mockResolvedValue(null) },
      accountPurgeLedger: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const findUnique = vi
      .fn()
      .mockResolvedValueOnce({
        kind: "account_purge",
        key: "account_purge:opaque",
        status: "queued",
        attempt: 0,
        lockedUntil: null,
      })
      .mockResolvedValueOnce({
        status: "queued",
        attempt: 0,
        lockedUntil: null,
      });
    const db = {
      jobRun: {
        findUnique,
        create: vi.fn().mockRejectedValue(uniqueConflict),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      accountPurgeLedger: {
        findUnique: vi.fn().mockResolvedValue({ completedAt: null }),
      },
      $transaction: (run: (value: typeof tx) => unknown) => run(tx),
    };

    await expect(
      retryFailedJob(db as never, "job-id", fixedClock(5000)),
    ).resolves.toEqual({ state: "completed", kind: "account_purge" });
    expect(findUnique).toHaveBeenNthCalledWith(1, {
      where: { id: "job-id" },
      select: {
        kind: true,
        key: true,
        status: true,
        attempt: true,
        lockedUntil: true,
      },
    });
    expect(db.jobRun.deleteMany).toHaveBeenCalledWith({
      where: { key: "account_purge:opaque" },
    });
  });

  it("removes an orphaned retryable import job after disconnect", async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const db = {
      jobRun: {
        findUnique: vi.fn().mockResolvedValue({
          kind: "import_sync",
          key: "import_sync:daily:2026-07-18:gone-connection",
          status: "error",
          attempt: 3,
          lockedUntil: null,
        }),
        deleteMany,
      },
      platformConnection: { findUnique: vi.fn().mockResolvedValue(null) },
    };

    await expect(
      retryFailedJob(db as never, "orphan", fixedClock(5_000)),
    ).resolves.toEqual({
      state: "completed",
      kind: "import_sync",
      imported: 0,
    });
    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        id: "orphan",
        key: "import_sync:daily:2026-07-18:gone-connection",
        attempt: 3,
        OR: [
          { status: { in: ["queued", "error"] } },
          {
            status: "running",
            lockedUntil: { lte: new Date(5_000) },
          },
        ],
      },
    });
  });
});
