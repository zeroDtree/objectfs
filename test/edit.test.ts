import { describe, expect, it } from "vitest";
import { applyReplacements, parseEditArgs } from "../src/commands/edit.js";

describe("edit replacements", () => {
  it("parses paired --old/--new flags", () => {
    expect(
      parseEditArgs([
        "/company/name",
        "--old",
        "Acme",
        "--new",
        "North",
        "--old",
        "Ltd",
        "--new",
        "Inc",
      ]),
    ).toEqual({
      path: "/company/name",
      replacements: [
        { oldText: "Acme", newText: "North" },
        { oldText: "Ltd", newText: "Inc" },
      ],
    });
  });

  it("applies multiple replacements against the original text", () => {
    expect(
      applyReplacements("alpha beta", [
        { oldText: "alpha", newText: "beta" },
        { oldText: "beta", newText: "gamma" },
      ]),
    ).toBe("beta gamma");
  });

  it("rejects overlapping replacement ranges", () => {
    expect(() =>
      applyReplacements("abcdef", [
        { oldText: "abcd", newText: "x" },
        { oldText: "cdef", newText: "y" },
      ]),
    ).toThrow(/overlap/);
  });
});
