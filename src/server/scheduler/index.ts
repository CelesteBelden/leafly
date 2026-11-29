/**
 * Runs recurring jobs such as the hourly Sync. Locally that is an in-process timer while the
 * server runs; in the cloud it would be Vercel Cron and Plaid webhooks (docs/plan.md).
 */
export interface Scheduler {
  /** Runs `task` every `intervalMs`, skipping a tick while the previous run is still going. Returns a stop function. */
  every(name: string, intervalMs: number, task: () => Promise<void>): () => void;
}

export class InProcessScheduler implements Scheduler {
  every(name: string, intervalMs: number, task: () => Promise<void>): () => void {
    let running = false;
    const timer = setInterval(async () => {
      if (running) return;
      running = true;
      try {
        await task();
      } catch (e) {
        console.error(`[scheduler] ${name} failed`, e);
      } finally {
        running = false;
      }
    }, intervalMs);
    timer.unref?.();
    return () => clearInterval(timer);
  }
}

let scheduler: Scheduler | undefined;

export function getScheduler(): Scheduler {
  scheduler ??= new InProcessScheduler();
  return scheduler;
}
