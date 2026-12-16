// @vitest-environment node
/** Court round 4 (final): the fixes the ruling names, each with its accept checks. */
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore, useStore } from "@/lib/server/store";
import { desk, sendPlan, resetDemo, decide, reviewBrief, saveTrail, proposeReturn } from "@/lib/server/desk";
import { REVIEW_CHECKS } from "@/lib/server/review";
import { caseProof } from "@/lib/server/proof";
import { caseMoney, heldOnCase, accountHere, allHere } from "@/lib/server/money";
import { caseGraph } from "@/lib/server/graph";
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

describe("Round 4 F2: a case counts only its own holds", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("CASE-003's placed figure and inbox count leave out Harpreet's CASE-001 hold", async () => {
    await defaultThenCase001();
    // The night-shift holds approved too (CASE-003's own hold: Imtiaz).
    for (const p of (await desk()).proposals.filter((x) => x.status === "pending")) await approve(p.pid);
    const d = await desk();
    const harpreet = d.holds.find((h) => nameOf(h.hold.account) === "Harpreet Sharma" && h.hold.state === "ACTIVE")!;
    expect(harpreet.caseId).toBe("CASE-001");
    const holding = caseMoney(d, "CASE-003")!.holding;
    expect(holding).toContain(harpreet.hold.account);
    const on3 = heldOnCase(d, "CASE-003", holding);
    expect(on3.accounts).not.toContain(harpreet.hold.account);
    const own = d.holds.filter((h) => h.caseId === "CASE-003" && h.hold.state === "ACTIVE");
    expect(own.length).toBeGreaterThan(0);
    expect(on3.amount).toBe(own.filter((h) => holding.includes(h.hold.account)).reduce((t, h) => t + h.hold.amount, 0));
    expect(heldOnCase(d, "CASE-001", caseMoney(d, "CASE-001")!.holding).accounts).toContain(harpreet.hold.account);
  });
});

describe("Round 4 F5: returned money leaves /mules and the graph", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("after Sarita Khan's court return her figure is ₹0 here, the drop matches the site's total, and the graph says returned", async () => {
    const id = "CASE-001";
    await traceIt(priya, id);
    await sendPlan(priya, id, [], { opened: await signAll(priya, id) });
    for (const p of (await desk()).proposals.filter((x) => x.status === "pending" && x.caseId === id)) await approve(p.pid);
    let d = await desk();
    const sarita = d.holds.find((h) => nameOf(h.hold.account) === "Sarita Khan")!;
    const acct = sarita.hold.account;
    const before = accountHere(d, id, acct);
    const allBefore = allHere(d);
    expect(before.returned).toBe(0);
    expect(before.traced).toBeGreaterThan(0);
    await proposeReturn(priya, sarita.hold.id, "COURT", "CMM/123/2026");
    await decide(vikram, (await desk()).proposals.at(-1)!.pid, true, "");
    d = await desk();
    const after = accountHere(d, id, acct);
    expect(after.returned).toBe(197375_00);
    expect(after.traced).toBe(0);
    expect(after.withCall).toBe(0);
    // Her row's drop (net of the part above her fair share) is the drop in the site's total: "other" does not move.
    expect(Math.abs((before.traced - before.over) - (after.traced - after.over) - (allBefore - allHere(d)))).toBeLessThan(100);
    const node = caseGraph(model().cases.find((c) => c.id === id)!, d).nodes.find((n) => n.id === acct);
    expect(node?.sub).toMatch(/^returned ₹/);
  });
});

describe("Round 4 F8: the AI's read window is the true window", () => {
  it("RIG-1's window ends on or after the last paid call it reads", async () => {
    const { alertEvidence } = await import("@/lib/server/telcoevidence");
    const { alertById } = await import("@/lib/server/telco");
    const { callRecords } = await import("@/lib/server/lookup");
    const { day } = await import("@/lib/format");
    const a = alertById("RIG-1")!;
    const cr = callRecords(a.value, null, null);
    expect(cr.total).toBeGreaterThan(cr.rows.length);
    const w = (alertEvidence(a) as unknown as { window: string | null }).window;
    expect(w).toBe(`${day(cr.from)} – ${day(cr.to)}`);
    const lastScam = Math.max(...a.calls.filter((c) => c.scam).map((c) => c.at));
    expect(cr.to).toBeGreaterThanOrEqual(lastScam);
    expect(Math.max(...cr.rows.map((r) => r.at))).toBeLessThan(cr.to);
  });
});
