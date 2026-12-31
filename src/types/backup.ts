export type BackupInfo = {
  path: string;
  fileName: string;
  sizeBytes: number;
  modifiedUnix: number;
};

export type DataPaths = {
  dbPath: string;
  backupsDir: string;
  secretsDir: string;
  catalogImagesDir: string;
  accountingDocsDir: string;
};

export type ApplyPathsResult = DataPaths & {
  needsRelaunch: boolean;
};

export function formatBackupSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatBackupTime(unixSeconds: number): string {
  if (!unixSeconds) return "—";
  const date = new Date(unixSeconds * 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
