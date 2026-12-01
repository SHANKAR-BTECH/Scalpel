// @vitest-environment node
import { describe, expect, it } from "vitest";
import { model, W } from "@/lib/server/world";
import { answersFor, whatIf } from "@/lib/server/ask";
import { matchAnswer, otherNamed } from "@/components/AskScalpel";
import { blindSpot, draftOf, lessonsOf, learningView, LEARN_AFTER } from "@/lib/server/coworker";
import { alerts } from "@/lib/server/telco";
import type { Desk } from "@/lib/server/desk";

const m = model();
const c1 = m.cases[0]!;
const held = c1.accounts.map((a) => m.accounts.get(a)!).find((v) => v.traced > 0 && v.a.score)!;

describe("Ask Scalpel (rule-based)", () => {
  const ans = answersFor(held, c1.id, { choice: "HOLD", amount: held.suggested });
  it("matches typed questions to the right answer, and admits when it has none", () => {
    expect(matchAnswer("why not freeze the whole thing?", ans)?.id).toBe("whole");
    expect(matchAnswer("is any of this his salary", ans)?.id).toBe("salary");
    expect(matchAnswer("where did the money go after?", ans)?.id).toBe("out");
    expect(matchAnswer("what would change your mind", ans)?.id).toBe("mind");
    expect(matchAnswer("Is the police request ok", ans)?.id).toBe("police");
    expect(matchAnswer("what's the weather in Pune", ans)).toBeNull();
    // A shared "how" or "who" alone is not a match.
    expect(matchAnswer("who else is linked to this phone?", ans)?.id).toBe("phone");
    expect(matchAnswer("how confident are you?", ans)?.id).toBe("score");
    expect(matchAnswer("what happened last time you got one like this wrong?", ans)?.id).toBe("track");
    expect(matchAnswer("how is the weather", ans)).toBeNull();
    expect(otherNamed("should I freeze Sarita Khan?", "Karthik Banerjee", ["Sarita Khan", "Anil Thomas"])).toBe("Sarita Khan");
    expect(otherNamed("who is anil?", "Karthik Banerjee", ["Sarita Khan", "Anil Thomas"])).toBe("Anil Thomas");
    expect(otherNamed("is karthik's salary in here", "Karthik Banerjee", ["Sarita Khan"])).toBeNull();
  });
  it("the police answer follows the demo clock: no magistrate proof after 24 hours means not usable", () => {
    const v = c1.accounts.map((a) => m.accounts.get(a)!).find((x) => x.traced > 0 && !x.request.magistrateIntimatedAt && x.gate.checks.every((k) => k.ok))!;
    expect(v).toBeTruthy();
    const late = answersFor(v, c1.id, { choice: "HOLD", amount: v.suggested }, { now: W.now + 30 * 86_400_000 }).find((x) => x.id === "police")!.a;
    expect(late).toMatch(/^Not as it stands: No proof the magistrate was told within 24 hours/);
  });
  it("answers from the record: payment ids and the traced amount appear", () => {
    const why = ans.find((x) => x.id === "why")!.a;
    expect(why).toMatch(/TX|T\d|P\d/);
    expect(ans.find((x) => x.id === "amount")!.a).toContain("victims' money");
  });
  it("what-if uses the model's own clue weights", () => {
    const w = whatIf(held);
    expect(w.length).toBe(held.a.score!.why.length);
    for (const x of w) expect(x.without).toBeGreaterThanOrEqual(0);
    // Removing a clue that pushes towards mule never raises the score.
    for (const x of w.filter((y) => y.push > 0)) expect(x.without).toBeLessThanOrEqual(held.a.score!.muleScore + 1e-9);
  });
});

describe("Scalpel learns from people's catches", () => {
  const fake = (salaryCatches: number, policeCatches: number) => ({
    decisions: Array.from({ length: salaryCatches }, (_, i) => ({ caseId: `CASE-${i}`, draftWrong: true, caught: true, by: "priya", draft: { choice: "NO_HOLD", amount: null }, choice: "HOLD", amount: 1 })),
    findings: new Map(Array.from({ length: policeCatches }, (_, i) => [`P${i}`, { by: "vikram", caught: ["police"] }])),
  }) as unknown as Desk;
  const spot = [...m.accounts.values()].find((v) => v.traced >= 1000_00 && blindSpot(v));
  it("counts only people's catches and stops the salary mistake after enough of them", () => {
    expect(lessonsOf(fake(1, 0)).salary).toBe(1);
    const same = fake(3, 0) as unknown as { decisions: { caseId: string }[] };
    same.decisions.forEach((x) => (x.caseId = "CASE-001"));
    expect(lessonsOf(same as unknown as Desk).salary).toBe(1);
    expect(learningView(fake(LEARN_AFTER, 1)).lessons.map((l) => l.learned)).toEqual([true, false]);
    if (spot) {
      const before = draftOf(spot, W.now, undefined, false), after = draftOf(spot, W.now, undefined, true);
      expect(before.wrong).toBe(true);
      expect(before.choice === "NO_HOLD" || before.amount < after.amount).toBe(true);
      expect(after.choice).toBe("HOLD");
      expect(after.amount).toBe(spot.suggested);
    }
  });
  it("overrule rates are reported per kind of draft", () => {
    expect(learningView(fake(2, 0)).kinds).toEqual([{ choice: "NO_HOLD", drafts: 2, overruled: 2 }]);
  });
});

describe("Telco-A's AI scorecard", () => {
  it("every alert lists the counters that fired, and its number follows from their weights", () => {
    for (const a of alerts()) {
      expect(a.ai.why.length).toBeGreaterThan(0);
      const w = a.ai.why.reduce((t, x) => t + x.push, 0);
      expect(a.ai.confidence).toBeCloseTo(Math.min(0.97, 0.25 + 0.75 * w), 1);
    }
  });
});

describe("Telco-A's AI drafts Imran's trace", () => {
  it("pins only what its suggestion rests on; never the gateway lookup or the before-you-record checks", async () => {
    const { aiDraftTrace, checkTrace } = await import("@/lib/server/tracecheck");
    const { GATEWAY } = await import("@/lib/server/world");
    for (const a of alerts()) {
      const dr = aiDraftTrace(a.id)!;
      expect(dr.action).toBe(a.ai.suggest);
      expect(dr.pins.length).toBeGreaterThan(0);
      expect(dr.pins.some((p) => p.kind === "route" || p.kind === "police" || p.kind === "bulk")).toBe(false);
      // Every pin is on this alert and points to a record that holds.
      const ck = checkTrace(a.id, dr.pins);
      expect(ck.offAlert).toEqual([]);
      expect(ck.empty).toEqual([]);
    }
    // The gateway trap: the draft says block the whole route, but the check still asks who else uses it.
    const gw = aiDraftTrace(GATEWAY.id)!;
    expect(gw.action).toBe("BLOCK_ROUTE");
    const block = checkTrace(GATEWAY.id, gw.pins).actions.find((x) => x.action === "BLOCK_ROUTE")!;
    expect(block.ready).toBe(false);
    expect(block.missing.join()).toMatch(/gateway lookup/);
  });
});
