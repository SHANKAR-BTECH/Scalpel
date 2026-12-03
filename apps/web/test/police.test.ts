// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { verifyChain } from "@scalpel/engine";
import { MemoryStore, useStore } from "@/lib/server/store";
import { decide, desk, lockFindings, proposeHold, proposeReturn, runTrace } from "@/lib/server/desk";
import { orderRefund, keepHold, spDecide, reviseRequest } from "@/lib/server/police";
import { sentBack, storyCheck, policeDraft, spBrief, complaintLines } from "@/lib/server/policework";
import { decideAccount } from "@/lib/server/desk";
import { draftPlan } from "@/lib/server/coworker";
import { POLICE_RESTORE_BELOW } from "@/lib/server/closing";
import { model, W } from "@/lib/server/world";
import { userById } from "@/lib/users";
import { steps, victimStatus, VICTIM_COMPLAINT } from "@/lib/server/victim";

const priya = userById("priya")!, vikram = userById("vikram")!, io = userById("io")!, sp = userById("sp")!, victim = userById("victim")!;
const OK = { path: "reaches", weakStep: "", why: "", amount: "within", carveOut: "no", police: "usable", missing: [] as string[] };
const ALL_AGREE = { split: "agree", twice: "agree", reference: "agree", story: "agree" };
const CHECKED = { checks: ["path", "amount", "police", "impact"], spot: null, seconds: 45, code: "" };

/** A CASE-001 hold carrying Geeta's money, approved by Vikram. */
async function holdOne() {
  const m = model();
  const g = W.complaints.find((c) => c.id === VICTIM_COMPLAINT)!.victim;
  const accts = m.cases[0]!.accounts.map((a) => m.accounts.get(a)!).filter((v) => (v.victimShares[g] ?? 0) > 0 && v.traced > 0);
  for (const v of accts) {
    try { await proposeHold(priya, v.a.id, Math.floor(v.traced / 100) * 100, "traced"); } catch { continue; }
    const pid = (await desk()).proposals.at(-1)!.pid;
    await lockFindings(vikram, pid, OK);
    await decide(vikram, pid, true, "ok", CHECKED);
    return (await desk()).holds.at(-1)!;
  }
  throw new Error("no holdable account");
}

describe("police desk", () => {
  beforeEach(() => useStore(new MemoryStore()));

  it("police order a refund, the SP approves, the bank carries it out; the bank cannot type a police order in", async () => {
    await runTrace(priya, "CASE-001");
    const h = await holdOne();
    const big = h.hold.amount >= POLICE_RESTORE_BELOW;

    await expect(orderRefund(priya, h.hold.id, "FIR/1/2026", "CMM/9/2026")).rejects.toThrow(/investigating officer/);
    await expect(orderRefund(io, h.hold.id, "", "CMM/9/2026")).rejects.toThrow(/FIR/);
    if (big) await expect(orderRefund(io, h.hold.id, "FIR/1/2026", "")).rejects.toThrow(/court/);
    await orderRefund(io, h.hold.id, "FIR/1/2026", "CMM/9/2026");
    await expect(orderRefund(io, h.hold.id, "FIR/1/2026", "CMM/9/2026")).rejects.toThrow(/already/);
    let o = (await desk()).policeByHold.get(h.hold.id)!;
    expect(o.status).toBe("pending");
    expect(o.orderKind).toBe(big ? "COURT" : "POLICE");
    expect(victimStatus(victim, await desk())!.current).toBe(steps.indexOf("Return ordered"));

    // Not yet approved: the bank can't act on a police order.
    if (!big) await expect(proposeReturn(priya, h.hold.id, "POLICE", o.ref)).rejects.toThrow(/police desk/);
    await expect(spDecide(io, o.oid, true, "")).rejects.toThrow(/Only the SP/);
    await expect(spDecide(sp, o.oid, false, "")).rejects.toThrow(/why/);
    await expect(spDecide(sp, o.oid, true, "")).rejects.toThrow(/Answer the brief/);
    await spDecide(sp, o.oid, true, "", ALL_AGREE);
    o = (await desk()).policeByHold.get(h.hold.id)!;
    expect(o.status).toBe("approved");
    if (!big) await expect(proposeReturn(priya, h.hold.id, "POLICE", "MADE/UP/1")).rejects.toThrow(/police desk/);

    await proposeReturn(priya, h.hold.id, o.orderKind!, o.ref);
    const p = (await desk()).proposals.at(-1)!;
    await decide(vikram, p.pid, true, "");
    const d = await desk();
    expect(d.holds.find((x) => x.hold.id === h.hold.id)!.returned).toBeTruthy();
    expect(d.policeByHold.get(h.hold.id)!.status).toBe("done");
    expect(victimStatus(victim, d)!.current).toBe(steps.indexOf("Money returned"));
    expect((await verifyChain(d.chain)).ok).toBe(true);
  });

  it("keeping the hold records the officer's decision and needs a reason", async () => {
    await runTrace(priya, "CASE-001");
    const h = await holdOne();
    await expect(keepHold(sp, h.hold.id, "Investigation still open", "")).rejects.toThrow(/investigating officer/);
    await expect(keepHold(io, h.hold.id, "Other", "")).rejects.toThrow(/why/);
    await keepHold(io, h.hold.id, "Investigation still open", "");
    const d = await desk();
    const o = d.policeByHold.get(h.hold.id)!;
    expect(o.kind).toBe("KEEP");
    expect(d.holds.find((x) => x.hold.id === h.hold.id)!.hold.events.some((e) => e.type === "IO_DECISION")).toBe(true);
  });
});

describe("police co-worker", () => {
  beforeEach(() => useStore(new MemoryStore()));

  it("a request the bank sent back comes to the officer with the fix; the corrected one is checked again and can be held", async () => {
    await runTrace(priya, "CASE-001");
    const m = model();
    const c = m.cases[0]!;
    const route = c.accounts.map((a) => m.accounts.get(a)!).find((v) => v.traced >= 1000_00 && v.gate.decision === "ROUTE")!;
    expect(route).toBeTruthy();
    await decideAccount(priya, route.a.id, "SEND_BACK", "Police request can't be used as it is", "");
    const sb = sentBack(await desk()).find((x) => x.account === route.a.id)!;
    expect(sb.reasons.length).toBeGreaterThan(0);
    expect(sb.revised).toBeNull();
    await expect(reviseRequest(priya, route.a.id, "")).rejects.toThrow(/investigating officer/);
    if (sb.fix === "ORDER") await expect(reviseRequest(io, route.a.id, "")).rejects.toThrow(/Magistrate/);
    await reviseRequest(io, route.a.id, "CMM/12/2026");
    await expect(reviseRequest(io, route.a.id, "CMM/12/2026")).rejects.toThrow(/already/);
    const d = await desk();
    expect(sentBack(d).find((x) => x.account === route.a.id)!.revised).not.toBeNull();
    const now = model().accounts.get(route.a.id)!;
    expect(now.gate.decision).not.toBe("ROUTE");
    expect(now.suggested).toBe(Math.floor(route.traced / 100) * 100);
    // The account is Priya's to decide again, flagged.
    const row = draftPlan(d, "CASE-001", (x) => x).find((r) => r.account === route.a.id)!;
    expect(row.flag).toMatch(/corrected request/);
    await decideAccount(priya, route.a.id, "HOLD", "My trail shows victims' money here", "", now.suggested);
    expect((await desk()).pendingByAccount.has(route.a.id)).toBe(true);
  });

  it("drafts refund or keep from the record, checks the holder's story, and the SP's brief must be answered", async () => {
    await runTrace(priya, "CASE-001");
    const h = await holdOne();
    const s0 = storyCheck(h);
    expect(s0.verdict).toBe("none");
    const dr = policeDraft(h, s0);
    expect(dr.kind).toBe("REFUND");
    expect(dr.split.reduce((t, l) => t + l.amount, 0)).toBe(h.hold.amount);
    expect(dr.fir).toMatch(/^\d{14}$/);
    await orderRefund(io, h.hold.id, dr.fir, "CMM/9/2026");
    const d = await desk();
    const o = d.policeByHold.get(h.hold.id)!;
    expect(o.draft).toBe("REFUND");
    const brief = spBrief(d, o);
    expect(brief.find((x) => x.key === "split")!.pass).toBe(true);
    expect(brief.find((x) => x.key === "reference")!.pass).toBe(true);
    expect(brief.filter((x) => x.spot)).toHaveLength(1);
    await expect(spDecide(sp, o.oid, true, "", {})).rejects.toThrow(/Answer the brief/);
    await spDecide(sp, o.oid, true, "", Object.fromEntries(brief.filter((x) => x.must).map((x) => [x.key, "agree"])));
    expect((await desk()).policeByHold.get(h.hold.id)!.sp!.answers).toBeTruthy();
    const lines = complaintLines(model().cases[0]!, await desk());
    expect(lines.length).toBe(model().cases[0]!.complaints.length);
    for (const l of lines) expect(l.here + l.gone).toBeLessThanOrEqual(l.lost + 100);
  });
});
