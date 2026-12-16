import { describe, expect, it } from "vitest";
import { errorMessage } from "./api";

describe("errorMessage", () => {
  it("reads tauri command error payload", () => {
    expect(errorMessage({ message: "brak migracji" })).toBe("brak migracji");
  });

  it("falls back for unknown values", () => {
    expect(errorMessage(42)).toBe("Nieznany błąd");
  });
});
