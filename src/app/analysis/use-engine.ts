"use client";

import { useCallback, useEffect, useRef } from "react";

type Engine = import("@/analysis").StockfishAnalysisEngine;

/** One Stockfish worker for this component. It loads on first use and runs one job at a time. */
export function useEngine() {
  const engine = useRef<Promise<Engine> | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const dispose = useCallback(() => {
    void engine.current?.then(
      (loaded) => loaded.dispose(),
      () => undefined,
    );
    engine.current = null;
    // A stopped worker never answers, so nothing may wait for its last job.
    queue.current = Promise.resolve();
  }, []);
  useEffect(() => dispose, [dispose]);

  return useCallback(
    <T>(job: (engine: Engine) => Promise<T>): Promise<T> => {
      const run = queue.current.then(async () => {
        engine.current ??= import("@/analysis").then(
          async ({ StockfishAnalysisEngine }) => {
            const loaded = new StockfishAnalysisEngine();
            await loaded.init();
            return loaded;
          },
        );
        const starting = engine.current;
        try {
          return await job(await starting);
        } catch (error) {
          // Start with a new worker next time. This one may be stuck.
          if (engine.current === starting) dispose();
          throw error;
        }
      });
      queue.current = run.catch(() => undefined);
      return run;
    },
    [dispose],
  );
}
