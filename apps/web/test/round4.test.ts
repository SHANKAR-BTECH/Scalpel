// @vitest-environment node
/** Court round 4 (final): the fixes the ruling names, each with its accept checks. */
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore, useStore } from "@/lib/server/store";
import { desk, sendPlan, resetDemo, decide, reviewBrief, saveTrail } from "@/lib/server/desk";
import { REVIEW_CHECKS } from "@/lib/server/review";
import { caseProof } from "@/lib/server/proof";
import { model, holderName } from "@/lib/server/world";
import { userById } from "@/lib/users";
import { traceIt, signAll } from "./intake";

const priya = userById("priya")!, vikram = userById("vikram")!, asha = userById("asha")!;
const approve = async (pid: string) => {
  await reviewBrief(vikram, pid, { path: { verdict: "agree" }, amount: { verdict: "agree" }, income: { verdict: "agree" }, police: { verdict: "agree" } });
  await decide(vikram, pid, true, "Path, amount, income and police request all check out.", { checks: [...REVIEW_CHECKS], spot: null, seconds: 140, code: "" });
};
const nameOf = (a: string) => holderName(model().accounts.get(a)!.a);

/** Default reset (four setup holds), then the CASE-001 plan (3 mule calls), every new hold approved. */
async function defaultThenCase001() {
  await resetDemo(asha, { seeds: true });
  const id = "CASE-001";
  await traceIt(priya, id);
  await sendPlan(priya, id, [], { opened: await signAll(priya, id) });
  for (const p of (await desk()).proposals.filter((x) => x.status === "pending" && x.caseId === id)) await approve(p.pid);
  return id;
}

describe("Round 4 F1: the proof compares a decision with its own case's trail", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("no false 'saved again' line on accounts shared with a setup trail; a real re-save still raises it", async () => {
    const id = await defaultThenCase001();
    let p = caseProof(await desk(), id)!;
    const stale = (pr: typeof p) => pr.rows.filter((r) => r.issues.some((x) => x.includes("saved again")));
    expect(p.rows.filter((r) => r.decided).length).toBeGreaterThan(5);
    expect(stale(p)).toHaveLength(0);
    for (const n of ["Harpreet Sharma", "Mohan Verma", "Hema Rao"]) expect(p.rows.find((r) => r.holder === n)!.issues.join(" ")).not.toMatch(/saved again/);
    // Her own case trail saved again after the decisions: the line comes back.
    const tr = (await desk()).trails.get(id)!;
    await saveTrail(priya, id, tr.pins.slice(0, -1), tr.holds, "Re-checked one pin.");
    p = caseProof(await desk(), id)!;
    expect(stale(p).length).toBeGreaterThan(0);
    expect(stale(p)[0]!.issues.join(" ")).toContain(`version ${tr.version + 1}`);
    void nameOf;
  });
});
