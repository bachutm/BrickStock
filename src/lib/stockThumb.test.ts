import { describe, expect, it } from "vitest";
import { stockThumbSrc } from "./stockThumb";

const placeholder = "placeholder";

describe("stockThumbSrc", () => {
  it("shows the item photo when the catalog image is missing", () => {
    expect(
      stockThumbSrc({
        chosenSrc: null,
        catalogSrc: "catalog://75478-1-instr",
        catalogFailed: true,
        userSrc: "data:image/jpeg;base64,abc",
        placeholder,
      }),
    ).toBe("data:image/jpeg;base64,abc");
  });

  it("keeps a chosen photo ahead of the catalog image", () => {
    expect(
      stockThumbSrc({
        chosenSrc: "data:image/png;base64,box",
        catalogSrc: "catalog://75478",
        catalogFailed: false,
        userSrc: "data:image/png;base64,box",
        placeholder,
      }),
    ).toBe("data:image/png;base64,box");
  });
});
