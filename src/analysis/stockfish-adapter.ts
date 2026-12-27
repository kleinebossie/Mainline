// StockfishAnalysisEngine — the browser implementation of AnalysisEngineAdapter (§6.5).
//
// It runs entirely CLIENT-SIDE (zero server compute, §12): the vendored single-file
// engine (`/stockfish/stockfish-18-lite[-single].js`, provisioned by setup:stockfish) IS
// a Web Worker, so we spawn it directly and speak UCI to it. Loading it same-origin from
// public/ keeps it within the COOP/COEP cross-origin isolation the multi-thread build
// needs (next.config.mjs). The thread/fallback choice is the pure resolveThreadPlan.
//
// DEVIATION FROM §4 (documented): BUILD.md §4 sketches a separate `stockfish.worker.ts`
// host. The nmrugg build already ships the engine AS the worker, so a hand-written wrapper
// worker would only add bundler risk (Next worker bundling) for no behavioural gain. The
// "Web Worker host" role is therefore the vendored engine worker + this adapter's UCI
// bridge; UCI line-parsing (trivial string work) runs on the main thread, the search runs
// in the worker. All M5 DoD items (client-side, raw-only, graceful fallback, zero server
// compute) hold.
//
// Emits RAW features only (L1) — it delegates all feature math to the pure extractFeatures.

import { Chess } from "chess.js";

import type {
  AnalysisEngineAdapter,
  AnalysisLimit,
  AnalyzeGameContext,
  EvalLine,
  EvalResult,
} from "@/analysis/engine-adapter";
import { extractFeatures, type PositionEval } from "@/analysis/features";
import type { RawGameFeatures } from "@/lib/raw-features";
import {
  DEFAULT_ANALYSIS_DEPTH,
  readThreadEnv,
  resolveThreadPlan,
  type ThreadPlan,
} from "@/analysis/worker-config";

// Infrastructure bounds (§6.5: bound depth/movetime; keep the UI responsive). Not science.
const ENGINE_BASE = "/stockfish";
const DEFAULT_HASH_MB = 16;
const UCI_TIMEOUT_MS = 30_000;

type Line = string;
type Listener = (line: Line) => void;

export class StockfishAnalysisEngine implements AnalysisEngineAdapter {
  private worker: Worker | null = null;
  private readonly plan: ThreadPlan;
  private readonly listeners = new Set<Listener>();
  private readonly rejectPending = new Set<(error: Error) => void>();
  private ready = false;

  constructor(plan?: ThreadPlan) {
    this.plan = plan ?? resolveThreadPlan(readThreadEnv());
  }

  /** Provenance string persisted on AnalysisResult.engineVersion. */
  get engineVersion(): string {
    return this.plan.singleThreaded
      ? "stockfish-18-lite-single"
      : "stockfish-18-lite";
  }

  get singleThreaded(): boolean {
    return this.plan.singleThreaded;
  }

  async init(
    opts: { threads: number; hashMb: number } = {
      threads: this.plan.threads,
      hashMb: DEFAULT_HASH_MB,
    },
  ): Promise<void> {
    if (this.worker) return;
    const worker = new Worker(`${ENGINE_BASE}/${this.plan.engineFile}`);
    this.worker = worker;
    worker.onerror = () => {
      // Fail fast: a dead worker would otherwise cost one full timeout per position.
      const error = new Error("The Stockfish worker stopped.");
      const rejects = [...this.rejectPending];
      this.dispose();
      for (const reject of rejects) reject(error);
    };
    worker.onmessage = (e: MessageEvent) => {
      // nmrugg builds post the UCI line as a string; be defensive about {data} shapes.
      const line: string =
        typeof e.data === "string"
          ? e.data
          : String((e.data as { data?: unknown })?.data ?? e.data ?? "");
      for (const l of [...this.listeners]) l(line);
    };

    try {
      await this.waitFor("uci", (l) => l.startsWith("uciok"));
      if (!this.plan.singleThreaded) {
        this.post(`setoption name Threads value ${Math.max(1, opts.threads)}`);
      }
      this.post(`setoption name Hash value ${Math.max(1, opts.hashMb)}`);
      await this.waitFor("isready", (l) => l.startsWith("readyok"));
      this.ready = true;
    } catch (err) {
      this.dispose();
      throw err;
    }
  }

  async analyzePosition(
    fen: string,
    limit: AnalysisLimit = {},
  ): Promise<EvalResult> {
    await this.ensureReady();
    this.post(`position fen ${fen}`);

    let cp: number | null = null;
    let mate: number | null = null;
    let depth = 0;
    const go = limit.movetimeMs
      ? `go movetime ${limit.movetimeMs}`
      : `go depth ${limit.depth ?? DEFAULT_ANALYSIS_DEPTH}`;

    return this.run(go, (line, resolve) => {
      if (line.startsWith("info") && line.includes(" score ")) {
        const d = line.match(/ depth (\d+)/);
        if (d) depth = Number(d[1]);
        const m = line.match(/ score mate (-?\d+)/);
        const c = line.match(/ score cp (-?\d+)/);
        if (m) {
          mate = Number(m[1]);
          cp = null;
        } else if (c) {
          cp = Number(c[1]);
          mate = null;
        }
      } else if (line.startsWith("bestmove")) {
        const bm = line.match(/^bestmove (\S+)/);
        resolve({
          // scoreCp stays a number for consumers; mate carries the real signal when set.
          scoreCp: cp ?? 0,
          mate,
          bestMove: bm ? bm[1] : undefined,
          depth,
        });
      }
    });
  }

  async analyzeLines(
    fen: string,
    limit: AnalysisLimit = {},
  ): Promise<EvalLine[]> {
    // Stockfish sends no line for a finished game, so score it from the rules.
    const position = new Chess(fen);
    if (position.isCheckmate()) {
      return [{ rank: 1, depth: 0, scoreCp: 0, mate: 0, pv: [] }];
    }
    if (position.isGameOver()) {
      return [{ rank: 1, depth: 0, scoreCp: 0, mate: null, pv: [] }];
    }
    await this.ensureReady();
    const multiPv = Math.max(1, Math.floor(limit.multiPv ?? 1));
    this.post(`setoption name MultiPV value ${multiPv}`);
    this.post(`position fen ${fen}`);
    const go = limit.movetimeMs
      ? `go movetime ${limit.movetimeMs}`
      : `go depth ${limit.depth ?? DEFAULT_ANALYSIS_DEPTH}`;

    // Keep the deepest info line seen for each MultiPV rank; resolve on `bestmove`.
    const byRank = new Map<number, EvalLine>();
    try {
      return await this.run<EvalLine[]>(go, (line, resolve) => {
        if (
          line.startsWith("info") &&
          line.includes(" score ") &&
          line.includes(" pv ")
        ) {
          const rankM = line.match(/ multipv (\d+)/);
          const rank = rankM ? Number(rankM[1]) : 1;
          const dM = line.match(/ depth (\d+)/);
          const mM = line.match(/ score mate (-?\d+)/);
          const cM = line.match(/ score cp (-?\d+)/);
          const pvM = line.match(/ pv (.+)$/);
          byRank.set(rank, {
            rank,
            depth: dM ? Number(dM[1]) : 0,
            scoreCp: cM ? Number(cM[1]) : 0,
            mate: mM ? Number(mM[1]) : null,
            pv: pvM ? pvM[1]!.trim().split(/\s+/) : [],
          });
        } else if (line.startsWith("bestmove")) {
          resolve([...byRank.values()].sort((a, b) => a.rank - b.rank));
        }
      });
    } finally {
      // Restore single-line search so later analyzePosition() calls are unaffected.
      this.post(`setoption name MultiPV value 1`);
    }
  }

  async analyzeGame(
    pgn: string,
    limit: AnalysisLimit = {},
    ctx: AnalyzeGameContext,
  ): Promise<RawGameFeatures> {
    await this.ensureReady();
    const chess = new Chess();
    try {
      chess.loadPgn(pgn);
    } catch (e) {
      console.warn(
        "stockfish-adapter analyzeGame loadPgn failed, using partial history:",
        e,
      );
    }
    const moves = chess.history({ verbose: true });

    // Positions p0..pN, aligned to what extractFeatures expects.
    const fens: string[] = [moves.length > 0 ? moves[0]!.before : chess.fen()];
    for (const m of moves) fens.push(m.after);

    const evals: PositionEval[] = [];
    for (const fen of fens) {
      const probe = new Chess(fen);
      if (probe.isGameOver()) {
        // Don't query a terminal position (engine returns "bestmove (none)"): synthesize.
        evals.push(
          probe.isCheckmate() ? { cp: null, mate: 0 } : { cp: 0, mate: null },
        );
        continue;
      }
      // An engine failure must fail the scan. A neutral score here would save the rest of
      // the game as flawless.
      const r = await this.analyzePosition(fen, limit);
      evals.push({ cp: r.mate !== null ? null : r.scoreCp, mate: r.mate });
    }

    return extractFeatures({ pgn, evals, userColor: ctx.userColor });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.listeners.clear();
    this.rejectPending.clear();
    this.ready = false;
  }

  // --- UCI plumbing ---

  private post(cmd: string): void {
    this.worker?.postMessage(cmd);
  }

  private async ensureReady(): Promise<void> {
    if (!this.ready) await this.init();
  }

  /** Send a command and resolve once `done(line)` is true (with a hard timeout). */
  private waitFor(cmd: string, done: (line: Line) => boolean): Promise<void> {
    return this.run<void>(cmd, (line, resolve) => {
      if (done(line)) resolve();
    });
  }

  /** Send a `go` command and drive a per-line handler until it resolves a value. */
  private run<T>(
    cmd: string,
    handle: (line: Line, resolve: (value: T) => void) => void,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const cleanUp = () => {
        clearTimeout(timer);
        this.listeners.delete(listener);
        this.rejectPending.delete(fail);
      };
      const fail = (error: Error) => {
        cleanUp();
        reject(error);
      };
      const listener: Listener = (line) =>
        handle(line, (value) => {
          cleanUp();
          resolve(value);
        });
      const timer = setTimeout(
        () => fail(new Error(`Stockfish timed out during "${cmd}"`)),
        UCI_TIMEOUT_MS,
      );
      this.listeners.add(listener);
      this.rejectPending.add(fail);
      this.post(cmd);
    });
  }
}
