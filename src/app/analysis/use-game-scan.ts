"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { DEFAULT_ANALYSIS_DEPTH } from "@/analysis/worker-config";
import { useEngine } from "@/app/analysis/use-engine";
import { useViewer } from "@/components/viewer";
import { markGuestGameAnalyzed } from "@/lib/guest-games";
import { trpc } from "@/lib/trpc/react";

export interface ScannableGame {
  id: string;
  pgn: string;
  color: string | null;
}

export interface ScanProgress {
  done: number;
  total: number;
  failed: number;
}

/** Runs Stockfish over whole games in this browser and saves the measurements. */
export function useGameScan() {
  const { isGuest } = useViewer();
  const runEngine = useEngine();
  const { mutateAsync: save } = trpc.analysis.save.useMutation();
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [running, setRunning] = useState(false);
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);

  /** Resolves to the ids that were scanned. One bad game does not stop the others. */
  const scan = useCallback(
    async (games: readonly ScannableGame[]): Promise<string[]> => {
      const scanned: string[] = [];
      let failed = 0;
      setRunning(true);
      setProgress({ done: 0, total: games.length, failed });
      for (const game of games) {
        if (left.current) break;
        try {
          await runEngine(async (engine) => {
            const rawFeatures = await engine.analyzeGame(
              game.pgn,
              { depth: DEFAULT_ANALYSIS_DEPTH },
              { userColor: game.color === "b" ? "b" : "w" },
            );
            if (isGuest) {
              markGuestGameAnalyzed(game.id, rawFeatures);
            } else {
              await save({
                gameId: game.id,
                engineVersion: engine.engineVersion,
                depth: DEFAULT_ANALYSIS_DEPTH,
                rawFeatures,
              });
            }
          });
          scanned.push(game.id);
        } catch {
          failed += 1;
        }
        setProgress({ done: scanned.length, total: games.length, failed });
      }
      setRunning(false);
      return scanned;
    },
    [isGuest, runEngine, save],
  );

  return { scan, progress, running };
}
