// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { MemoryStore, PgStore, useStore, store, type Store } from "@/lib/server/store";
import { proposeHold, resetDemo, DeskError } from "@/lib/server/desk";
import { keep, drop, clearAll, myWork, refusal, snapshot, LIMITS } from "@/lib/server/history";
import { model } from "@/lib/server/world";
import { userById } from "@/lib/users";

const priya = userById("priya")!, vikram = userById("vikram")!, asha = userById("asha")!;
const target = () => [...model().accounts.values()].find((v) => v.traced > 500_000 && v.role === "mule")!;

async function someWork() {
  const v = target();
  await proposeHold(priya, v.a.id, Math.floor(v.traced / 100) * 100, "exact traced amount");
  const s = await store();
  return myWork(priya, await s.chain(), await s.keptList());
}

function suite(make: () => Promise<Store>) {
  beforeEach(async () => useStore(await make()));

  it("lists only my own work, grouped by case, and keeps a copy that survives a reset", async () => {
    const w = await someWork();
    expect(w).toHaveLength(1);
    expect(w[0]!.entries.every((e) => e.actor === "priya")).toBe(true);
    expect(myWork(vikram, (await (await store()).chain()), [])).toHaveLength(0);
    const r = await keep(priya, w[0]!.caseId, "  first hold of the week ");
    expect(r.message).toMatch(/Kept/);
    await expect(keep(priya, w[0]!.caseId, "")).rejects.toThrow(/Already kept/);
    await resetDemo(asha, {});
    const s = await store();
    const list = await s.keptList();
    expect(list).toHaveLength(1);
    expect(list[0]!.note).toBe("first hold of the week");
    expect("lines" in list[0]!).toBe(false);
    const full = await s.keptGet(list[0]!.id);
    expect(full!.lines.length).toBeGreaterThan(0);
    expect(full!.lines.at(-1)!.text).toMatch(/Priya Nair proposed a hold/);
  });

  it("lets only the owner or the admin delete, and only the admin clear", async () => {
    const w = await someWork();
    await keep(priya, w[0]!.caseId, "");
    const s = await store();
    const id = (await s.keptList())[0]!.id;
    await expect(drop(vikram, id)).rejects.toThrow(/only your own/);
    await expect(clearAll(priya)).rejects.toThrow(DeskError);
    await drop(asha, id);
    expect(await s.keptList()).toHaveLength(0);
    await expect(drop(priya, id)).rejects.toThrow(/already gone/);
  });

  it("refuses work that is not mine", async () => {
    await expect(keep(priya, "CASE-NOPE", "")).rejects.toThrow(/no finished work/);
  });
}

describe("History on the memory store", () => suite(async () => new MemoryStore()));
describe("History on Postgres (PGlite)", () => {
  suite(async () => { const db = new PGlite(); return new PgStore(async (q, p) => (await db.query(q, p as unknown[])).rows as Record<string, unknown>[]); });
  it("reports the database size and enforces the per-person limit inside the insert", async () => {
    const db = new PGlite();
    const s = new PgStore(async (q, p) => (await db.query(q, p as unknown[])).rows as Record<string, unknown>[]);
    useStore(s);
    expect(await s.dbBytes()).toBeGreaterThan(0);
    const item = { owner: "priya", caseId: "X", title: "X", note: "", lines: [{ at: 1, text: "a" }], fromSeq: 0, fromHash: "h", bytes: 10, savedAt: 1 };
    for (let i = 0; i < LIMITS.perPerson; i++) await s.keptAdd({ ...item, fromHash: `h${i}` }, () => {});
    // The friendly check is skipped here on purpose: the database still refuses the 51st.
    await expect(s.keptAdd(item, (u) => { if (u.bytes === Infinity) throw new DeskError("full"); })).rejects.toThrow(/full/);
    expect((await s.keptUsage()).byOwner.priya).toBe(LIMITS.perPerson);
  }, 30_000);
});

describe("History limits", () => {
  const empty = { bytes: 0, count: 0, byOwner: {} };
  it("says why a save is refused", () => {
    expect(refusal(priya, 100, empty, 10)).toBeNull();
    expect(refusal(priya, 100, { ...empty, byOwner: { priya: LIMITS.perPerson } }, null)).toMatch(/50 items/);
    expect(refusal(priya, 100, { ...empty, bytes: LIMITS.totalBytes }, null)).toMatch(/History is full/);
    expect(refusal(priya, 100, empty, LIMITS.safetyBytes)).toMatch(/paused/);
    expect(LIMITS.totalBytes).toBeLessThanOrEqual(LIMITS.planBytes / 100);
  });
  it("trims a big item to the per-item limit", () => {
    const entries = Array.from({ length: 200 }, (_, i) => ({ seq: i, at: i, actor: "priya", type: "PLAN_NOTE", caseId: "C", payload: { warnings: [] }, prevHash: "p", hash: `h${i}` }));
    const k = snapshot(priya, { caseId: "C", entries }, "x".repeat(1000), 5);
    expect(k.lines.length).toBeLessThanOrEqual(LIMITS.itemLines);
    expect(k.bytes).toBeLessThanOrEqual(LIMITS.itemBytes);
    expect(k.note.length).toBe(LIMITS.noteChars);
    expect(k.fromHash).toBe("h199");
  });
});
