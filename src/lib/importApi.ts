import { invoke } from "@tauri-apps/api/core";
import type { ListMode } from "./listMode";
import type {
  CsvImportSummary,
  ExportResult,
  ImportPreview,
  ImportResult,
  UndoImportResult,
} from "../types/import";

export async function previewKlockoradarCsv(
  path: string,
  mode: ListMode = "stock",
): Promise<ImportPreview> {
  return invoke<ImportPreview>("preview_klockoradar_csv", { path, mode });
}

export async function importKlockoradarCsv(
  path: string,
  locationId?: number | null,
  mode: ListMode = "stock",
  receivedFree = false,
): Promise<ImportResult> {
  return invoke<ImportResult>("import_klockoradar_csv", {
    path,
    locationId: locationId ?? null,
    mode,
    receivedFree,
  });
}

export async function undoCsvImport(purchaseId: number): Promise<UndoImportResult> {
  return invoke<UndoImportResult>("undo_csv_import", { purchaseId });
}

export async function exportKlockoradarCsv(
  path: string,
  mode: ListMode = "stock",
): Promise<ExportResult> {
  return invoke<ExportResult>("export_klockoradar_csv", { path, mode });
}

export async function listCsvImports(): Promise<CsvImportSummary[]> {
  return invoke<CsvImportSummary[]>("list_csv_imports");
}

export async function previewRebrickableCsv(
  path: string,
  mode: ListMode = "stock",
): Promise<ImportPreview> {
  return invoke<ImportPreview>("preview_rebrickable_csv", { path, mode });
}

export async function importRebrickableCsv(
  path: string,
  locationId?: number | null,
  mode: ListMode = "stock",
  receivedFree = false,
): Promise<ImportResult> {
  return invoke<ImportResult>("import_rebrickable_csv", {
    path,
    locationId: locationId ?? null,
    mode,
    receivedFree,
  });
}

export async function exportRebrickableCsv(
  path: string,
  mode: ListMode = "stock",
): Promise<ExportResult> {
  return invoke<ExportResult>("export_rebrickable_csv", { path, mode });
}

export async function previewBricklinkXml(
  path: string,
  mode: ListMode = "stock",
): Promise<ImportPreview> {
  return invoke<ImportPreview>("preview_bricklink_xml", { path, mode });
}

export async function importBricklinkXml(
  path: string,
  locationId?: number | null,
  mode: ListMode = "stock",
  receivedFree = false,
): Promise<ImportResult> {
  return invoke<ImportResult>("import_bricklink_xml", {
    path,
    locationId: locationId ?? null,
    mode,
    receivedFree,
  });
}

export async function exportBricklinkXml(
  path: string,
  mode: ListMode = "stock",
): Promise<ExportResult> {
  return invoke<ExportResult>("export_bricklink_xml", { path, mode });
}
