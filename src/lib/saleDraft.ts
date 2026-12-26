import { activeProfile } from "./profilesApi";

async function draftKey(): Promise<string> {
  const profile = await activeProfile();
  return `lego-warehouse-sale-draft-${profile?.id ?? "none"}`;
}

export async function loadSaleDraft<T>(): Promise<T | null> {
  try {
    const raw = localStorage.getItem(await draftKey());
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function saveSaleDraft(draft: unknown): Promise<void> {
  localStorage.setItem(await draftKey(), JSON.stringify(draft));
}

export async function clearSaleDraft(): Promise<void> {
  localStorage.removeItem(await draftKey());
}
