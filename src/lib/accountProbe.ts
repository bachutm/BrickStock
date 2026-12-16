import {
  connectedAccountsStatus,
  testBricklinkConnection,
  testBrickowlConnection,
  testRebrickableConnection,
} from "./settingsApi";

export type AccountProbeId = "bricklink" | "rebrickable" | "brickowl";

export type AccountProbeRow = {
  id: AccountProbeId;
  ok: boolean;
  detail: string;
};

type ProbeState = { rows: AccountProbeRow[] } | null;

let state: ProbeState = null;
const listeners = new Set<(value: ProbeState) => void>();

export function publishAccountProbe(rows: AccountProbeRow[]) {
  state = { rows };
  listeners.forEach((listener) => listener(state));
}

export function subscribeAccountProbe(listener: (value: ProbeState) => void): () => void {
  listeners.add(listener);
  listener(state);
  return () => listeners.delete(listener);
}

let running = false;

export async function runAccountProbe(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const accounts = await connectedAccountsStatus();
    const jobs: Array<{
      id: AccountProbeId;
      connected: boolean;
      run: () => Promise<{ ok: boolean; detail: string }>;
    }> = [
      { id: "bricklink", connected: accounts.bricklink.connected, run: testBricklinkConnection },
      { id: "brickowl", connected: accounts.brickowl.connected, run: testBrickowlConnection },
      {
        id: "rebrickable",
        connected: accounts.rebrickable.connected,
        run: testRebrickableConnection,
      },
    ];
    const due = jobs.filter((job) => job.connected);
    if (due.length === 0) {
      publishAccountProbe([]);
      return;
    }
    const rows: AccountProbeRow[] = [];
    for (const job of due) {
      try {
        const result = await job.run();
        rows.push({ id: job.id, ok: result.ok, detail: result.detail });
      } catch (err) {
        rows.push({
          id: job.id,
          ok: false,
          detail: err instanceof Error ? err.message : String(err),
        });
      }
    }
    publishAccountProbe(rows);
  } catch {
    publishAccountProbe([]);
  } finally {
    running = false;
  }
}
