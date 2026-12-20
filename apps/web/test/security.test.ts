import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { GUARD, allow, checkAppend, resetAllowance } from "@/lib/server/guard";
import { MemoryStore, PgStore, useStore, databaseUrl } from "@/lib/server/store";
import { askTelco, resetDemo, DeskError } from "@/lib/server/desk";
import { userById } from "@/lib/users";

const priya = userById("priya")!, asha = userById("asha")!;
const draft = (payload: unknown) => ({ at: 1, actor: "priya", type: "X", caseId: "CASE-001", payload: payload as never });

describe("guards against filling the free database", () => {
  it("refuses an entry bigger than the limit, and a full record", () => {
    expect(() => checkAppend(0, [{ note: "x".repeat(GUARD.entryBytes) }])).toThrow(DeskError);
    expect(() => checkAppend(GUARD.auditRows, [{}])).toThrow(/record is full/);
    expect(() => checkAppend(10, [{ note: "fine" }])).not.toThrow();
  });
  it("the memory store refuses an oversized entry and keeps the bell to its limit", async () => {
    const s = new MemoryStore();
    await expect(s.append([draft({ note: "x".repeat(GUARD.entryBytes + 1) })])).rejects.toThrow(DeskError);
    for (let i = 0; i < GUARD.notesKept + 50; i++) await s.notify([{ at: i, to: "priya", text: "hi", link: "/" }]);
    expect((await s.notes("priya", 10_000)).length).toBe(GUARD.notesKept);
  });
  it("Postgres keeps only the newest bell messages and refuses oversized entries", async () => {
    const db = new PGlite();
    const s = new PgStore(async (t, p) => (await db.query(t, p as unknown[])).rows as Record<string, unknown>[]);
    await s.notify(Array.from({ length: GUARD.notesKept + 30 }, (_, i) => ({ at: i, to: "vikram", text: "t", link: "/" })));
    await s.notify([{ at: 1, to: "vikram", text: "last", link: "/" }]);
    const all = await s.notes("vikram", 10_000);
    expect(all.length).toBeLessThanOrEqual(GUARD.notesKept);
    expect(all[0]!.text).toBe("last");
    await expect(s.append([draft({ note: "x".repeat(GUARD.entryBytes + 1) })])).rejects.toThrow(DeskError);
  }, 60_000);
  it("one browser address gets a fixed number of changes a minute", () => {
    resetAllowance();
    const t = 1_000_000;
    for (let i = 0; i < GUARD.perMinute; i++) expect(allow("1.2.3.4", t + i)).toBe(true);
    expect(allow("1.2.3.4", t + 100)).toBe(false);
    expect(allow("5.6.7.8", t + 100)).toBe(true);
    expect(allow("1.2.3.4", t + 61_000)).toBe(true);
  });
});

describe("requests to Telco-A take only real values", () => {
  it("refuses a made-up case, kind or value", async () => {
    useStore(new MemoryStore());
    await resetDemo(asha, {});
    await expect(askTelco(priya, "NOT-A-CASE", "IMEI", "001234567890123", "")).rejects.toThrow(/Unknown case/);
    await expect(askTelco(priya, "CASE-001", "EVIL" as "IMEI", "001234567890123", "")).rejects.toThrow(/handset/);
    await expect(askTelco(priya, "CASE-001", "IMEI", "<script>alert(1)</script>", "")).rejects.toThrow(/not a handset/);
  });
});

it("Vercel previews never write to the live database unless told to", () => {
  const u = "postgres://x@db.example/live";
  expect(databaseUrl({ VERCEL_ENV: "production", DATABASE_URL: u })).toBe(u);
  expect(databaseUrl({ VERCEL_ENV: "preview", DATABASE_URL: u })).toBeUndefined();
  expect(databaseUrl({ VERCEL_ENV: "preview", POSTGRES_URL: u })).toBeUndefined();
  expect(databaseUrl({ VERCEL_ENV: "preview", DATABASE_URL: u, PREVIEW_USES_DB: "1" })).toBe(u);
  expect(databaseUrl({ DATABASE_URL: u })).toBe(u);
});
