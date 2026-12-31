import { describe, expect, it } from "vitest";
import { createModalSlot } from "./modalSlot";

describe("createModalSlot", () => {
  it("closes the previous modal when another opens", () => {
    const slot = createModalSlot();
    const closed: string[] = [];
    const closeA = () => closed.push("a");
    const closeB = () => closed.push("b");
    slot.take(closeA);
    slot.take(closeB);
    expect(closed).toEqual(["a"]);
    slot.release(closeB);
    slot.take(closeA);
    expect(closed).toEqual(["a"]);
    slot.close();
    expect(closed).toEqual(["a", "a"]);
  });
});
