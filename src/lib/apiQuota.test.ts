import { describe, expect, it } from "vitest";
import { bulkWouldExceedCap, type QuotaStatus } from "./apiQuota";

function row(partial: Partial<QuotaStatus> & Pick<QuotaStatus, "provider" | "count" | "cap">): QuotaStatus {
  return {
    limit: 1000,
    remaining: 1000 - partial.count,
    warn: false,
    blocked: false,
    resetsAtUnix: 0,
    resetsInSecs: 0,
    capPct: 70,
    overCap: partial.count >= partial.cap,
    ...partial,
  };
}

describe("bulkWouldExceedCap", () => {
  it("flags a job that would cross the user cap", () => {
    const hit = bulkWouldExceedCap(
      [row({ provider: "bricklink", count: 690, cap: 700 })],
      { bricklink: 20 },
    );
    expect(hit?.provider).toBe("bricklink");
  });

  it("allows a job that stays under the cap", () => {
    expect(
      bulkWouldExceedCap(
        [row({ provider: "brickowl", count: 10, cap: 700 })],
        { brickowl: 20 },
      ),
    ).toBeNull();
  });
});
