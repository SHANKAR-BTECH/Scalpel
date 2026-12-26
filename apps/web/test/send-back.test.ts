// @vitest-environment node
/** 22 Dec, second audit: a call the supervisor sends back can really be changed, a case can't close over unfinished work,
 *  and two people acting at once never break the record. */
import { beforeEach, describe, expect, it } from "vitest";
import { verifyChain } from "@scalpel/engine";
import { MemoryStore, useStore, store } from "@/lib/server/store";
import { answerSendBack, closeBlockers, decide, desk, holderReply, proposeReturn, resetDemo, reviewBrief, sendPlan, signoff, takeBack } from "@/lib/server/desk";
import { draftPlan } from "@/lib/server/coworker";
import { REVIEW_CHECKS } from "@/lib/server/review";
import { userById } from "@/lib/users";
import { traceIt, signAll } from "./intake";

const priya = userById("priya")!, vikram = userById("vikram")!, asha = userById("asha")!;
const id = "CASE-002";
const say = (v: string) => ({ verdict: v, note: "looked at it myself" });
const look = (pid: string, v: "agree" | "disagree") => reviewBrief(vikram, pid, { path: say(v), amount: say(v), income: say(v), police: say(v) });
const back = async (pid: string) => { await look(pid, "disagree"); await decide(vikram, pid, false, "This payment was for goods", { checks: [...REVIEW_CHECKS], spot: null, seconds: 60, code: "Looks innocent: don't hold" }); };
const approve = async (pid: string) => { await look(pid, "agree"); await decide(vikram, pid, true, "Path, amount and request check out", { checks: [...REVIEW_CHECKS], spot: null, seconds: 60, code: "" }); };
const waiting = async () => (await desk()).proposals.filter((p) => p.status === "pending" && p.caseId === id);

beforeEach(async () => {
  useStore(new MemoryStore());
  await resetDemo(asha);
  await traceIt(priya, id);
  await sendPlan(priya, id, [], { opened: await signAll(priya, id) });
});

describe("answering a send-back", () => {
  it("she can lower the hold, in her own words, and it goes to the supervisor again", async () => {
    const p = (await waiting())[0]!;
    await back(p.pid);
    await expect(sendPlan(priya, id, [])).rejects.toThrow(/Answer the supervisor's note/);
    await expect(answerSendBack(priya, id, p.account, "HOLD", p.amount - 1000_00, "ok")).rejects.toThrow(/few words/);
    await expect(answerSendBack(priya, id, p.account, "HOLD", p.amount + 100_00, "I want to hold more here")).rejects.toThrow(/more than this account may hold/);
    await expect(answerSendBack(vikram, id, p.account, "NO_HOLD", null, "Trying to answer myself")).rejects.toThrow(/Only the fraud officer/);
    await answerSendBack(priya, id, p.account, "HOLD", p.amount - 1000_00, "Took the goods payment out");
    const again = (await waiting()).find((x) => x.account === p.account)!;
    expect(again.amount).toBe(p.amount - 1000_00);
    expect(again.note).toContain("Took the goods payment out");
    await approve(again.pid);
    expect((await desk()).holdByAccount.get(p.account)!.hold.amount).toBe(p.amount - 1000_00);
    await expect(answerSendBack(priya, id, p.account, "NO_HOLD", null, "Changing it once more")).rejects.toThrow(/wasn't sent back/);
  });
  it("she can drop the hold; the supervisor signs off or hears of it", async () => {
    const p = (await waiting())[0]!;
    await back(p.pid);
    await answerSendBack(priya, id, p.account, "NO_HOLD", null, "Agreed, this shop sold real goods");
    const d = await desk();
    const dec = d.decisionByAccount.get(p.account)!;
    expect(dec.choice).toBe("NO_HOLD");
    expect(draftPlan(d, id, (x) => x)).toHaveLength(0);
    expect((await (await store()).notes("vikram")).some((n) => n.text.includes(id) && /sign-off|answered your note/.test(n.text))).toBe(true);
    if (dec.needsSignoff) await signoff(vikram, dec.did, true, "");
    expect((await desk()).pendingByAccount.has(p.account)).toBe(false);
  });
});

describe("closing a case", () => {
  it("stays open while a sent-back account is undecided, though every hold is settled", async () => {
    const all = await waiting();
    await back(all[0]!.pid);
    for (const p of all.slice(1)) await approve(p.pid);
    for (const h of (await desk()).holds.filter((x) => x.caseId === id)) await proposeReturn(priya, h.hold.id, "COURT", "CMM/123/2026");
    for (const p of await waiting()) await decide(vikram, p.pid, true, "Order checked");
    expect((await desk()).holds.some((h) => h.caseId === id && h.hold.state === "ACTIVE")).toBe(false);
    expect(closeBlockers(await desk(), id).join(" ")).toMatch(/1 account still to decide/);
    await answerSendBack(priya, id, all[0]!.account, "NO_HOLD", null, "Agreed, this shop sold real goods");
    for (const x of (await desk()).decisions.filter((y) => y.open && y.needsSignoff && !y.signoff && !y.pid)) {
      expect(closeBlockers(await desk(), id).join(" ")).toMatch(/sign-off/);
      await signoff(vikram, x.did, true, "");
    }
    expect(closeBlockers(await desk(), id)).toEqual([]);
  });
});

describe("two people at the same time", () => {
  it("approvals at once keep one unbroken record, and a double reply lands once", async () => {
    const ps = (await waiting()).slice(0, 4);
    for (const p of ps) await look(p.pid, "agree");
    const go = (pid: string) => decide(vikram, pid, true, "Path, amount and request check out", { checks: [...REVIEW_CHECKS], spot: null, seconds: 60, code: "" });
    const out = await Promise.allSettled([...ps, ps[0]!].map((p) => go(p.pid)));
    expect(out.filter((x) => x.status === "fulfilled")).toHaveLength(4);
    const d = await desk();
    expect(await verifyChain(d.chain)).toEqual({ ok: true });
    const refs = d.holds.filter((h) => h.caseId === id).map((h) => h.ref);
    expect(new Set(refs).size).toBe(4);
    const r = await Promise.allSettled([1, 2].map(() => holderReply(refs[0]!, "This was payment for goods I sold", "")));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });
});

describe("taking a sent hold back", () => {
  it("she takes back her own hold before the supervisor starts, changes it, and it goes to the supervisor again", async () => {
    const p = (await waiting())[0]!;
    await expect(takeBack(vikram, p.pid)).rejects.toThrow(/Only the officer/);
    await takeBack(priya, p.pid);
    const d = await desk();
    expect(d.pendingByAccount.has(p.account)).toBe(false);
    expect(draftPlan(d, id, (x) => x).find((x) => x.account === p.account)!.returned?.own).toBe(true);
    await expect(takeBack(priya, p.pid)).rejects.toThrow(/no longer waiting/);
    await expect(look(p.pid, "agree")).rejects.toThrow();
    await answerSendBack(priya, id, p.account, "HOLD", p.amount - 1000_00, "Left the goods payment out");
    const again = (await waiting()).find((x) => x.account === p.account)!;
    expect(again.amount).toBe(p.amount - 1000_00);
    await approve(again.pid);
    expect((await desk()).holdByAccount.get(p.account)!.hold.amount).toBe(p.amount - 1000_00);
    expect(await verifyChain(await (await store()).chain())).toEqual({ ok: true });
  });
  it("is refused once the supervisor has started checking, or decided", async () => {
    const p = (await waiting())[0]!;
    await look(p.pid, "agree");
    await expect(takeBack(priya, p.pid)).rejects.toThrow(/started checking/);
    await approve(p.pid);
    await expect(takeBack(priya, p.pid)).rejects.toThrow(/no longer waiting/);
  });
});

describe("a plan is sent whole", () => {
  it("anyone reading while it is saved sees none of it or all of it; sending it twice adds nothing", async () => {
    useStore(new MemoryStore());
    await resetDemo(asha);
    await traceIt(priya, id);
    const opened = await signAll(priya, id);
    const seen = new Set<number>();
    let on = true;
    const watch = (async () => { while (on) { seen.add((await desk()).proposals.filter((p) => p.caseId === id && !p.seed).length); await new Promise((r) => setTimeout(r, 0)); } })();
    const s = await store();
    const writes: string[][] = [];
    const real = s.append.bind(s);
    s.append = (d, c) => { writes.push(d.map((x) => x.type)); return real(d, c); };
    await sendPlan(priya, id, [], { opened });
    const total = (await waiting()).length;
    await new Promise((r) => setTimeout(r, 5));
    on = false; await watch;
    expect(total).toBeGreaterThan(1);
    expect(writes.filter((w) => w.includes("DECISION"))).toHaveLength(1);
    expect([...seen].filter((n) => n !== 0 && n !== total)).toEqual([]);
    const before = (await s.chain()).length;
    await expect(sendPlan(priya, id, [], { opened })).rejects.toThrow();
    expect((await s.chain()).length).toBe(before);
  });
});
