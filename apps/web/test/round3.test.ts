// @vitest-environment node
/** Court round 3: the fixes the ruling names, each with its accept checks. */
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore, useStore } from "@/lib/server/store";
import { desk, sendPlan, resetDemo, decide, reviewBrief } from "@/lib/server/desk";
import { REVIEW_CHECKS } from "@/lib/server/review";
import { caseProof } from "@/lib/server/proof";
import { model, holderName, caseById } from "@/lib/server/world";
import { userById } from "@/lib/users";
import { traceIt, signAll } from "./intake";

const priya = userById("priya")!, vikram = userById("vikram")!, asha = userById("asha")!;
const approve = async (pid: string) => {
  await reviewBrief(vikram, pid, { path: { verdict: "agree" }, amount: { verdict: "agree" }, income: { verdict: "agree" }, police: { verdict: "agree" } });
  await decide(vikram, pid, true, "Path, amount, income and police request all check out.", { checks: [...REVIEW_CHECKS], spot: null, seconds: 140, code: "" });
};
const nameOf = (a: string) => holderName(model().accounts.get(a)!.a);

describe("F1: a plan's holds are filed under the case they were planned on", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("after a reset with the setup holds, the CASE-001 plan books every decision, proposal and hold under CASE-001", async () => {
    await resetDemo(asha, { seeds: true });
    const before = await desk();
    const seen = new Set(before.decisions.map((x) => x.did));
    const seenP = new Set(before.proposals.map((x) => x.pid));
    // Setup holds stay on their own cases.
    for (const p of before.proposals.filter((x) => x.seed)) expect(p.caseId).not.toBe("CASE-001");
    const placed = before.holds[0]!;
    expect(placed.caseId).toBe(model().caseOfAccount.get(placed.hold.account));
    const id = "CASE-001";
    await traceIt(priya, id);
    await sendPlan(priya, id, [], { opened: await signAll(priya, id) });
    let d = await desk();
    const fresh = d.decisions.filter((x) => !seen.has(x.did));
    const props = d.proposals.filter((x) => !seenP.has(x.pid));
    expect(fresh.length).toBeGreaterThan(5);
    expect(fresh.filter((x) => x.holderCall && (x.holderCall as { role?: string }).role === "mule").length).toBe(3);
    for (const x of fresh) expect(x.caseId).toBe(id);
    for (const p of props) expect(p.caseId).toBe(id);
    for (const p of props) await approve(p.pid);
    d = await desk();
    const fresh2 = d.holds.filter((h) => props.some((p) => p.account === h.hold.account));
    expect(fresh2.length).toBe(props.length);
    for (const h of fresh2) expect(h.caseId).toBe(id);
    const holdOf = (n: string) => d.holds.find((h) => nameOf(h.hold.account) === n);
    for (const n of ["Harpreet Sharma", "Mohan Verma", "Hema Rao"]) expect(holdOf(n)?.caseId).toBe(id);
    const proof1 = caseProof(d, id)!;
    for (const n of ["Harpreet Sharma", "Mohan Verma", "Hema Rao"]) expect(proof1.rows.find((r) => r.holder === n)?.decided).toBe(true);
    const proof3 = caseProof(d, "CASE-003")!;
    expect(proof3.rows.some((r) => r.holder === "Harpreet Sharma")).toBe(false);
    expect(caseById(holdOf("Harpreet Sharma")!.caseId)?.scamType).toBe(caseById(id)?.scamType);
  });
});
