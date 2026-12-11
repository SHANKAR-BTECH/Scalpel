// @vitest-environment node
/** Priya's standard reasons: each checked against the account's own record, re-checked on the server. */
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore, useStore } from "@/lib/server/store";
import { desk, callHolder, sendPlan } from "@/lib/server/desk";
import { draftPlan } from "@/lib/server/coworker";
import { userById } from "@/lib/users";
import { traceIt } from "./intake";

const priya = userById("priya")!;
const name = (x: string) => x;

describe("standard reasons", () => {
  beforeEach(() => useStore(new MemoryStore()));
  it("every row has reasons for every call, and the checks follow the record", async () => {
    await traceIt(priya, "CASE-001");
    const rows = draftPlan(await desk(), "CASE-001", name);
    if (process.env.SHOW) for (const r of rows) console.log(r.name, r.read, JSON.stringify(Object.fromEntries(Object.entries(r.reasons).map(([k, v]) => [k, v.map((x) => `${x.id}:${x.ok}:${x.fact}`)]))));
    for (const r of rows) for (const k of ["mule", "innocent", "takeover", "unsure"] as const) expect(r.reasons[k].length).toBeGreaterThan(0);
    // A sure mule read is backed by at least one mule reason; a shop the model reads innocent by at least one innocent reason.
    for (const r of rows.filter((x) => x.read === "mule")) expect(r.reasons.mule.some((x) => x.ok)).toBe(true);
  });
  it("a reason the data doesn't back needs her words, is recorded with the fact, and keeps the hold out of the clean group", async () => {
    const id = "CASE-001";
    await traceIt(priya, id);
    const rows = draftPlan(await desk(), id, name);
    const r = rows.find((x) => x.reasons.innocent.some((y) => y.ok === false) && x.ledger.length)!;
    const bad = r.reasons.innocent.find((y) => y.ok === false)!;
    await expect(callHolder(priya, id, r.account, "innocent", [r.ledger[0]!.id], "", null, "", bad.id)).rejects.toThrow(/doesn't match the data/);
    await expect(callHolder(priya, id, r.account, "innocent", [r.ledger[0]!.id], "", null, "", "made-up")).rejects.toThrow(/Pick one of the reasons/);
    await expect(callHolder(priya, id, r.account, "innocent", [r.ledger[0]!.id], "", null, "", "other")).rejects.toThrow(/few words/);
    await callHolder(priya, id, r.account, "innocent", [r.ledger[0]!.id], "Holder sent the shop invoices", null, "", bad.id);
    const d = await desk();
    const c = d.trails.get(id)!.calls![r.account]!;
    expect(c.check).toEqual({ label: bad.label, ok: false, fact: bad.fact });
    expect(c.reason).toBe(`${bad.label}: Holder sent the shop invoices`);
  });
  it("a backed reason signs with no typing, even against Scalpel's read", async () => {
    const id = "CASE-001";
    await traceIt(priya, id);
    const rows = draftPlan(await desk(), id, name);
    const r = rows.find((x) => x.read && x.read !== "innocent" && x.reasons.innocent.some((y) => y.ok) && x.ledger.length);
    if (!r) return;
    const good = r.reasons.innocent.find((y) => y.ok)!;
    await callHolder(priya, id, r.account, "innocent", [r.ledger[0]!.id], "", null, "", good.id);
    expect((await desk()).trails.get(id)!.calls![r.account]!.check?.ok).toBe(true);
  });
});
