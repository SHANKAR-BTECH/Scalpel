import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { verifyChain } from "@scalpel/engine";
import { MemoryStore, PgStore, MIGRATIONS, useStore } from "@/lib/server/store";
import { proposeHold, resetDemo } from "@/lib/server/desk";
import { model } from "@/lib/server/world";
import { userById } from "@/lib/users";

const pg = () => { const db = new PGlite(); return { db, s: new PgStore(async (t, p) => (await db.query(t, p as unknown[])).rows as Record<string, unknown>[]) }; };
const asha = userById("asha")!, priya = userById("priya")!;

describe("database migrations", () => {
  it("run once each, in order, and are recorded", async () => {
    const { db, s } = pg();
    await s.chain();
    const rows = (await db.query<{ id: number }>("select id from schema_migrations order by id")).rows.map((r) => r.id);
    expect(rows).toEqual(MIGRATIONS.map((m) => m.id));
    // A second server on the same database finds them done and changes nothing.
    const s2 = new PgStore(async (t, p) => (await db.query(t, p as unknown[])).rows as Record<string, unknown>[]);
    await s2.chain();
    expect((await db.query("select count(*)::int as n from schema_migrations")).rows[0]).toEqual({ n: MIGRATIONS.length });
  }, 60_000);
});

describe("wrong guesses are counted in the database", () => {
  for (const [name, make] of [["memory", () => new MemoryStore()], ["postgres", () => pg().s]] as const) {
    it(`${name}: counts wrong tries since the last right answer`, async () => {
      const s = make();
      const t = 1_000_000;
      for (let i = 0; i < 3; i++) await s.secLog({ at: t + i, kind: "wrong", who: "1.2.3.4", key: "REF1" });
      expect(await s.secWrong("REF1", t - 1)).toBe(3);
      expect(await s.secWrong("REF2", t - 1)).toBe(0);
      await s.secLog({ at: t + 10, kind: "pass", who: "1.2.3.4", key: "REF1" });
      expect(await s.secWrong("REF1", t - 1)).toBe(0);
      expect((await s.secRecent(2))[0]!.kind).toBe("pass");
    }, 60_000);
  }
});

describe("backup and restore", () => {
  it("a backup put into an empty database gives back the same, unbroken record", async () => {
    const { s } = pg();
    useStore(s);
    await resetDemo(asha, { seeds: true });
    const acct = [...model().accounts.keys()][0]!;
    await proposeHold(priya, acct, 1000_00, "backup test").catch(() => undefined);
    await s.notify([{ at: 1, to: "priya", text: "hello", link: "/" }]);
    await s.secLog({ at: 2, kind: "signin", who: "priya", key: "1.2.3.4" });
    const b = await s.exportAll();
    expect(b.audit.length).toBeGreaterThan(5);

    const { s: fresh } = pg();
    await fresh.importAll(JSON.parse(JSON.stringify(b)));
    const back = await fresh.exportAll();
    expect(back.audit.map((e) => e.hash)).toEqual(b.audit.map((e) => e.hash));
    expect((await verifyChain(await fresh.chain())).ok).toBe(true);
    expect(back.notes.map((n) => n.text)).toEqual(b.notes.map((n) => n.text));
    expect(back.security.length).toBe(1);
    // New rows continue after the restored ones.
    await fresh.notify([{ at: 3, to: "priya", text: "after", link: "/" }]);
    expect((await fresh.notes("priya", 1))[0]!.text).toBe("after");
  }, 120_000);
});
