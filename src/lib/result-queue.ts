// Saves training results in order, in the background. A failed save stops the queue and
// keeps its place, so a retry sends the same request again and nothing is counted twice.

export interface ResultQueueState {
  pending: number;
  /** The error that stopped the queue. Null while it runs or after it empties. */
  error: unknown;
}

export interface ResultQueue<T> {
  push: (job: T) => void;
  retry: () => void;
}

export function createResultQueue<T>(
  send: (job: T) => Promise<unknown>,
  onChange: (state: ResultQueueState) => void,
): ResultQueue<T> {
  const jobs: T[] = [];
  let running = false;

  async function run() {
    if (running) return;
    running = true;
    let error: unknown = null;
    while (jobs.length > 0 && error === null) {
      onChange({ pending: jobs.length, error: null });
      try {
        await send(jobs[0]!);
        jobs.shift();
      } catch (cause) {
        error = cause ?? new Error("The result was not saved.");
      }
    }
    running = false;
    onChange({ pending: jobs.length, error });
  }

  return {
    push(job) {
      jobs.push(job);
      void run();
    },
    retry: () => void run(),
  };
}
