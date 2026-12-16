// @vitest-environment node
/** Phase 1, one truth: every screen reads the same money calculation, so the figures agree to the rupee. */
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore, useStore } from "@/lib/server/store";
import { desk, callHolder } from "@/lib/server/desk";
import { draftPlan } from "@/lib/server/coworker";
import { caseMoney, allHere, fairAccount, victimHere, HOLDABLE } from "@/lib/server/money";
import { headline, model } from "@/lib/server/world";
import { victimStatus } from "@/lib/server/victim";
import { userById } from "@/lib/users";
import { traceIt } from "./intake";

const priya = userById("priya")!;
const name = (x: string) => x;

describe("one money calculation", () => {
  beforeEach(() => useStore(new MemoryStore()));

  it("lost = still here + gone + taken out, on every case, before and after the trace (to the rupee as shown)", async () => {
    for (const c of model().cases) {
      const before = caseMoney(await desk(), c.id)!;
      expect(Math.abs(before.lost - before.here - before.gone - before.takenOut)).toBeLessThan(300);
      await traceIt(priya, c.id);
      const after = caseMoney(await desk(), c.id)!;
      expect(Math.abs(after.lost - after.here - after.gone - after.takenOut)).toBeLessThan(300);
    }
  });

  it("the landing, inbox and Meera's totals are the sum of the case figures", async () => {
    const d = await desk();
    const sum = model().cases.reduce((s, c) => s + caseMoney(d, c.id)!.here, 0);
    expect(allHere(d)).toBe(sum);
    expect(headline(new Map(), allHere(d)).catchable).toBe(sum);
  });

  it("the trace box's account count is the holder list's count", async () => {
    for (const c of model().cases.slice(0, 4)) {
      await traceIt(priya, c.id);
      const d = await desk();
      const mo = caseMoney(d, c.id)!;
      const rows = draftPlan(d, c.id, name);
      expect(new Set(rows.map((r) => r.account))).toEqual(new Set(mo.holding));
      for (const a of mo.holding) expect(fairAccount(d, c.id, a).traced).toBeGreaterThanOrEqual(HOLDABLE);
    }
  });

  it("a victim's own figure is her share of the same trace, and the shares add up to the case", async () => {
    const id = "CASE-001";
    await traceIt(priya, id);
    const d = await desk();
    const c = model().cases.find((x) => x.id === id)!;
    const mo = caseMoney(d, id)!;
    const victims = [...new Set(c.complaints.map((k) => k.victim))];
    const total = victims.reduce((s, v) => s + victimHere(d, id, v), 0);
    expect(Math.abs(total - mo.here)).toBeLessThan(victims.length);
    const geeta = victimStatus(userById("victim")!, d);
    if (geeta) expect(victims.map((v) => victimHere(d, id, v))).toContain(geeta.traced);
  });

  it("a mule call shows as a second figure and never moves the headline", async () => {
    const id = "CASE-001";
    await traceIt(priya, id);
    const before = caseMoney(await desk(), id)!;
    const sarita = draftPlan(await desk(), id, name).find((r) => r.name === "Sarita Khan")!;
    await callHolder(priya, id, sarita.account, "mule", [sarita.cite!], "", null, "");
    const d = await desk();
    const after = caseMoney(d, id)!;
    expect(after.here).toBe(before.here);
    expect(after.gone).toBe(before.gone);
    expect(after.withCalls?.calls).toBe(1);
    expect(after.withCalls!.here).toBeGreaterThan(after.here);
    // The Mules page's fair figure is the draft Scalpel recorded; the call's hold is the top-up on it.
    expect(Math.floor(fairAccount(d, id, sarita.account).traced / 100) * 100).toBe(167356_00);
    expect(d.trails.get(id)!.calls[sarita.account]!.amount).toBe(197375_00);
    // The trace box's count still matches the holder list after the call.
    expect(new Set(draftPlan(d, id, name).map((r) => r.account))).toEqual(new Set(after.holding));
  });

  it("knows when the case's money last moved", async () => {
    const d = await desk();
    for (const c of model().cases) {
      const mo = caseMoney(d, c.id)!;
      expect(mo.lastMoveAt).not.toBeNull();
      expect(mo.lastMoveAt!).toBeGreaterThanOrEqual(c.firstAt);
    }
  });
});
