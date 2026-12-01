import { describe, expect, it } from "vitest";
import { exactRupees, field, holdAmountProblem, idOf, wholeRupees, DeskError } from "@/lib/server/validate";

describe("one validation layer", () => {
  it("hold amounts are whole rupees: no letters, decimals, negatives or zero", () => {
    expect(wholeRupees("85,000")).toBe(85_000_00);
    expect(wholeRupees("₹ 1,20,000")).toBe(120_000_00);
    for (const bad of ["", "abc", "12.50", "-5", "0", "1e5", "9999999999999"]) expect(() => wholeRupees(bad)).toThrow(DeskError);
  });
  it("exact figures keep paise", () => {
    expect(exactRupees("4,321.50")).toBe(432_150);
    expect(() => exactRupees("4.321")).toThrow(DeskError);
  });
  it("a hold is at least ₹1,000 and at most what may be held", () => {
    expect(holdAmountProblem(999_00, 5000_00)).toMatch(/at least/);
    expect(holdAmountProblem(6000_00, 5000_00)).toMatch(/more than/);
    expect(holdAmountProblem(2000_00, 5000_00)).toBeNull();
  });
  it("ids and text fields are bounded", () => {
    expect(idOf("CASE-001")).toBe("CASE-001");
    expect(idOf("<script>")).toBe("");
    const f = new FormData(); f.set("note", "x".repeat(50_000));
    expect(field(f, "note").length).toBe(20_000);
    expect(field(f, "missing")).toBe("");
  });
});
