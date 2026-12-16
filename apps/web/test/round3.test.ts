// @vitest-environment node
/** Court round 3: the fixes the ruling names, each with its accept checks. */
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore, useStore } from "@/lib/server/store";
import { desk, sendPlan, resetDemo, decide, reviewBrief, proposeReturn } from "@/lib/server/desk";
import { caseMoney, fairAccount, holdBasis } from "@/lib/server/money";
import { draftPlan } from "@/lib/server/coworker";
import { rowTopUp, shownDiff, inr } from "@/lib/format";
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

/** The CASE-001 plan with Scalpel's reads (3 mule calls), every hold approved. */
async function case001Placed() {
  const id = "CASE-001";
  await traceIt(priya, id);
  await sendPlan(priya, id, [], { opened: await signAll(priya, id) });
  for (const p of (await desk()).proposals.filter((x) => x.status === "pending" && x.caseId === id)) await approve(p.pid);
}

describe("F3: Meera's figures after a return agree with the rest of the site", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const rup = (x: number) => Math.floor(Math.round(x) / 100) * 100;
  const addsUp = (m: NonNullable<ReturnType<typeof caseMoney>>) => {
    expect(rup(m.lost)).toBe(rup(m.here) + m.gone + rup(m.takenOut) + rup(m.returned));
    if (m.withCalls) expect(rup(m.lost)).toBe(rup(m.withCalls.here) + m.withCalls.gone + rup(m.takenOut) + rup(m.returned));
  };
  it("lost = here + gone + returned to the rupee before and after a return; the proof's held, returned and gone agree", async () => {
    const id = "CASE-001";
    await case001Placed();
    let d = await desk();
    const before = caseMoney(d, id)!;
    expect(before.returned).toBe(0);
    addsUp(before);
    const sarita = d.holds.find((h) => nameOf(h.hold.account) === "Sarita Khan")!;
    expect(sarita.hold.amount).toBe(197375_00);
    await proposeReturn(priya, sarita.hold.id, "COURT", "CMM/123/2026");
    await decide(vikram, (await desk()).proposals.at(-1)!.pid, true, "");
    d = await desk();
    const after = caseMoney(d, id)!;
    expect(after.returned).toBe(197375_00);
    addsUp(after);
    const p = caseProof(d, id)!;
    // The proof's "already gone" is the case page's figure (with her mule calls) to the rupee.
    expect(p.totals.gone).toBe(after.withCalls?.gone ?? after.gone);
    // The proof tile (held = team − over − waiting − returned) equals the active holds on this case.
    const rowSum = (st: string) => p.rows.filter((r) => r.status === st).reduce((x, r) => x + Math.min(r.team, r.traced), 0);
    const held = p.totals.team - p.totals.overTeam - rowSum("waiting") - rowSum("returned");
    expect(rowSum("returned")).toBe(197375_00);
    expect(held).toBe(d.holds.filter((h) => h.caseId === id && h.hold.state === "ACTIVE").reduce((x, h) => x + h.hold.amount, 0));
  });
});

describe("F4: every per-account hold figure shows its top-up", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("the plan's \"+ from your mule calls\" equals the sum of every row's \"+\", batch included; Tenzin's /mules figures show the upstream top-up", async () => {
    const id = "CASE-001";
    await traceIt(priya, id);
    await signAll(priya, id);
    const rows = draftPlan(await desk(), id, (x) => x);
    const fair = rows.reduce((t, r) => t + (r.choice === "HOLD" ? Math.min(r.draft, r.amount) : 0), 0);
    const holds = rows.reduce((t, r) => t + (r.choice === "HOLD" ? r.amount : 0), 0);
    const shown = rows.filter((r) => !r.emptied).map((r) => rowTopUp(r, r.group === "mule" && !(r.call && !r.stale))).filter((x) => x >= 100);
    expect(shown.length).toBeGreaterThan(3);
    expect(inr(shown.reduce((t, x) => t + x, 0))).toBe(inr(holds - fair));
    // Tenzin's top-up from the mule calls upstream, on the figure /mules prints.
    await sendPlan(priya, id, [], { opened: rows.map((r) => r.account) });
    const d0 = await desk();
    const tenzin = [...model().accounts.values()].find((v) => holderName(v.a) === "Tenzin Pandey")!.a.id;
    await approve(d0.pendingByAccount.get(tenzin)!.pid);
    const d = await desk();
    expect(shownDiff(holdBasis(d, id, tenzin).traced, fairAccount(d, id, tenzin).traced)).toBe(27108_00);
    expect(d.holdByAccount.has(tenzin)).toBe(true);
  });
});
