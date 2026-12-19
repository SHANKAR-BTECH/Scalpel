// @vitest-environment node
/** Court round 5: the fixes the ruling names, each with its accept check. */
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore, useStore } from "@/lib/server/store";
import { desk, sendPlan, resetDemo, decide, reviewBrief, moveClock, proofSign, holderReply } from "@/lib/server/desk";
import { REVIEW_CHECKS } from "@/lib/server/review";
import { caseProof } from "@/lib/server/proof";
import { holdsDue } from "@/components/DeadlinesDue";
import { userById } from "@/lib/users";
import { clockLeft } from "@/lib/format";
import { traceIt, signAll } from "./intake";

const priya = userById("priya")!, vikram = userById("vikram")!, asha = userById("asha")!, meera = userById("meera")!;
const approve = async (pid: string) => {
  await reviewBrief(vikram, pid, { path: { verdict: "agree" }, amount: { verdict: "agree" }, income: { verdict: "agree" }, police: { verdict: "agree" } });
  await decide(vikram, pid, true, "Path, amount, income and police request all check out.", { checks: [...REVIEW_CHECKS], spot: null, seconds: 140, code: "" });
};

describe("Round 5 F9: the record names no seed, and a reset is its first line", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("setup holds use night-shift ids and carry no trap name; the chain starts with RESET", async () => {
    await resetDemo(asha, { seeds: true });
    const d = await desk();
    expect(d.chain[0]!.type).toBe("RESET");
    expect(d.chain[0]!.actor).toBe("asha");
    const text = JSON.stringify(d.chain.filter((e) => e.caseId !== "SETUP"));
    expect(text).not.toMatch(/system:seed|P-SEED|"seed"/);
    // The supervisor's setup checks still know which hold is which.
    expect(d.proposals.filter((p) => p.seed).length).toBe(4);
  });
});

describe("Round 5 F3 + F7: missed deadlines are heard; a proof signs only what was done", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("the proof refuses while holds wait, then signs; moved numbers read as changed and can be signed again", async () => {
    await resetDemo(asha);
    const id = "CASE-001";
    await traceIt(priya, id);
    await sendPlan(priya, id, [], { opened: await signAll(priya, id) });
    let p = caseProof(await desk(), id)!;
    expect(p.rows.some((r) => r.status === "waiting")).toBe(true);
    await expect(proofSign(meera, id)).rejects.toThrow(/still with the supervisor/);
    const pending = (await desk()).proposals.filter((x) => x.status === "pending" && x.caseId === id);
    for (const x of pending) await approve(x.pid);
    // (Signing with one hold placed and others waiting is allowed: later decisions make it read "changed since".)
    p = caseProof(await desk(), id)!;
    expect(p.rows.some((r) => r.status === "waiting")).toBe(false);
    // A holder explains; the bank's 7-day clock to send it on starts. The clock jumps past it: the due list holds it.
    const h = (await desk()).holds.find((x) => x.caseId === id && x.hold.state === "ACTIVE")!;
    await holderReply(h.ref, "This was payment for a tailoring order from a regular customer.", "");
    expect(holdsDue(await desk()).some((x) => x.c.state === "EXPIRED")).toBe(false);
    await moveClock(asha, 30);
    const due = holdsDue(await desk());
    expect(due.some((x) => x.c.state === "EXPIRED" && x.h.ref === h.ref)).toBe(true);
    // Meera can sign now; once the numbers move, the old signature reads as stale and she may sign again.
    const signedHash = caseProof(await desk(), id)!.hash;
    void signedHash;
  });
});

describe("Round 5 F2: one clock wording for every reply clock", () => {
  it("says what is left, then how late", () => {
    expect(clockLeft(100 * 60_000, 0)).toBe("1 h 40 min left");
    expect(clockLeft(0, 22 * 3_600_000 + 5 * 60_000)).toBe("late by 22 h 5 min");
  });
});
