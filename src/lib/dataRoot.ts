export type DataRootLayout = {
  root: string;
  dbDir: string;
  dbPath: string;
  secretsDir: string;
  backupsDir: string;
  catalogImagesDir: string;
  accountingDocsDir: string;
};

function sepOf(path: string): string {
  return path.includes("\\") && !path.includes("/") ? "\\" : "/";
}

export function joinPath(root: string, ...parts: string[]): string {
  const sep = sepOf(root);
  const base = root.replace(/[\\/]$/, "");
  return [base, ...parts.map((part) => part.replace(/^[\\/]/, "").replace(/[\\/]$/, ""))].join(sep);
}

export function autoDataLayout(root: string): DataRootLayout {
  const trimmed = root.trim();
  const dbDir = joinPath(trimmed, "baza");
  return {
    root: trimmed,
    dbDir,
    dbPath: joinPath(dbDir, "warehouse.sqlite"),
    secretsDir: joinPath(trimmed, "klucz"),
    backupsDir: joinPath(trimmed, "kopie"),
    catalogImagesDir: joinPath(trimmed, "grafiki"),
    accountingDocsDir: joinPath(trimmed, "dokumenty"),
  };
}

export function detectDataRoot(paths: {
  dbPath: string;
  secretsDir: string;
  backupsDir: string;
  catalogImagesDir: string;
  accountingDocsDir: string;
}): string | null {
  const dbDir = paths.dbPath.replace(/[/\\][^/\\]*$/, "");
  const root = dbDir.replace(/[/\\][^/\\]*$/, "");
  if (!root) return null;
  const layout = autoDataLayout(root);
  const same = (a: string, b: string) => a.replace(/[\\/]$/, "") === b.replace(/[\\/]$/, "");
  if (
    same(paths.dbPath, layout.dbPath) &&
    same(paths.secretsDir, layout.secretsDir) &&
    same(paths.backupsDir, layout.backupsDir) &&
    same(paths.catalogImagesDir, layout.catalogImagesDir) &&
    same(paths.accountingDocsDir, layout.accountingDocsDir)
  ) {
    return root;
  }
  return null;
}
