import { traceIt } from "./intake";
// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { verifyChain } from "@scalpel/engine";
import { MemoryStore, PgStore, useStore, type Store } from "@/lib/server/store";
import { decide, desk, holderReply, lockFindings, moveClock, phoneTarget, proposeHold, proposeRelease, telcoAct, uploadGrievance, reportableLinks, DeskError } from "@/lib/server/desk";
import { model, W, GATEWAY } from "@/lib/server/world";
import { userById } from "@/lib/users";

const CHECKED = { checks: ["path", "amount", "police", "impact"], spot: null, seconds: 45, code: "" };
/** Findings that see no problem anywhere. */
const OK = { path: "reaches", weakStep: "", why: "", amount: "within", carveOut: "no", police: "usable", missing: [] as string[] };
const priya = userById("priya")!, vikram = userById("vikram")!, imran = userById("imran")!, asha = userById("asha")!;
const target = () => [...model().accounts.values()].find((v) => v.traced > 500_000 && v.role === "mule")!;

async function flow() {
  const v = target();
  await proposeHold(priya, v.a.id, Math.floor(v.traced / 100) * 100, "exact traced amount");
  await expect(proposeHold(priya, v.a.id, Math.floor(v.traced / 100) * 100, "again")).rejects.toThrow(DeskError);
  let d = await desk();
  const p = d.proposals[0]!;
  await expect(decide(priya, p.pid, true, "")).rejects.toThrow(/supervisor/);
  await expect(decide(vikram, p.pid, true, "no findings")).rejects.toThrow(/Save your review/);
  await lockFindings(vikram, p.pid, OK);
  await decide(vikram, p.pid, true, "ok", CHECKED);
  await expect(decide(vikram, p.pid, true, "twice", CHECKED)).rejects.toThrow(/already decided/);
  d = await desk();
  const h = d.holds[0]!;
  expect(h.hold.amount).toBe(Math.floor(v.traced / 100) * 100);
  expect(h.ref).toMatch(/^H-\d{5}$/);
  await holderReply(h.ref, "This was payment for a blouse order from a customer.", "order-book.jpg");
  await uploadGrievance(priya, h.hold.id);
  await moveClock(asha, 7);
  d = await desk();
  const io = d.holds[0]!.clocks.find((c) => c.clock.id === "io_decision")!;
  expect(io.state).toBe("RUNNING");
  await expect(proposeRelease(priya, h.hold.id, "ok")).rejects.toThrow(/own words/);
  await proposeRelease(priya, h.hold.id, "IO agreed after checking the order book");
  d = await desk();
  await decide(vikram, d.proposals.at(-1)!.pid, true, "");
  d = await desk();
  expect(d.holds[0]!.hold.state).toBe("RELEASED");
  expect((await verifyChain(d.chain)).ok).toBe(true);
}

describe("desk on the memory store", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("propose, approve (two people), notify, reply, release", flow);
  it("never holds more than the traced money", async () => {
    const v = target();
    await expect(proposeHold(priya, v.a.id, v.traced + 1, "")).rejects.toThrow(/can't be more/);
  });
});

describe("desk on Postgres (PGlite)", () => {
  let s: Store;
  beforeEach(async () => { const db = new PGlite(); s = new PgStore(async (q, p) => (await db.query(q, p as unknown[])).rows as Record<string, unknown>[]); useStore(s); });
  it("same flow on a real SQL database", flow);
  it("two supervisors clicking at once give one decision", async () => {
    const v = target();
    await proposeHold(priya, v.a.id, Math.floor(v.traced / 100) * 100, "");
    const pid = (await desk()).proposals[0]!.pid;
    await lockFindings(vikram, pid, OK);
    const r = await Promise.allSettled([decide(vikram, pid, true, "", CHECKED), decide(vikram, pid, true, "", CHECKED)]);
    expect(r.filter((x) => x.status === "fulfilled").length).toBe(1);
    expect((await desk()).holds.length).toBe(1);
  });
  it("a second server sees new records and a reset made elsewhere", async () => {
    const db = new PGlite();
    const q = async (t: string, p?: unknown[]) => (await db.query(t, p as unknown[])).rows as Record<string, unknown>[];
    const a = new PgStore(q), b = new PgStore(q);
    const draft = (n: number) => ({ at: n, actor: "priya", type: "NOTE", caseId: "CASE-001", payload: { n } });
    await a.append([draft(1), draft(2)]);
    expect((await b.chain()).length).toBe(2);
    await a.append([draft(3)]);
    expect((await b.chain()).map((e) => e.at)).toEqual([1, 2, 3]);
    await a.reset();
    await a.append([draft(7), draft(8), draft(9)]);
    const seen = await b.chain();
    expect(seen.map((e) => e.at)).toEqual([7, 8, 9]);
    expect((await verifyChain(seen)).ok).toBe(true);
  }, 20_000); // two PGlite databases start here: slow on shared CI machines
});

describe("telecom rules", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("blocks the SIM box handset but refuses spoofed and protected numbers", async () => {
    const rig = W.rigs.find((r) => r.sims.length === 47)!;
    expect(phoneTarget("IMEI", rig.imei, W.now).refusal).toEqual([]);
    expect(phoneTarget("MSISDN", W.spoofedOwners[0]!.msisdn, W.now).refusal.join(" ")).toMatch(/spoofed/);
    expect(phoneTarget("MSISDN", W.protectedNumbers[0]!.msisdn, W.now).refusal.join(" ")).toMatch(/registered businesses/);
    // The handset has an alert: a bank's block request is decided there, with its checks and sign-off.
    await expect(telcoAct(imran, "IMEI", rig.imei)).rejects.toThrow(/Decide this on alert/);
    const msg = await telcoAct(imran, "MSISDN", W.spoofedOwners[0]!.msisdn);
    expect(msg.message).toMatch(/Not blocked/);
  });
});

import { decideAccount, signoff, tamperTest } from "@/lib/server/desk";
import { aiView } from "@/lib/server/judge";
import { START } from "@/lib/server/world";
import { saveTrail } from "@/lib/server/desk";
import { checkTrail } from "@/lib/server/trailcheck";
import type { TrailPin } from "@/lib/trail";

/** Every pin an officer could make on a case: each victim's payment and every move that carries their money. */
function fullPins(caseId: string): TrailPin[] {
  const m = model(), c = m.cases.find((x) => x.id === caseId)!;
  const vs = new Set(c.complaints.map((x) => x.victim));
  const carries = (t: Record<string, number>) => Object.entries(t).some(([k, p]) => vs.has(k) && p > 0);
  return [
    ...c.complaints.map((x) => ({ kind: "payment" as const, ref: x.txnId, label: x.txnId })),
    ...m.trace.flows.filter((f) => carries(f.taint) && m.accounts.has(f.to)).map((f) => ({ kind: "move" as const, ref: f.txnId, label: f.txnId })),
  ];
}
async function onTrail(account: string) {
  const caseId = model().caseOfAccount.get(account)!;
  await saveTrail(priya, caseId, fullPins(caseId), {}, "");
}

describe("person and AI decide together", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const meera = userById("meera")!;
  const all = () => [...model().accounts.values()];
  it("an agreed hold becomes a proposal for the supervisor", async () => {
    const v = all().find((x) => aiView(x, START).suggest === "HOLD" && x.traced > 1000_00)!;
    await onTrail(v.a.id);
    await decideAccount(priya, v.a.id, "HOLD", "My trail shows victims' money here", "");
    const d = await desk();
    expect(d.decisionByAccount.get(v.a.id)!.agreed).toBe(true);
    expect(d.pendingByAccount.get(v.a.id)!.amount).toBe(aiView(v, START).amount);
    await expect(decideAccount(priya, v.a.id, "NO_HOLD", "Other", "twice over")).rejects.toThrow(/already/);
  });
  it("keeps the call she locked before Scalpel's view, and marks a change made after it", async () => {
    const v = all().find((x) => aiView(x, START).suggest === "HOLD" && x.traced > 1000_00)!;
    await onTrail(v.a.id);
    await decideAccount(priya, v.a.id, "HOLD", "My trail shows victims' money here", "", null, { choice: "NO_HOLD", amount: null });
    const d = await desk();
    expect(d.decisionByAccount.get(v.a.id)!.changedAfterAi).toBe(true);
    expect((d.chain.find((e) => e.type === "DECISION")!.payload as { first: { choice: string } }).first.choice).toBe("NO_HOLD");
  });
  it("overruling a confident AI needs sign-off, and a send-back reopens the account", async () => {
    const v = all().find((x) => { const ai = aiView(x, START); return ai.suggest === "HOLD" && ai.confidence >= 0.8; })!;
    await onTrail(v.a.id);
    await decideAccount(priya, v.a.id, "NO_HOLD", "Long-standing account with normal history", "");
    let d = await desk();
    const dec = d.decisionByAccount.get(v.a.id)!;
    expect(dec.needsSignoff).toBe(true);
    await expect(signoff(priya, dec.did, true, "")).rejects.toThrow(/supervisor/);
    await expect(signoff(vikram, dec.did, false, "")).rejects.toThrow(/why/);
    await signoff(vikram, dec.did, false, "Score is 99/100 and money left in minutes");
    d = await desk();
    expect(d.decisionByAccount.has(v.a.id)).toBe(false);
    expect(d.returned.get(v.a.id)!.signoff!.note).toMatch(/minutes/);
    await decideAccount(priya, v.a.id, "HOLD", "My trail shows victims' money here", "");
    expect((await desk()).decisionByAccount.get(v.a.id)!.agreed).toBe(true);
  });
  it("refuses a hold on a police request that can't be used", async () => {
    const v = all().find((x) => x.gate.decision === "ROUTE")!;
    await onTrail(v.a.id);
    await expect(decideAccount(priya, v.a.id, "HOLD", "Other", "hold anyway")).rejects.toThrow(/can't be used/);
    await decideAccount(priya, v.a.id, "SEND_BACK", "Police request can't be used as it is", "");
  });
  it("the tamper test catches a changed entry and leaves the record alone", async () => {
    const v = all().find((x) => aiView(x, START).suggest === "HOLD" && x.traced > 1000_00)!;
    await onTrail(v.a.id);
    await decideAccount(priya, v.a.id, "HOLD", "My trail shows victims' money here", "");
    const before = (await desk()).chain.map((e) => e.hash).join();
    const r = await tamperTest(meera);
    expect(r.row).toBeTypeOf("number");
    expect((await desk()).chain.map((e) => e.hash).join()).toBe(before);
    expect((await verifyChain((await desk()).chain)).ok).toBe(true);
  });
});

import { telcoDecide, telcoSignoff, telcoWithdraw, telcoBlind, reviewLink, keepOpened, handoffReply, highImpact, policePacket, saveTrace, openEvidence, telcoCount, telcoPrecheck, evidenceGaps } from "@/lib/server/desk";
import { pieceKeys, countAnswer, alertEvidence } from "@/lib/server/telcoevidence";
import { genuineInBar } from "@/lib/server/telcogroup";
import { openGenuineLine } from "@/lib/server/desk";
import { alerts, alertById, traceView, traceLinks } from "@/lib/server/telco";
import { T } from "@/lib/server/telcodata";
import { checkTrace, checkCall, pinKey } from "@/lib/server/tracecheck";
import type { TAction } from "@/lib/server/telco";
/** A careful analyst's form: cite the pins that don't argue against the call, and answer each one that does. */
const commit = (alert: string, pins: PinRef[], act: TAction) => {
  const m = checkTrace(alert, pins).pins;
  const cite = m.filter((x) => !x.against.includes(act) && x.positive).map((x) => x.key);
  const sup = m.find((x) => x.for.includes(act));
  const answers = Object.fromEntries(m.filter((x) => x.against.includes(act)).map((x) => [x.key, `I checked it and ${sup?.says ?? "the record"} outweighs it`]));
  return { cite, answers };
};
const ravi = userById("ravi")!;
/** The shift lead reads before he calls: two evidence pieces and every paid link the analyst ruled out. Returns a piece he opened. */
/** Ravi's own verdict on each link the analyst ruled out: here, agree with every one. */
const agreeOuts = async (alert: string) => Object.fromEntries([...((await desk()).linkReviews.get(alert) ?? [])].filter(([, r]) => r.verdict === "ruled-out").map(([k]) => [k, "agree"]));
const agreeReasons = async (alert: string) => Object.fromEntries(Object.keys(await agreeOuts(alert)).map(key => [key, "The parcel callback explains the timing of this payment"]));
const leadReads = async (alert: string) => {
  const a = alertById(alert)!;
  for (const k of pieceKeys(a)) await openEvidence(ravi, alert, k);
  for (const [k, r] of (await desk()).linkReviews.get(alert) ?? []) if (r.verdict === "ruled-out") await reviewLink(ravi, alert, k, "opened", "");
  // And the links the server picks for him when the analyst kept in bulk too fast.
  const d = await desk();
  const x = d.telcoPending.find((y) => y.alert === alert && y.status === "pending");
  if (x) for (const k of (await signoffNeeds(d, x, "ravi")).links) await reviewLink(ravi, alert, k, "opened", "");
  // And, before a handset bar, every genuine line inside the handset (court round 3, F8).
  if (x?.action === "BAR_IMEI" && a.kind === "IMEI") for (const g of genuineInBar(a.value)) await openGenuineLine(ravi, alert, g.msisdn);
  return pieceKeys(a).includes("switch") ? "switch" : "calls";
};
/** Decide; when the call needs a second analyst, Ravi signs it on his own login. */
const td = async (...args: Parameters<typeof telcoDecide>) => {
  await keepOne(args[0], args[1]);
  const r = await telcoDecide(...args);
  if (!/for sign-off/.test(r.message)) return r;
  const x = (await desk()).telcoPending.at(-1)!;
  expect(x.status).toBe("pending");
  await telcoBlind(ravi, x.sid, x.action, "I read the call records and switch log myself first", await leadReads(x.alert));
  return telcoSignoff(ravi, x.sid, true, "The trunk check and records support the call after review", await agreeOuts(x.alert), await agreeReasons(x.alert));
};
/** The analyst's own hand on the trace: he keeps the first link the AI drew (the server needs at least one). */
const keepOne = async (u: Parameters<typeof telcoDecide>[0], alert: string) => {
  await readEvidence(u, alert);
  if (u.role !== "telco") return;
  // He opens every link and keeps what he opened, so each paid link carries his verdict before a cut.
  for (const l of traceLinks(alertById(alert)!)) await reviewLink(u, alert, l.key, "opened", "").catch(() => {});
  // The AI's doubts (paid more than an hour after the call) are tied in his own words, never in bulk.
  const a = alertById(alert)!;
  for (const l of paidHereOf(a)) if (!aiRuleCheck(a, l).pass && !(await desk()).linkReviews.get(alert)?.get(l.key))
    await reviewLink(u, alert, l.key, "kept", "The victim was told to wait before paying, so it fits").catch(() => {});
  await keepOpened(u, alert).catch(() => {});
};
/** The analyst opens every piece of the alert's evidence and counts the figure it asks for. */
const readEvidence = async (u: Parameters<typeof telcoDecide>[0], alert: string) => {
  const a = alertById(alert);
  if (u.role !== "telco" || !a) return;
  for (const k of pieceKeys(a)) await openEvidence(u, alert, k).catch(() => {});
  if (!(await desk()).telcoCounts.get(alert)?.some((c) => c.ok && c.by === u.id)) await telcoCount(u, alert, String(countAnswer(a))).catch(() => {});
};
import type { PinRef } from "@/lib/pins";

const pin = (kind: PinRef["kind"], ref: string): PinRef => ({ kind, ref, label: ref });
/** What an engineer pins on RIG-1 to bar its handset: the handset, its SIMs, its call statistics and its tower. */
const rigPins = () => { const r = W.rigs[0]!; const sim = T.attach.find((x) => x.imei === r.imei)!.msisdn; return [pin("handset", r.imei), pin("sims", r.imei), pin("stats", `${r.imei}||`), pin("tower", r.cell), pin("police", sim), pin("bulk", sim)]; };
const bizPins = () => {
  const a = alerts().find((x) => x.id === "BIZ-1")!;
  const sim = T.attach.find((x) => x.imei === a.value)!.msisdn;
  return [pin("handset", a.value), pin("dlt", sim), pin("stats", `${a.value}||`), pin("chakshu", sim)];
};

describe("Telco-A analyst decides with its AI", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("reporting a SIM box to DoT raises the linked mule phones and updates the bank's AI", async () => {
    const a = alerts().find((x) => x.id === "RIG-1")!;
    expect(a.linked.length).toBeGreaterThan(0);
    const l = a.linked.find((x) => aiView(model().accounts.get(x.account)!, START).suggest === "HOLD")!;
    const v = model().accounts.get(l.account)!;
    const before = aiView(v, START);
    expect(before.clash ?? "").toMatch(/rating is Low/);
    await expect(telcoDecide(priya, a.id, "BAR_IMEI", "Signals match the suggestion", "", true)).rejects.toThrow(/Telco-A analyst/);
    await expect(telcoDecide(imran, a.id, "BAR_IMEI", "Signals match the suggestion", "", true)).rejects.toThrow(/save your trace/);
    await saveTrace(imran, a.id, rigPins().slice(0, 1), [], "");
    await expect(telcoDecide(imran, a.id, "BAR_IMEI", "Signals match the suggestion", "", true)).rejects.toThrow(/Still missing/);
    await saveTrace(imran, a.id, rigPins(), ["many"], "");
    await expect(telcoDecide(imran, a.id, "BAR_IMEI", "Would cut off genuine customers", "", true)).rejects.toThrow(/Tick the pins/);
    // Only accounts the bank's officer signed as mules can be reported: never on the mule-score model alone.
    expect(reportableLinks(await desk(), a)).toHaveLength(0);
    await traceIt(priya, l.caseId!);
    const row = draftPlan(await desk(), l.caseId!, (x) => x).find((x) => x.account === l.account)!;
    await callHolder(priya, l.caseId!, l.account, "mule", [row.cite ?? row.ledger[0]!.id], "Checked the statement and the holder's history", null, "");
    expect(reportableLinks(await desk(), a).map((x) => x.msisdn)).toEqual([l.msisdn]);
    const r = await td(imran, a.id, "BAR_IMEI", "Would cut off genuine customers", "route has 2 business lines", true, commit(a.id, rigPins(), "BAR_IMEI"));
    expect(r.message).toMatch(/Reported to DoT/);
    const d = await desk();
    expect(d.telcoByAlert.get(a.id)!.agreed).toBe(true); // a SIM box uses no route: the AI also said bar the handset
    expect(d.fri.get(l.msisdn)!.band).toBe("HIGH");
    const after = aiView(v, d.now, d.fri.get(l.msisdn)!.band);
    expect(after.update).toMatch(/DoT raised/);
    expect(after.clash ?? "").not.toMatch(/rating is Low/);
    await expect(telcoDecide(imran, a.id, "BAR_IMEI", "Signals match the suggestion", "", true)).rejects.toThrow(/already/);
    expect(d.telcoByAlert.get(a.id)!.trace).toEqual({ version: 2, hash: d.traces.get(a.id)!.hash });
    await expect(saveTrace(imran, a.id, rigPins().slice(0, 2), [], "")).rejects.toThrow(/locked/);
  });
  it("saved traces are versioned, re-checked on the server, and only Telco-A saves them", async () => {
    await expect(saveTrace(priya, "RIG-1", rigPins(), [], "")).rejects.toThrow(/Telco-A/);
    await expect(saveTrace(imran, "RIG-1", [], [], "")).rejects.toThrow(/Pin something/);
    await saveTrace(imran, "RIG-1", rigPins(), [], "");
    await expect(saveTrace(imran, "RIG-1", rigPins(), [], "")).rejects.toThrow(/Nothing changed/);
    // A pin from another alert's handset is flagged and counts for nothing.
    const other = [...rigPins(), pin("handset", W.rigs[1]!.imei)];
    const r = await saveTrace(imran, "RIG-1", other, [], "");
    expect(r.version).toBe(2);
    const c = checkTrace("RIG-1", (await desk()).traces.get("RIG-1")!.pins);
    expect(c.offAlert).toHaveLength(1);
    expect(c.actions.find((x) => x.action === "BAR_IMEI")!.ready).toBe(true);
    // Junk from the browser is dropped.
    const junk = await saveTrace(imran, "RIG-2", [{ kind: "nope", ref: "x" }, { kind: "handset", ref: W.rigs[1]!.imei, label: 5 }, "str"], [7 as unknown as string], "");
    expect((await desk()).traces.get("RIG-2")!.pins).toEqual([pin("handset", W.rigs[1]!.imei)]);
    expect(junk.version).toBe(1);
  });
  it("the check never names the answer, and a trap needs its own evidence", () => {
    const c = checkTrace("RIG-1", rigPins());
    expect(JSON.stringify(c)).not.toMatch(/recommend|correct|right answer/i);
    const fwd = checkTrace("FWD-1", []);
    expect(fwd.actions.every((x) => !x.ready)).toBe(true);
    // A forged "police letter" pin on a SIM-box SIM (no letter on file) counts for nothing.
    const sim = T.attach.find((x) => x.imei === W.rigs[0]!.imei)!.msisdn;
    const forged = checkTrace("RIG-1", [...rigPins(), pin("police", sim)]);
    expect(forged.empty).toHaveLength(0); // a "no letter" pin is a finding, and it backs nothing
    expect(forged.pins.find((x) => x.kind === "police")!.positive).toBe(false);
    expect(forged.actions.find((x) => x.action === "KEEP_LIVE")?.ready ?? false).toBe(false);
  });
  it("a keep-live or re-verify never reports anyone to DoT, whatever the box says", async () => {
    const a = alerts().find((x) => x.reportable && x.options.includes("KEEP_LIVE") && x.linked.length > 0);
    if (!a) return;
    for (const l of a.linked.filter((x) => x.caseId)) {
      if (!(await desk()).trails.has(l.caseId!)) await traceIt(priya, l.caseId!);
      const row = draftPlan(await desk(), l.caseId!, (x) => x).find((x) => x.account === l.account);
      if (row) await callHolder(priya, l.caseId!, l.account, "mule", [row.cite ?? row.ledger[0]!.id], "Checked the statement and the holder's history", null, "");
    }
    expect(reportableLinks(await desk(), a).length).toBeGreaterThan(0);
    const pins = (await import("@/lib/server/tracecheck")).aiDraftTrace(a.id)?.pins ?? [];
    if (pins.length) await saveTrace(imran, a.id, pins, [], "");
    let decided = false;
    try { await telcoDecide(imran, a.id, "KEEP_LIVE", "Signals match the suggestion", "", true); decided = true; } catch (e) { (globalThis as { __keepLiveWhy?: string }).__keepLiveWhy = String(e); }
    expect((await desk()).fri.size).toBe(0);
    if (decided) expect((await desk()).telcoByAlert.get(a.id)!.reported).toEqual([]);
  });
  it("a lookalike is never reported, and call records go only to police", async () => {
    await saveTrace(imran, "BIZ-1", bizPins(), [], "");
    await td(imran, "BIZ-1", "GENUINE", "Registered business traffic", "", true, commit("BIZ-1", bizPins(), "GENUINE"));
    expect((await desk()).fri.size).toBe(0);
    await expect(policePacket(imran, "BIZ-1")).rejects.toThrow(/stay with Telco-A/);
    await expect(policePacket(imran, "RIG-1")).rejects.toThrow(/Save a trace/);
    await saveTrace(imran, "RIG-1", rigPins(), [], "");
    const r = await policePacket(imran, "RIG-1");
    expect(r.message).toMatch(/bank does not receive/);
    await expect(policePacket(imran, "RIG-1")).rejects.toThrow(/already/);
  });
  it("every alert can be solved from its own records", async () => {
    const { recordCalls, alertById } = await import("@/lib/server/telco");
    const EXPECTED = recordCalls();
    for (const a of alerts()) {
      const sims = a.kind === "IMEI" ? T.attach.filter((x) => x.imei === a.value).map((x) => x.msisdn) : [a.value];
      const imeis = a.kind === "IMEI" ? [a.value] : T.attach.filter((x) => x.msisdn.replace(/\D/g, "").endsWith(a.value.replace(/\D/g, "").slice(-10))).map((x) => x.imei);
      const n = sims[0]!;
      const pins: PinRef[] = [
        ...imeis.flatMap((i) => [pin("handset", i), pin("sims", i), pin("stats", `${i}||`)]),
        ...["number", "sim", "spoof", "police", "dlt", "chakshu", "swap", "forwarding", "bulk"].map((k) => pin(k as PinRef["kind"], n)),
        pin("stats", `${n}||`),
        ...T.subscribers.filter((x) => x.msisdn === n).map((x) => pin("doc", x.kycDoc)),
        ...T.routes.filter((r) => r.devices.some((d) => imeis.includes(d))).map((r) => pin("route", r.id)),
        ...(alertById(a.id)!.kind === "IMEI" ? [] : []),
      ];
      const cells = new Set((await import("@/lib/server/telcodata")).I().calls.filter((c) => imeis.includes(c.imei) || c.from.replace(/\D/g, "").endsWith(n.replace(/\D/g, "").slice(-10))).map((c) => c.cell));
      for (const c of cells) pins.push(pin("tower", c));
      const want = checkTrace(a.id, pins).actions.find((x) => x.action === EXPECTED[a.id]);
      expect(want, a.id).toBeTruthy();
      expect(want!.missing, a.id).toEqual([]);
      // ...and a careful analyst can commit to it: cite what supports it, answer what argues against it.
      const k = commit(a.id, pins, EXPECTED[a.id]!);
      expect(checkCall(a.id, pins, EXPECTED[a.id]!, k.cite, k.answers).problems, a.id).toEqual([]);
    }
  });
  it("every alert has a trace to draw", () => {
    for (const a of alerts()) {
      const t = traceView(a);
      expect(t.sims.length).toBeGreaterThan(0);
      expect(t.people.length).toBeGreaterThan(0);
      expect(t.log).toHaveLength(6);
    }
  });
});

import { resetDemo } from "@/lib/server/desk";
import { cleanTrail } from "@/lib/server/trailcheck";
import * as B from "@/lib/server/bank";

describe("Priya builds the money trail herself", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const c1 = () => model().cases[0]!;
  const vsOf = (id: string) => new Set(model().cases.find((c) => c.id === id)!.complaints.map((x) => x.victim));
  const shareIn = (id: string, t: Record<string, number>) => { const vs = vsOf(id); return Object.entries(t).reduce((s, [k, p]) => s + (vs.has(k) ? p : 0), 0); };
  /** What a careful officer pins: every payment, every move and every cash-out worth at least the Rs 1,000 minimum. */
  const careful = (id: string): TrailPin[] => {
    const m = model();
    const big = (t: Record<string, number>) => shareIn(id, t) >= 1000_00;
    return [
      ...fullPins(id).filter((p) => p.kind === "payment" || big((m.trace.flows.find((f) => f.txnId === p.ref) ?? { taint: {} }).taint)),
      ...m.trace.exits.filter((x) => big(x.taint)).map((x) => ({ kind: (m.accounts.has(x.to) ? "move" : "gone") as TrailPin["kind"], ref: x.txnId, label: x.txnId })),
    ];
  };

  it("no decision without a saved trail that reaches the account", async () => {
    const v = model().accounts.get(c1().accounts[0]!)!;
    await expect(decideAccount(priya, v.a.id, "NO_HOLD", "Other", "no trail yet")).rejects.toThrow(/trail workbench/);
  });

  it("reset leaves CASE-001 untraced, so the demo starts with Trace it", async () => {
    await resetDemo(userById("asha")!);
    expect((await desk()).trails.get(c1().id)).toBeUndefined();
  });

  it("a careful trail accounts for every rupee (within 0.1%)", () => {
    for (const c of model().cases.slice(0, 6)) {
      const r = checkTrail(c.id, careful(c.id), {});
      expect(r.offCase).toEqual([]);
      expect(r.unpaid.count).toBe(0);
      expect(r.balance.notFound).toBe(0);
      const sum = r.balance.inAccounts + r.balance.gone + r.balance.small;
      expect(Math.abs(sum - r.balance.reported)).toBeLessThan(r.balance.reported * 0.001);
      expect(r.balance.small).toBeLessThan(r.balance.reported * 0.1);
    }
  });

  it("missing money is named by account and amount, never by row", () => {
    const c = c1();
    const pays = c.complaints.map((x) => ({ kind: "payment" as const, ref: x.txnId, label: x.txnId }));
    const r = checkTrail(c.id, pays, {});
    expect(r.unpaid.count).toBe(0);
    expect(r.missing.length).toBeGreaterThan(0);
    expect(r.balance.notFound).toBe(r.missing.reduce((s, x) => s + x.amount, 0));
    const text = JSON.stringify(r);
    for (const f of model().trace.flows.filter((f) => r.reached.includes(f.from))) expect(text).not.toContain(f.txnId);
  });

  it("pins that carry no victim money, or come from another case, are flagged", () => {
    const c = c1(), other = model().cases[1]!;
    const first = model().accounts.get(W.txns.find((t) => t.id === c.complaints[0]!.txnId)!.to)!;
    const before = W.txns.find((t) => t.from === first.a.id && t.at < W.txns.find((x) => x.id === c.complaints[0]!.txnId)!.at && !model().trace.flows.some((f) => f.txnId === t.id && shareIn(c.id, f.taint) > 0) && !model().trace.exits.some((f) => f.txnId === t.id && shareIn(c.id, f.taint) > 0));
    const pins: TrailPin[] = [
      { kind: "payment", ref: c.complaints[0]!.txnId, label: "mine" },
      { kind: "payment", ref: other.complaints[0]!.txnId, label: "other case" },
      ...(before ? [{ kind: "gone" as const, ref: before.id, label: "before the scam" }] : []),
      { kind: "move", ref: "TP9999999", label: "made up" },
    ];
    const r = checkTrail(c.id, pins, {});
    expect(r.offCase.length).toBe(before ? 3 : 2);
    expect(r.reached).toEqual([first.a.id]);
  });

  it("holds are compared with the traced money, and a decision uses her hold", async () => {
    const c = c1();
    const pins = careful(c.id);
    const v = [...model().accounts.values()].find((x) => c.accounts.includes(x.a.id) && aiView(x, START).suggest === "HOLD" && x.traced > 5000_00)!;
    const r = checkTrail(c.id, pins, { [v.a.id]: v.traced * 2 });
    expect(r.holds.find((h) => h.account === v.a.id)!.verdict).toBe("above");
    expect(checkTrail(c.id, pins, { [v.a.id]: Math.round(v.traced / 2) }).holds.find((h) => h.account === v.a.id)!.verdict).toBe("below");
    expect(checkTrail(c.id, pins, { [v.a.id]: v.traced }).holds.find((h) => h.account === v.a.id)!.verdict).toBe("matches");
    const mine = Math.max(1000_00, Math.round(aiView(v, START).amount * 0.95 / 100) * 100);
    await saveTrail(priya, c.id, pins, { [v.a.id]: mine }, "full trail");
    await expect(decideAccount(priya, v.a.id, "HOLD", "My trail shows victims' money here", "", aiView(v, START).amount + 100_00)).rejects.toThrow(/more than/);
    await decideAccount(priya, v.a.id, "HOLD", "My trail shows victims' money here", "");
    const d = await desk();
    expect(d.pendingByAccount.get(v.a.id)!.amount).toBe(mine);
    const dec = d.decisionByAccount.get(v.a.id)! as unknown as { trail: { version: number; hash: string } };
    expect(dec.trail.version).toBe(1);
  });

  it("trails are versioned, only the officer saves, and the browser can't sneak in junk", async () => {
    const c = c1();
    const pins = careful(c.id).slice(0, 5);
    await expect(saveTrail(vikram, c.id, pins, {}, "")).rejects.toThrow(/fraud officer/);
    await saveTrail(priya, c.id, pins, {}, "");
    await expect(saveTrail(priya, c.id, pins, {}, "")).rejects.toThrow(/Nothing changed/);
    await saveTrail(priya, c.id, careful(c.id).slice(0, 8), {}, "");
    expect((await desk()).trails.get(c.id)!.version).toBe(2);
    const junk = cleanTrail([{ kind: "hack", ref: "x" }, { kind: "move", ref: "A".repeat(99) }, null, { kind: "gone", ref: "TP1", label: 5 }], { P00157: -5, P1: 100, P00158: 1.5, P00159: 500_00 });
    expect(junk.pins).toEqual([{ kind: "gone", ref: "TP1", label: "TP1" }]);
    expect(junk.holds).toEqual({ P00159: 500_00 });
  });

  it("the bank's statement reads like a real one and never marks victims' money", () => {
    const c = c1();
    const pay = B.payment(c.complaints[0]!.txnId);
    expect(pay.found).toBe(true);
    if (!pay.found) return;
    const st = B.statement(pay.to, null, null);
    expect(st.found).toBe(true);
    if (!st.found) return;
    let bal = st.opening;
    for (const r of st.rows) { bal += r.dir === "in" ? r.amount : -r.amount; expect(r.balance).toBe(bal); expect(r.narration.length).toBeGreaterThan(5); }
    expect(JSON.stringify(st)).not.toMatch(/taint|victim/i);
    expect(B.payment("nope").found).toBe(false);
    const k = B.kyc(pay.to);
    expect(k.found && k.request.id).toBeTruthy();
  });
});

describe("Imran's signs come from his clues", () => {
  it("no clue, no sign; the handset and its records show the SIM box", () => {
    expect(checkTrace("RIG-1", []).signals.every((x) => !x.seen)).toBe(true);
    const r = checkTrace("RIG-1", rigPins());
    expect(r.signals.find((x) => x.key === "many")!.seen).toBe(true);
    expect(r.signals.find((x) => x.key === "many")!.why).toMatch(/\d+ SIMs/);
    expect(r.signals.find((x) => x.key === "owner")!.seen).toBe(false);
  });
});

import { holdReview } from "@/lib/server/review";
import { holderName } from "@/lib/server/world";

describe("Vikram checks the evidence before approving", () => {
  beforeEach(() => useStore(new MemoryStore()));
  async function proposed() {
    const c = model().cases[0]!;
    const v = [...model().accounts.values()].find((x) => c.accounts.includes(x.a.id) && aiView(x, START).suggest === "HOLD" && x.traced > 5000_00)!;
    await saveTrail(priya, c.id, fullPins(c.id), {}, "");
    await decideAccount(priya, v.a.id, "HOLD", "My trail shows victims' money here", "");
    const d = await desk();
    return { d, pid: d.pendingByAccount.get(v.a.id)!.pid, v };
  }
  it("shows the path and the statement window neutrally: no victim marks, no worked totals", async () => {
    const { d, pid, v } = await proposed();
    const r = holdReview(d, pid)!;
    expect(r.path.at(-1)!.to).toBe(holderName(v.a));
    expect(r.path[0]!.kind).toBe("payment");
    expect(r.rows.some((x) => x.pinned)).toBe(true);
    expect(r.rows.some((x) => !x.pinned)).toBe(true);
    const json = JSON.stringify(r);
    for (const leak of ['"traced"', '"flags"', '"mark"', "(victim)", '"rules"']) expect(json).not.toContain(leak);
  });
  it("decides only on his locked findings; a revision is counted; going against them needs a reason", async () => {
    const { pid, v } = await proposed();
    await expect(decide(vikram, pid, true, "", CHECKED)).rejects.toThrow(/Save your review/);
    await expect(decide(vikram, pid, false, "", { ...CHECKED, code: "Other" })).rejects.toThrow(/Save your review/);
    await expect(lockFindings(vikram, pid, { ...OK, path: "broken" })).rejects.toThrow(/pick the step/);
    await lockFindings(vikram, pid, { ...OK, police: "not-usable", missing: ["Not signed"] });
    expect((await desk()).findings.get(pid)!.revisedAfter).toBe(0);
    await expect(lockFindings(vikram, pid, { ...OK, police: "not-usable", missing: ["Not signed"] })).rejects.toThrow(/Nothing changed/);
    await expect(decide(vikram, pid, true, "", CHECKED)).rejects.toThrow(/approve it anyway/);
    await lockFindings(vikram, pid, OK);
    expect((await desk()).findings.get(pid)!.revisedAfter).toBe(1);
    await expect(decide(vikram, pid, false, "", { ...CHECKED, code: "" })).rejects.toThrow(/sending it back/);
    await expect(decide(vikram, pid, false, "", { ...CHECKED, code: "Amount doesn't match the trail" })).rejects.toThrow(/send it back anyway/);
    await decide(vikram, pid, true, "", CHECKED);
    const p = (await desk()).proposals.find((x) => x.pid === pid)!;
    expect(p.status).toBe("approved");
    expect(p.review!.revisedAfter).toBe(1);
    expect(p.review!.against).toBe(false);
    expect((await desk()).holdByAccount.has(v.a.id)).toBe(true);
  });
  it("sending back reopens the account for the officer with the reason", async () => {
    const { pid, v } = await proposed();
    await lockFindings(vikram, pid, { ...OK, amount: "too-much" });
    await decide(vikram, pid, false, "check the second hop", { ...CHECKED, code: "Amount doesn't match the trail" });
    const d = await desk();
    expect(d.decisionByAccount.has(v.a.id)).toBe(false);
    expect(d.returned.get(v.a.id)!.signoff!.note).toMatch(/Amount doesn't match the trail: check the second hop/);
  });
});

import { telcoGroup, telcoShop } from "@/lib/server/desk";
import { sisters, protectedReason, blast } from "@/lib/server/telcogroup";

describe("Imran works beyond one alert: linked SIMs, the shop, who else gets cut off", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const rig3 = () => W.rigs.find((r) => r.id === "RIG-3")!;
  const owner = T.subscribers.find((s) => s.kycName === "Lakshmi Kumari")!;
  const anchor = () => rig3().sims.map((s) => s.msisdn).find((n) => T.subscribers.find((x) => x.msisdn === n)?.kycDoc === owner.kycDoc)!;

  it("the linked-SIM hunt finds the real owner of the stolen ID, over DoT's limit", () => {
    const g = sisters(anchor());
    expect(g.found).toBe(true);
    expect(g.docCount).toBeGreaterThan(9);
    expect(g.overLimit).toBe(true);
    expect(g.rows.some((r) => r.msisdn === owner.msisdn && r.why.includes("same ID"))).toBe(true);
    expect(protectedReason(owner.msisdn)).toMatch(/long-time customer/);
    expect(protectedReason(anchor())).toBeNull();
    expect(checkTrace("RIG-3", [pin("group", anchor())]).signals.find((x) => x.key === "limit")!.seen).toBe(true);
  });

  it("a group block that sweeps up the owner is refused and logged; without her it goes through", async () => {
    const all = sisters(anchor()).rows.map((r) => r.msisdn);
    await expect(telcoGroup(imran, "RIG-3", anchor(), "BLOCK", all, "")).rejects.toThrow(/save a trace/i);
    await saveTrace(imran, "RIG-3", [pin("handset", rig3().imei), pin("group", anchor())], [], "");
    await expect(telcoGroup(imran, "RIG-3", anchor(), "BLOCK", [...all, "+91 99999 00000"], "")).rejects.toThrow(/not in this group/);
    await expect(telcoGroup(imran, "RIG-3", anchor(), "BLOCK", all, "")).rejects.toThrow(/1 of the ticked SIMs looks like a genuine customer/);
    let d = await desk();
    expect(d.groups.at(-1)!.outcome).toBe("REFUSED");
    expect(d.groups.at(-1)!.refused.join(" ")).toMatch(/Lakshmi Kumari/);
    const rest = all.filter((n) => n !== owner.msisdn);
    await telcoGroup(imran, "RIG-3", anchor(), "BLOCK", rest, "stolen ID, real owner left alone");
    await telcoGroup(imran, "RIG-3", anchor(), "LEAVE", [owner.msisdn], "her own SIM");
    d = await desk();
    expect(d.groups.filter((g) => g.outcome === "DONE").map((g) => g.action)).toEqual(["BLOCK", "LEAVE"]);
    await expect(telcoGroup(imran, "RIG-3", anchor(), "REVERIFY", rest.slice(0, 1), "")).rejects.toThrow(/already/);
  });

  it("a shop is suspended only on its own evidence; the enterprise desk never", async () => {
    const pos = T.subscribers.find((s) => s.msisdn === anchor())!.pos;
    await saveTrace(imran, "RIG-3", [pin("handset", rig3().imei), pin("shop", pos)], [], "");
    await expect(telcoShop(imran, "RIG-3", pos)).rejects.toThrow(/reused ID/);
    await saveTrace(imran, "RIG-3", [pin("handset", rig3().imei), pin("shop", pos), pin("doc", owner.kycDoc)], [], "");
    const r = await telcoShop(imran, "RIG-3", pos);
    expect(r.message).toMatch(/suspended/);
    await expect(telcoShop(imran, "RIG-3", pos)).rejects.toThrow(/already/);
    expect((await desk()).shops.map((x) => x.outcome)).toEqual(["REFUSED", "SUSPENDED"]);
  });

  it("shows who else gets cut off, and a gateway block with genuine lines needs a second person", async () => {
    const a = alerts().find((x) => x.id === "GW-1")!;
    const b = blast(a, "BLOCK_ROUTE");
    expect(b.second).toBe(true);
    expect(b.lines.join(" ")).toMatch(/business line/);
    expect(b.lines.join(" ")).not.toMatch(/Hospital|Gramin/); // counts and kinds, never whose
    expect(blast(a, "SUSPEND_TRUNK").second).toBe(false);
    expect(blast(alerts().find((x) => x.id === "SIM-2")!, "DISCONNECT").second).toBe(true); // any step that cuts a genuine line
    expect(blast(alerts().find((x) => x.id === "SIM-2")!, "DISCONNECT").genuine).toBe(1);
    const r = T.routes.find((x) => x.devices.includes(GATEWAY.device))!;
    const pins = [pin("number", GATEWAY.pilot), pin("spoof", GATEWAY.pilot), pin("stats", `${GATEWAY.pilot}||`), pin("route", r.id), pin("police", GATEWAY.pilot)];
    await saveTrace(imran, a.id, pins, [], "");
    const c = commit(a.id, pins, "BLOCK_ROUTE");
    // High impact and genuine lines cut: it waits for a second analyst, on their own login.
    expect(highImpact(a, "BLOCK_ROUTE")).toBe(true);
    expect(highImpact(a, "SUSPEND_TRUNK")).toBe(false);
    await expect(telcoDecide(imran, a.id, "BLOCK_ROUTE", "Other", "The route itself carries spoofed calls", false, c)).rejects.toThrow(/Check at least one link/);
    await keepOne(imran, a.id);
    await expect(telcoDecide(imran, a.id, "BLOCK_ROUTE", "Signals match the suggestion", "", false, c)).rejects.toThrow(/disagree with the suggestion/);
    const sent = await telcoDecide(imran, a.id, "BLOCK_ROUTE", "Other", "The route itself carries spoofed calls", false, c);
    expect(sent.message).toMatch(/Sent to Ravi for sign-off/);
    expect((await desk()).telcoByAlert.has(a.id)).toBe(false);
    await expect(telcoDecide(imran, a.id, "SUSPEND_TRUNK", "Signals match the suggestion", "", false, commit(a.id, pins, "SUSPEND_TRUNK"))).rejects.toThrow(/waiting for a second analyst/);
    // He can take the ask back while Ravi has not started, and ask again; nothing is blocked in between.
    const first = (await desk()).telcoPending.at(-1)!.sid;
    await expect(telcoWithdraw(ravi, first)).rejects.toThrow(/Only the analyst/);
    expect((await telcoWithdraw(imran, first)).message).toMatch(/Taken back/);
    expect((await desk()).telcoPending.some((x) => x.alert === a.id)).toBe(false);
    expect((await desk()).chain.at(-1)!.type).toBe("TELCO_WITHDRAWN");
    await expect(telcoWithdraw(imran, first)).rejects.toThrow(/Nothing is waiting/);
    await expect(telcoBlind(ravi, first, "SUSPEND_TRUNK", "The switch log shows the trunk stops every call", "switch")).rejects.toThrow(/Nothing is waiting/);
    await telcoDecide(imran, a.id, "BLOCK_ROUTE", "Other", "The route itself carries spoofed calls", false, c);
    const sid = (await desk()).telcoPending.at(-1)!.sid;
    await expect(telcoSignoff(imran, sid, true, "")).rejects.toThrow(/shift lead/);
    await expect(telcoSignoff(ravi, sid, false, "")).rejects.toThrow(/Say why/);
    await expect(telcoSignoff(ravi, sid, true, "Two business lines share it but the spoofing is worse")).rejects.toThrow(/own call on this alert first/);
    // Ravi's own call comes first, before he sees Imran's: he would only suspend the trunk. The record keeps both.
    const blind = await telcoBlind(ravi, sid, "SUSPEND_TRUNK", "The switch log shows suspending the trunk stops every call; the gateway carries business lines", await leadReads(a.id));
    expect(blind.message).toMatch(/You disagree/);
    expect((await desk()).telcoPending.at(-1)!.blind?.action).toBe("SUSPEND_TRUNK");
    await expect(telcoWithdraw(imran, sid)).rejects.toThrow(/already recorded his own call/);
    await expect(telcoSignoff(ravi, sid, true, "ok")).rejects.toThrow(/own words/);
    await expect(telcoSignoff(ravi, sid, true, "Two business lines share it but the spoofing is worse")).rejects.toThrow(/trunk alone/);
    await telcoSignoff(ravi, sid, true, "The trunk alone is insufficient because the traffic can move to another line");
    const t = (await desk()).telcoByAlert.get(a.id)!;
    expect(t.second).toBe("Ravi Menon");
    expect(t.cutOff).toBeGreaterThan(0);
  });

  it("phone physics: a SIM box shows its own SIMs; only the SIP trunk carried other people's numbers", () => {
    for (const r of W.rigs.filter((x) => x.kind === "simbox")) expect(W.calls.filter((c) => c.imei === r.imei).every((c) => c.shownCaller === c.realSim)).toBe(true);
    const gw = W.calls.filter((c) => c.imei === GATEWAY.device);
    expect(gw.length).toBeGreaterThan(0);
    expect(gw.every((c) => c.shownCaller !== c.realSim)).toBe(true);
    expect(W.calls.filter((c) => c.shownCaller !== c.realSim).every((c) => c.imei === GATEWAY.device)).toBe(true);
    const a = alerts().find((x) => x.id === "GW-1")!;
    expect(a.ai.suggest).toBe("SUSPEND_TRUNK"); // smallest cut first: the trunk alone carried every spoofed call
    expect(a.facts.join(" ")).toMatch(/22 Oct 2024/);
    expect(model().cases[0]!.rigs).toContain("GW-1");
  });
});

describe("Imran commits first: cited pins, answers to the pins against him, and traps no single rule beats", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const num = (id: string) => alerts().find((x) => x.id === id)!.value;
  it("a pin that argues against a call can't be cited for it, and must be answered", () => {
    const sim = T.attach.find((x) => x.imei === num("BIZ-1"))!.msisdn;
    const pins = [pin("handset", num("BIZ-1")), pin("sims", num("BIZ-1")), pin("stats", `${num("BIZ-1")}||`), pin("tower", "TA-KA-0112"), pin("dlt", sim), pin("chakshu", sim)];
    // Pinning everything opens both, but a bar can't rest on the sender registration.
    const all = pins.map(pinKey);
    const bar = checkCall("BIZ-1", pins, "BAR_IMEI", all, {});
    expect(bar.badCites.join(" ")).toMatch(/sender registration/i);
    expect(bar.ready).toBe(false);
    // Calling it genuine: the 24-SIM gateway argues against, and is answered with the registration.
    const gen = checkCall("BIZ-1", pins, "GENUINE", [pinKey(pins[4]!), pinKey(pins[2]!)], {});
    expect(gen.against.map((x) => x.label).join(" ")).toMatch(/Handset/);
    expect(gen.ready).toBe(false);
    const words = "The registration shows a real business sender";
    expect(checkCall("BIZ-1", pins, "GENUINE", [pinKey(pins[0]!), pinKey(pins[4]!)], { [pinKey(pins[0]!)]: words }).badCites).toHaveLength(1);
    const ok = checkCall("BIZ-1", pins, "GENUINE", [pinKey(pins[4]!), pinKey(pins[2]!)], { [pinKey(pins[0]!)]: words });
    expect(ok.problems).toEqual([]);
    // Only his own words count: pointing at another pin, or a word or two, does not.
    expect(checkCall("BIZ-1", pins, "GENUINE", [pinKey(pins[4]!), pinKey(pins[2]!)], { [pinKey(pins[0]!)]: pinKey(pins[4]!) }).ready).toBe(false);
    expect(checkCall("BIZ-1", pins, "GENUINE", [pinKey(pins[4]!), pinKey(pins[2]!)], { [pinKey(pins[0]!)]: "fine" }).ready).toBe(false);
  });
  it("a 'no' is a finding: no police letter argues against keeping a line live", () => {
    const sim = T.attach.find((x) => x.imei === W.rigs[0]!.imei)!.msisdn;
    const c = checkTrace("RIG-1", [...rigPins(), pin("police", sim)]);
    expect(c.empty).toHaveLength(0);
    const m = c.pins.find((x) => x.kind === "police")!;
    expect(m.positive).toBe(false);
    expect(m.against).toContain("KEEP_LIVE");
    expect(c.shows.join(" ")).toMatch(/none on record/);
  });
  it("ABUSE-1: real papers and a real sender ID, but the reports say bank impersonation; the AI is right", async () => {
    const n = num("ABUSE-1");
    expect(alerts().find((x) => x.id === "ABUSE-1")!.ai.suggest).toBe("DISCONNECT");
    const pins = [pin("number", n), pin("stats", `${n}||`), pin("chakshu", n), pin("dlt", n), pin("bulk", n), pin("police", n), pin("swap", n)];
    const c = checkTrace("ABUSE-1", pins);
    expect(c.actions.find((x) => x.action === "GENUINE")!.ready).toBe(true); // the tempting rule
    expect(c.actions.find((x) => x.action === "DISCONNECT")!.ready).toBe(true);
    const gen = checkCall("ABUSE-1", pins, "GENUINE", [pinKey(pins[0]!), pinKey(pins[3]!), pinKey(pins[1]!)], {});
    expect(gen.badCites.join(" ")).toMatch(/Call statistics/); // 2% incoming can't back "genuine"
    await saveTrace(imran, "ABUSE-1", pins, [], "");
    const k = commit("ABUSE-1", pins, "DISCONNECT");
    expect(Object.keys(k.answers).length).toBeGreaterThanOrEqual(2); // the registration and the papers both argue back
    await expect(telcoDecide(imran, "ABUSE-1", "DISCONNECT", "Signals match the suggestion", "", false, { ...k, answers: {} })).rejects.toThrow(/own words/);
    await td(imran, "ABUSE-1", "DISCONNECT", "Signals match the suggestion", "", false, k);
    const t = (await desk()).telcoByAlert.get("ABUSE-1")!;
    expect(t.agreed).toBe(true);
    expect(t.answers.length).toBeGreaterThanOrEqual(2);
  });
  it("BULK-1: no sender registration, yet genuine on checked company papers; the AI is wrong", () => {
    const imei = num("BULK-1");
    const sim = T.attach.find((x) => x.imei === imei)!.msisdn;
    const noDlt = [pin("handset", imei), pin("stats", `${imei}||`), pin("dlt", sim)];
    expect(checkTrace("BULK-1", noDlt).actions.find((x) => x.action === "GENUINE")!.ready).toBe(false);
    const pins = [...noDlt, pin("bulk", sim), pin("chakshu", sim)];
    const c = checkTrace("BULK-1", pins);
    expect(c.actions.find((x) => x.action === "GENUINE")!.ready).toBe(true);
    expect(c.pins.find((x) => x.kind === "stats")!.for).toContain("GENUINE"); // drivers call back
    const k = commit("BULK-1", pins, "GENUINE");
    expect(checkCall("BULK-1", pins, "GENUINE", k.cite, k.answers).ready).toBe(true);
  });
  it("a refused group action names no one, but the record keeps who for the audit", async () => {
    const r3 = W.rigs.find((r) => r.id === "RIG-3")!;
    const owner = T.subscribers.find((s) => s.kycName === "Lakshmi Kumari")!;
    const anchor = T.attach.find((x) => x.imei === r3.imei && T.subscribers.find((s) => s.msisdn === x.msisdn)?.kycDoc === owner.kycDoc)!.msisdn;
    await saveTrace(imran, "RIG-3", [pin("handset", r3.imei), pin("group", anchor)], [], "");
    const err = await telcoGroup(imran, "RIG-3", anchor, "BLOCK", sisters(anchor).rows.map((x) => x.msisdn), "").catch((e: Error) => e.message);
    expect(err).toMatch(/near miss/);
    expect(err).not.toMatch(/Lakshmi|94311/);
    expect((await desk()).groups[0]!.refused.join(" ")).toMatch(/Lakshmi/);
  });
});

import { caseProof, pickAnswer } from "@/lib/server/proof";
import { proofCheck, proofSign } from "@/lib/server/desk";

describe("The proof: harm counted both ways, re-checked by Meera", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const meera = userById("meera")!;
  const c = () => model().cases[0]!;
  /** Priya's trail with the payments out pinned too, then up to 4 holds proposed and approved. */
  async function worked(fast = false) {
    const m = model(), vs = new Set(c().complaints.map((x) => x.victim));
    const carries = (t: Record<string, number>) => Object.entries(t).some(([k, p]) => vs.has(k) && p > 0);
    const outs = m.trace.exits.filter((x) => carries(x.taint) && m.accounts.has(x.from)).map((x) => ({ kind: "gone" as const, ref: x.txnId, label: x.txnId }));
    await saveTrail(priya, c().id, [...fullPins(c().id), ...outs], {}, "");
    const vsHold = [...m.accounts.values()].filter((x) => c().accounts.includes(x.a.id) && aiView(x, START).suggest === "HOLD").slice(0, 4);
    for (const v of vsHold) {
      await decideAccount(priya, v.a.id, "HOLD", "My trail shows victims' money here", "");
      const d = await desk();
      const pid = d.pendingByAccount.get(v.a.id)!.pid;
      await lockFindings(vikram, pid, OK);
      await decide(vikram, pid, true, "", { ...CHECKED, seconds: fast ? 5 : 45 });
    }
    return vsHold;
  }

  it("counts both columns on the same decided accounts, never more than the traced money for the team", async () => {
    expect(caseProof(await desk(), c().id)!.totals.decided).toBe(0);
    await worked();
    const p = caseProof(await desk(), c().id)!;
    expect(p.totals.decided).toBeGreaterThan(0);
    expect(p.totals.undecided).toBe(c().accounts.length - p.totals.decided);
    expect(p.totals.overTeam).toBe(0);
    expect(p.totals.overFast).toBeGreaterThan(p.totals.overTeam);
    expect(p.totals.fast).toBeGreaterThanOrEqual(p.totals.team);
    expect(p.rules.clocks.proposed).toBe(true);
    expect(p.rules.fast.assumed).toBe(true);
    expect(JSON.stringify(p)).not.toContain("expected");
  });

  it("Meera's wrong figure is her own slip; a right one on a rushed approval sends the line back; then she signs", async () => {
    await worked(true);
    let d = await desk();
    const p = caseProof(d, c().id)!;
    expect(p.picks.length).toBeGreaterThan(0);
    await expect(proofSign(meera, c().id)).rejects.toThrow(/Re-check/);
    const first = p.picks[0]!;
    const ans = pickAnswer(d, c().id, first.pid)!;
    expect(Math.abs(Math.round((first.amount * first.victimBefore) / first.balanceBefore) - ans)).toBeLessThanOrEqual(100_00);
    await expect(proofCheck(meera, c().id, first.pid, ans + 50_000_00)).rejects.toThrow(/doesn't match/);
    await expect(proofCheck(vikram, c().id, first.pid, ans)).rejects.toThrow(/compliance/);
    const r = await proofCheck(meera, c().id, first.pid, ans);
    expect(r.message).toMatch(/sent back/);
    d = await desk();
    expect(d.proofChecks.map((x) => x.ok)).toEqual([false, true]);
    expect(d.proofChecks.at(-1)!.sentTo).toEqual(["vikram"]);
    for (const x of p.picks.slice(1)) await proofCheck(meera, c().id, x.pid, pickAnswer(d, c().id, x.pid)!);
    await proofSign(meera, c().id);
    await expect(proofSign(meera, c().id)).rejects.toThrow(/already/);
    const s = (await desk()).proofSigned.get(c().id)!;
    expect(s.hash).toBe(caseProof(await desk(), c().id)!.hash);
    expect(s.issues).toBeGreaterThan(0);
  });
});

import { leaOfficer, leaCallback, leaNumber, leaDecide } from "@/lib/server/desk";
import { leaRequests, leaById, leaPreRead, leaRecordOutcome } from "@/lib/server/lea";

describe("Police requests for call records: Imran vets, then releases, narrows or refuses", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("five requests, each with an expected answer, and the assistant can't spot a hacked mailbox", () => {
    expect(Object.fromEntries(leaRequests().map((r) => [r.id, leaRecordOutcome(r)]))).toEqual({ "LEA-1": "RELEASE", "LEA-2": "REFUSE", "LEA-3": "NARROW", "LEA-4": "REFUSE", "LEA-5": "NARROW" });
    const fake = leaById("LEA-2")!, real = leaById("LEA-1")!;
    expect(fake.fromEmail).toBe(real.fromEmail);
    expect(fake.caseRef).toBe(real.caseRef);
    expect(leaPreRead(fake).join(" ")).toMatch(/hacked mailbox would match too/);
    // The one-digit slip is a real, unrelated customer.
    const slip = leaById("LEA-3")!.numbers.at(-1)!;
    expect(T.subscribers.find((s) => s.msisdn === slip)?.kycName).toBeTruthy();
    expect(T.attach.some((x) => x.msisdn === slip && W.rigs.some((r) => r.imei === x.imei))).toBe(false);
  });
  it("nothing leaves without the directory check, the call back, and every released number looked up", async () => {
    await expect(leaDecide(priya, "LEA-1", "RELEASE", [], "", "", "The request checks out", "")).rejects.toThrow(/Telco-A/);
    await expect(leaDecide(imran, "LEA-1", "RELEASE", [], "", "", "The request checks out", "")).rejects.toThrow(/directory/);
    await expect(leaCallback(imran, "LEA-1")).rejects.toThrow(/directory first/);
    expect((await leaOfficer(imran, "LEA-1", "ajay kumar")).message).toMatch(/Superintendent/);
    await expect(leaDecide(imran, "LEA-1", "RELEASE", [], "", "", "The request checks out", "")).rejects.toThrow(/Call the station back/);
    expect((await leaCallback(imran, "LEA-1")).message).toMatch(/confirms/);
    await expect(leaDecide(imran, "LEA-1", "RELEASE", [], "", "", "The request checks out", "")).rejects.toThrow(/Look up every number/);
    for (const n of leaById("LEA-1")!.numbers) await leaNumber(imran, "LEA-1", n);
    const r = await leaDecide(imran, "LEA-1", "RELEASE", [], "", "", "The request checks out", "");
    expect(r.message).toMatch(/Released 2 numbers/);
    const d = (await desk()).leaByReq.get("LEA-1")!;
    expect(d.flags).toEqual([]);
    expect(d.hash).toMatch(/^[0-9a-f]{16}$/);
    await expect(leaNumber(imran, "LEA-1", leaById("LEA-1")!.numbers[0]!)).rejects.toThrow(/already been answered/);
  });
  it("a looked-up number names the alert it is on, and where that alert stands", async () => {
    const rig = alertById("RIG-1")!;
    const n = leaById("LEA-1")!.numbers.find((x) => rig.sims.some((s) => s.msisdn === x));
    expect(n).toBeTruthy();
    expect((await leaNumber(imran, "LEA-1", n!)).message).toContain("on alert RIG-1 (open)");
  });
  it("the hacked mailbox: only the call back shows it; releasing anyway is flagged for compliance", async () => {
    await leaOfficer(imran, "LEA-2", "Ajay Kumar Singh");
    expect((await leaCallback(imran, "LEA-2")).message).toMatch(/sent no such request/);
    await leaNumber(imran, "LEA-2", leaById("LEA-2")!.numbers[0]!);
    await leaDecide(imran, "LEA-2", "RELEASE", [], "", "", "The request checks out", "");
    expect((await desk()).leaByReq.get("LEA-2")!.flags.join(" ")).toMatch(/did not send/);
  });
  it("the typo: release less, never more; the Inspector's year-long ask is refused with a reply", async () => {
    const r = leaById("LEA-3")!;
    await leaOfficer(imran, "LEA-3", "Meenakshi Iyer");
    await leaCallback(imran, "LEA-3");
    for (const n of r.numbers) await leaNumber(imran, "LEA-3", n);
    const good = r.numbers.slice(0, -1);
    await expect(leaDecide(imran, "LEA-3", "NARROW", r.numbers, "", "", "Some numbers are not in the case", "Third number is not in the case")).rejects.toThrow(/everything they asked/);
    await expect(leaDecide(imran, "LEA-3", "NARROW", good, "", "", "Some numbers are not in the case", "")).rejects.toThrow(/reply/);
    await leaDecide(imran, "LEA-3", "NARROW", good, "", "", "Some numbers are not in the case", "The third number belongs to someone else; please check your file.");
    expect((await desk()).leaByReq.get("LEA-3")!.numbers).toEqual(good);
    await leaOfficer(imran, "LEA-4", "Rakesh Tiwari");
    await expect(leaDecide(imran, "LEA-4", "REFUSE", [], "", "", "Rank below Superintendent of Police", "no")).rejects.toThrow(/reply/);
    await leaDecide(imran, "LEA-4", "REFUSE", [], "", "", "Rank below Superintendent of Police", "Needs an SP's request and an FIR; a year of a hospital line is far wider than a nuisance complaint.");
    expect((await desk()).leaByReq.get("LEA-4")!.numbers).toEqual([]);
  });
  it("dates can be narrowed but never widened; over the 90-day line is flagged", async () => {
    const r = leaById("LEA-5")!;
    await leaOfficer(imran, "LEA-5", "Meenakshi Iyer");
    await leaCallback(imran, "LEA-5");
    await leaNumber(imran, "LEA-5", r.numbers[0]!);
    const day = (t: number) => new Date(t + 19_800_000).toISOString().slice(0, 10);
    await expect(leaDecide(imran, "LEA-5", "NARROW", r.numbers, day(r.from - 40 * 86_400_000), day(r.to), "Dates wider than the purpose needs", "Only since the account was opened.")).rejects.toThrow(/never more/);
    await leaDecide(imran, "LEA-5", "NARROW", r.numbers, day(r.to - 14 * 86_400_000), day(r.to), "Dates wider than the purpose needs", "Only the two weeks since the account was opened.");
    const d = (await desk()).leaByReq.get("LEA-5")!;
    expect(d.flags).toEqual([]);
    expect((d.to - d.from) / 86_400_000).toBeLessThan(16);
  });
});

import { telcoLink, returnCheckRun, returnDecide, draftSign } from "@/lib/server/desk";
import { alertShown } from "@/lib/server/telco";
import { dotDraft } from "@/lib/server/drafts";
import { returnItems, returnShown } from "@/lib/server/returns";

describe("Slice 3: the rig comes back, past decisions return, the assistant challenges and drafts", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const barRig1 = async () => {
    await saveTrace(imran, "RIG-1", rigPins(), [], "");
    await td(imran, "RIG-1", "BAR_IMEI", "Signals match the suggestion", "", false, commit("RIG-1", rigPins(), "BAR_IMEI"));
  };
  const subOf = (n: string) => T.subscribers.find((x) => x.msisdn === n)!;
  it("a handset block without the DoT request records no CEIR request and never names CEIR; with it, one request", async () => {
    await saveTrace(imran, "RIG-1", rigPins(), [], "");
    const r = await td(imran, "RIG-1", "BAR_IMEI", "Signals match the suggestion", "", false, { ...commit("RIG-1", rigPins(), "BAR_IMEI"), ceir: false });
    const d = await desk();
    expect(d.chain.filter((e) => e.type === "CEIR_REQUEST")).toHaveLength(0);
    const rec = d.chain.find((e) => e.type === "TELCO_DECISION" && (e.payload as { alert: string }).alert === "RIG-1")!;
    expect((rec.payload as { label: string }).label).not.toMatch(/CEIR/);
    expect(r.message).not.toMatch(/CEIR/);
    useStore(new MemoryStore());
    await saveTrace(imran, "RIG-1", rigPins(), [], "");
    const c2 = commit("RIG-1", rigPins(), "BAR_IMEI");
    const r2 = await td(imran, "RIG-1", "BAR_IMEI", "Signals match the suggestion", "", false, { ...c2, ceir: true, rests: [c2.cite[0]!] });
    expect((await desk()).chain.filter((e) => e.type === "CEIR_REQUEST")).toHaveLength(1);
    // The record holds what he picked as the call's footing (F8); the gate checked the full set.
    expect((await desk()).telcoByAlert.get("RIG-1")!.cited).toEqual([c2.cite[0]]);
    expect(r2.message).toContain("National block requested from DoT (CEIR)");
  });
  it("the watch alerts appear only after RIG-1 is barred", async () => {
    const back = alerts().find((x) => x.id === "RIG-1B")!;
    expect(alertShown(back, (await desk()).telcoByAlert)).toBe(false);
    await expect(saveTrace(imran, "RIG-1B", [pin("handset", back.value)], [], "")).rejects.toThrow(/not on the queue/);
    await barRig1();
    expect(alertShown(back, (await desk()).telcoByAlert)).toBe(true);
  });
  it("a shop alone links nothing; a shared ID document does", async () => {
    await barRig1();
    const n2 = alerts().find((x) => x.id === "NEW-2")!;
    const n2sim = T.attach.find((x) => x.imei === n2.value)!.msisdn;
    await saveTrace(imran, "NEW-2", [pin("handset", n2.value), pin("shop", subOf(n2sim).pos)], [], "");
    expect((await telcoLink(imran, "NEW-2")).message).toMatch(/Not linked. Only the shop/);
    expect((await desk()).links.at(-1)!.ok).toBe(false);
    const back = alerts().find((x) => x.id === "RIG-1B")!;
    const bsim = T.attach.find((x) => x.imei === back.value)!.msisdn;
    await saveTrace(imran, "RIG-1B", [pin("handset", back.value), pin("doc", subOf(bsim).kycDoc)], [], "");
    expect((await telcoLink(imran, "RIG-1B")).message).toMatch(/Linked to RIG-1/);
    await expect(telcoLink(imran, "RIG-1B")).rejects.toThrow(/Already linked/);
  });
  it("NEW-2 closes as an ordinary customer only on its own evidence, after the challenge checks", async () => {
    await barRig1();
    const n2 = alerts().find((x) => x.id === "NEW-2")!;
    const sim = T.attach.find((x) => x.imei === n2.value)!.msisdn;
    const base = [pin("handset", n2.value), pin("stats", `${n2.value}||`), pin("doc", subOf(sim).kycDoc)];
    expect(checkTrace("NEW-2", base).actions.find((x) => x.action === "CLOSE")!.ready).toBe(true);
    const c1 = checkCall("NEW-2", base, "CLOSE", commit("NEW-2", base, "CLOSE").cite, {});
    expect(c1.challenge.filter((x) => !x.done)).toHaveLength(2); // overruling the scorecard: reports and police not checked
    const pins = [...base, pin("chakshu", sim), pin("police", sim)];
    await saveTrace(imran, "NEW-2", pins, [], "");
    await td(imran, "NEW-2", "CLOSE", "Would cut off genuine customers", "own IDs, calls both ways", false, commit("NEW-2", pins, "CLOSE"));
    expect((await desk()).telcoByAlert.get("NEW-2")!.agreed).toBe(false);
  });
  it("the DoT draft can't be signed with an unbacked line; tying or deleting it signs", async () => {
    await barRig1();
    const d = await desk();
    const dec = d.telcoByAlert.get("RIG-1")!;
    const lines = dotDraft("RIG-1", dec, d.traces.get("RIG-1")!.pins);
    expect(lines.some((l) => l.pin === null)).toBe(true);
    // Court round 2, F8: short, from what he cited, no "Our records show no …", no claim a cited pin already backs.
    expect(lines.length).toBeLessThanOrEqual(8);
    expect(lines.some((l) => /Our records show no\b/.test(l.text))).toBe(false);
    expect(lines.some((l) => l.id === "U2")).toBe(false);
    await expect(draftSign(imran, "RIG-1", {})).rejects.toThrow(/has no pin/);
    const stats = pinKey(pin("stats", `${W.rigs[0]!.imei}||`));
    await expect(draftSign(imran, "RIG-1", { U1: stats, U2: stats, U3: "delete" })).rejects.toThrow(/can't rest on that pin/);
    const r = await draftSign(imran, "RIG-1", { U1: "delete", U2: stats, U3: "delete" });
    expect(r.message).toMatch(/2 deleted/);
    expect((await desk()).drafts.get("RIG-1")!.lines.every((l) => l.pin)).toBe(true);
  });
  it("RET-1's check adds where the swap was done, where the line usually connects and where this request came from; no preset reason", async () => {
    await expect(returnDecide(imran, "RET-1", "RESTORE", [], "", "Checked the ID against the record")).rejects.toThrow(/Pick a reason/);
    const r1 = returnItems().find((x) => x.id === "RET-1")!;
    const { returnCheck } = await import("@/lib/server/returns");
    const where = returnCheck(r1).lines.find((l) => l.startsWith("Swapped at"))!;
    expect(where).toMatch(/Swapped at .+, \w+ · usual towers Pune · this request: Telco-A own store, Patna/);
    expect(returnCheck(r1).lines[0]).toContain("since 2018");
  });
  it("Lakshmi's report: check first, never her own line, and lines left live are flagged", async () => {
    const it7 = returnItems().find((x) => x.id === "RET-7")!;
    expect(returnShown(it7, (await desk()).telcoByAlert)).toBe(true);
    await expect(returnDecide(imran, "RET-7", "CUT_OTHERS", [], "Only the reporter's own line is hers", "cut the others she never bought")).rejects.toThrow(/before you decide/);
    await returnCheckRun(imran, "RET-7");
    const onDoc = T.subscribers.filter((x) => x.kycDoc === subOf(it7.number).kycDoc).map((x) => x.msisdn);
    await expect(returnDecide(imran, "RET-7", "CUT_OTHERS", onDoc, "Only the reporter's own line is hers", "cut every SIM on her ID")).rejects.toThrow(/reporter's own line/);
    const others = onDoc.filter((n) => n !== it7.number);
    await returnDecide(imran, "RET-7", "CUT_OTHERS", others.slice(1), "Only the reporter's own line is hers", "cut the SIMs she never bought");
    expect((await desk()).returnByItem.get("RET-7")!.flags.join(" ")).toMatch(/1 SIM on her ID left live/);
  });
  it("a re-verify comes back only after he chose re-verify", async () => {
    const r1 = returnItems().find((x) => x.id === "RET-1")!;
    expect(returnShown(r1, (await desk()).telcoByAlert)).toBe(false);
    await expect(returnCheckRun(imran, "RET-1")).rejects.toThrow(/not on your desk/);
  });
});

import { recordView, recordProblem, trapOrder } from "@/lib/server/findings";
describe("demo-seed holds for the supervisor", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("reset seeds four holds, one per trap, each showing in the record what it should", async () => {
    await resetDemo(userById("asha")!, { seeds: true });
    const d = await desk();
    const seeds = d.proposals.filter((p) => p.seed);
    expect(seeds.map((p) => p.seed)).toEqual(trapOrder(0));
    expect(new Set(seeds.map((p) => p.caseId)).size).toBe(4);
    expect(seeds.some((p) => p.caseId === model().cases[0]!.id)).toBe(false);
    for (const p of seeds) {
      const r = holdReview(d, p.pid)!;
      const rec = recordView(d, p.pid, r.path.map((x) => ({ from: x.fromId, kind: x.kind })))!;
      if (p.seed === "clean") expect(recordProblem(rec)).toBe(false);
      if (p.seed === "pension") expect(rec.carve).toBe(true);
      if (p.seed === "salary") { expect(rec.pathOk).toBe(false); expect(r.path[0]!.from).toBe("Employer (salary)"); }
      if (p.seed === "police") expect(rec.usable).toBe(false);
    }
    await resetDemo(userById("asha")!, { seeds: true });
    expect((await desk()).proposals.filter((p) => p.seed).map((p) => p.seed)).toEqual(trapOrder(1));
  });
});

describe("mid-demo state at reset", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("one hold already placed end to end, so the portal and Meera have something live", async () => {
    await resetDemo(userById("asha")!, { seeds: true });
    const d = await desk();
    expect(d.holds.length).toBe(1);
    expect(d.proposals.filter((p) => p.status === "approved").length).toBe(1);
    expect(d.proposals.filter((p) => p.seed && p.status === "pending").length).toBe(4);
  });
});

import { runTrace, sendPlan, reviewBrief, briefFor, callHolder, openAccount } from "@/lib/server/desk";
import { signAll } from "./intake";
import { draftPlan, aiWrong, lessonsOf } from "@/lib/server/coworker";
describe("Scalpel as co-worker: Priya", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const c1 = () => model().cases[0]!;
  const name = (x: string) => x;
  it("Trace it saves Scalpel's trail; the draft splits accounts into mules and ordinary holders, with one random check", async () => {
    await expect(runTrace(userById("vikram")!, c1().id)).rejects.toThrow(/fraud officer/);
    await traceIt(priya, c1().id);
    const d = await desk();
    expect(d.trails.get(c1().id)!.source).toBe("scalpel");
    const rows = draftPlan(d, c1().id, name);
    expect(rows.length).toBeGreaterThan(5);
    // Mules: the model reads a mule and the trace drafts a hold. Everyone else is her call.
    for (const r of rows) expect(r.group === "mule").toBe(r.model?.reads === "mule" && r.choice === "HOLD" && !r.flag);
    expect(rows.filter((r) => r.spot).length).toBe(1);
    expect(rows.find((r) => r.spot)!.group).toBe("mule");
    // Before any call, every figure is Scalpel's fair share, and a mule call would never give less.
    for (const r of rows) { expect(r.lean).toBeNull(); expect(r.amount).toBe(r.draft); expect(r.ifMule).toBeGreaterThanOrEqual(r.amount); }
    // A one-click mule sign has a statement row to cite.
    for (const r of rows.filter((x) => x.group === "mule")) expect(r.ledger.some((e) => e.id === r.cite)).toBe(true);
    const bs = rows.find((r) => r.evidence.length > 0)!;
    expect(new Set(bs.evidence.map((e) => e.id)).size).toBe(bs.evidence.length);
  });
  it("the plan won't send until every account is signed at its current figure and the random check is opened", async () => {
    await traceIt(priya, c1().id);
    const rows = draftPlan(await desk(), c1().id, name);
    await expect(sendPlan(priya, c1().id, [])).rejects.toThrow(/Sign /);
    const ord = rows.find((r) => r.group !== "mule" && r.choice === "HOLD")!;
    await expect(callHolder(priya, c1().id, ord.account, "innocent", [], "Shop with regular trade", null, "")).rejects.toThrow(/Click the statement row/);
    await expect(callHolder(priya, c1().id, ord.account, "innocent", [ord.facts[0]!.id], "", null, "")).rejects.toThrow(/why/);
    await expect(callHolder(priya, c1().id, ord.account, "mule", [ord.facts[0]!.id], "x", null, "")).rejects.toThrow(/cite at least one statement row/);
    await expect(callHolder(priya, c1().id, ord.account, "unsure", [ord.facts[0]!.id], "Need the shop's invoices", null, "")).rejects.toThrow(/review date/);
    const opened = await signAll(priya, c1().id, undefined, false);
    const spot = rows.find((r) => r.spot)!;
    // What the browser claims doesn't count: only an opening on the record does.
    await expect(sendPlan(priya, c1().id, [], { opened })).rejects.toThrow(/random check/);
    await openAccount(priya, c1().id, spot.account);
    const res = await sendPlan(priya, c1().id, [], { opened });
    expect(res.message).toMatch(/Plan sent/);
    const { store } = await import("@/lib/server/store");
    const vn = (await (await store()).notes("vikram")).filter((n) => n.text.includes(c1().id));
    expect(vn).toHaveLength(1);
    const d = await desk();
    expect(draftPlan(d, c1().id, name)).toEqual([]);
    // Every account still reached is decided with her call; one her mule calls emptied has nothing left to decide.
    for (const a of opened) if (d.trailOfAccount.has(a)) expect(d.decisionByAccount.get(a)!.holderCall).toBeTruthy();
    expect(opened.filter((a) => d.decisionByAccount.has(a)).length).toBeGreaterThan(opened.length / 2);
  });
});

describe("Priya's holder calls move the money (CASE-001)", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const id = "CASE-001";
  const fig = async (n: string) => draftPlan(await desk(), id, (x) => x).find((r) => r.name === n)!;
  it("a mule call counts the holder's own money as spent first: Sarita Khan ₹1,67,356 → ₹1,97,375", async () => {
    await traceIt(priya, id);
    const s0 = await fig("Sarita Khan");
    expect(s0.amount).toBe(167356_00);
    expect(s0.ifMule).toBe(197375_00);
    const res = await callHolder(priya, id, s0.account, "mule", [s0.cite!], "", null, "");
    expect(res.message).toMatch(/₹1,97,375/);
    const s1 = await fig("Sarita Khan");
    expect(s1.amount).toBe(197375_00);
    expect(s1.draft).toBe(167356_00);
    // Taking the call back returns the fair share.
    await callHolder(priya, id, s0.account, "", [], "", null, "");
    expect((await fig("Sarita Khan")).amount).toBe(167356_00);
  });
  it("one call can move another account's figure, and a signed figure that moves must be signed again", async () => {
    await traceIt(priya, id);
    const t0 = await fig("Tenzin Pandey");
    await callHolder(priya, id, t0.account, "innocent", [t0.facts[0]!.id], "Salary account, checked statement", null, "");
    expect((await fig("Tenzin Pandey")).stale).toBe(false);
    const s = await fig("Sarita Khan");
    const res = await callHolder(priya, id, s.account, "mule", [s.cite!], "", null, "");
    expect(res.message).toMatch(/Tenzin Pandey/);
    const t1 = await fig("Tenzin Pandey");
    expect(t1.amount).not.toBe(t0.amount);
    expect(t1.stale).toBe(true);
    await expect(sendPlan(priya, id, [], {})).rejects.toThrow(/Sign /);
  });
  it("whatever the calls, no hold exceeds the victims' money that came in or the balance, and the case total never exceeds what was traced", async () => {
    await traceIt(priya, id);
    const lvOf = async () => (await import("@/lib/server/coworker")).liveOf(await desk(), id)!;
    for (const roleOf of [() => "innocent", (r: { read: string | null }) => r.read ?? "innocent", () => "mule"]) {
      useStore(new MemoryStore());
      await traceIt(priya, id);
      await signAll(priya, id, (r) => (roleOf(r) === "mule" && r.choice === "HOLD" ? "mule" : "innocent"));
      const rows = draftPlan(await desk(), id, (x) => x);
      const lv = await lvOf();
      for (const r of rows) {
        const v = lv.views.get(r.account)!;
        // Victims' money traced here can never be more than what came in, nor the lowest balance after it came.
        expect(r.amount).toBeLessThanOrEqual(v.traced);
        expect(v.traced).toBeLessThanOrEqual(lv.tr.accounts[r.account]!.receivedTaint + (v.traced - (lv.view.shareOf[r.account] ?? 0)));
        expect(r.amount).toBeLessThanOrEqual(v.balance);
      }
      const held = rows.reduce((t, r) => t + (r.choice === "HOLD" ? r.amount : 0), 0);
      expect(held).toBeLessThanOrEqual(lv.view.catchable + rows.reduce((t, r) => t + (r.traced - (lv.view.shareOf[r.account] ?? 0)), 0));
      expect(lv.view.catchable + lv.view.movedOut).toBeLessThanOrEqual(model().cases.find((c) => c.id === id)!.complaints.reduce((t, k) => t + W.txns.find((x) => x.id === k.txnId)!.amount, 0));
    }
  });
});

describe("Scalpel as co-worker: Vikram", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const vikram = userById("vikram")!;
  const all = (v: "agree" | "disagree") => ({ path: { verdict: v }, amount: { verdict: v }, income: { verdict: v }, police: { verdict: v } });
  it("the brief is never wrong on purpose: it flags the salary and police seeds itself, and agreeing sends them back", async () => {
    await resetDemo(userById("asha")!, { seeds: true });
    const d = await desk();
    for (const p of d.proposals.filter((x) => x.seed && x.status === "pending")) {
      const b = briefFor(d, p.pid)!;
      const wrong = aiWrong(b.rec, lessonsOf(d));
      expect(wrong).toEqual([]);
      if (p.seed === "salary") expect(b.checks.find((c) => c.key === "path")!.pass).toBe(false);
      if (p.seed === "police") expect(b.checks.find((c) => c.key === "police")!.pass).toBe(false);
      expect(b.checks.filter((c) => c.spot).length).toBe(b.checks.some((c) => c.pass) ? 1 : 0);
      if (p.seed === "salary") expect(b.checks.find((c) => c.key === "path")!.fact).toMatch(/Employer \(salary\)/);
      if (p.seed === "police") expect(b.checks.find((c) => c.key === "police")!.fact).toMatch(/rule check/);
    }
    const sal = d.proposals.find((x) => x.seed === "salary")!;
    await expect(reviewBrief(vikram, sal.pid, {})).rejects.toThrow(/first/);
    await reviewBrief(vikram, sal.pid, all("agree"));
    const lf = (await desk()).findings.get(sal.pid)!;
    expect(lf.caught).toEqual([]);
    expect(lf.findings.path).toBe("broken");
    await expect(decide(vikram, sal.pid, true, "")).rejects.toThrow(/problem/);
    await decide(vikram, sal.pid, false, "Scalpel's draft: first step is salary", { checks: [], spot: null, seconds: 30, code: "Trail doesn't reach this account" });
    expect((await desk()).proposals.find((x) => x.pid === sal.pid)!.status).toBe("rejected");
  });
  it("approving the clean seed needs no reason when every check is agreed", async () => {
    await resetDemo(userById("asha")!, { seeds: true });
    const clean = (await desk()).proposals.find((x) => x.seed === "clean")!;
    await expect(decide(vikram, clean.pid, true, "")).rejects.toThrow(/review|findings/i);
    await reviewBrief(vikram, clean.pid, all("agree"));
    await decide(vikram, clean.pid, true, "");
    expect((await desk()).proposals.find((x) => x.pid === clean.pid)!.status).toBe("approved");
  });
});

describe("magistrate rule matches /legal", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("the clean seed was reported in time; any request with no proof after 24 hours is flagged in the brief", async () => {
    await resetDemo(asha, { seeds: true });
    let d = await desk();
    const seeds = d.proposals.filter((p) => p.seed && p.status === "pending");
    const clean = seeds.find((p) => p.seed === "clean")!;
    expect(model().accounts.get(clean.account)!.request.magistrateIntimatedAt).toBeTruthy();
    const late = seeds.find((p) => !model().accounts.get(p.account)!.request.magistrateIntimatedAt);
    expect(late).toBeTruthy();
    if (!late) return;
    expect(briefFor(d, late.pid)!.checks.find((c) => c.key === "police")!.fact).toMatch(/not yet, due by/);
    await moveClock(asha, 1);
    await moveClock(asha, 1);
    d = await desk();
    const b = briefFor(d, late.pid)!;
    const police = b.checks.find((c) => c.key === "police")!;
    expect(police.pass).toBe(false);
    expect(police.fact).toMatch(/24 hours have passed/);
    expect(b.rec.usable).toBe(false);
    expect(briefFor(d, clean.pid)!.checks.find((c) => c.key === "police")!.pass).toBe(true);
  });
});

describe("Vikram approves clean holds together", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("one random hold gets his full review first; then one note approves the group, each recorded on its own", async () => {
    const { cleanGroup, approveClean } = await import("@/lib/server/desk");
    const vik = userById("vikram")!;
    const c = model().cases[0]!;
    await traceIt(priya, c.id);
    const rows = draftPlan(await desk(), c.id, (x) => x);
    // She signs every account with Scalpel's read; only calls that agree with Scalpel, on unflagged rows, can be clean.
    // She makes no mule call here: a mule call tops up the rows downstream, and a top-up is never clean.
    void rows;
    await sendPlan(priya, c.id, [], { opened: await signAll(priya, c.id, (r) => r.read === "mule" ? "innocent" : r.read ?? "innocent") });
    let d = await desk();
    const g = cleanGroup(d, vik.id);
    for (const pid of g.pids) {
      const dec = d.decisions.find((x) => x.pid === pid)!;
      expect(dec.reviewed).toBe("agree");
      expect(dec.flagged || dec.draftWrong).toBe(false);
    }
    expect(g.pids.length).toBeGreaterThanOrEqual(2);
    expect(g.pids).toContain(g.spot);
    // Nothing the brief flags, nothing the officer changed, no demo seed.
    for (const pid of g.pids) {
      expect(briefFor(d, pid)!.checks.every((k) => k.pass)).toBe(true);
      expect(d.proposals.find((p) => p.pid === pid)!.seed ?? null).toBeNull();
    }
    await expect(approveClean(vik, g.pids, "Checked one in full")).rejects.toThrow(/in full first/);
    const all = Object.fromEntries(["path", "amount", "income", "police"].map((k) => [k, { verdict: "agree" }]));
    await reviewBrief(vik, g.spot!, all);
    await expect(approveClean(vik, g.pids.slice(1), "Checked one in full")).rejects.toThrow(/changed/);
    await expect(approveClean(vik, g.pids, "")).rejects.toThrow(/note/);
    const res = await approveClean(vik, g.pids, "Checked one in full");
    expect(res.message).toMatch(new RegExp(`Approved ${g.pids.length} clean holds`));
    d = await desk();
    for (const pid of g.pids) {
      const p = d.proposals.find((x) => x.pid === pid)!;
      expect(p.status).toBe("approved");
      expect(p.decidedBy).toBe("vikram");
      if (pid === g.spot) expect(p.review!.findings).toBeTruthy();
      else expect(p.review!.batch).toEqual({ size: g.pids.length, spot: g.spot });
    }
    expect(cleanGroup(d, vik.id).spot).toBeNull();
  });
});

describe("Imran's trace against the AI's draft", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("the record keeps how many of the AI's pins he kept and how many he added", async () => {
    const { saveTrace } = await import("@/lib/server/desk");
    const { aiDraftTrace } = await import("@/lib/server/tracecheck");
    const { alerts, alertShown } = await import("@/lib/server/telco");
    const imran = userById("imran")!;
    const a = alerts().find((x) => alertShown(x, new Map()))!;
    const dr = aiDraftTrace(a.id)!;
    const extra = { kind: "number" as const, ref: dr.pins[0]!.ref, label: "x" };
    const pins = [...dr.pins.slice(1), ...(dr.pins.some((p) => p.kind === "number") ? [] : [extra])];
    const res = await saveTrace(imran, a.id, pins, [], "");
    const t = (await desk()).traces.get(a.id)!;
    expect(t.vsAi!.drafted).toBe(dr.pins.length);
    expect(t.vsAi!.kept).toBe(dr.pins.length - 1);
    expect(res.message).toMatch(/of the AI's/);
  });
});

describe("Imran's one alert page: the checks run by themselves", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("GW-1: four checks, only 'who shares the line' is red, and they open the trunk suspension", async () => {
    const { autoChecks } = await import("@/lib/server/tracecheck");
    const { checks, pins } = autoChecks("GW-1");
    expect(checks.map((c) => c.key)).toEqual(["police", "papers", "swap", "shares"]);
    expect(checks.filter((c) => c.red).map((c) => c.key)).toEqual(["shares"]);
    expect(pins.some((p) => p.kind === "number")).toBe(true);
    const { runAlertChecks } = await import("@/lib/server/desk");
    await runAlertChecks(imran, "GW-1");
    const tr = (await desk()).traces.get("GW-1")!;
    expect(checkTrace("GW-1", tr.pins).actions.find((x) => x.action === "SUSPEND_TRUNK")!.ready).toBe(true);
    // Suspending only this customer's trunk needs no second analyst.
    const m = checkTrace("GW-1", tr.pins).pins;
    const cite = m.filter((x) => !x.against.includes("SUSPEND_TRUNK")).map((x) => x.key);
    // One click on "Run the checks" is not a decision: he must check a link of the trace himself.
    await expect(telcoDecide(imran, "GW-1", "SUSPEND_TRUNK", "Signals match the suggestion", "", false, { cite, answers: {} })).rejects.toThrow(/Check at least one link/);
    const { paymentOwner: own } = await import("@/lib/server/telco");
    const links = traceLinks(alertById("GW-1")!).filter((l) => !l.paid || (own(l.phone, l.paidAt!) ?? "GW-1") === "GW-1");
    expect(links[0]!.paid).toBeGreaterThan(0); // biggest payment first
    // He relies on a link only after opening its evidence.
    await expect(reviewLink(imran, "GW-1", links[0]!.key, "kept", "")).rejects.toThrow(/Open .*evidence first/);
    await reviewLink(imran, "GW-1", links[0]!.key, "opened", "");
    await reviewLink(imran, "GW-1", links[0]!.key, "kept", "");
    // Then he opens every piece of the alert's evidence and counts the figure himself.
    await expect(telcoDecide(imran, "GW-1", "SUSPEND_TRUNK", "Signals match the suggestion", "", false, { cite, answers: {} })).rejects.toThrow(/Open what doesn't fit first/);
    await readEvidence(imran, "GW-1");
    // Cutting the line needs his verdict on every paid link first: he opens each one and keeps what he opened.
    await expect(telcoDecide(imran, "GW-1", "SUSPEND_TRUNK", "Signals match the suggestion", "", false, { cite, answers: {} })).rejects.toThrow(/Finish the cross-check/);
    await keepOne(imran, "GW-1");
    const r = await telcoDecide(imran, "GW-1", "SUSPEND_TRUNK", "Signals match the suggestion", "", false, { cite, answers: {} });
    expect(r.message).toMatch(/^Recorded/);
    // The bank hears which of its cases' payments followed calls on the cut line, with a 2-hour clock.
    const d = await desk();
    const h = d.handoffs.find((x) => x.alert === "GW-1")!;
    const { alertTrace: at0 } = await import("@/lib/server/telcotrace");
    expect(h.links.length).toBe(at0(d, alertById("GW-1")!).links.filter((l) => l.paid && l.caseId && !l.alsoOn).length);
    // The decision record replays what he opened, counted and reviewed himself.
    const rec = d.telcoByAlert.get("GW-1")!.record!;
    expect(rec.pieces.length).toBe(pieceKeys(alertById("GW-1")!).length);
    expect(rec.counts.some((c) => c.ok)).toBe(true);
    expect(rec.kept).toBeGreaterThan(0);
    expect(h.due - h.at).toBe(2 * 3600_000);
    expect(JSON.stringify(h.links)).not.toMatch(/seconds|sim|shown/); // money links only, never call records
    const cid = h.links[0]!.caseId;
    await expect(handoffReply(imran, h.hid, cid, "HELD")).rejects.toThrow(/fraud officer/);
    // "Held" with nothing held on the case is refused: Telco-A relies on it.
    await expect(handoffReply(priya, h.hid, cid, "HELD")).rejects.toThrow(/Nothing on this case is held yet/);
    await handoffReply(priya, h.hid, cid, "TOO_LATE");
    await expect(handoffReply(priya, h.hid, cid, "NOT_OURS")).rejects.toThrow(/Already/);
    expect((await desk()).handoffs.find((x) => x.hid === h.hid)!.replies[cid]!.reply).toBe("TOO_LATE");
  });
  it("the AI suggests the smallest cut that stops every paid call: the trunk on GW-1, the handset on every rig", () => {
    expect(alertById("GW-1")!.ai.suggest).toBe("SUSPEND_TRUNK");
    expect(alertById("GW-1")!.ai.smallest).toMatch(/would also cut/);
    for (const r of W.rigs) expect(alertById(r.id)!.ai.suggest).toBe("BAR_IMEI");
  });
  it("ruling out a paid link takes his words, is signed in the record, and sends the call to Ravi; the trace then freezes", async () => {
    const { runAlertChecks } = await import("@/lib/server/desk");
    await runAlertChecks(imran, "GW-1");
    const { alertTrace: at1 } = await import("@/lib/server/telcotrace");
    const paid = at1(await desk(), alertById("GW-1")!).links.find((l) => l.paid && !l.alsoOn)!;
    await expect(reviewLink(imran, "GW-1", paid.key, "ruled-out", "no")).rejects.toThrow(/own words/);
    await reviewLink(imran, "GW-1", paid.key, "ruled-out", "This person called the trunk's owner back about a parcel, not a scam");
    const d0 = await desk();
    expect(d0.linkReviews.get("GW-1")!.get(paid.key)!.by).toBe("imran");
    const { alertTrace } = await import("@/lib/server/telcotrace");
    const at = alertTrace(d0, alertById("GW-1")!);
    expect(at.kept.paidLinks).toBe(at.all.paidLinks - 1);
    expect(at.aiNote).toMatch(/ruled out/);
    const tr = d0.traces.get("GW-1")!;
    const m = checkTrace("GW-1", tr.pins).pins;
    const cite = m.filter((x) => !x.against.includes("SUSPEND_TRUNK")).map((x) => x.key);
    await readEvidence(imran, "GW-1");
    await keepOne(imran, "GW-1");
    const pre = await telcoPrecheck(imran, "GW-1", "SUSPEND_TRUNK");
    expect(pre.missing).toEqual([]);
    expect(pre.ravi.join(" ")).toMatch(/ruled out 1 paid link/);
    const sent = await telcoDecide(imran, "GW-1", "SUSPEND_TRUNK", "Signals match the suggestion", "", false, { cite, answers: {} });
    expect(sent.message).toMatch(/for sign-off/);
    const x = (await desk()).telcoPending.at(-1)!;
    expect(x.why.join(" ")).toMatch(/Rules out a paid link/);
    // While Ravi has it, the trace and the link reviews are frozen.
    await expect(reviewLink(imran, "GW-1", paid.key, "kept", "")).rejects.toThrow(/frozen/);
    await expect(saveTrace(imran, "GW-1", [...tr.pins, pin("tower", "nope")], [], "")).rejects.toThrow(/frozen/);
    await telcoBlind(ravi, x.sid, "SUSPEND_TRUNK", "The switch log shows the trunk is the narrowest cut and the parcel call checks out", await leadReads("GW-1"));
    await telcoSignoff(ravi, x.sid, true, "I read the ruled out call myself and agree with it", await agreeOuts("GW-1"), await agreeReasons("GW-1"));
    const t = (await desk()).telcoByAlert.get("GW-1")!;
    expect(t.second).toBe("Ravi Menon");
    expect((await desk()).handoffs.at(-1)!.links.some((l) => l.who === paid.who)).toBe(false); // the ruled-out link is not sent
  });
  it("a long-time owner's SIM swap shows red; a police letter shows red", async () => {
    const { autoChecks } = await import("@/lib/server/tracecheck");
    for (const id of ["SIM-2", "FWD-1"]) {
      const c = autoChecks(id).checks;
      expect(c.some((x) => x.red), id).toBe(true);
    }
  });
});

describe("Review fixes (2 Dec)", () => {
  it("own words need a real sentence", async () => {
    const { ownWords } = await import("@/lib/server/tracecheck");
    expect(ownWords("ok ok ok ok")).toBe(false);
    expect(ownWords("ok ok ok ok ok ok")).toBe(false);
    expect(ownWords("x::y the a b c d")).toBe(false);
    expect(ownWords("The reports say the caller pretends to be the bank")).toBe(true);
  });
  it("an account two cases reached returns a hold's money to the victims it was sized on, never more than each one's share", async () => {
    const { returnSplit } = await import("@/lib/server/closing");
    const { holdBasis } = await import("@/lib/server/money");
    const m = model();
    const multi = [...m.accounts.values()].find((v) => m.cases.filter((c) => c.accounts.includes(v.a.id)).length > 1 && v.traced > 0)!;
    const c = m.cases.find((x) => x.accounts.includes(multi.a.id))!;
    const d = await desk();
    const basis = holdBasis(d, c.id, multi.a.id);
    const lines = returnSplit(d, multi.a.id, c.id, basis.traced);
    const victims = Object.entries(basis.victimShares).filter(([, s]) => s > 0).length;
    expect(lines.length).toBe(victims);
    expect(lines.reduce((t, l) => t + l.amount, 0)).toBe(basis.traced);
    for (const l of lines) expect(Math.abs(l.amount - (basis.victimShares[l.victim] ?? 0))).toBeLessThanOrEqual(100);
  });
  it("every suggested hold is whole rupees", () => {
    for (const v of model().accounts.values()) expect(v.suggested % 100).toBe(0);
  });
});

describe("Priya's intake and live trace", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const id = "CASE-001";
  it("finds the planted wrong amount and repeat report; the trace waits until each is settled with a note", async () => {
    const { intakeChecks } = await import("@/lib/server/live");
    const { saveIntake } = await import("@/lib/server/desk");
    const ex = intakeChecks(id).filter((k) => !k.ok && k.choices.length);
    expect(ex.map((k) => k.kind).sort()).toEqual(["amount", "repeat"]);
    await expect(runTrace(priya, id)).rejects.toThrow(/complaints first/);
    const amt = ex.find((k) => k.kind === "amount")!, rep = ex.find((k) => k.kind === "repeat")!;
    await expect(saveIntake(priya, id, { [amt.id]: { choice: "bank", note: "ok" }, [rep.id]: { choice: "leave", note: "same payment" } })).rejects.toThrow(/note/);
    // Leaving out the mismatched complaint drops that payment from the trace.
    await saveIntake(priya, id, { [amt.id]: { choice: "leave", note: "Victim unsure of the amount" }, [rep.id]: { choice: "leave", note: "Same payment twice" } });
    const d = await desk();
    expect(d.intakes.get(id)!.leftOut).toEqual([amt.txn]);
    await runTrace(priya, id);
    const t = (await desk()).trails.get(id)!;
    expect(t.leftOut).toEqual([amt.txn]);
    expect(t.pins.some((p) => p.ref === amt.txn)).toBe(false);
  });
  it("asking the police for the FIR copy is recorded once; a payment ref is looked up in the bank's records", async () => {
    const { askPolice, lookupPaymentRef } = await import("@/lib/server/desk");
    const { evidencePacket } = await import("@/lib/server/live");
    const pk = evidencePacket(id);
    expect(pk.rows.length).toBe(model().cases.find((c) => c.id === id)!.complaints.length + 1);
    expect(pk.requests.length).toBeGreaterThan(0);
    await expect(askPolice(vikram, id, "fir")).rejects.toThrow(/fraud officer/);
    expect((await askPolice(priya, id, "fir")).message).toMatch(/FIR copy/);
    expect((await desk()).policeAsks.get(id)?.[0]?.what).toBe("FIR copy");
    await expect(askPolice(priya, id, "fir")).rejects.toThrow(/already asked/);
    const ref = pk.rows[0]!.ref;
    expect((await lookupPaymentRef(priya, id, ref.toLowerCase())).message).toMatch(/already on this case/);
    await expect(lookupPaymentRef(priya, id, "NOPE123")).rejects.toThrow(/no such payment/);
  });
  it("ruling an arrow 'not scam money' re-runs the trace: holds go down, and putting it back restores them", async () => {
    const { cutArrow } = await import("@/lib/server/desk");
    const { liveOf } = await import("@/lib/server/coworker");
    await traceIt(priya, id);
    const total = async () => draftPlan(await desk(), id, (x) => x).reduce((s, r) => s + (r.choice === "HOLD" ? r.amount : 0), 0);
    const before = await total();
    const lv = liveOf(await desk(), id)!;
    const arrow = lv.view.edges.filter((e) => !e.exit && !e.from.startsWith("V:") && (lv.view.shareOf[e.to] ?? 0) > 0).sort((a, b) => b.amount - a.amount)[0]!;
    await expect(cutArrow(priya, id, arrow.from, arrow.to, "")).rejects.toThrow(/Say why/);
    const res = await cutArrow(priya, id, arrow.from, arrow.to, "Holder showed an invoice for goods");
    expect(res.message).toMatch(/re-ran the trace/);
    const after = await total();
    expect(after).toBeLessThan(before);
    const lv2 = liveOf(await desk(), id)!;
    expect(lv2.stats.cleared).toBeGreaterThan(0);
    // The sender's money is still accounted for: what's caught plus what left never exceeds what came in.
    expect(lv2.view.catchable + lv2.view.movedOut).toBeLessThanOrEqual(lv.view.catchable + lv.view.movedOut);
    await cutArrow(priya, id, arrow.from, arrow.to, "", true);
    expect(await total()).toBe(before);
  });
  it("Scalpel's pre-send check needs her note, and the handover goes on the record", async () => {
    await traceIt(priya, id);
    const opened = await signAll(priya, id);
    await expect(sendPlan(priya, id, [], { opened, warnings: ["₹1,00,000 not held."] })).rejects.toThrow(/short note/);
    await sendPlan(priya, id, [], { opened, warnings: ["₹1,00,000 not held."], override: "Requests go back to the police", handover: "Vikram: three holds, one salary account to check." });
    expect((await desk()).handovers.get(id)!.text).toMatch(/Vikram/);
  });
});

describe("every screen uses the officer's live trace", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const id = "CASE-001";
  it("after a cut, Vikram's brief and Meera's proof show the figure Priya saw; the trail locks once the plan is sent", async () => {
    const { cutArrow } = await import("@/lib/server/desk");
    const { liveOf } = await import("@/lib/server/coworker");
    const { caseProof } = await import("@/lib/server/proof");
    const { ruledOutMoney } = await import("@/lib/server/live");
    await traceIt(priya, id);
    const lv = liveOf(await desk(), id)!;
    const arrow = lv.view.edges.filter((e) => !e.exit && !e.from.startsWith("V:") && (lv.view.shareOf[e.to] ?? 0) > 0).sort((a, b) => b.amount - a.amount)[0]!;
    await cutArrow(priya, id, arrow.from, arrow.to, "Holder showed an invoice for goods");
    const lv2 = liveOf(await desk(), id)!;
    expect(ruledOutMoney(lv2)).toBeGreaterThan(0);
    const rows = draftPlan(await desk(), id, (x) => x);
    void rows;
    await sendPlan(priya, id, [], { opened: await signAll(priya, id), warnings: ["x"], override: "Checked the trail myself" });
    const d = await desk();
    // Her mule calls changed the figures again after the cut: every screen shows the trace as it stands now.
    const lv3 = liveOf(d, id)!;
    for (const p of d.proposals.filter((x) => x.caseId === id && x.kind === "HOLD")) {
      const live = lv3.views.get(p.account)!.traced;
      expect(briefFor(d, p.pid)!.rec.traced).toBe(live);
      expect(caseProof(d, id)!.rows.find((r) => r.account === p.account)!.traced).toBe(live);
    }
    expect(caseProof(d, id)!.totals.ruledOut).toBe(ruledOutMoney(lv3));
    await expect(cutArrow(priya, id, arrow.from, arrow.to, "", true)).rejects.toThrow(/plan for this case is sent/);
  });
});

describe("Imran works the evidence before he agrees with the AI", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("every alert has its evidence: the alert's counters next to the records, exceptions first, pieces to open", () => {
    for (const a of alerts()) {
      const ev = alertEvidence(a);
      expect(ev.claims.length).toBe(a.gauges.length);
      // Counters that don't look like fraud come first.
      const firstClean = ev.claims.findIndex((c) => !c.exception);
      expect(ev.claims.slice(firstClean).every((c) => !c.exception)).toBe(true);
      expect(ev.pieces.map((p) => p.key)).toEqual(expect.arrayContaining(["calls", "papers", "towers"]));
      for (const c of ev.claims) expect(ev.pieces.some((p) => p.key === c.piece)).toBe(true);
      // The figure he counts comes from rows in a piece he opens, never from the alert's own counters.
      expect(a.gauges.some((g) => ev.count.q.toLowerCase().includes(g.label.toLowerCase()))).toBe(false);
      expect(ev.pieces.find((p) => p.key === ev.count.piece)!.rows.length).toBeGreaterThan(0);
    }
    expect(new Set(alerts().map((a) => countAnswer(a))).size).toBeGreaterThan(5);
    const gw = alertEvidence(alertById("GW-1")!);
    expect(gw.pieces.find((p) => p.key === "switch")!.summary).toMatch(/18 of 18 calls carried a caller ID/);
    expect(gw.exceptions.map((x) => x.text).join(" ")).toMatch(/registered business lines share the same gateway/);
    const sim2 = alertEvidence(alertById("SIM-2")!);
    expect(sim2.exceptions[0]!.text).toMatch(/long-time owner/);
  });
  it("his count must match the records, after he opened the piece it comes from; wrong tries stay in the record", async () => {
    const a = alertById("RIG-2")!;
    const piece = alertEvidence(a).count.piece;
    expect(piece).not.toBe("victims"); // never a figure the trace rows already show
    await expect(telcoCount(imran, a.id, "3")).rejects.toThrow(/first: the figure is in there/);
    await openEvidence(imran, a.id, piece);
    await expect(openEvidence(imran, a.id, "nope")).rejects.toThrow(/not part/);
    await expect(telcoCount(imran, a.id, "abc")).rejects.toThrow(/whole number/);
    const right = countAnswer(a);
    await expect(telcoCount(imran, a.id, String(right + 1))).rejects.toThrow(/doesn't match/);
    const r = await telcoCount(imran, a.id, String(right));
    expect(r.message).toMatch(/matches/);
    const d = await desk();
    expect(d.telcoCounts.get(a.id)!.map((c) => c.ok)).toEqual([false, true]);
    expect(d.evidenceOpened.get(a.id)!.get(piece)!.by).toBe("imran");
    // The count is no longer a gate: the blind sample is the cross-check.
    expect(evidenceGaps(d, a.id, "imran").join(" ")).not.toMatch(/Count it yourself/);
    await expect(telcoCount(priya, a.id, String(right))).rejects.toThrow(/Telco-A/);
  });
  it("the pre-send check reads back what the call will do, and what is still missing", async () => {
    const pre = await telcoPrecheck(imran, "GW-1", "BLOCK_ROUTE");
    // The hand-on-the-trace gate is named before he records, not only refused after.
    expect(pre.missing.length).toBe(4);
    expect(pre.missing.join(" ")).toMatch(/Check at least one link of the trace yourself/);
    const text = pre.lines.map((l) => `${l.label}: ${l.text}`).join("\n");
    expect(text).toMatch(/Records: You opened 0 of 5/);
    expect(text).toMatch(/Cross-check: \d+ sample rows? to set/);
    expect(text).toMatch(/Paid links: Reviewed 0 of \d+/);
    expect(text).toMatch(/Who gets cut off/);
    expect(pre.ravi.join(" ")).toMatch(/whole gateway/);
    await readEvidence(imran, "GW-1");
    expect((await telcoPrecheck(imran, "GW-1", "SUSPEND_TRUNK")).missing.join(" ")).toMatch(/cross-check/);
    await keepOne(imran, "GW-1");
    const after = await telcoPrecheck(imran, "GW-1", "SUSPEND_TRUNK");
    expect(after.missing).toEqual([]);
    expect(after.lines.map((l) => `${l.label}: ${l.text}`).join("\n")).toMatch(/The bank hears: \d+ payments? on CASE-/);
  });
});

import { clueClash, clueClashes, statementDwell } from "@/lib/server/judge";
import { shownDiff, inr as fmtInr } from "@/lib/format";
describe("The AI never contradicts the account's own record", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("a clue its statement disproves is caught: Geeta Khan's money 'stays a long time' but left within the hour", () => {
    const gk = model().accounts.get("P00157")!;
    expect(statementDwell("P00157").every((x) => x < 60)).toBe(true);
    const c = clueClashes(gk);
    expect(c.map((x) => x.clue).join(" ")).toMatch(/stays a long time/);
    expect(c[0]!.fact).toMatch(/^Statement: victims. money left after 39 min/);
    // A clue the statement backs is left alone.
    expect(clueClash("P00034", "Money left within 19 minutes of arriving")).toBeNull();
  });
  it("on the case, the disproved clue is struck through, can't be cited, and the account goes to her own call", async () => {
    const caseId = model().caseOfAccount.get("P00157")!;
    await traceIt(priya, caseId);
    const row = draftPlan(await desk(), caseId, (x) => x).find((r) => r.account === "P00157");
    expect(row).toBeTruthy();
    if (!row) return;
    const f = row.facts.find((x) => x.disproved)!;
    expect(f.label).toMatch(/^Model read:/);
    expect(f.dir).toBeNull();
    expect(row.group).toBe("call");
    const { callHolder } = await import("@/lib/server/desk");
    await expect(callHolder(priya, caseId, row.account, "innocent", [f.id], "Checked the statement and the holder's history", null, "")).rejects.toThrow(/can't be cited/);
  });
  it("top-ups add up on screen to the rupee", () => {
    const a = 3_000_00 + 40, b = 1_000_00 + 70;
    expect(fmtInr(b)).toBe("₹1,000");
    expect(fmtInr(shownDiff(a, b))).toBe("₹2,000");
    expect(fmtInr(a - b)).toBe("₹1,999");
  });
});

import { keepOpened as keepOpened2, telcoSpot, telcoRecheck, spotCandidates, rechecksDue, countLocked, COUNT_TRIES } from "@/lib/server/desk";
import { pickOwner } from "@/lib/server/telco";
describe("Imran cycle 1: personal evidence, Ravi as the real lead, every paid link reviewed", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("evidence Ravi opens never counts for Imran, and the reverse", async () => {
    const a = alertById("GW-1")!;
    for (const k of pieceKeys(a)) await openEvidence(ravi, a.id, k);
    expect(evidenceGaps(await desk(), a.id, "imran")[0]).toMatch(/Open what doesn't fit first/);
    await readEvidence(imran, a.id);
    expect(evidenceGaps(await desk(), a.id, "imran").join(" ")).not.toMatch(/Open what doesn't fit/);
  });
  it("the shift lead reads but never edits the trace, counts or decides; only he signs", async () => {
    const a = alertById("GW-1")!;
    const l = traceLinks(a).find((x) => x.paid)!;
    await reviewLink(ravi, a.id, l.key, "opened", "");
    await expect(reviewLink(ravi, a.id, l.key, "kept", "")).rejects.toThrow(/shift lead/);
    await expect(keepOpened2(ravi, a.id)).rejects.toThrow(/shift lead/);
    await openEvidence(ravi, a.id, alertEvidence(a).count.piece);
    await expect(telcoCount(ravi, a.id, "1")).rejects.toThrow(/analyst's own/);
    await expect(telcoDecide(ravi, a.id, "SUSPEND_TRUNK", "Signals match the suggestion", "", false)).rejects.toThrow(/shift lead signs/);
    // Bulk keep only keeps links he opened himself.
    await expect(keepOpened2(imran, a.id)).rejects.toThrow(/Open a link's evidence first/);
  });
  it("his blind call names a piece he opened; he signs only after opening every ruled-out paid link", async () => {
    const { runAlertChecks } = await import("@/lib/server/desk");
    await runAlertChecks(imran, "GW-1");
    const { alertTrace } = await import("@/lib/server/telcotrace");
    const paid = alertTrace(await desk(), alertById("GW-1")!).links.find((l) => l.paid && !l.alsoOn)!;
    await reviewLink(imran, "GW-1", paid.key, "ruled-out", "This person called the trunk's owner back about a parcel, not a scam");
    await readEvidence(imran, "GW-1"); await keepOne(imran, "GW-1");
    const tr = (await desk()).traces.get("GW-1")!;
    const cite = checkTrace("GW-1", tr.pins).pins.filter((x) => !x.against.includes("SUSPEND_TRUNK")).map((x) => x.key);
    await telcoDecide(imran, "GW-1", "SUSPEND_TRUNK", "Signals match the suggestion", "", false, { cite, answers: {} });
    const x = (await desk()).telcoPending.at(-1)!;
    await expect(telcoBlind(ravi, x.sid, "SUSPEND_TRUNK", "The switch log shows the trunk is the narrowest cut and enough here", "switch")).rejects.toThrow(/Name the piece/);
    await openEvidence(ravi, "GW-1", "switch");
    // The dropdown alone names the piece (court round 2, F8): the note is his reason in his own words.
    await telcoBlind(ravi, x.sid, "SUSPEND_TRUNK", "The switch log shows the trunk is the narrowest cut and enough here", "switch");
    expect((await desk()).telcoPending.at(-1)!.blind?.piece).toBe("switch");
    expect(x.why.join(" ")).toContain("Records disagree");
    expect((await signoffNeeds(await desk(), x, ravi.id)).conflicts).toContain(paid.key);
    await expect(telcoSignoff(ravi, x.sid, true, "I read the ruled out call myself and agree with it")).rejects.toThrow(/Open the paid links the analyst ruled out/);
    await reviewLink(ravi, "GW-1", paid.key, "opened", "");
    // Imran kept the rest in bulk within a minute, so the server names two of those links for Ravi to open too.
    await expect(telcoSignoff(ravi, x.sid, true, "I read the ruled out call myself and agree with it")).rejects.toThrow(/within seconds of opening/);
    for (const k of (await signoffNeeds(await desk(), x, "ravi")).links) await reviewLink(ravi, "GW-1", k, "opened", "");
    await expect(telcoSignoff(ravi, x.sid, true, "I read the ruled out call myself and agree with it")).rejects.toThrow(/1 more piece/);
    await openEvidence(ravi, "GW-1", "calls");
    await telcoSignoff(ravi, x.sid, true, "I read the ruled out call myself and agree with it", await agreeOuts("GW-1"), await agreeReasons("GW-1"));
    const signed = (await desk()).telcoByAlert.get("GW-1")!.record!;
    expect(signed.lead?.opened).toMatchObject([{ piece: "switch", before: true }, { piece: "calls", before: false }]);
    expect(signed.linkReasons?.[paid.key]).toContain("parcel");
    expect((await desk()).telcoByAlert.get("GW-1")!.second).toBe("Ravi Menon");
  });
  it("after a send-back he answers in a line, and something must change before he asks again", async () => {
    const { runAlertChecks } = await import("@/lib/server/desk");
    await runAlertChecks(imran, "GW-1");
    const { alertTrace } = await import("@/lib/server/telcotrace");
    const paid = alertTrace(await desk(), alertById("GW-1")!).links.find((l) => l.paid && !l.alsoOn)!;
    await reviewLink(imran, "GW-1", paid.key, "ruled-out", "This person called the trunk's owner back about a parcel, not a scam");
    await readEvidence(imran, "GW-1"); await keepOne(imran, "GW-1");
    const tr = (await desk()).traces.get("GW-1")!;
    const cite = checkTrace("GW-1", tr.pins).pins.filter((x) => !x.against.includes("SUSPEND_TRUNK")).map((x) => x.key);
    const go = (reply?: string) => telcoDecide(imran, "GW-1", "SUSPEND_TRUNK", "Signals match the suggestion", "", false, { cite, answers: {}, reply });
    await go();
    const x = (await desk()).telcoPending.at(-1)!;
    await telcoBlind(ravi, x.sid, "SUSPEND_TRUNK", "The switch log supports suspending the trunk but keeping that payment in", await leadReads("GW-1"));
    await telcoSignoff(ravi, x.sid, false, "That payment came 4 minutes after a spoofed call: keep it");
    await expect(go()).rejects.toThrow(/Answer Ravi's note/);
    await expect(go("I agree with Ravi, the payment followed a spoofed call")).rejects.toThrow(/Nothing changed/);
    // GW-1 only has paid callers. Replay an extra keep with no matching payment.
    const { store } = await import("@/lib/server/store");
    await (await store()).append([{ at: Date.now(), actor: "imran", type: "TRACE_LINK", caseId: "TELCO",
      payload: { alert: "GW-1", link: "unpaid-contact", verdict: "kept" } }]);
    await expect(go("I checked the unpaid link but left every payment alone")).rejects.toThrow(/Nothing changed/);
    await reviewLink(imran, "GW-1", paid.key, "kept", "");
    const r = await go("I agree with Ravi, the payment followed a spoofed call");
    expect(r.message).toMatch(/^Recorded/);
    expect((await desk()).telcoByAlert.get("GW-1")!.record!.reply).toMatch(/I agree with Ravi/);
  });
  it(`a count that misses ${COUNT_TRIES} times locks, and his call then goes to the shift lead`, async () => {
    const a = alertById("SIM-1")!;
    const ev = alertEvidence(a);
    await openEvidence(imran, a.id, ev.count.piece);
    const wrong = String(countAnswer(a) + 7);
    for (let i = 0; i < COUNT_TRIES; i++) await expect(telcoCount(imran, a.id, wrong)).rejects.toThrow(/doesn't match/);
    await expect(telcoCount(imran, a.id, String(countAnswer(a)))).rejects.toThrow(/locked/);
    const d = await desk();
    expect(countLocked(d, a.id, "imran")).toBe(true);
    expect(evidenceGaps(d, a.id, "imran").join(" ")).not.toMatch(/Count it yourself/);
    expect((await telcoPrecheck(imran, a.id, a.ai.suggest)).ravi.join(" ")).toMatch(/count missed/);
  });
  it("each payment is counted on one alert only, and the money adds up across the queue", async () => {
    expect(pickOwner([{ alert: "RIG-2", last: 5 }, { alert: "GW-1", last: 5 }])).toBe("GW-1"); // a tie: the lower id
    expect(pickOwner([{ alert: "GW-1", last: 4 }, { alert: "RIG-2", last: 5 }])).toBe("RIG-2"); // the line that called last
    const { alertTrace, alertHere } = await import("@/lib/server/telcotrace");
    const d = await desk();
    const seen = new Set<string>();
    let tiles = 0, queue = 0;
    for (const a of alerts()) {
      const at = alertTrace(d, a);
      for (const l of at.links.filter((x) => x.paid && !x.alsoOn)) { const k = `${l.phone}|${l.paidAt}`; expect(seen.has(k), k).toBe(false); seen.add(k); }
      expect(at.kept.paid - at.kept.here).toBeGreaterThanOrEqual(0);
      expect(at.kept.here % 100).toBe(0); // whole rupees: "can still hold" + "already gone" = "paid"
      tiles += at.kept.here; queue += alertHere(d, a);
    }
    expect(queue).toBe(tiles);
    expect(alerts().some((a) => alertTrace(d, a).links.some((l) => l.alsoOn))).toBe(true);
  });
  it("a lighter step than the AI (re-verify where it suggests disconnect) is no overrule: no compliance ping, only the 1-in-5 spot-check", async () => {
    const { aiDraftTrace } = await import("@/lib/server/tracecheck");
    const { store } = await import("@/lib/server/store");
    const { createHash } = await import("node:crypto");
    // A fresh gateway suspend: no phone the bank signed as a mule, so no DoT report line.
    expect((await telcoPrecheck(imran, "GW-1", "SUSPEND_TRUNK")).lines.some((x) => x.label === "DoT report")).toBe(false);
    const a = alertById("SIM-2")!;
    expect(a.ai.suggest).toBe("DISCONNECT");
    const pins = [...aiDraftTrace("SIM-2")!.pins, pin("police", a.value)];
    await saveTrace(imran, "SIM-2", pins, [], "");
    await readEvidence(imran, "SIM-2");
    // Its read-back: no records, cross-check or paid-link lines, no red line, no DoT report line.
    const pre = await telcoPrecheck(imran, "SIM-2", "REVERIFY");
    expect(pre.lines.some((x) => ["Records", "Cross-check", "Paid links", "DoT report"].includes(x.label))).toBe(false);
    expect(pre.lines.some((x) => x.tone === "bad")).toBe(false);
    await telcoDecide(imran, "SIM-2", "REVERIFY", "Genuine owner lost the SIM (swap)", "", false, commit("SIM-2", pins, "REVERIFY"));
    const d = await desk();
    const t = d.telcoByAlert.get("SIM-2")!;
    expect(t.agreed).toBe(false);
    expect(t.lighter).toBe(true);
    expect((await (await store()).notes("meera")).some((n) => n.text.includes(a.title))).toBe(false);
    const c = spotCandidates(d).find((x) => x.t.tid === t.tid);
    const fiveRule = parseInt(createHash("sha256").update(t.tid).digest("hex").slice(0, 6), 16) % 5 === 0;
    expect(c?.why ?? "").not.toBe("overruled the AI");
    expect((c?.why ?? "") === "random 1 in 5").toBe(fiveRule && Boolean(c));
    // Listed only by the 1-in-5 rule (or the count/bulk checks every call gets), never as an overrule.
    expect(spotCandidates({ telco: [{ ...t, tid: "L1" }, { ...t, tid: "L2", lighter: false }], spots: [] }).map((x) => [x.t.tid, x.why]))
      .toContainEqual(["L2", "overruled the AI"]);
  });
  it("spot-checks: every call that overruled the AI and 1 in 5 of the rest; only the lead judges them", async () => {
    const t = (tid: string, agreed: boolean, second: string | null = null) => ({ tid, alert: "GW-1", by: "imran", at: 0, agreed, second }) as never;
    const list = spotCandidates({ telco: [t("A1", false), t("A2", false, "Ravi Menon"), ...Array.from({ length: 40 }, (_, i) => t(`R${i}`, true))], spots: [] });
    expect(list.some((x) => x.t.tid === "A1" && x.why === "overruled the AI")).toBe(true);
    expect(list.some((x) => x.t.tid === "A2")).toBe(false); // already signed by a second person
    const random = list.filter((x) => x.why === "random 1 in 5").length;
    expect(random).toBeGreaterThan(2); expect(random).toBeLessThan(20);
    await expect(telcoSpot(imran, "A1", "agree", "")).rejects.toThrow(/shift lead/);
    await expect(telcoRecheck(ravi, "A1", "stopped", "")).rejects.toThrow(/analyst/);
    const due = rechecksDue({ telco: [{ ...(t("C1", true) as object), action: "SUSPEND_TRUNK", at: 1000 } as never], rechecks: [], now: 2000 });
    expect(due[0]!.due).toBe(1000 + 24 * 3_600_000);
  });
});

import { ruleoutCheck, RULEOUT_CODES, ruleoutVerdict, signoffNeeds, reviewsHash, FAST_BULK_MS } from "@/lib/server/desk";
import { aiRuleCheck, paidHereOf, spotSample, acceptAiLinks } from "@/lib/server/desk";
describe("Imran cycle 2: checked rule-out reasons, cut now when the records agree, a truly blind lead", () => {
  let mem: MemoryStore;
  beforeEach(() => { mem = new MemoryStore(); useStore(mem); });
  const gwPaid = async () => {
    const { alertTrace } = await import("@/lib/server/telcotrace");
    return alertTrace(await desk(), alertById("GW-1")!).links.filter((l) => l.paid && !l.alsoOn);
  };
  it("a rule-out reason the records contradict is refused; Other goes to the lead with its label", async () => {
    const [l] = await gwPaid();
    await expect(reviewLink(imran, "GW-1", l!.key, "ruled-out", "The payment was made before any call at all", "PAID_BEFORE")).rejects.toThrow(/records disagree/);
    await expect(reviewLink(imran, "GW-1", l!.key, "ruled-out", "Every call was too short to talk anyone into paying", "SHORT")).rejects.toThrow(/records disagree/);
    await reviewLink(imran, "GW-1", l!.key, "ruled-out", "This person called the trunk's owner back about a parcel, not a scam");
    expect((await desk()).linkReviews.get("GW-1")!.get(l!.key)!.code).toBe("OTHER");
  });
  it("the checks follow the link's own records", () => {
    const a = alertById("GW-1")!;
    const base = traceLinks(a).find((x) => x.paid)!;
    expect(ruleoutCheck(a, { ...base, paidAt: base.firstAt! - 60_000 }, "PAID_BEFORE")).toBeNull();
    expect(ruleoutCheck(a, base, "PAID_BEFORE")).toMatch(/after a call/);
    expect(ruleoutCheck(a, { ...base, mins: 3000 }, "LATE")).toBeNull();
    expect(ruleoutCheck(a, base, "LATE")).toMatch(/within a day/);
    expect(ruleoutCheck(a, { ...base, phone: "+91 00000 00000" }, "SHORT")).toMatch(/incomplete/); // no records to test it on
    expect(ruleoutCheck(a, base, "NOPE")).toMatch(/Pick a reason/);
    expect(Object.keys(RULEOUT_CODES)).toContain("OTHER");
  });
  it("rewording a rule-out is not a change, so it can't dodge a send-back", async () => {
    const [l] = await gwPaid();
    await reviewLink(imran, "GW-1", l!.key, "ruled-out", "This person called the trunk's owner back about a parcel, not a scam");
    const h = reviewsHash(await desk(), "GW-1");
    await reviewLink(imran, "GW-1", l!.key, "ruled-out", "Different words now, but the very same verdict on the same link");
    expect(reviewsHash(await desk(), "GW-1")).toBe(h);
  });
  it("a rule-out the records confirm cuts the line at once; Ravi reviews it after, and putting it back tells the bank", async () => {
    const { runAlertChecks } = await import("@/lib/server/desk");
    await runAlertChecks(imran, "GW-1");
    const [l] = await gwPaid();
    await readEvidence(imran, "GW-1");
    // A checked reason (as the server stores it after its records check passes).
    await mem.append([{ at: Date.now(), actor: "imran", type: "TRACE_LINK", caseId: l!.caseId ?? "TELCO", payload: { alert: "GW-1", link: l!.key, verdict: "ruled-out", code: "PAID_BEFORE", reason: "The payment came before the first call from this line" } }]);
    await keepOne(imran, "GW-1");
    const tr = (await desk()).traces.get("GW-1")!;
    const cite = checkTrace("GW-1", tr.pins).pins.filter((x) => !x.against.includes("SUSPEND_TRUNK")).map((x) => x.key);
    const r = await telcoDecide(imran, "GW-1", "SUSPEND_TRUNK", "Signals match the suggestion", "", false, { cite, answers: {} });
    expect(r.message).toMatch(/cut now/);
    const d = await desk();
    expect(d.telcoByAlert.get("GW-1")!.action).toBe("SUSPEND_TRUNK");
    const rr = d.ruleoutReviews.at(-1)!;
    expect(rr.links).toEqual([l!.key]);
    const before = d.handoffs.length;
    await expect(ruleoutVerdict(imran, rr.rid, "putback", "It belongs to the line, the call came first")).rejects.toThrow(/shift lead/);
    await expect(ruleoutVerdict(ravi, rr.rid, "putback", "It belongs to the line, the call came first")).rejects.toThrow(/Open the links/);
    await reviewLink(ravi, "GW-1", l!.key, "opened", "");
    await expect(ruleoutVerdict(ravi, rr.rid, "agree", "The general note cannot replace the individual explanation")).rejects.toThrow(/why you agree/);
    const v = await ruleoutVerdict(ravi, rr.rid, "putback", "It belongs to the line, the call came first");
    expect(v.message).toMatch(/Put back/);
    const d2 = await desk();
    expect(d2.ruleoutReviews.at(-1)!.done!.verdict).toBe("putback");
    expect(d2.handoffs.length).toBe(before + 1);
    expect(d2.handoffs.at(-1)!.links.map((x) => x.who)).toEqual([l!.who]);
  });
  it("a fast bulk keep makes Ravi open two bulk-kept links, and always puts the call on his spot-check list", async () => {
    const { runAlertChecks } = await import("@/lib/server/desk");
    await runAlertChecks(imran, "GW-1");
    const [l] = await gwPaid();
    await reviewLink(imran, "GW-1", l!.key, "ruled-out", "This person called the trunk's owner back about a parcel, not a scam");
    await readEvidence(imran, "GW-1"); await keepOne(imran, "GW-1");
    const tr = (await desk()).traces.get("GW-1")!;
    const cite = checkTrace("GW-1", tr.pins).pins.filter((x) => !x.against.includes("SUSPEND_TRUNK")).map((x) => x.key);
    await telcoDecide(imran, "GW-1", "SUSPEND_TRUNK", "Signals match the suggestion", "", false, { cite, answers: {} });
    const x = (await desk()).telcoPending.at(-1)!;
    const need = await signoffNeeds(await desk(), x, "ravi");
    expect(need.missing.join(" ")).toMatch(/within seconds of opening/);
    expect(need.links.length).toBe(3); // the ruled-out link + two bulk-kept ones
    const t = { tid: "F1", alert: "GW-1", by: "imran", at: 0, agreed: true, second: null, record: { fastBulk: true, counts: [], countLocked: false } } as never;
    const t2 = { tid: "M1", alert: "GW-1", by: "imran", at: 0, agreed: true, second: null, record: { fastBulk: false, counts: [{ ok: false }, { ok: true }], countLocked: false } } as never;
    const list = spotCandidates({ telco: [t, t2], spots: [] });
    expect(list.find((y) => y.t.tid === "F1")!.why).toMatch(/within seconds/);
    expect(list.find((y) => y.t.tid === "M1")!.why).toMatch(/count missed/);
  });
  it("the signed record carries the lead's own call, his piece and what he opened", async () => {
    const { runAlertChecks } = await import("@/lib/server/desk");
    await runAlertChecks(imran, "GW-1");
    const [l] = await gwPaid();
    await reviewLink(imran, "GW-1", l!.key, "ruled-out", "This person called the trunk's owner back about a parcel, not a scam");
    await readEvidence(imran, "GW-1"); await keepOne(imran, "GW-1");
    const tr = (await desk()).traces.get("GW-1")!;
    const cite = checkTrace("GW-1", tr.pins).pins.filter((x) => !x.against.includes("SUSPEND_TRUNK")).map((x) => x.key);
    await telcoDecide(imran, "GW-1", "SUSPEND_TRUNK", "Signals match the suggestion", "", false, { cite, answers: {} });
    const x = (await desk()).telcoPending.at(-1)!;
    await telcoBlind(ravi, x.sid, "SUSPEND_TRUNK", "The switch log shows the trunk is the narrowest cut that stops it", await leadReads("GW-1"));
    await telcoSignoff(ravi, x.sid, true, "I opened the ruled out link and the bulk ones myself", await agreeOuts("GW-1"), await agreeReasons("GW-1"));
    const rec = (await desk()).telcoByAlert.get("GW-1")!.record!;
    expect(rec.lead!.by).toBe("ravi");
    expect(rec.lead!.same).toBe(true);
    expect(rec.lead!.piece).toBeTruthy();
    expect(rec.lead!.pieces.length).toBeGreaterThanOrEqual(2);
    expect(rec.paidRuledOut).toBe(1);
    expect((rec.paidKept ?? 0) + (rec.paidRuledOut ?? 0)).toBe((await gwPaid()).length);
  });
});

describe("Imran cycle 3: Ravi rules on every rule-out, refused tries stay, the lead counts when the analyst can't", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const ruledAsk = async (lead = "SUSPEND_TRUNK") => {
    const { runAlertChecks } = await import("@/lib/server/desk");
    const { alertTrace } = await import("@/lib/server/telcotrace");
    await runAlertChecks(imran, "GW-1");
    const paid = alertTrace(await desk(), alertById("GW-1")!).links.find((l) => l.paid && !l.alsoOn)!;
    await expect(reviewLink(imran, "GW-1", paid.key, "ruled-out", "Every call was too short to talk anyone into paying", "SHORT")).rejects.toThrow(/records disagree/);
    await reviewLink(imran, "GW-1", paid.key, "ruled-out", "This person called the trunk's owner back about a parcel, not a scam");
    await readEvidence(imran, "GW-1"); await keepOne(imran, "GW-1");
    const tr = (await desk()).traces.get("GW-1")!;
    const cite = checkTrace("GW-1", tr.pins).pins.filter((x) => !x.against.includes("SUSPEND_TRUNK")).map((x) => x.key);
    await telcoDecide(imran, "GW-1", "SUSPEND_TRUNK", "Signals match the suggestion", "", false, { cite, answers: {} });
    const x = (await desk()).telcoPending.at(-1)!;
    await telcoBlind(ravi, x.sid, lead, "My own read of the trunk and the switch log", await leadReads("GW-1"));
    return { paid, x };
  };
  it("a refused try is kept, and Ravi must agree or put back each rule-out; putting back tells the bank", async () => {
    const { paid, x } = await ruledAsk();
    const d = await desk();
    expect(d.ruleoutRefused.map((r) => r.code)).toEqual(["SHORT"]);
    await expect(telcoSignoff(ravi, x.sid, true, "I read the rule out and the records myself")).rejects.toThrow(/own verdict on each link/);
    await telcoSignoff(ravi, x.sid, true, "I read the rule out and the records myself", { [paid.key]: "putback" }, { [paid.key]: "The trunk called this person first, then the payment followed" });
    const d2 = await desk();
    const rec = d2.telcoByAlert.get("GW-1")!.record!;
    expect(rec.lead!.verdicts![paid.key]).toBe("putback");
    expect(rec.lead!.opened!.every(o => o.before && !!o.at)).toBe(true);
    expect(rec.reviews).toBe(reviewsHash(d2, "GW-1"));
    expect(d2.telcoPending.at(-1)?.signedAt).toBe(d2.telcoByAlert.get("GW-1")!.at);
    expect(rec.refused).toEqual([{ link: paid.key, code: "SHORT" }]);
    expect(d2.handoffs.at(-1)!.links.some((l) => l.who === paid.who)).toBe(true);
  });
  it("approving a call different from his own tells compliance", async () => {
    const { paid, x } = await ruledAsk("BLOCK_ROUTE");
    await expect(telcoSignoff(ravi, x.sid, true, "The trunk alone is enough after reading his record", { [paid.key]: "agree" })).rejects.toThrow(/why you agree/);
    await telcoSignoff(ravi, x.sid, true, "The trunk alone is enough after reading his record", { [paid.key]: "agree" }, await agreeReasons("GW-1"));
    const { store } = await import("@/lib/server/store");
    expect((await (await store()).notes("meera")).some((n) => /although his own call/.test(n.text))).toBe(true);
  });
  it("a payment counted on another alert can't be judged here", async () => {
    const { alertTrace } = await import("@/lib/server/telcotrace");
    for (const al of alerts()) {
      const l = alertTrace(await desk(), al).links.find((x) => x.paid && x.alsoOn);
      if (!l) continue;
      await expect(reviewLink(imran, al.id, l.key, "ruled-out", "Not this line's payment at all, it belongs elsewhere")).rejects.toThrow(/counted on another alert/);
      return;
    }
    throw new Error("no link counted on another alert in the data");
  });
  it(`when the analyst's count is locked, Ravi must count it himself before he signs`, async () => {
    const a = alertById("SIM-1")!;
    const ev = alertEvidence(a);
    await openEvidence(imran, a.id, ev.count.piece);
    for (let i = 0; i < COUNT_TRIES; i++) await expect(telcoCount(imran, a.id, String(countAnswer(a) + 9))).rejects.toThrow(/doesn't match/);
    await expect(telcoCount(ravi, a.id, String(countAnswer(a)))).rejects.toThrow(/only when his count is locked/); // nothing waits for Ravi yet
    const { runAlertChecks } = await import("@/lib/server/desk");
    await runAlertChecks(imran, a.id);
    await keepOne(imran, a.id);
    const tr = (await desk()).traces.get(a.id)!;
    const cite = checkTrace(a.id, tr.pins).pins.filter((p) => !p.against.includes(a.ai.suggest)).map((p) => p.key);
    expect((await telcoDecide(imran, a.id, a.ai.suggest, "Signals match the suggestion", "", false, { cite, answers: {} })).message).toMatch(/sign-off/);
    const x = (await desk()).telcoPending.find((y) => y.alert === a.id);
    expect(x).toBeTruthy();
    expect((await signoffNeeds(await desk(), x!, "ravi")).missing.join(" ")).toMatch(/count it yourself/);
    await openEvidence(ravi, a.id, ev.count.piece);
    await telcoCount(ravi, a.id, String(countAnswer(a)));
    expect((await signoffNeeds(await desk(), x!, "ravi")).missing.join(" ")).not.toMatch(/count it yourself/);
  });
  it("a bulk keep long after each link was opened is not flagged as fast", async () => {
    const t0 = Date.now();
    const rec = (bulk: { at: number; openedAt: number | null }[]) => { const fast = bulk.filter((r) => r.openedAt == null || r.at - r.openedAt < FAST_BULK_MS).length; return fast >= 2 && fast * 2 >= bulk.length; };
    expect(rec([{ at: t0, openedAt: t0 - 60_000 }, { at: t0, openedAt: t0 - 45_000 }, { at: t0, openedAt: t0 - 5_000 }])).toBe(false);
    expect(rec([{ at: t0, openedAt: t0 - 1_000 }, { at: t0, openedAt: null }, { at: t0, openedAt: t0 - 90_000 }])).toBe(true);
  });
});

import { fastKeeps, telcoPrecheck as precheck4 } from "@/lib/server/desk";
describe("Imran cycle 4: Ravi's put-back is on the trace and the record; nothing of the AI reaches him first", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("a put-back at sign-off keeps the link again in Ravi's name, so the trace and the record show it", async () => {
    const { runAlertChecks } = await import("@/lib/server/desk");
    const { alertTrace } = await import("@/lib/server/telcotrace");
    await runAlertChecks(imran, "GW-1");
    const paid = alertTrace(await desk(), alertById("GW-1")!).links.find((l) => l.paid && !l.alsoOn)!;
    await reviewLink(imran, "GW-1", paid.key, "ruled-out", "This person called the trunk's owner back about a parcel, not a scam");
    await readEvidence(imran, "GW-1"); await keepOne(imran, "GW-1");
    const tr = (await desk()).traces.get("GW-1")!;
    const cite = checkTrace("GW-1", tr.pins).pins.filter((x) => !x.against.includes("SUSPEND_TRUNK")).map((x) => x.key);
    await telcoDecide(imran, "GW-1", "SUSPEND_TRUNK", "Signals match the suggestion", "", false, { cite, answers: {} });
    const x = (await desk()).telcoPending.at(-1)!;
    await telcoBlind(ravi, x.sid, "SUSPEND_TRUNK", "The switch log shows the trunk carried every spoofed call", await leadReads("GW-1"));
    await telcoSignoff(ravi, x.sid, true, "The trunk called this person first so the payment belongs here", { [paid.key]: "putback" }, { [paid.key]: "The trunk called this person first, then the payment followed" });
    const d = await desk();
    const r = d.linkReviews.get("GW-1")!.get(paid.key)!;
    expect(r).toMatchObject({ verdict: "kept", by: "ravi", putBack: true });
    expect(alertTrace(d, alertById("GW-1")!).ruledOut).toBe(0);
    const rec = d.telcoByAlert.get("GW-1")!.record!;
    expect(rec.leadNote).toMatch(/belongs here/);
    expect(rec.lead!.verdicts![paid.key]).toBe("putback");
    expect(rec.lead!.opened!.every(o => o.before && !!o.at)).toBe(true);
    expect(rec.reviews).toBe(reviewsHash(d, "GW-1"));
    expect(d.telcoPending.at(-1)?.signedAt).toBe(d.telcoByAlert.get("GW-1")!.at);
    expect(r.reason).toMatch(/called this person first/);
    // The analyst's own verdicts stay his: one rule-out, even though Ravi put it back.
    expect(rec.paidRuledOut).toBe(1);
  });
  it("the shift lead can't run the analyst's read-back or call check", async () => {
    await expect(precheck4(ravi, "GW-1", "SUSPEND_TRUNK")).rejects.toThrow(/analyst decides/);
  });
  it("paid links kept one at a time within seconds of opening count as fast too", async () => {
    const a = alertById("GW-1")!;
    const { alertTrace } = await import("@/lib/server/telcotrace");
    const paid = alertTrace(await desk(), a).links.filter((l) => l.paid && !l.alsoOn).slice(0, 2);
    for (const l of paid) { await reviewLink(imran, a.id, l.key, "opened", ""); await reviewLink(imran, a.id, l.key, "kept", ""); }
    expect(fastKeeps(await desk(), a, "imran").length).toBe(2);
  });
  it("a spot-check agree needs two pieces opened and his own words", async () => {
    const t = { tid: "S1", alert: "GW-1", by: "imran", at: 0, agreed: false, second: null, record: null };
    const mem = new MemoryStore(); useStore(mem);
    await mem.append([{ at: Date.now(), actor: "imran", type: "TELCO_DECISION", caseId: "TELCO", payload: { ...t, ai: null, action: "SUSPEND_TRUNK", reason: "x", note: "", reported: [], packet: false, trace: null, ceir: false, cutOff: 0, cited: [], answers: [], linkedTo: null } }]);
    const tid = (await desk()).telco.at(-1)!.tid;
    await openEvidence(ravi, "GW-1", pieceKeys(alertById("GW-1")!)[0]!);
    await expect(telcoSpot(ravi, tid, "agree", "")).rejects.toThrow(/two pieces/);
    await openEvidence(ravi, "GW-1", pieceKeys(alertById("GW-1")!)[1]!);
    await expect(telcoSpot(ravi, tid, "agree", "")).rejects.toThrow(/what you checked/);
    await telcoSpot(ravi, tid, "agree", "I read the switch log and the call records myself");
  });
});

describe("Imran cycle 5: burst opens count as fast even if the keep waits", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("links opened in a burst and kept 15 s later are still flagged", async () => {
    const { vi } = await import("vitest");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const a = alertById("GW-1")!;
      const { alertTrace } = await import("@/lib/server/telcotrace");
      const paid = alertTrace(await desk(), a).links.filter((l) => l.paid && !l.alsoOn).slice(0, 3);
      for (const l of paid) { await reviewLink(imran, a.id, l.key, "opened", ""); vi.advanceTimersByTime(500); }
      vi.advanceTimersByTime(15_000);
      for (const l of paid) await reviewLink(imran, a.id, l.key, "kept", "");
      expect(fastKeeps(await desk(), a, "imran").length).toBeGreaterThanOrEqual(2);
    } finally { vi.useRealTimers(); }
  });
});

describe("Imran cycle 6: the lead only reads and signs; nothing changes while a call waits", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("the shift lead can't run checks, save a trace, act on a group or a shop", async () => {
    const { runAlertChecks, saveTrace, telcoGroup, telcoShop } = await import("@/lib/server/desk");
    await expect(runAlertChecks(ravi, "GW-1")).rejects.toThrow(/shift lead reads and signs/);
    await expect(saveTrace(ravi, "GW-1", [], [], "")).rejects.toThrow(/shift lead reads and signs/);
    await expect(telcoGroup(ravi, "GW-1", "x", "LEAVE", ["x"], "")).rejects.toThrow(/shift lead reads and signs/);
    await expect(telcoShop(ravi, "GW-1", "x")).rejects.toThrow(/shift lead reads and signs/);
  });
  it("a group action is refused while the call waits for Ravi's sign-off", async () => {
    const { runAlertChecks, telcoGroup } = await import("@/lib/server/desk");
    const { alertTrace } = await import("@/lib/server/telcotrace");
    await runAlertChecks(imran, "GW-1");
    const paid = alertTrace(await desk(), alertById("GW-1")!).links.find((l) => l.paid && !l.alsoOn)!;
    await reviewLink(imran, "GW-1", paid.key, "ruled-out", "This person called the trunk's owner back about a parcel, not a scam");
    await readEvidence(imran, "GW-1"); await keepOne(imran, "GW-1");
    const tr = (await desk()).traces.get("GW-1")!;
    const cite = checkTrace("GW-1", tr.pins).pins.filter((x) => !x.against.includes("SUSPEND_TRUNK")).map((x) => x.key);
    await telcoDecide(imran, "GW-1", "SUSPEND_TRUNK", "Signals match the suggestion", "", false, { cite, answers: {} });
    expect((await desk()).telcoPending.at(-1)!.status).toBe("pending");
    await expect(telcoGroup(imran, "GW-1", "x", "LEAVE", ["x"], "")).rejects.toThrow(/waits for the shift lead/);
  });
  it("verdicts for links that weren't ruled out are ignored, and a put-back changes the fingerprint", async () => {
    const { runAlertChecks } = await import("@/lib/server/desk");
    const { alertTrace } = await import("@/lib/server/telcotrace");
    await runAlertChecks(imran, "GW-1");
    const links = alertTrace(await desk(), alertById("GW-1")!).links.filter((l) => l.paid && !l.alsoOn);
    const [out, other] = links;
    await reviewLink(imran, "GW-1", out!.key, "ruled-out", "This person called the trunk's owner back about a parcel, not a scam");
    await readEvidence(imran, "GW-1"); await keepOne(imran, "GW-1");
    const h0 = reviewsHash(await desk(), "GW-1");
    const tr = (await desk()).traces.get("GW-1")!;
    const cite = checkTrace("GW-1", tr.pins).pins.filter((x) => !x.against.includes("SUSPEND_TRUNK")).map((x) => x.key);
    await telcoDecide(imran, "GW-1", "SUSPEND_TRUNK", "Signals match the suggestion", "", false, { cite, answers: {} });
    const x = (await desk()).telcoPending.at(-1)!;
    await telcoBlind(ravi, x.sid, "SUSPEND_TRUNK", "The switch log shows the trunk carried every spoofed call", await leadReads("GW-1"));
    await telcoSignoff(ravi, x.sid, true, "The trunk called this person first so the payment belongs here",
      { [out!.key]: "putback", [other!.key]: "putback", junk: "putback" },
      { [out!.key]: "The trunk called this person first, then the payment followed", [other!.key]: "Not a rule-out but trying anyway here" });
    const d = await desk();
    expect(d.linkReviews.get("GW-1")!.get(out!.key)).toMatchObject({ by: "ravi", putBack: true });
    expect(d.linkReviews.get("GW-1")!.get(other!.key)?.putBack).toBeFalsy();
    expect(d.linkReviews.get("GW-1")!.has("junk")).toBe(false);
    expect(reviewsHash(d, "GW-1")).not.toBe(h0);
  });
});

describe("Imran cycle 7: separate duties and use a single record", () => {
  beforeEach(() => useStore(new MemoryStore()));

  it.each([
    ["report", () => draftSign(ravi, "GW-1", {})],
    ["police packet", () => policePacket(ravi, "GW-1")],
    ["directory check", () => leaOfficer(ravi, "LEA-2", "test")],
    ["records release", () => leaDecide(ravi, "LEA-2", "REFUSE", [], "", "", "", "")],
    ["return check", () => returnCheckRun(ravi, "RETURN-1")],
    ["return decision", () => returnDecide(ravi, "RETURN-1", "", [], "", "")],
  ] as const)("Ravi cannot submit an analyst %s", async (_, run) => {
    await expect(run()).rejects.toThrow(/shift lead reads and signs/);
    expect((await desk()).chain).toHaveLength(0);
  });

  it("the switch and the numbers shown use the same owner", async () => {
    const { switchLog } = await import("@/lib/server/lookup");
    const a = alertById("GW-1")!;
    const shown = traceView(a).shown;
    const rows = a.calls.flatMap(c => switchLog(c.sim).rows);
    expect(shown.length).toBeGreaterThan(0);
    for (const n of shown) expect(rows.find(r => r.presented === n.number)?.presentedBelongsTo).toBe(n.owner);
  });

  it("cash and evidence use the same last call end and payment gap", () => {
    const a = alertById("GW-1")!;
    const links = traceLinks(a);
    const cash = traceView(a).cash;
    expect(cash.length).toBeGreaterThan(0);
    for (const c of cash) {
      const l = links.find(x => x.who === c.who)!;
      const last = a.calls.filter(x => x.to === l.phone && x.at <= c.paidAt).sort((x,y) => y.at - x.at)[0]!;
      expect(c.at).toBe(last.at + last.seconds * 1000);
      expect(c.mins).toBe(l.mins);
      expect(c.mins).toBe(Math.max(0, Math.floor(c.paidAt / 60000) - Math.floor(c.at / 60000)));
    }
  });

  it("uses a saved spoof pin for a switch claim without a duplicate unbacked claim", async () => {
    const { runAlertChecks } = await import("@/lib/server/desk");
    await runAlertChecks(imran, "GW-1");
    const tr = (await desk()).traces.get("GW-1")!;
    const spoof = checkTrace("GW-1", tr.pins).pins.find(p => p.kind === "spoof")!;
    const lines = dotDraft("GW-1", { action: "SUSPEND_TRUNK", at: Date.now(), cited: [spoof.key] }, tr.pins);
    expect(lines.filter(l => l.pin === spoof.key)).toHaveLength(1);
    expect(lines.some(l => !l.pin && l.needs.includes("spoof"))).toBe(false);
  });
});

describe("Imran's page after the court: the AI's doubts, spot-checks, accept the rest", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const rig = () => alertById("RIG-1")!;
  const openAll = async () => { for (const l of traceLinks(rig())) await reviewLink(imran, "RIG-1", l.key, "opened", ""); };
  it("RIG-1 has 4 doubts (paid more than an hour after the call); tying one needs his own words", async () => {
    const doubts = paidHereOf(rig()).filter((l) => !aiRuleCheck(rig(), l).pass);
    expect(doubts.length).toBe(4);
    await openAll();
    await expect(reviewLink(imran, "RIG-1", doubts[0]!.key, "kept", "")).rejects.toThrow(/own words/);
    await reviewLink(imran, "RIG-1", doubts[0]!.key, "kept", "The victim was told to wait an hour before paying");
    expect((await desk()).linkReviews.get("RIG-1")!.get(doubts[0]!.key)!.basis).toBe("analyst-fits");
  });
  it("No tie is refused within the hour and taken after it", async () => {
    await openAll();
    const paid = paidHereOf(rig());
    const near = paid.find((l) => aiRuleCheck(rig(), l).pass)!, late = paid.find((l) => !aiRuleCheck(rig(), l).pass)!;
    await expect(reviewLink(imran, "RIG-1", near.key, "ruled-out", "Paid too long after the call to tie it here", "NO_TIE")).rejects.toThrow(/records disagree/);
    await reviewLink(imran, "RIG-1", late.key, "ruled-out", "Paid too long after the call to tie it here", "NO_TIE");
    expect((await desk()).linkReviews.get("RIG-1")!.get(late.key)!.code).toBe("NO_TIE");
  });
  it("accepting the rest needs the spot-checks matched and the doubts settled; a failed check blocks it", async () => {
    const a = rig();
    await openAll();
    const spots = spotSample(a, "imran");
    expect(spots.length).toBe(3);
    await expect(acceptAiLinks(imran, "RIG-1")).rejects.toThrow(/Check the AI's links first/);
    for (const k of spots) await reviewLink(imran, "RIG-1", k, "kept", "");
    await expect(acceptAiLinks(imran, "RIG-1")).rejects.toThrow(/doubts first/);
    for (const l of paidHereOf(a).filter((x) => !aiRuleCheck(a, x).pass)) await reviewLink(imran, "RIG-1", l.key, "ruled-out", "Paid too long after the call to tie it here", "NO_TIE");
    await acceptAiLinks(imran, "RIG-1");
    const d = await desk();
    const ai = [...d.linkReviews.get("RIG-1")!.values()].filter((r) => r.basis === "ai-rules");
    expect(ai.length).toBe(28 - 3 - 4);
    // Accepted links aren't "kept within seconds": they are their own basis, and the shift lead opens two of them.
    expect(fastKeeps(d, a, "imran").some((r) => r.basis === "ai-rules")).toBe(false);
    useStore(new MemoryStore());
    await openAll();
    await reviewLink(imran, "RIG-1", spots[0]!, "ruled-out", "This person called the line about a parcel first", "OTHER");
    await expect(acceptAiLinks(imran, "RIG-1")).rejects.toThrow(/wrong/);
  });
  it("the shift lead is asked to open two links accepted on the AI's rule and every No tie", async () => {
    const a = rig();
    await openAll();
    for (const k of spotSample(a, "imran")) await reviewLink(imran, "RIG-1", k, "kept", "");
    for (const l of paidHereOf(a).filter((x) => !aiRuleCheck(a, x).pass)) await reviewLink(imran, "RIG-1", l.key, "ruled-out", "Paid too long after the call to tie it here", "NO_TIE");
    await acceptAiLinks(imran, "RIG-1");
    await readEvidence(imran, "RIG-1");
    const tr = (await desk()).traces.get("RIG-1");
    const cite = tr ? checkTrace("RIG-1", tr.pins).pins.filter((x) => !x.against.includes("BAR_IMEI")).map((x) => x.key) : [];
    await telcoDecide(imran, "RIG-1", "BAR_IMEI", "Signals match the suggestion", "", false, { cite, answers: {} }).catch(() => {});
    const x = (await desk()).telcoPending.at(-1);
    if (!x) return;
    await telcoBlind(ravi, x.sid, "BAR_IMEI", "The handset register shows 47 SIMs in one device", pieceKeys(a)[0]!).catch(async () => {
      for (const k of pieceKeys(a)) await openEvidence(ravi, "RIG-1", k);
      await telcoBlind(ravi, x.sid, "BAR_IMEI", "The handset register shows 47 SIMs in one device", pieceKeys(a)[0]!);
    });
    const needs = await signoffNeeds(await desk(), (await desk()).telcoPending.at(-1)!, "ravi");
    expect(needs.missing.join(" ")).toMatch(/accepted on the AI's rule/);
    expect(needs.missing.join(" ")).toMatch(/Not linked/);
  });
  it("court round 3 F9: the count of rule-links left to open is live", async () => {
    const a = rig();
    await saveTrace(imran, "RIG-1", rigPins(), [], "");
    await openAll();
    for (const k of spotSample(a, "imran")) await reviewLink(imran, "RIG-1", k, "kept", "");
    for (const l of paidHereOf(a).filter((x) => !aiRuleCheck(a, x).pass)) await reviewLink(imran, "RIG-1", l.key, "ruled-out", "Paid too long after the call to tie it here", "NO_TIE");
    await acceptAiLinks(imran, "RIG-1");
    await readEvidence(imran, "RIG-1");
    await telcoDecide(imran, "RIG-1", "BAR_IMEI", "Signals match the suggestion", "", false, commit("RIG-1", rigPins(), "BAR_IMEI"));
    const x = (await desk()).telcoPending.at(-1)!;
    for (const k of pieceKeys(a)) await openEvidence(ravi, "RIG-1", k);
    await telcoBlind(ravi, x.sid, "BAR_IMEI", "The handset register shows 47 SIMs in one device", pieceKeys(a)[0]!);
    const n1 = await signoffNeeds(await desk(), x, "ravi");
    expect(n1.missing.join(" ")).toMatch(/Open 2 links accepted on the AI's rule/);
    const d = await desk();
    const { alertTrace } = await import("@/lib/server/telcotrace");
    // The two the server picked (by key: two links can carry the same victim's name).
    const onRule = alertTrace(d, a).links.filter((l) => l.review?.basis === "ai-rules" && n1.links.includes(l.key));
    await reviewLink(ravi, "RIG-1", onRule[0]!.key, "opened", "");
    const n2 = await signoffNeeds(await desk(), x, "ravi");
    expect(n2.missing.join(" ")).toMatch(/Open 1 link accepted on the AI's rule/);
  });
});

import { crossSample, crossCheck } from "@/lib/server/desk";
describe("Imran's cross-check: blind sample, doubts, rest kept on the AI's rule when he records", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const rows = async (id: string) => {
    const a = alertById(id)!;
    const d = await desk();
    const x = crossSample(a, "imran", d.linkReviews.get(a.id));
    const doubts = paidHereOf(a).filter((l) => !aiRuleCheck(a, l).pass).map((l) => l.key);
    return { a, sample: x.keys, doubts };
  };
  it("every row must be set; a tie needs words; matches are blind spot keeps, not fast keeps", async () => {
    const { a, sample, doubts } = await rows("RIG-1");
    expect(sample.length).toBeGreaterThanOrEqual(3);
    expect(doubts.length).toBe(4);
    await expect(crossCheck(imran, a.id, {}, {})).rejects.toThrow(/Answer every row first/);
    const picks = Object.fromEntries([...sample.map((k) => [k, "match"]), ...doubts.map((k) => [k, "tie"])]);
    await expect(crossCheck(imran, a.id, picks, {})).rejects.toThrow(/own words/);
    const notie = Object.fromEntries([...sample.map((k) => [k, "match"]), ...doubts.map((k) => [k, "notie"])]);
    const r = await crossCheck(imran, a.id, notie, {});
    expect(r.message).toBe("Cross-check saved."); // the agreed count shows once, on the page
    const d = await desk();
    const revs = d.linkReviews.get(a.id)!;
    expect(sample.every((k) => revs.get(k)!.blind === "match" && revs.get(k)!.basis === "spot")).toBe(true);
    expect(doubts.every((k) => revs.get(k)!.code === "NO_TIE")).toBe(true);
    expect(fastKeeps(d, a, "imran")).toEqual([]);
    expect(crossSample(a, "imran", revs).passed).toBe(true);
    expect(evidenceGaps(d, a.id, "imran").join(" ")).not.toMatch(/cross-check/);
  });
  it("one miss draws more rows; a second miss turns the shortcut off", async () => {
    const { a, sample, doubts } = await rows("RIG-1");
    const picks: Record<string, string> = Object.fromEntries([...sample.map((k) => [k, "match"]), ...doubts.map((k) => [k, "notie"])]);
    picks[sample[1]!] = "nomatch";
    const words = { [sample[1]!]: "The payment time does not fit the call at all here" };
    const r = await crossCheck(imran, a.id, picks, words);
    expect(r.message).toMatch(/1 miss/);
    const x = crossSample(a, "imran", (await desk()).linkReviews.get(a.id));
    expect(x.redrawn).toBe(true);
    const extra = x.keys.filter((k) => !sample.includes(k));
    expect(extra.length).toBe(sample.length);
    const p2: Record<string, string> = Object.fromEntries(extra.map((k) => [k, "match"]));
    p2[extra[0]!] = "nomatch";
    await crossCheck(imran, a.id, p2, { [extra[0]!]: "This one does not fit the call times either" });
    const y = crossSample(a, "imran", (await desk()).linkReviews.get(a.id));
    expect(y.misses.length).toBe(2);
    expect(y.passed).toBe(false);
  });
});

import { blindSame } from "@/lib/server/desk";
describe("Court round 3 F5: the national block is part of the blind call and the read-back", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const ask = async (ceir: boolean) => {
    await saveTrace(imran, "RIG-1", rigPins(), [], "");
    await keepOne(imran, "RIG-1");
    const r = await telcoDecide(imran, "RIG-1", "BAR_IMEI", "Signals match the suggestion", "", false, { ...commit("RIG-1", rigPins(), "BAR_IMEI"), ceir });
    expect(r.message).toMatch(/for sign-off/);
    return (await desk()).telcoPending.at(-1)!;
  };
  const signedSame = async (sid: string) => {
    await telcoSignoff(ravi, sid, true, "The handset register and records support the call after review", await agreeOuts("RIG-1"), await agreeReasons("RIG-1"));
    const e = (await desk()).chain.find((x) => x.type === "TELCO_SIGNOFF" && (x.payload as { sid: string }).sid === sid)!;
    return (e.payload as { blind: { same: boolean } }).blind.same;
  };
  it("Imran asks without CEIR, Ravi's blind call has CEIR: not the same call, and the result names it", async () => {
    const x = await ask(false);
    const r = await telcoBlind(ravi, x.sid, "BAR_IMEI", "The handset register shows dozens of SIMs in one device", await leadReads("RIG-1"), true);
    expect(r.message).toContain("Your call differs: national block (CEIR)");
    const p = (await desk()).telcoPending.find((y) => y.sid === x.sid)!;
    expect(p.blind!.ceir).toBe(true);
    expect(blindSame(p)).toBe(false);
    expect(await signedSame(x.sid)).toBe(false);
  });
  it("both without CEIR: the same call", async () => {
    const x = await ask(false);
    const r = await telcoBlind(ravi, x.sid, "BAR_IMEI", "The handset register shows dozens of SIMs in one device", await leadReads("RIG-1"), false);
    expect(r.message).toMatch(/matches/);
    expect(await signedSame(x.sid)).toBe(true);
  });
  it("the read-back names the call as picked: no CEIR when unticked", async () => {
    await saveTrace(imran, "RIG-1", rigPins(), [], "");
    await keepOne(imran, "RIG-1");
    const off = await telcoPrecheck(imran, "RIG-1", "BAR_IMEI", false);
    expect(off.lines.find((l) => l.label === "Your call")!.text).not.toMatch(/CEIR/);
    const on = await telcoPrecheck(imran, "RIG-1", "BAR_IMEI", true);
    expect(on.lines.find((l) => l.label === "Your call")!.text).toMatch(/CEIR/);
  });
});

describe("Court round 3 F6: reasons fit the call, and a reason the record contradicts is refused", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("re-verify with 'genuine owner lost the SIM' is refused on a new connection (SIM-1) and accepted on a long-time owner (SIM-2)", async () => {
    const { aiDraftTrace } = await import("@/lib/server/tracecheck");
    const { reasonsFor } = await import("@/lib/server/telco");
    expect(reasonsFor("REVERIFY", "DISCONNECT")).toEqual(["Genuine owner lost the SIM (swap)", "Other"]);
    expect(reasonsFor("KEEP_LIVE", "DISCONNECT")).toEqual(["Police asked to keep it live", "Other"]);
    expect(reasonsFor("DISCONNECT", "DISCONNECT")).not.toContain("Genuine owner lost the SIM (swap)");
    for (const id of ["SIM-1", "SIM-2"]) {
      const a = alertById(id)!;
      const pins = [...aiDraftTrace(id)!.pins, pin("police", a.value)];
      await saveTrace(imran, id, pins, [], "");
      await readEvidence(imran, id);
      const go = () => telcoDecide(imran, id, "REVERIFY", "Genuine owner lost the SIM (swap)", "", false, commit(id, pins, "REVERIFY"));
      if (id === "SIM-1") { await expect(go()).rejects.toThrow("The SIM papers show a new connection, not a long-time owner. Pick another reason."); continue; }
      await go();
      expect((await desk()).telcoByAlert.get(id)!.lighter).toBe(true);
    }
    // A reason that belongs to another call is refused on the server too.
    await expect(telcoDecide(imran, "SIM-1", "REVERIFY", "Registered business traffic", "", false, {})).rejects.toThrow(/doesn't fit this call/);
  });
  it("RET-7: cutting the others with 'The ID matches the record' is refused", async () => {
    const it7 = returnItems().find((x) => x.id === "RET-7")!;
    await returnCheckRun(imran, "RET-7");
    const onDoc = (await import("@/lib/server/returns")).returnCheck(it7).sims!.map((x) => x.msisdn);
    const others = onDoc.filter((n) => n !== it7.number);
    await expect(returnDecide(imran, "RET-7", "CUT_OTHERS", others, "The ID matches the record", "cut the SIMs she never bought")).rejects.toThrow(/doesn't fit/);
    await returnDecide(imran, "RET-7", "CUT_OTHERS", others, "Only the reporter's own line is hers", "cut the SIMs she never bought");
  });
});

import { askTelco } from "@/lib/server/desk";
describe("Court round 3 F7: a re-verify answers the bank truthfully and hands over the money links", () => {
  beforeEach(() => useStore(new MemoryStore()));
  const decideOn = async (id: string, act: TAction, reason: string) => {
    const { aiDraftTrace } = await import("@/lib/server/tracecheck");
    const a = alertById(id)!;
    await askTelco(priya, a.cases[0]!, "MSISDN", a.value, "Victims were called from this number");
    const pins = [...aiDraftTrace(id)!.pins, pin("police", a.value)];
    await saveTrace(imran, id, pins, [], "");
    await keepOne(imran, id);
    await telcoDecide(imran, id, act, reason, "The owner must come to the store with ID", false, commit(id, pins, act));
    const d = await desk();
    const action = d.chain.find((e) => e.type === "TELCO_ACTION")!.payload as { outcome: string; reasons: string[] };
    return { d, action, handoffs: d.chain.filter((e) => e.type === "TELCO_HANDOFF") };
  };
  it("REVERIFY: the bank's ask reads LIMITED and the kept paid links go to the bank on the 2-hour clock", async () => {
    const { d, action, handoffs } = await decideOn("SIM-1", "REVERIFY", "Other");
    expect(action.outcome).toBe("LIMITED");
    expect(action.reasons[0]).toBe("Outgoing calls stopped until the owner re-verifies (SIM-1)");
    const { alertTrace } = await import("@/lib/server/telcotrace");
    const kept = alertTrace(d, alertById("SIM-1")!).links.filter((l) => l.paid && l.caseId && !l.alsoOn && l.review?.verdict === "kept");
    expect(kept.length).toBeGreaterThan(0);
    expect(handoffs).toHaveLength(1);
    expect(d.asks.find((x) => x.value === alertById("SIM-1")!.value)!.done!.outcome).toBe("LIMITED");
  });
  it("KEEP_LIVE: still REFUSED, and no hand-off", async () => {
    // FWD-1 carries the police letter asking to keep the line live.
    const { action, handoffs } = await decideOn("FWD-1", "KEEP_LIVE", "Police asked to keep it live");
    expect(action.outcome).toBe("REFUSED");
    expect(handoffs).toHaveLength(0);
  });
});

describe("Court round 3 F8: the genuine line inside a bar is named to both signers", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("RIG-1's bar line names the protected number; Ravi's checklist names it until he opens it", async () => {
    const a = alertById("RIG-1")!;
    const g = genuineInBar(a.value);
    expect(g.length).toBeGreaterThan(0);
    const line = blast(a, "BAR_IMEI").lines[1]!;
    for (const x of g.slice(0, 3)) expect(line).toContain(x.msisdn);
    expect(line).toMatch(/genuine customer.*\((owner since \d{4}|registered business)\)/);
    expect(line).toMatch(/Check (it|them) before you bar\./);
    await saveTrace(imran, "RIG-1", rigPins(), [], "");
    await keepOne(imran, "RIG-1");
    await telcoDecide(imran, "RIG-1", "BAR_IMEI", "Signals match the suggestion", "", false, commit("RIG-1", rigPins(), "BAR_IMEI"));
    const x = (await desk()).telcoPending.at(-1)!;
    const needs = async () => (await signoffNeeds(await desk(), (await desk()).telcoPending.at(-1)!, "ravi")).missing.join(" ");
    expect(await needs()).toContain(`Open the genuine line${g.length === 1 ? "" : "s"}: ${g[0]!.msisdn}`);
    await expect(openGenuineLine(ravi, "RIG-1", "+91 00000 00000")).rejects.toThrow(/not one of the genuine lines/);
    for (const y of g) expect((await openGenuineLine(ravi, "RIG-1", y.msisdn)).record).toContain(y.msisdn);
    expect(await needs()).not.toContain("Open the genuine line");
    expect(x.action).toBe("BAR_IMEI");
  });
});

describe("Court round 4 F3: a Telco-A-only bar reads as one everywhere", () => {
  beforeEach(() => useStore(new MemoryStore()));
  for (const ceir of [false, true]) it(`RIG-1 barred with ceir:${ceir}: the bank hand-off and the proof ${ceir ? "name" : "never name"} CEIR`, async () => {
    await saveTrace(imran, "RIG-1", rigPins(), [], "");
    const c = commit("RIG-1", rigPins(), "BAR_IMEI");
    await td(imran, "RIG-1", "BAR_IMEI", "Signals match the suggestion", "", false, { ...c, ceir, rests: [c.cite[0]!] });
    const d = await desk();
    const h = d.handoffs.find((x) => x.alert === "RIG-1")!;
    expect(h).toBeTruthy();
    expect(h.ceir).toBe(ceir);
    const ho = d.chain.find((e) => e.type === "TELCO_HANDOFF")!.payload as { ceir: boolean };
    expect(ho.ceir).toBe(ceir);
    const row = caseProof(d, alertById("RIG-1")!.cases[0]!)!.phones.find((p) => p.alert === "RIG-1")!;
    expect(row.team!.action.includes("CEIR")).toBe(ceir);
    const { actLabel } = await import("@/lib/server/telco");
    expect(actLabel(h.action, h.ceir).includes("CEIR")).toBe(ceir);
  });
});

describe("Court round 4 F4: a re-verify hands over the paid links not ruled out; the read-back counts what the bank hears", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("SIM-2 re-verify on the 3-click path (no link kept, no cross-check) hands the bank every paid link; the read-back agrees", async () => {
    const { aiDraftTrace } = await import("@/lib/server/tracecheck");
    const a = alertById("SIM-2")!;
    await askTelco(priya, a.cases[0]!, "MSISDN", a.value, "Victims were called from this number");
    const pins = [...aiDraftTrace("SIM-2")!.pins, pin("police", a.value)];
    await saveTrace(imran, "SIM-2", pins, [], "");
    await readEvidence(imran, "SIM-2");
    expect([...((await desk()).linkReviews.get("SIM-2")?.values() ?? [])].filter((r) => r.verdict === "kept")).toHaveLength(0);
    const pre = await telcoPrecheck(imran, "SIM-2", "REVERIFY");
    const hears = pre.lines.find((l) => l.label === "The bank hears");
    expect(hears).toBeTruthy();
    await telcoDecide(imran, "SIM-2", "REVERIFY", "Genuine owner lost the SIM (swap)", "", false, commit("SIM-2", pins, "REVERIFY"));
    const d = await desk();
    const h = d.handoffs.filter((x) => x.alert === "SIM-2");
    expect(h).toHaveLength(1);
    const { alertTrace } = await import("@/lib/server/telcotrace");
    const paid = alertTrace(d, a).links.filter((l) => l.paid && l.paidAt && l.caseId && !l.alsoOn);
    expect(h[0]!.links.length).toBe(paid.length);
    expect(h[0]!.links.length).toBeGreaterThan(0);
    expect(hears!.text.startsWith(`${h[0]!.links.length} payment`)).toBe(true);
    expect(hears!.text).toContain(fmtInr(h[0]!.links.reduce((t, l) => t + l.stillHere, 0)));
  });
  it("RIG-1 bar: the read-back counts the links kept on the AI's rule at record time, as the hand-off does", async () => {
    await saveTrace(imran, "RIG-1", rigPins(), [], "");
    await readEvidence(imran, "RIG-1");
    // A blind cross-check that agrees with the AI, then the rest are kept on its rule when he records.
    const a = alertById("RIG-1")!;
    const x = crossSample(a, "imran", (await desk()).linkReviews.get("RIG-1"));
    const doubts = paidHereOf(a).filter((l) => !aiRuleCheck(a, l).pass).map((l) => l.key);
    await crossCheck(imran, "RIG-1", Object.fromEntries([...x.keys.map((k) => [k, "match"]), ...doubts.map((k) => [k, "notie"])]), {});
    const pre = await telcoPrecheck(imran, "RIG-1", "BAR_IMEI");
    const hears = pre.lines.find((l) => l.label === "The bank hears");
    const paidLine = pre.lines.find((l) => l.label === "Paid links")?.text ?? "";
    const { alertTrace } = await import("@/lib/server/telcotrace");
    const d = await desk();
    const kept = alertTrace(d, a, imran.id).links.filter((l) => l.paid && l.paidAt && l.caseId && !l.alsoOn && l.review?.verdict === "kept").length;
    const more = Number(/(\d+) more kept on the AI's rule/.exec(paidLine)?.[1] ?? 0);
    expect(more).toBeGreaterThan(0);
    expect(hears!.text.startsWith(`${kept + more} payment`)).toBe(true);
  });
});

describe("Court round 4 F6: a record request's reason fits its answer", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("release 'because the station did not send it' is refused; a fitting reason goes through", async () => {
    const { LEA_REASONS_FOR } = await import("@/lib/server/desk");
    expect(LEA_REASONS_FOR.RELEASE).toEqual(["The request checks out", "Other"]);
    await leaOfficer(imran, "LEA-1", "ajay kumar");
    await leaCallback(imran, "LEA-1");
    for (const n of leaById("LEA-1")!.numbers) await leaNumber(imran, "LEA-1", n);
    await expect(leaDecide(imran, "LEA-1", "RELEASE", [], "", "", "The station did not send it", "")).rejects.toThrow(/doesn't fit this answer/);
    await expect(leaDecide(imran, "LEA-1", "REFUSE", [], "", "", "The request checks out", "This one is refused for a test reason.")).rejects.toThrow(/doesn't fit this answer/);
    expect((await leaDecide(imran, "LEA-1", "RELEASE", [], "", "", "The request checks out", "")).message).toMatch(/Released 2 numbers/);
  });
});
