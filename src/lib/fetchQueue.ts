import { invoke } from "@tauri-apps/api/core";
import { guardBulkFetch } from "./apiQuotaGuard";

export type FetchJobKind = "prices" | "photos" | "sku";

export type FetchJob = {
  id: string;
  kind: FetchJobKind;
  label: string;
  run: () => Promise<void>;
  done: (err?: unknown) => void;
};

type Listener = (state: FetchQueueState) => void;

export type FetchQueueState = {
  current: FetchJob | null;
  pending: FetchJob[];
  cancelling: boolean;
};

let seq = 0;
let current: FetchJob | null = null;
let pending: FetchJob[] = [];
let cancelling = false;
let running = false;
const listeners = new Set<Listener>();

function snapshot(): FetchQueueState {
  return {
    current,
    pending: pending.map(({ id, kind, label, run, done }) => ({ id, kind, label, run, done })),
    cancelling,
  };
}

function emit(): void {
  const state = snapshot();
  for (const listener of listeners) listener(state);
}

export function subscribeFetchQueue(listener: Listener): () => void {
  listeners.add(listener);
  listener(snapshot());
  return () => {
    listeners.delete(listener);
  };
}

export async function clearApiCancel(): Promise<void> {
  await invoke("clear_api_cancel");
}

export async function requestApiCancel(): Promise<void> {
  cancelling = true;
  const dropped = pending.splice(0);
  for (const job of dropped) job.done();
  emit();
  await invoke("request_api_cancel");
}

/** Wrzuć job do kolejki. Promise kończy się po wykonaniu / anulowaniu. */
export function enqueueFetchJob(
  kind: FetchJobKind,
  label: string,
  run: () => Promise<void>,
): Promise<void> {
  seq += 1;
  const id = `fetch-${seq}`;
  return new Promise<void>((resolve) => {
    pending.push({
      id,
      kind,
      label,
      run,
      done: () => resolve(),
    });
    emit();
    void pump();
  });
}

export type FetchBatchResult = "ran" | "queued" | "cancelled";

/** Nowa sesja: czyści cancel i kolejkuje joby po kolei. */
export async function enqueueFetchBatch(
  jobs: Array<{ kind: FetchJobKind; label: string; run: () => Promise<void> }>,
  opts?: { skipCap?: boolean },
): Promise<FetchBatchResult> {
  if (!opts?.skipCap) {
    const decision = await guardBulkFetch(jobs.map((job) => job.kind));
    if (decision !== "continue") {
      return decision === "queue" ? "queued" : "cancelled";
    }
  }
  await clearApiCancel();
  cancelling = false;
  await Promise.all(jobs.map((job) => enqueueFetchJob(job.kind, job.label, job.run)));
  return "ran";
}

async function pump(): Promise<void> {
  if (running) return;
  running = true;
  try {
    while (pending.length > 0) {
      if (cancelling) {
        const dropped = pending.splice(0);
        for (const job of dropped) job.done();
        break;
      }
      const job = pending.shift()!;
      current = job;
      emit();
      try {
        await job.run();
        job.done();
      } catch (err) {
        job.done(err);
      }
      current = null;
      emit();
    }
  } finally {
    running = false;
    current = null;
    if (cancelling) {
      cancelling = false;
      await clearApiCancel().catch(() => undefined);
    }
    emit();
  }
}
