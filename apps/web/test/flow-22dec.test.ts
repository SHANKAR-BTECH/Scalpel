// @vitest-environment node
/** 22 Dec flow: fewer steps, and the record still says exactly what each person did. */
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore, useStore, store } from "@/lib/server/store";
import { briefFor, callBatch, callHolder, cleanGroup, crossCheckThenRun, desk, openAllEvidence, myPieces, quickSigned, resignHolder, resetDemo, reviewAndDecide, rowsLeft, sendPlan } from "@/lib/server/desk";
import { draftPlan } from "@/lib/server/coworker";
import { alertById } from "@/lib/server/telco";
import { misfit, pieceKeys } from "@/lib/server/telcoevidence";
import { userById } from "@/lib/users";
import { traceIt, signAll } from "./intake";

const [priya, vikram, imran, ravi, asha] = ["priya", "vikram", "imran", "ravi", "asha"].map((x) => userById(x)!) as [ReturnType<typeof userById> & object, ReturnType<typeof userById> & object, ReturnType<typeof userById> & object, ReturnType<typeof userById> & object, ReturnType<typeof userById> & object];
const name = (x: string) => x, ID = "CASE-001";
const rowsOf = async () => draftPlan(await desk(), ID, name);
type D = Awaited<ReturnType<typeof desk>>;
/** Answers that say "fine" on every check, as his page would send them. */
const fine = (d: D, pid: string) => Object.fromEntries(briefFor(d, pid)!.checks.map((c) => [c.key, { verdict: c.pass ? "agree" : "disagree", pass: c.pass }]));

beforeEach(async () => { useStore(new MemoryStore()); await resetDemo(asha); });

describe("Vikram: one button saves his review and decides", () => {
  const pend = async () => { await traceIt(priya, ID); await sendPlan(priya, ID, [], { opened: await signAll(priya, ID) }); const d = await desk(); return { d, p: d.proposals.find((x) => x.status === "pending" && x.caseId === ID && !cleanGroup(d, vikram.id).pids.includes(x.pid))! }; };
  it("writes the review and the hold together, with what was opened and what was only on screen", async () => {
    const { d, p } = await pend();
    await reviewAndDecide(vikram, p.pid, true, fine(d, p.pid), { viewed: ["path"], shown: ["amount"], seconds: 40 }, "Checked the evidence: fine");
    const after = await desk();
    expect(after.proposals.find((x) => x.pid === p.pid)!.status).toBe("approved");
    expect(after.findings.get(p.pid)).toMatchObject({ by: "vikram", viewed: ["path"], shown: ["amount"] });
    const types = (await (await store()).chain()).slice(d.chain.length).map((e) => e.type);
    expect(types.slice(0, 3)).toEqual(["REVIEW_FINDINGS", "DECIDE", "HOLD_PLACED"]);
  });
  it("writes nothing when a needed answer is missing, a check changed, or he goes against his answers without a reason", async () => {
    const { d, p } = await pend();
    const ok = fine(d, p.pid), must = briefFor(d, p.pid)!.checks.find((c) => c.must)!;
    await expect(reviewAndDecide(vikram, p.pid, true, { ...ok, [must.key]: { verdict: "" } }, {}, "Checked")).rejects.toThrow(/first/);
    await expect(reviewAndDecide(vikram, p.pid, true, { ...ok, [must.key]: { ...ok[must.key]!, pass: !must.pass } }, {}, "Checked")).rejects.toThrow(/changed while this page was open/);
    await expect(reviewAndDecide(vikram, p.pid, false, ok, {}, "no", "Other")).rejects.toThrow();
    expect((await desk()).chain.length).toBe(d.chain.length);
    expect((await desk()).findings.get(p.pid)).toBeUndefined();
  });
});

describe("Priya: how she signed is on the record", () => {
  it("tells the open account, the list and the small group apart", async () => {
    await traceIt(priya, ID);
    const mule = (await rowsOf()).find((r) => r.group === "mule" && r.cite && !r.spot)!;
    await callHolder(priya, ID, mule.account, "mule", [mule.cite!], "", null, "", mule.reasons.mule.find((x) => x.ok)!.id, { how: "list", kept: true, expect: mule.ifMule });
    const small = (await rowsOf()).filter((r) => r.group === "batch" && !r.emptied).map((r) => r.account);
    await callBatch(priya, ID, small, "Low scores and small amounts");
    const calls = (await desk()).trails.get(ID)!.calls!;
    expect(calls[mule.account]).toMatchObject({ how: "list", kept: true });
    expect(quickSigned(calls[mule.account])).toBe(true);
    expect(calls[small[0]!]!.how).toBe("group");
    expect(quickSigned({ ...calls[mule.account]!, how: "panel" })).toBe(false);
  });
  it("refuses a signature when the figure moved after the page was drawn", async () => {
    await traceIt(priya, ID);
    const mule = (await rowsOf()).find((r) => r.group === "mule" && r.cite && !r.spot)!;
    await expect(callHolder(priya, ID, mule.account, "mule", [mule.cite!], "", null, "", mule.reasons.mule.find((x) => x.ok)!.id, { how: "list", expect: mule.ifMule + 5000_00 })).rejects.toThrow(/has moved/);
    expect((await desk()).trails.get(ID)!.calls?.[mule.account]).toBeUndefined();
  });
  it("signs a moved row again in one press, with her own earlier call", async () => {
    await traceIt(priya, ID);
    // An innocent call further down the trail, then the mule calls above it: they move its figure.
    const down = (await rowsOf()).find((r) => r.name === "Tenzin Pandey")!;
    const fact = down.facts.find((f) => !f.disproved)!.id;
    await callHolder(priya, ID, down.account, "innocent", [fact], "Shop invoices seen for these payments", null, "", "other");
    for (const m of (await rowsOf()).filter((r) => r.group === "mule" && r.cite)) await callHolder(priya, ID, m.account, "mule", [m.cite!], "", null, "", m.reasons.mule.find((x) => x.ok)!.id);
    const stale = (await rowsOf()).find((r) => r.account === down.account)!;
    expect(stale.stale).toBe(true);
    await expect(resignHolder(priya, ID, stale.account, stale.amount + 9000_00)).rejects.toThrow(/has moved/);
    await resignHolder(priya, ID, stale.account, stale.amount);
    const now = (await rowsOf()).find((r) => r.account === down.account)!;
    expect(now.stale).toBe(false);
    expect(now.call).toMatchObject({ role: "innocent", cited: [fact], reason: stale.call!.reason, amount: stale.amount });
  });
});

describe("Telco-A: fewer presses, same record", () => {
  it("saving the last row of the cross-check runs the checks; a page view never does", async () => {
    const a = alertById("GW-1")!;
    for (let k = 0; k < 4 && rowsLeft(await desk(), a, imran.id); k++) {
      expect((await desk()).traces.get(a.id)).toBeUndefined();
      const { crossSample, paidHereOf, aiRuleCheck } = await import("@/lib/server/desk");
      const d = await desk(), revs = d.linkReviews.get(a.id);
      const picks = Object.fromEntries([...crossSample(a, imran.id, revs).keys.filter((x) => !revs?.get(x)).map((x) => [x, "match"]), ...paidHereOf(a).filter((l) => !aiRuleCheck(a, l).pass && !revs?.get(l.key)).map((l) => [l.key, "tie"])]);
      await crossCheckThenRun(imran, a.id, picks, Object.fromEntries(Object.keys(picks).map((x) => [x, "The victim was told to wait before paying this money"])));
    }
    expect((await desk()).traces.get(a.id)?.pins.some((p) => p.kind === "police")).toBe(true);
  });
  it("opening all the evidence at once logs each piece as opened together, once", async () => {
    const a = alertById("GW-1")!;
    await openAllEvidence(ravi, a.id);
    const n = (await desk()).chain.length;
    await openAllEvidence(ravi, a.id);
    const d = await desk();
    expect(d.chain.length).toBe(n);
    expect(myPieces(d, a.id, ravi.id).size).toBe(pieceKeys(a).length);
    expect(d.chain.filter((e) => e.type === "EVIDENCE_OPENED").every((e) => (e.payload as { together?: boolean }).together === true)).toBe(true);
  });
  it("logs only the records that don't fit as read together, and one no-tie press as one press", async () => {
    const { readShown, crossSample, paidHereOf, aiRuleCheck } = await import("@/lib/server/desk");
    const { alertEvidence } = await import("@/lib/server/telcoevidence");
    const a = alertById("RIG-1")!, odd = [...new Set(alertEvidence(a).exceptions.map((x) => x.piece as string).filter((k) => k !== "checks"))];
    const other = pieceKeys(a).filter((k) => !odd.includes(k));
    await expect(readShown(ravi, a.id, odd)).rejects.toThrow(/analyst/);
    await readShown(imran, a.id, [...odd, ...other, "nonsense"]);
    let d = await desk();
    expect([...myPieces(d, a.id, imran.id).keys()].sort()).toEqual([...odd].sort());
    expect(d.chain.filter((e) => e.type === "EVIDENCE_OPENED").every((e) => (e.payload as { together?: boolean }).together)).toBe(true);
    const doubts = paidHereOf(a).filter((l) => !aiRuleCheck(a, l).pass).map((l) => l.key);
    expect(doubts.length).toBeGreaterThan(1);
    const picks = Object.fromEntries([...crossSample(a, imran.id).keys.map((k) => [k, "match"]), ...doubts.map((k) => [k, "notie"])]);
    await crossCheckThenRun(imran, a.id, picks, {}, {}, { together: true });
    d = await desk();
    for (const k of doubts) expect(d.linkReviews.get(a.id)!.get(k)!.reason).toContain(`Set in one press for ${doubts.length} people`);
  });
  it("one answer to several red checks reaches the shift lead once, naming every check", async () => {
    const { readShown, runAlertChecks, telcoDecide } = await import("@/lib/server/desk");
    const { checkCall } = await import("@/lib/server/tracecheck");
    const a = alertById("BIZ-1")!;
    await readShown(imran, a.id, pieceKeys(a));
    await runAlertChecks(imran, a.id);
    const pins = (await desk()).traces.get(a.id)!.pins;
    const { checkTrace } = await import("@/lib/server/tracecheck");
    const cite = checkTrace(a.id, pins).pins.filter((m) => !m.against.includes("BAR_IMEI")).map((m) => m.key);
    const reds = checkCall(a.id, pins, "BAR_IMEI", cite, {}).against;
    expect(reds.length).toBeGreaterThan(1);
    const words = "The company told us these SIMs were stolen last week";
    await telcoDecide(imran, a.id, "BAR_IMEI", "Signals match the suggestion", "", false, { cite, answers: Object.fromEntries(reds.map((x) => [x.key, words])) });
    const why = (await desk()).telcoPending.find((x) => x.alert === a.id)!.why.filter((w) => w.startsWith("Overrules"));
    expect(why).toHaveLength(1);
    for (const x of reds) expect(why[0]).toContain(x.label);
  });
  it("one press looks up every number on a police request, each logged on its own", async () => {
    const { leaNumbers } = await import("@/lib/server/desk");
    const { leaRequests } = await import("@/lib/server/lea");
    const r = leaRequests().find((x) => x.numbers.length > 1)!;
    await leaNumbers(imran, r.id);
    expect((await desk()).leaChecks.filter((x) => x.req === r.id && x.kind === "number").map((x) => x.ref).sort()).toEqual([...r.numbers].sort());
  });
});

describe("what speaks against an alert is said in words", () => {
  it("names the reason, not only the counter", () => {
    expect(misfit("Incoming calls", "38%")).toBe("People call this line back: 38% of its calls come in.");
    expect(misfit("SIMs in this handset", "2")).toContain("normal for a phone");
    expect(misfit("Something new", "5")).toBe("Something new: 5. This counter looks normal.");
  });
});
