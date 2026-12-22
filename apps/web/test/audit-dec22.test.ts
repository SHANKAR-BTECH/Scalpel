// @vitest-environment node
/** 22 Dec audit: totals add up account by account, finished cases leave the top of the inbox, and a contradicted call says so. */
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore, useStore } from "@/lib/server/store";
import { desk, sendPlan, resetDemo } from "@/lib/server/desk";
import { allHere, allLeft, caseLeft } from "@/lib/server/money";
import { caseProof } from "@/lib/server/proof";
import { model } from "@/lib/server/world";
import { aiDraftTrace, checkCall, pinKey } from "@/lib/server/tracecheck";
import { userById } from "@/lib/users";
import { traceIt, signAll } from "./intake";

const priya = userById("priya")!, asha = userById("asha")!;

describe("what is left on a case is counted account by account", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("before any work, all of it is still to decide or too small to hold", async () => {
    await resetDemo(asha);
    const d = await desk();
    const all = allLeft(d);
    expect(all.calls).toBe(0);
    expect(all.here).toBe(allHere(d));
    for (const c of model().cases) {
      const l = caseLeft(d, c.id)!;
      expect(l.waiting, c.id).toBe(0);
      expect(l.toDecide, c.id).toBeGreaterThan(0);
      expect(l.notHeld, c.id).toBeGreaterThanOrEqual(l.toDecide);
    }
  });
  it("a sent plan leaves nothing to decide, and mule top-ups never hide money left free", async () => {
    await resetDemo(asha);
    const id = "CASE-005";
    await traceIt(priya, id);
    const res = await sendPlan(priya, id, [], { opened: await signAll(priya, id) });
    const d = await desk();
    const l = caseLeft(d, id)!;
    expect(l.toDecide).toBe(0);
    expect(l.waiting).toBeGreaterThan(0);
    // Vijay Rao's share stays free after the officer sends the police request back: no top-up elsewhere hides it.
    const free = caseProof(d, id)!.rows.filter((r) => r.status === "sent-back" && r.holder === "Vijay Rao").reduce((t, r) => t + r.accepted, 0);
    expect(free).toBeGreaterThan(0);
    expect(l.notHeld - l.waiting).toBeGreaterThanOrEqual(free);
    // The message counts the accounts the record holds a decision for.
    const made = d.decisions.filter((x) => x.caseId === id).length;
    expect(res.message).toContain(`Plan sent: ${made} account`);
  });
});

describe("a call the records contradict", () => {
  it("says the records point elsewhere, not that a pin is missing", () => {
    const k = aiDraftTrace("SIM-2")!;
    expect(k.action).toBe("DISCONNECT");
    const all = k.pins.map(pinKey);
    // Ticked or not, the swap record gives the same plain answer (the alert page leaves it unticked).
    for (const cite of [all, all.filter((x) => !x.startsWith("swap"))]) {
      const c = checkCall("SIM-2", k.pins, "DISCONNECT", cite, {});
      expect(c.ready).toBe(false);
      const text = c.problems.join(" ");
      expect(text).toMatch(/records don't support ".*disconnect.*long-time owner's SIM was swapped.*They support: .*verif/i);
      expect(text).not.toMatch(/don't yet give it|Untick it|To go ahead anyway/);
    }
  });
});
