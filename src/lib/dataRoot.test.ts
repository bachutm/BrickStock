import { describe, expect, it } from "vitest";
import { autoDataLayout, detectDataRoot } from "./dataRoot";

describe("autoDataLayout", () => {
  it("puts each kind of data in its own folder", () => {
    const layout = autoDataLayout("/home/magazyn");
    expect(layout.dbPath).toBe("/home/magazyn/baza/warehouse.sqlite");
    expect(layout.secretsDir).toBe("/home/magazyn/klucz");
    expect(layout.backupsDir).toBe("/home/magazyn/kopie");
    expect(layout.catalogImagesDir).toBe("/home/magazyn/grafiki");
    expect(layout.accountingDocsDir).toBe("/home/magazyn/dokumenty");
  });

  it("recognizes an already automatic layout", () => {
    const layout = autoDataLayout("/data/brick");
    expect(
      detectDataRoot({
        dbPath: layout.dbPath,
        secretsDir: layout.secretsDir,
        backupsDir: layout.backupsDir,
        catalogImagesDir: layout.catalogImagesDir,
        accountingDocsDir: layout.accountingDocsDir,
      }),
    ).toBe("/data/brick");
    expect(
      detectDataRoot({
        dbPath: "/data/brick/warehouse.sqlite",
        secretsDir: "/data/brick/secrets",
        backupsDir: "/data/brick/backups",
        catalogImagesDir: "/data/brick/catalog-images",
        accountingDocsDir: "/data/brick/accounting-docs",
      }),
    ).toBeNull();
  });
});
