// @vitest-environment node
/** 26 Dec, final court: what the screens say once money goes back, and what each side can see. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore, useStore } from "@/lib/server/store";
import { decide, desk, proposeRelease, proposeReturn, resetDemo, reviewBrief, sendPlan } from "@/lib/server/desk";
import { allLeft, caseLeft, caseMoney, holdBasis, returnedElsewhere, returnedOf } from "@/lib/server/money";
import { autoChecks } from "@/lib/server/tracecheck";
import { REVIEW_CHECKS } from "@/lib/server/review";
import { userById } from "@/lib/users";
import { traceIt, signAll } from "./intake";

const priya = userById("priya")!, vikram = userById("vikram")!, asha = userById("asha")!;
const say = { verdict: "agree", note: "looked at it myself" };
const approve = async (pid: string, hold: boolean) => {
  if (hold) await reviewBrief(vikram, pid, { path: say, amount: say, income: say, police: say });
  await decide(vikram, pid, true, "Path, amount and request check out", { checks: [...REVIEW_CHECKS], spot: null, seconds: 60, code: "" });
};

describe("once money goes back", () => {
  beforeEach(async () => {
    useStore(new MemoryStore());
    await resetDemo(asha);
    await traceIt(priya, "CASE-001");
    await sendPlan(priya, "CASE-001", [], { opened: await signAll(priya, "CASE-001") });
    for (const p of (await desk()).proposals.filter((x) => x.status === "pending")) await approve(p.pid, true);
  });
  it("a return is never more than the trace its hold was sized on, and unheld money never passes the total", async () => {
    for (const h of (await desk()).holds) await proposeReturn(priya, h.hold.id, "COURT", "CMM/9/2026");
    let d = await desk();
    const back = d.proposals.filter((p) => p.kind === "RETURN" && p.status === "pending");
    expect(back.length).toBeGreaterThan(3);
    for (const p of back) expect(p.amount).toBeLessThanOrEqual(holdBasis(d, p.caseId, p.account).traced);
    const sum = back.reduce((t, p) => t + p.amount, 0);
    for (const p of back) await approve(p.pid, false);
    d = await desk();
    // Paid back = this case's victims + other cases' victims, and the case's own figure takes off only its own.
    expect(returnedOf(d, "CASE-001") + returnedElsewhere(d, "CASE-001")).toBe(sum);
    const all = allLeft(d), mo = caseMoney(d, "CASE-001")!;
    expect(all.notHeld).toBeLessThanOrEqual(all.here + 100);
    expect(caseLeft(d, "CASE-001")!.notHeld).toBeLessThanOrEqual((mo.withCalls?.here ?? mo.here) + 100);
  });
  it("she can propose lifting a wrong hold before the holder writes in, with a reason; the supervisor still decides", async () => {
    const h = (await desk()).holds[0]!;
    await expect(proposeRelease(priya, h.hold.id, "wrong")).rejects.toThrow(/own words/);
    await proposeRelease(priya, h.hold.id, "We held the wrong shop's account");
    const d = await desk();
    expect(d.holds.find((x) => x.hold.id === h.hold.id)!.hold.state).toBe("ACTIVE");
    expect(d.proposals.some((p) => p.kind === "RELEASE" && p.status === "pending")).toBe(true);
  });
});

describe("Telco-A", () => {
  it("reads every SIM in the handset for a police letter, not the first eight", () => {
    const n = Number(autoChecks("RIG-1").checks.find((c) => c.key === "police")!.says.match(/on (\d+) numbers/)![1]);
    expect(n).toBeGreaterThan(40);
  });
  it("a reset leaves the shift lead one real call to sign", async () => {
    useStore(new MemoryStore());
    await resetDemo(asha, { seeds: true });
    expect((await desk()).telcoPending.filter((x) => x.status === "pending").map((x) => [x.alert, x.action])).toEqual([["GW-1", "BLOCK_ROUTE"]]);
  });
  it("no browser file imports a value from the server's code (it would carry the bank's records along)", () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []; });
    const bad = [...files("components"), ...files("app")].filter((f) => {
      const s = readFileSync(f, "utf8");
      return /^["']use client["']/m.test(s.slice(0, 400)) && s.split("\n").some((l) => /from "@\/lib\/server\//.test(l) && !/^import type /.test(l) && !/^import \{( type \w+,?)+ \}/.test(l));
    });
    expect(bad).toEqual([]);
  });
});
