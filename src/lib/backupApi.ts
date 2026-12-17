import { invoke } from "@tauri-apps/api/core";
import type { ApplyPathsResult, BackupInfo, DataPaths } from "../types/backup";

export async function fetchDataPaths(): Promise<DataPaths> {
  return invoke<DataPaths>("data_paths");
}

export async function exportDatabase(path: string): Promise<BackupInfo> {
  return invoke<BackupInfo>("export_database", { path });
}

export async function createLocalBackup(): Promise<BackupInfo> {
  return invoke<BackupInfo>("create_local_backup");
}

export async function createAutoBackup(): Promise<BackupInfo> {
  return invoke<BackupInfo>("create_auto_backup");
}

export async function listLocalBackups(): Promise<BackupInfo[]> {
  return invoke<BackupInfo[]>("list_local_backups");
}

export async function deleteLocalBackup(path: string): Promise<void> {
  return invoke<void>("delete_local_backup", { path });
}

export async function restoreDatabase(path: string): Promise<void> {
  return invoke<void>("restore_database", { path });
}

export async function applyDataPaths(input: {
  dbPath: string;
  secretsDir: string;
  backupsDir: string;
}): Promise<ApplyPathsResult> {
  return invoke<ApplyPathsResult>("apply_data_paths", input);
}

export async function setCatalogImagesDir(path: string): Promise<string> {
  return invoke<string>("set_catalog_images_dir", { path });
}

export const BACKUP_KEEP_OPTIONS = [0, 3, 5, 7, 14, 30] as const;
export type BackupKeep = (typeof BACKUP_KEEP_OPTIONS)[number];

export function isBackupKeep(value: number): value is BackupKeep {
  return (BACKUP_KEEP_OPTIONS as readonly number[]).includes(value);
}

export async function getBackupKeep(): Promise<BackupKeep> {
  const raw = await invoke<number>("get_backup_keep");
  return isBackupKeep(raw) ? raw : 5;
}

export async function setBackupKeep(keep: BackupKeep): Promise<BackupKeep> {
  const raw = await invoke<number>("set_backup_keep", { keep });
  return isBackupKeep(raw) ? raw : keep;
}
