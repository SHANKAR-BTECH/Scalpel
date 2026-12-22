import { traceIt } from "./intake";
// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { verifyChain } from "@scalpel/engine";
import { MemoryStore, useStore } from "@/lib/server/store";
import { closeCase, decide, decideAccount, desk, lockFindings, proposeHold, proposeReturn, runTrace, signoff, DeskError } from "@/lib/server/desk";
import { draftPlan } from "@/lib/server/coworker";
import { model, W } from "@/lib/server/world";
import { userById } from "@/lib/users";
import { steps, victimStatus, VICTIM_COMPLAINT } from "@/lib/server/victim";
import { returnSplit } from "@/lib/server/closing";

const priya = userById("priya")!, vikram = userById("vikram")!, meera = userById("meera")!, victim = userById("victim")!;
const OK = { path: "reaches", weakStep: "", why: "", amount: "within", carveOut: "no", police: "usable", missing: [] as string[] };
const CHECKED = { checks: ["path", "amount", "police", "impact"], spot: null, seconds: 45, code: "" };
const geeta = () => W.complaints.find((c) => c.id === VICTIM_COMPLAINT)!.victim;
const case1 = () => model().cases[0]!;

/** Hold the CASE-001 account carrying most of Geeta's money, approved by Vikram. */
async function holdGeetasMoney() {
  const m = model();
  const accts = case1().accounts.map((a) => m.accounts.get(a)!).filter((v) => (v.victimShares[geeta()] ?? 0) > 0 && v.traced > 0)
    .sort((a, b) => (b.victimShares[geeta()] ?? 0) - (a.victimShares[geeta()] ?? 0));
  for (const v of accts) {
    try { await proposeHold(priya, v.a.id, Math.floor(v.traced / 100) * 100, "traced"); } catch { continue; }
    const pid = (await desk()).proposals.at(-1)!.pid;
    await lockFindings(vikram, pid, OK);
    await decide(vikram, pid, true, "ok", CHECKED);
    return (await desk()).holds.at(-1)!;
  }
  throw new Error("no holdable account");
}

describe("victim status from the live record", () => {
  beforeEach(() => useStore(new MemoryStore()));

  it("is a named CASE-001 victim and moves as staff act: traced, held, return ordered, returned, closed", async () => {
    let s = victimStatus(victim, await desk())!;
    expect(s.name).toBe("Geeta Bose");
    expect(s.lost).toBeGreaterThan(0);
    expect(s.traced).toBeGreaterThan(0);
    expect(s.traced).toBeLessThanOrEqual(s.lost);
    expect(s.current).toBe(0);
    await traceIt(priya, "CASE-001");
    expect(victimStatus(victim, await desk())!.current).toBe(steps.indexOf("Money traced"));
    const h = await holdGeetasMoney();
    s = victimStatus(victim, await desk())!;
    expect(s.current).toBe(steps.indexOf("Money on hold"));
    expect(s.held).toBeGreaterThan(0);
    expect(s.held).toBeLessThanOrEqual(s.traced);

    await expect(closeCase(meera, "CASE-001")).rejects.toThrow(/still active/);
    if (h.hold.amount >= 50_000_00) await expect(proposeReturn(priya, h.hold.id, "POLICE", "PS/42/2026")).rejects.toThrow(/court order/);
    await expect(proposeReturn(priya, h.hold.id, "COURT", "")).rejects.toThrow(/reference/);
    await expect(proposeReturn(priya, h.hold.id, "COURT", "abcd")).rejects.toThrow(/as it is written/);
    await proposeReturn(priya, h.hold.id, "COURT", "CMM/123/2026");
    const p = (await desk()).proposals.at(-1)!;
    expect(p.kind).toBe("RETURN");
    expect(p.split!.reduce((t, l) => t + l.amount, 0)).toBe(h.hold.amount);
    expect(victimStatus(victim, await desk())!.current).toBe(steps.indexOf("Return ordered"));
    await expect(decide(priya, p.pid, true, "")).rejects.toThrow(/supervisor/);
    await decide(vikram, p.pid, true, "");

    let d = await desk();
    const row = d.holds.find((x) => x.hold.id === h.hold.id)!;
    expect(row.hold.state).toBe("RELEASED");
    expect(row.returned!.split.length).toBe(p.split!.length);
    s = victimStatus(victim, d)!;
    expect(s.current).toBe(steps.indexOf("Money returned"));
    expect(s.returned).toBe(p.split!.find((l) => l.victim === geeta())!.amount);
    expect(s.held).toBe(0);

    await expect(closeCase(priya, "CASE-001")).rejects.toThrow(DeskError);
    // The other accounts of the case come first: settled by Priya, signed off by Vikram where they need it.
    await expect(closeCase(meera, "CASE-001")).rejects.toThrow(/still to decide/);
    for (const r of draftPlan(await desk(), "CASE-001", (x) => x).filter((x) => !x.emptied)) await decideAccount(priya, r.account, "NO_HOLD", "Other", "Settled for this test");
    for (const x of (await desk()).decisions.filter((y) => y.caseId === "CASE-001" && y.open && y.needsSignoff && !y.signoff && !y.pid)) await signoff(vikram, x.did, true, "");
    await closeCase(meera, "CASE-001");
    await expect(closeCase(meera, "CASE-001")).rejects.toThrow(/Already/);
    d = await desk();
    expect(d.closed.get("CASE-001")!.returned).toBe(h.hold.amount);
    expect(victimStatus(victim, d)!.closed).toBe(true);
    expect((await verifyChain(d.chain)).ok).toBe(true);
  });

  it("the split is pro rata to each victim's money in the account and adds up exactly", async () => {
    const v = [...model().accounts.values()].find((x) => Object.keys(x.victimShares).length > 2 && x.traced > 0 && model().caseOfAccount.get(x.a.id))!;
    const lines = returnSplit(await desk(), v.a.id, model().caseOfAccount.get(v.a.id)!, 1_234_567);
    expect(lines.reduce((t, l) => t + l.amount, 0)).toBe(1_234_567);
  });

  it("with every CASE-001 hold placed on Priya's plan and her mule calls, nobody is shown more on hold than traced, nor traced more than lost", async () => {
    const { sendPlan, approveClean, cleanGroup, reviewBrief } = await import("@/lib/server/desk");
    const { signAll } = await import("./intake");
    await traceIt(priya, "CASE-001");
    await sendPlan(priya, "CASE-001", [], { opened: await signAll(priya, "CASE-001") });
    let d = await desk();
    // Vikram approves every waiting hold: one in full, the clean group together, the rest one by one.
    const all = Object.fromEntries(["path", "amount", "income", "police"].map((k) => [k, { verdict: "agree" }]));
    const g = cleanGroup(d, vikram.id);
    if (g.spot) { await reviewBrief(vikram, g.spot, all); await approveClean(vikram, g.pids, "Checked one in full"); }
    for (const p of (await desk()).proposals.filter((x) => x.caseId === "CASE-001" && x.kind === "HOLD" && x.status === "pending")) {
      await lockFindings(vikram, p.pid, OK);
      await decide(vikram, p.pid, true, "ok", CHECKED);
    }
    d = await desk();
    const held = d.holds.filter((h) => h.caseId === "CASE-001" && h.hold.state === "ACTIVE");
    expect(held.length).toBeGreaterThan(2);
    for (const h of held) expect(returnSplit(d, h.hold.account, "CASE-001", h.hold.amount).reduce((t, l) => t + l.amount, 0)).toBe(h.hold.amount);
    for (const k of case1().complaints) {
      const mine = held.reduce((t, h) => t + (returnSplit(d, h.hold.account, "CASE-001", h.hold.amount).find((l) => l.victim === k.victim)?.amount ?? 0), 0);
      const { victimOnHoldTrace } = await import("@/lib/server/money");
      const traced = victimOnHoldTrace(d, "CASE-001", k.victim);
      expect(mine).toBeLessThanOrEqual(traced);
      expect(traced).toBeLessThanOrEqual(W.txns.find((x) => x.id === k.txnId)!.amount);
    }
    const s = victimStatus(victim, d)!;
    expect(s.held).toBeGreaterThan(0);
    expect(s.held).toBeLessThanOrEqual(s.traced);
    expect(s.traced).toBeLessThanOrEqual(s.lost);
  });

  it("a return is a return everywhere: proof, case money, Meera's unheld line and the victim's own figure", async () => {
    const { sendPlan, approveClean, cleanGroup, reviewBrief } = await import("@/lib/server/desk");
    const { signAll } = await import("./intake");
    const { caseProof } = await import("@/lib/server/proof");
    const { allHere, caseMoney, holdBasis, victimOnHoldTrace } = await import("@/lib/server/money");
    const { headline } = await import("@/lib/server/world");
    await traceIt(priya, "CASE-001");
    await sendPlan(priya, "CASE-001", [], { opened: await signAll(priya, "CASE-001") });
    expect(Object.values((await desk()).trails.get("CASE-001")!.calls).filter((k) => k.role === "mule").length).toBe(3);
    const all = Object.fromEntries(["path", "amount", "income", "police"].map((k) => [k, { verdict: "agree" }]));
    const g = cleanGroup(await desk(), vikram.id);
    if (g.spot) { await reviewBrief(vikram, g.spot, all); await approveClean(vikram, g.pids, "Checked one in full"); }
    for (const p of (await desk()).proposals.filter((x) => x.caseId === "CASE-001" && x.kind === "HOLD" && x.status === "pending")) {
      await lockFindings(vikram, p.pid, OK);
      await decide(vikram, p.pid, true, "ok", CHECKED);
    }
    let d = await desk();
    const active = () => d.holds.filter((h) => h.hold.state === "ACTIVE");
    expect(active().filter((h) => h.caseId === "CASE-001").length).toBe(9);
    const unheld = () => {
      const rows = active().map((h) => ({ account: h.hold.account, held: h.hold.amount, traced: holdBasis(d, h.caseId, h.hold.account).traced }));
      return headline(new Map(rows.map((r) => [r.account, r.held])), allHere(d), new Map(rows.map((r) => [r.account, r.traced]))).unheld;
    };
    const before = { accepted: caseProof(d, "CASE-001")!.totals.accepted, all: allHere(d), unheld: unheld(), here: caseMoney(d, "CASE-001")! };
    // H-38728 on the e2e desk; here, the first CASE-001 hold.
    const h = d.holds.find((x) => x.hold.id === "H-38728") ?? active().find((x) => x.caseId === "CASE-001")!;
    await proposeReturn(priya, h.hold.id, "COURT", "CMM/123/2026");
    await decide(vikram, (await desk()).proposals.at(-1)!.pid, true, "");
    d = await desk();
    const back = d.holds.find((x) => x.hold.id === h.hold.id)!;
    const sent = back.returned!.split.reduce((t, l) => t + l.amount, 0);
    expect(sent).toBe(h.hold.amount);
    const pf = caseProof(d, "CASE-001")!;
    expect(pf.rows.find((r) => r.account === h.hold.account)!.status).toBe("returned");
    expect(pf.totals.accepted).toBe(before.accepted);
    expect(allHere(d)).toBe(before.all - sent);
    expect(unheld()).toBeLessThanOrEqual(before.unheld);
    const after = caseMoney(d, "CASE-001")!;
    expect(after.returned).toBe(sent);
    expect(Math.abs(after.lost - after.here - after.gone - after.takenOut - after.returned)).toBeLessThan(300);
    for (const k of case1().complaints) {
      const mine = back.returned!.split.filter((l) => l.victim === k.victim).reduce((t, l) => t + l.amount, 0);
      const traced = Math.max(0, victimOnHoldTrace(d, "CASE-001", k.victim) - mine);
      expect(traced + mine).toBeLessThanOrEqual(W.txns.find((x) => x.id === k.txnId)!.amount);
    }
    const s = victimStatus(victim, d)!;
    expect(s.traced + s.returned).toBeLessThanOrEqual(s.lost);
  });

  it("one basis for every per-account and per-victim figure: CSV, Meera's unheld line, Telco-A's victim figure, the mule-call line", async () => {
    const { sendPlan, approveClean, cleanGroup, reviewBrief } = await import("@/lib/server/desk");
    const { signAll } = await import("./intake");
    const { allHere, caseMoney, holdBasis } = await import("@/lib/server/money");
    const { headline } = await import("@/lib/server/world");
    const { hereByVictim } = await import("@/lib/server/telcotrace");
    await traceIt(priya, "CASE-001");
    await sendPlan(priya, "CASE-001", [], { opened: await signAll(priya, "CASE-001") });
    const all = Object.fromEntries(["path", "amount", "income", "police"].map((k) => [k, { verdict: "agree" }]));
    const g = cleanGroup(await desk(), vikram.id);
    if (g.spot) { await reviewBrief(vikram, g.spot, all); await approveClean(vikram, g.pids, "Checked one in full"); }
    for (const p of (await desk()).proposals.filter((x) => x.caseId === "CASE-001" && x.kind === "HOLD" && x.status === "pending")) {
      await lockFindings(vikram, p.pid, OK);
      await decide(vikram, p.pid, true, "ok", CHECKED);
    }
    const d = await desk();
    const active = d.holds.filter((h) => h.hold.state === "ACTIVE");
    expect(active.length).toBe(9);
    // The CSV's traced_inr column: no hold above the money it was sized on.
    for (const h of active) expect(h.hold.amount).toBeLessThanOrEqual(holdBasis(d, h.caseId, h.hold.account).traced);
    const rows = active.map((h) => ({ account: h.hold.account, held: h.hold.amount, traced: holdBasis(d, h.caseId, h.hold.account).traced }));
    const hl = headline(new Map(rows.map((r) => [r.account, r.held])), allHere(d), new Map(rows.map((r) => [r.account, r.traced])));
    expect(hl.held + hl.unheld).toBe(allHere(d));
    const s = victimStatus(victim, d)!;
    const tel = hereByVictim(d, [{ caseId: "CASE-001", victim: geeta() } as never]).get(geeta())!;
    expect(Math.floor(tel / 100)).toBe(Math.floor(s.traced / 100));
    const mo = caseMoney(d, "CASE-001")!;
    const rup = (x: number) => Math.floor(Math.round(x) / 100) * 100;
    expect(mo.withCalls!.calls).toBe(3);
    expect(rup(mo.withCalls!.here) + mo.withCalls!.gone + rup(mo.takenOut)).toBe(rup(mo.lost));
  });

  it("only the victim role gets a status", async () => {
    expect(victimStatus({ ...victim, role: "officer" }, await desk())).toBeNull();
  });
});
