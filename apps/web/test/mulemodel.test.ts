/** The website's own mule-score model gives the same scores, reasons and warning signs as the Python pipeline that
 *  trained it, on the same world: the arithmetic is ported faithfully, and nothing is read from a stored score. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import raw from "@/data/world.json";
import { MODEL, scoreWorld, explain, pyFixed, type ModelWorld } from "@/lib/server/mulemodel";
import { W } from "@/lib/server/world";

describe("mule-score model, run live", () => {
  const live = scoreWorld(raw as unknown as ModelWorld);

  it("the world file stores no score and no warning sign", () => {
    // Read from disk: the imported module is the object world.ts fills in at load.
    const file = JSON.parse(readFileSync(`${process.cwd()}/data/world.json`, "utf8")) as { accounts: Record<string, unknown>[] };
    expect(file.accounts.every((a) => !("score" in a) && !("signals" in a))).toBe(true);
  });

  it("scores the same accounts as the pipeline, to the sixth decimal, with the same reasons", () => {
    expect([...live.scores.keys()].sort()).toEqual(Object.keys(MODEL.check).sort());
    for (const [a, want] of Object.entries(MODEL.check)) {
      const got = live.scores.get(a)!;
      expect(Math.abs(got.muleScore - want.muleScore), a).toBeLessThan(2e-6);
      expect(got.reasons, a).toEqual(want.reasons);
      expect(got.why.map((x) => x.clue), a).toEqual(want.why.map((x) => x.clue));
      got.why.forEach((x, i) => expect(Math.abs(x.push - want.why[i]!.push), a).toBeLessThan(2e-3));
    }
  });

  it("works out the warning signs from the statements and phone rows", () => {
    for (const [a, want] of Object.entries(MODEL.check)) expect(live.signals.get(a), a).toEqual(want.signals);
  });

  it("the site's accounts carry the live score", () => {
    for (const a of W.accounts) expect(a.score?.muleScore ?? null, a.id).toBe(live.scores.get(a.id)?.muleScore ?? null);
  });

  it("moves when the clues move: a fresh account whose money leaves at once scores higher than an old, slow one", () => {
    const f = live.features.get(Object.keys(MODEL.check)[0]!)!;
    const quick = explain({ ...f, age_days: 5, dwell_median_min: 4, sign_count: 3 }).muleScore;
    const slow = explain({ ...f, age_days: 2500, dwell_median_min: 1440, sign_count: 0 }).muleScore;
    expect(quick).toBeGreaterThan(slow);
  });

  it("formats numbers the way Python does (an exact half goes to the even digit)", () => {
    expect(pyFixed(16.5, 0)).toBe("16");
    expect(pyFixed(17.5, 0)).toBe("18");
    expect(pyFixed(0.25, 1)).toBe("0.2");
    expect(pyFixed(2.45, 1)).toBe((2.45).toFixed(1));
    expect(pyFixed(12.4, 0)).toBe("12");
  });
});
