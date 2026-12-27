import { describe, expect, it } from "vitest";
import { boundaryMatch } from "../check-boundaries.js";

describe("boundaryMatch", () => {
  it("finds a domain term inside a compound identifier", () => {
    expect(boundaryMatch("clinicaltrial-status")).toBe("clinical");
  });

  it("leaves ordinary code and prose alone", () => {
    expect(boundaryMatch("the citation was removed in revision 12")).toBeUndefined();
  });
});
