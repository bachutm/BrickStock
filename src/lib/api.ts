import { invoke } from "@tauri-apps/api/core";

export type DbStatus = {
  path: string;
  schemaVersion: number;
  ok: boolean;
};

export type CommandError = {
  message: string;
};

export async function fetchDbStatus(): Promise<DbStatus> {
  return invoke<DbStatus>("db_status");
}

export function errorMessage(err: unknown): string {
  if (typeof err === "object" && err !== null && "message" in err) {
    const message = (err as CommandError).message;
    if (typeof message === "string" && message.length > 0) {
      return message;
    }
  }
  if (err instanceof Error) {
    return err.message;
  }
  return "Nieznany błąd";
}
