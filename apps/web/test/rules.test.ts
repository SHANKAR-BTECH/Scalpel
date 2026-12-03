import { describe, expect, it } from "vitest";
import { model, START } from "@/lib/server/world";
import { aiView, muleClues, networkRules, MIN_HOLD } from "@/lib/server/judge";

const now = START;
const all = () => [...model().accounts.values()];

describe("one verdict per account, in a fixed order", () => {
  it("the rules decide first: an unusable police request is sent back whatever the score", () => {
    for (const v of all().filter((x) => x.gate.decision === "ROUTE")) {
      const ai = aiView(v, now);
      expect(ai.suggest).toBe("SEND_BACK");
      expect(ai.basis).toBe("rules");
    }
  });
  it("then the trace: hold exactly the victims' money here, never under ₹1,000, and the sentence says the same", () => {
    for (const v of all().filter((x) => x.gate.decision !== "ROUTE" && x.gate.decision !== "DENY")) {
      const ai = aiView(v, now);
      expect(ai.basis).toBe("trace");
      if (ai.suggest === "HOLD") { expect(ai.amount).toBe(v.suggested); expect(ai.amount).toBeGreaterThanOrEqual(MIN_HOLD); expect(ai.headline).toMatch(/^Hold ₹/); }
      else { expect(ai.amount).toBe(0); expect(ai.headline).toMatch(/^Don't hold/); }
    }
  });
  it("confidence never comes from inverting the mule score (no '100% sure' next to a 0/100 score)", () => {
    for (const v of all()) expect(aiView(v, now).confidence).toBeLessThanOrEqual(0.97);
  });
});

describe("money-network rules", () => {
  it("names the hop and the share of complaint money", () => {
    const c = model().cases[0]!;
    const first = c.accounts.map((a) => model().accounts.get(a)!).find((v) => v.hop === 1)!;
    expect(networkRules(first, now).map((r) => r.id)).toContain("direct");
    const near = c.accounts.map((a) => model().accounts.get(a)!).find((v) => v.hop === 2)!;
    expect(networkRules(near, now).map((r) => r.id)).toContain("near");
    expect(all().some((v) => networkRules(v, now).some((r) => r.id === "traces"))).toBe(true);
  });
  it("early warning fires only on new accounts with few payments that already match a rule", () => {
    for (const v of all()) {
      const rs = networkRules(v, now);
      if (rs.some((r) => r.id === "early")) {
        expect(rs.length).toBeGreaterThan(1);
        expect(now - v.a.openedAt).toBeLessThanOrEqual(90 * 86_400_000);
      }
    }
  });
});

describe("mule-score clues that contradict the account are hidden", () => {
  it("no 'current account' clue on a savings account, no 'opened only N days' on an old account", () => {
    for (const v of all()) {
      const age = (now - v.a.openedAt) / 86_400_000;
      for (const c of muleClues(v, now)) {
        if (/current account/i.test(c)) expect(v.a.type).toBe("CURRENT");
        const m = c.match(/opened only (\d+) days/i);
        if (m) expect(Number(m[1])).toBeLessThanOrEqual(180);
        if (/long history/i.test(c)) expect(age).toBeGreaterThanOrEqual(365);
      }
    }
  });
});
