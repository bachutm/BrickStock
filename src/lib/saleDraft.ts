import { activeProfile } from "./profilesApi";

export type PlannedSale<T> = {
  id: string;
  savedAt: string;
  draft: T;
  saleStep: number;
};

async function draftKey(): Promise<string> {
  const profile = await activeProfile();
  return `lego-warehouse-sale-draft-${profile?.id ?? "none"}`;
}

function parseList<T>(raw: string | null): PlannedSale<T>[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (row): row is PlannedSale<T> =>
          Boolean(row && typeof row === "object" && "draft" in row && "id" in row),
      );
    }
    if (parsed && typeof parsed === "object" && "draft" in parsed) {
      const legacy = parsed as { draft: T; saleStep?: number };
      return [
        {
          id: "legacy",
          savedAt: new Date().toISOString(),
          draft: legacy.draft,
          saleStep: legacy.saleStep ?? 0,
        },
      ];
    }
  } catch {
    return [];
  }
  return [];
}

async function writeList<T>(rows: PlannedSale<T>[]): Promise<void> {
  const key = await draftKey();
  if (rows.length === 0) localStorage.removeItem(key);
  else localStorage.setItem(key, JSON.stringify(rows));
}

export async function listSaleDrafts<T>(): Promise<PlannedSale<T>[]> {
  return parseList<T>(localStorage.getItem(await draftKey()));
}

export async function loadSaleDraft<T>(): Promise<T | null> {
  const rows = await listSaleDrafts<{ draft: T; saleStep: number } | T>();
  const first = rows[0];
  if (!first) return null;
  return first.draft as T;
}

export async function saveSaleDraft<T>(
  draft: T,
  saleStep = 0,
  id?: string | null,
): Promise<string> {
  const rows = await listSaleDrafts<T>();
  const nextId = id && rows.some((row) => row.id === id) ? id : crypto.randomUUID();
  const next: PlannedSale<T> = {
    id: nextId,
    savedAt: new Date().toISOString(),
    draft,
    saleStep,
  };
  await writeList([next, ...rows.filter((row) => row.id !== nextId)]);
  return nextId;
}

export async function deleteSaleDraft(id: string): Promise<void> {
  const rows = await listSaleDrafts<unknown>();
  await writeList(rows.filter((row) => row.id !== id));
}

export async function clearSaleDraft(): Promise<void> {
  localStorage.removeItem(await draftKey());
}
