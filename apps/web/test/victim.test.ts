import { describe, expect, it } from "vitest";
import { userById } from "@/lib/users";
import { steps, victimStatus } from "@/lib/server/victim";

const victim = userById("victim")!;

describe("victim status", () => {
  it("returns only the signed-in victim's complaint and their share across both holds", () => {
    expect(victimStatus(victim)).toEqual({
      complaint: "DSC1", reportedAt: 1798547400000, asOf: 1798569000000,
      tracedPaise: 3750000, heldPaise: 3750000, current: steps.indexOf("Hold placed"),
      next: "The police will review your complaint.",
    });
  });

  it("requires both the victim role and the assigned identity", () => {
    expect(victimStatus({ ...victim, id: "someone-else" })).toBeNull();
    expect(victimStatus({ ...victim, role: "officer" })).toBeNull();
  });
});
