import { describe, expect, it } from "vitest";
import {
  conditionDisplay,
  conditionTokens,
  formatCondition,
  parseCondition,
  toggleCondition,
} from "./condition";

const t = (key: string) =>
  ({
    "status.new": "Nowy",
    "status.used": "Używany",
    "status.sealed": "zafoliowany",
    "status.complete": "kompletny",
    "status.incomplete": "niekompletny",
  })[key] ?? key;

describe("condition pair", () => {
  it("reads BrickLink pairs and old single labels", () => {
    expect(parseCondition("New · Sealed")).toEqual({ grade: "New", completeness: "Sealed" });
    expect(parseCondition("Used · Complete")).toEqual({ grade: "Used", completeness: "Complete" });
    expect(parseCondition("Zafoliowany")).toEqual({ grade: "New", completeness: "Sealed" });
    expect(parseCondition("Używany")).toEqual({ grade: "Used", completeness: "" });
  });

  it("stores and shows both options", () => {
    expect(formatCondition("New", "Sealed")).toBe("New · Sealed");
    expect(conditionDisplay("New · Sealed", t)).toBe("Nowy, zafoliowany");
    expect(conditionDisplay("Used · Complete", t)).toBe("Używany, kompletny");
  });

  it("toggles several states like the stock filter", () => {
    expect(toggleCondition("New", "Sealed")).toBe("New · Sealed");
    expect(toggleCondition("New · Sealed", "Used")).toBe("Used · Sealed");
    expect(toggleCondition("Used · Sealed", "Sealed")).toBe("Used");
    expect(conditionTokens("New · Complete")).toEqual(["New", "Complete"]);
  });
});
