import { describe, expect, it } from "vitest";
import { formatBackupSize } from "./backup";

describe("formatBackupSize", () => {
  it("formats bytes and kilobytes", () => {
    expect(formatBackupSize(500)).toBe("500 B");
    expect(formatBackupSize(2048)).toBe("2.0 KB");
  });
});
