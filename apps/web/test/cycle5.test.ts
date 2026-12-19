// @vitest-environment node
/** Priya cycle 5: every rupee she signs is shown, adds up and is recorded truthfully. */
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore, useStore } from "@/lib/server/store";
import { desk, sendPlan, callHolder, callBatch, openAccount, cleanGroup } from "@/lib/server/desk";
import { draftPlan, movedPast, clueAgrees, BATCH_UNDER, topUpOf, upstreamOf, learningView } from "@/lib/server/coworker";
import { liveCase, intakeChecks } from "@/lib/server/live";
import { model, W, holderName } from "@/lib/server/world";
import { userById } from "@/lib/users";
import { traceIt, signAll } from "./intake";

const priya = userById("priya")!;
const name = (x: string) => x;

describe("the case header adds up to the rupee", () => {
  it("lost = still at the bank (map + scattered) + already gone, on every case", () => {
    for (const c of model().cases) {
      const lv = liveCase(c.id)!;
      const paid = c.complaints.reduce((t, k) => t + W.txns.find((x) => x.id === k.txnId)!.amount, 0);
      expect(paid).toBe(c.reported);
      expect(Math.abs(paid - lv.view.catchable - lv.view.movedOut - lv.scattered)).toBeLessThan(1);
    }
  });
});

describe("the plan groups and the batch signature", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("the batch never holds a mule read, an unsure holder or Rs 10,000+; the server refuses anything else", async () => {
    for (const c of model().cases.slice(0, 4)) {
      await traceIt(priya, c.id);
      const rows = draftPlan(await desk(), c.id, name);
      for (const r of rows.filter((x) => x.group === "batch")) {
        expect(r.read).toBe("innocent");
        expect(r.choice !== "HOLD" || r.amount < BATCH_UNDER).toBe(true);
      }
      const notBatch = rows.find((r) => r.group !== "batch");
      if (notBatch) await expect(callBatch(priya, c.id, [notBatch.account], "Ordinary shops")).rejects.toThrow(/small, ordinary/);
    }
  });
  it("one signature records each small holder's own call; a short reason is refused", async () => {
    const id = "CASE-001";
    await traceIt(priya, id);
    const batch = draftPlan(await desk(), id, name).filter((r) => r.group === "batch");
    expect(batch.length).toBeGreaterThanOrEqual(4);
    await expect(callBatch(priya, id, batch.map((r) => r.account), "ok")).rejects.toThrow(/few words/);
    await callBatch(priya, id, batch.map((r) => r.account), "Shops and old accounts with regular trade");
    const after = draftPlan(await desk(), id, name);
    for (const r of batch) {
      const x = after.find((y) => y.account === r.account)!;
      expect(x.call?.role).toBe("innocent");
      expect(x.call?.cited).toEqual(["batch"]);
    }
  });
});

describe("the record tells the truth about a mule call", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("Scalpel's draft stays the fair share, the top-up on Scalpel's own read is agreement, and it never rides in Vikram's clean group", async () => {
    const id = "CASE-001";
    await traceIt(priya, id);
    await sendPlan(priya, id, [], { opened: await signAll(priya, id) });
    const d = await desk();
    const sarita = d.decisions.find((x) => x.caseId === id && x.amount === 197375_00)!;
    expect(sarita.draft?.amount).toBe(167356_00);
    expect(sarita.reviewed).toBe("agree");
    expect(topUpOf(sarita)).toBe(30019_00);
    expect(sarita.changedAfterAi).toBe(false);
    expect(sarita.note).toMatch(/top-up ₹30,019/);
    // The learning loop does not count her signing Scalpel's mule row as overruling Scalpel.
    const hold = learningView(d).kinds.find((k) => k.choice === "HOLD")!;
    expect(hold.overruled).toBe(0);
    expect(learningView(d).topUps).toBeGreaterThanOrEqual(1);
    const g = cleanGroup(d, "vikram");
    expect(g.pids).not.toContain(sarita.pid);
    for (const pid of g.pids) { const x = d.decisions.find((y) => y.pid === pid)!; expect(x.amount).toBe(x.draft!.amount); }
  });
  it("a top-up from mule calls upstream is recorded as agreement on Scalpel's fair share, shown, and kept out of the clean group", async () => {
    const id = "CASE-001";
    await traceIt(priya, id);
    await sendPlan(priya, id, [], { opened: await signAll(priya, id) });
    const d = await desk();
    const nameOf = (a: string) => holderName(model().accounts.get(a)!.a);
    const dec = (n: string) => d.decisions.find((x) => x.caseId === id && nameOf(x.account) === n)!;
    const tenzin = dec("Tenzin Pandey");
    expect(tenzin.draft?.amount).toBe(85314_00);
    expect(tenzin.topUp).toBe("upstream");
    expect(tenzin.reviewed).toBe("agree");
    expect(tenzin.changedAfterAi).toBe(false);
    expect(upstreamOf(tenzin)).toBe(27108_00);
    expect(topUpOf(tenzin)).toBeNull();
    // Vikram's brief names the split the same way.
    const { briefFor } = await import("@/lib/server/desk");
    expect(briefFor(d, tenzin.pid!)!.checks.find((c) => c.key === "amount")!.fact).toContain("Scalpel's fair share ₹85,314 + ₹27,108 from mule calls upstream");
    // People changed 0 of 9 hold drafts; the 3 mule calls stay the only top-ups counted as calls.
    const hold = learningView(d).kinds.find((k) => k.choice === "HOLD")!;
    expect([hold.overruled, hold.drafts]).toEqual([0, 9]);
    expect(learningView(d).topUps).toBe(3);
    const g = cleanGroup(d, "vikram");
    expect(g.pids).not.toContain(dec("Harpreet Sharma").pid);
    expect(g.pids).not.toContain(tenzin.pid);
    for (const pid of g.pids) { const x = d.decisions.find((y) => y.pid === pid)!; expect(x.amount).toBe(x.draft!.amount); }
  });
  it("the random check is proven from the record, not the browser", async () => {
    const id = "CASE-001";
    await traceIt(priya, id);
    const opened = await signAll(priya, id, undefined, false);
    await expect(sendPlan(priya, id, [], { opened })).rejects.toThrow(/random check/);
    const spot = draftPlan(await desk(), id, name).find((r) => r.spot)!;
    await openAccount(priya, id, spot.account);
    expect((await desk()).opened.get(id)?.has(spot.account)).toBe(true);
  });
  it("a sign stays good when another call moves the figure by under Rs 100", async () => {
    expect(movedPast(1924_00, 1920_00)).toBe(false);
    expect(movedPast(1924_00, 1824_00)).toBe(true);
    const id = "CASE-001";
    await traceIt(priya, id);
    const before = draftPlan(await desk(), id, name);
    const sarita = before.find((r) => r.name === "Sarita Khan")!;
    await callHolder(priya, id, sarita.account, "mule", [sarita.cite!], "", null, "");
    const after = draftPlan(await desk(), id, name);
    // No account she could have looked at disappears after a call.
    for (const r of before) expect(after.some((x) => x.account === r.account)).toBe(true);
  });
});

describe("what the screens say agrees", () => {
  it("model clues are shown only on the side their words point", () => {
    expect(clueAgrees("Call forwarding is switched on", -1.141, "SAVINGS")).toBe(false);
    expect(clueAgrees("Account type is often misused", -2.6, "CURRENT")).toBe(false);
    expect(clueAgrees("Business current account with regular trade", 0.49, "SAVINGS")).toBe(false);
    expect(clueAgrees("4 warning signs at once", 5.4, "SAVINGS")).toBe(true);
    expect(clueAgrees("Money came from 53 different senders", -2.5, "SAVINGS")).toBe(true);
    expect(clueAgrees("Money came from 2 different senders", 3.8, "SAVINGS")).toBe(true);
  });
  it("a police request with a defect that the bank holds on anyway is described the same way at intake", () => {
    const k = intakeChecks("CASE-001").find((x) => x.kind === "police" && !x.ok);
    if (k) expect(k.detail).not.toMatch(/draft a send-back/);
  });
});

describe("the police paperwork point doesn't move a holder out of its group", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("after the 24-hour mark a sure mule still sits with the mules, marked once as a police point", async () => {
    const { moveClock } = await import("@/lib/server/desk");
    const { MAG_FLAG } = await import("@/lib/server/coworker");
    await traceIt(priya, "CASE-001");
    const before = draftPlan(await desk(), "CASE-001", name);
    await moveClock(userById("asha")!, 1); await moveClock(userById("asha")!, 1);
    const after = draftPlan(await desk(), "CASE-001", name);
    const late = after.filter((r) => r.police);
    expect(late.length).toBeGreaterThan(0);
    for (const r of late) {
      expect(r.flag).toBe(MAG_FLAG);
      expect(r.group).toBe(before.find((b) => b.account === r.account)!.group);
    }
    expect(after.filter((r) => r.group === "mule").length).toBe(before.filter((r) => r.group === "mule").length);
  });
});

describe("small truths on the bank desk", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("a hold within ₹1 of the balance leaves nothing free: no 'rest of your balance' line", async () => {
    const { restIsFree, inr } = await import("@/lib/format");
    expect(restIsFree(100_050, 100_000)).toBe(false);
    expect(inr(Math.max(0, 100_050 - 100_000))).toBe("₹0");
    expect(restIsFree(100_100, 100_000)).toBe(true);
  });
  it("no doubt line reads 'unsure of High' or ends in '..'", async () => {
    const { doubtLine } = await import("@/lib/server/coworker");
    expect(doubtLine("High fraud-risk rating from DoT, but the statement looks ordinary.")).toBe("Unsure: High fraud-risk rating from DoT, but the statement looks ordinary.");
    expect(doubtLine("whether the magistrate was told within 24 hours")).toBe("I'm unsure of whether the magistrate was told within 24 hours.");
    for (const c of model().cases.slice(0, 6)) {
      await traceIt(priya, c.id);
      for (const r of draftPlan(await desk(), c.id, name)) {
        expect(r.doubt ?? "").not.toMatch(/unsure of [A-Z]/);
        expect(r.doubt ?? "").not.toMatch(/\.\./);
      }
    }
  });
});

describe("Meera's page and the wording leftovers (court round 2, F10)", () => {
  it("graph cards clip the words, never the money; years and names read the IST way", async () => {
    const { clipKeepMoney, istYear } = await import("@/lib/format");
    const { userById } = await import("@/lib/users");
    const c = clipKeepMoney("still at SDB Bank ₹2,70,000", 20);
    expect(c).toContain("₹2,70,000");
    expect(c.length).toBeLessThanOrEqual(20);
    expect(clipKeepMoney("₹29,900", 5)).toBe("₹29,900");
    expect(clipKeepMoney("short", 20)).toBe("short");
    expect(istYear(Date.parse("2017-12-31T18:30:00Z"))).toBe(2018);
    expect(userById("system:nightshift")?.name ?? "").not.toMatch(/setup|seed/i);
  });
});
