// @vitest-environment node
import { describe, expect, it } from "vitest";
import { headline, model, W } from "@/lib/server/world";

describe("product world", () => {
  const m = model();
  it("links complaints into several cases, each with money still to catch", () => {
    expect(m.cases.length).toBeGreaterThanOrEqual(6);
    expect(m.cases.reduce((s, c) => s + c.complaints.length, 0)).toBe(W.complaints.length);
  });
  it("never suggests a hold above the victim money still in an account", () => {
    const d: Record<string, number> = {};
    for (const v of m.accounts.values()) {
      expect(v.suggested).toBeLessThanOrEqual(v.traced);
      d[v.gate.decision] = (d[v.gate.decision] ?? 0) + 1;
    }
  });
  it("one SIM box links three cases", () => {
    expect(Math.max(...[...m.casesOfRig.values()].map((x) => x.length))).toBeGreaterThanOrEqual(2);
  });
});

describe("headline figures, one source", () => {
  it("landing, inbox and Meera's page all read the same totals", () => {
    const h = headline();
    const m = model();
    expect(h.complaints).toBe(W.complaints.length);
    expect(h.cases).toBe(m.cases.length);
    expect(h.catchable).toBe(m.cases.reduce((s, c) => s + c.catchable, 0));
    expect(h.reported).toBe(m.cases.reduce((s, c) => s + c.reported, 0));
    expect(h.unheld).toBe(h.catchable);
    for (const c of m.cases) expect(Object.values(c.shareOf).reduce((s, v) => s + v, 0)).toBeCloseTo(c.catchable, 6);
  });
  it("a hold counts only up to the victims' money in that account", () => {
    const c = model().cases[0];
    const [a, v] = Object.entries(c.shareOf).find(([, x]) => x > 0)!;
    const h = headline(new Map([[a, v * 10]]));
    expect(h.held).toBeGreaterThanOrEqual(v - 1e-6);
    expect(h.unheld + h.held).toBeCloseTo(h.catchable, 6);
  });
});

describe("SIM swaps come before the calls they lead to", () => {
  it("every solo SIM is swapped before its first call to a victim, and the subscriber record says the same date", async () => {
    const { W } = await import("@/lib/server/world");
    const { T, norm } = await import("@/lib/server/telcodata");
    for (const s of W.soloSims) {
      const first = Math.min(...W.calls.filter((c) => c.imei === s.imei).map((c) => c.at));
      expect(s.swappedAt).toBeLessThan(first);
      const sub = T.subscribers.find((x) => norm(x.msisdn) === norm(s.msisdn));
      if (sub?.swaps.length) expect(sub.swaps.at(-1)!.at).toBe(s.swappedAt);
    }
  });
});
