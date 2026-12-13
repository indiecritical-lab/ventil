import { describe, expect, it } from "vitest";
import { clean } from "./pdf";

describe("clean", () => {
  it("turns French number spaces into plain spaces and replaces what Helvetica cannot draw", () => {
    expect(clean("1 234 € é – x\u0085y 漢")).toBe("1 234 € é – x?y ?");
  });
});
