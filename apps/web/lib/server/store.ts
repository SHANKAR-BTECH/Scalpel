/**
 * The shared database. Every action is one entry in a hash-chained audit log (the engine's appendEntry), so the
 * log is both the source of truth and the tamper-evident record. Notifications and the demo clock sit beside it.
 *
 * With DATABASE_URL set (Neon Postgres on Vercel) every user and every browser sees the same desk.
 * Without it the desk lives in this server's memory: fine for one machine (development, tests), but on Vercel
 * different visitors can land on different copies, so the Admin page says so.
 */
import { appendEntry, type AuditEntry, type Json } from "@scalpel/engine";
import { checkAppend, GUARD } from "./guard";
import { DeskError } from "./validate";

export interface Note { id: number; at: number; to: string; text: string; link: string; read: boolean }
export interface Clock { offsetMs: number; startedAt: number }
type Draft = Omit<AuditEntry, "seq" | "prevHash" | "hash">;
/** A piece of finished work someone kept on the History desk. It sits outside the audit log, so a reset keeps it. */
export interface Kept { id: number; owner: string; caseId: string; title: string; note: string; lines: { at: number; text: string }[]; fromSeq: number; fromHash: string; bytes: number; savedAt: number }
export type KeptHead = Omit<Kept, "lines">;
export interface KeptUsage { bytes: number; count: number; byOwner: Record<string, number> }

export interface Store {
  kind: "postgres" | "memory";
  chain(): Promise<AuditEntry[]>;
  /** Appends in order; a clash with a concurrent writer is retried on the new chain head. */
  append(drafts: Draft[], check?: (chain: AuditEntry[]) => void): Promise<AuditEntry[]>;
  notify(notes: Omit<Note, "id" | "read">[]): Promise<void>;
  notes(to: string, limit?: number): Promise<Note[]>;
  markRead(to: string): Promise<void>;
  clock(): Promise<Clock>;
  setClock(c: Clock): Promise<void>;
  /** A number that changes whenever anything changes: browsers poll it to know when to refresh. */
  version(): Promise<string>;
  reset(): Promise<void>;
  /** History desk. The list carries no lines (small reads keep the free plan's monthly data-out low). */
  keptList(): Promise<KeptHead[]>;
  keptGet(id: number): Promise<Kept | null>;
  /** Adds the item only if check() passes on the usage at that moment. */
  keptAdd(k: Omit<Kept, "id">, check: (u: KeptUsage) => void): Promise<number>;
  keptDelete(id: number): Promise<void>;
  keptClear(): Promise<void>;
  keptUsage(): Promise<KeptUsage>;
  /** The whole database's size in bytes, or null when there is no database (memory store). */
  dbBytes(): Promise<number | null>;
  /** Security events (sign-ins, wrong guesses, slowed-down visitors). Kept apart from the case record, newest
   *  SECURITY_KEPT only, and never cleared by a reset. */
  secLog(e: Omit<SecEvent, "id">): Promise<void>;
  /** Wrong guesses for a key since `since`, counting only those after its last right answer. */
  secWrong(key: string, since: number): Promise<number>;
  secRecent(limit?: number): Promise<SecEvent[]>;
  /** Every table as plain rows, for the admin's backup file. */
  exportAll(): Promise<Backup>;
  /** Replaces every table with a backup's rows (used by the restore script and its test). */
  importAll(b: Backup): Promise<void>;
}

export interface SecEvent { id: number; at: number; kind: "signin" | "wrong" | "pass" | "slowed"; who: string; key: string }
export const SECURITY_KEPT = 2_000;
export interface Backup { format: "scalpel-backup-1"; at: number; audit: AuditEntry[]; notes: Note[]; clock: Clock | null; kept: Kept[]; security: SecEvent[] }


const usageOf = (xs: { owner: string; bytes: number }[]): KeptUsage => {
  const byOwner: Record<string, number> = {};
  for (const x of xs) byOwner[x.owner] = (byOwner[x.owner] ?? 0) + 1;
  return { bytes: xs.reduce((a, x) => a + x.bytes, 0), count: xs.length, byOwner };
};

type Q = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

export class MemoryStore implements Store {
  kind = "memory" as const;
  private log: AuditEntry[] = [];
  private ns: Note[] = [];
  private clk: Clock | null = null;
  private rev = 0;
  async chain() { return [...this.log]; }
  // One append at a time, as the database's lock does: hashing is async, so two at once would share a parent entry.
  private queue: Promise<unknown> = Promise.resolve();
  append(drafts: Draft[], check?: (chain: AuditEntry[]) => void): Promise<AuditEntry[]> {
    const run = this.queue.then(() => this.appendNow(drafts, check));
    this.queue = run.catch(() => undefined);
    return run;
  }
  private async appendNow(drafts: Draft[], check?: (chain: AuditEntry[]) => void) {
    check?.(this.log);
    checkAppend(this.log.length, drafts.map((d) => d.payload));
    const out: AuditEntry[] = [];
    // Shown all at once, like the database's single insert: a reader never sees half a batch.
    const work = [...this.log];
    for (const d of drafts) { const e = await appendEntry(work, d); work.push(e); out.push(e); }
    this.log.push(...out);
    this.rev++;
    return out;
  }
  private noteId = 0;
  async notify(notes: Omit<Note, "id" | "read">[]) {
    for (const n of notes) this.ns.push({ ...n, id: ++this.noteId, read: false });
    if (this.ns.length > GUARD.notesKept) this.ns = this.ns.slice(-GUARD.notesKept);
    this.rev++;
  }
  async notes(to: string, limit = 30) { return this.ns.filter((n) => n.to === to).slice(-limit).reverse(); }
  async markRead(to: string) { for (const n of this.ns) if (n.to === to) n.read = true; this.rev++; }
  async clock() { return (this.clk ??= { offsetMs: 0, startedAt: Date.now() }); }
  async setClock(c: Clock) { this.clk = c; this.rev++; }
  async version() { return `m${this.rev}`; }
  async reset() { this.log = []; this.ns = []; this.clk = { offsetMs: 0, startedAt: Date.now() }; this.rev++; }
  private kept: Kept[] = [];
  private keptNext = 1;
  async keptList() { return this.kept.map(({ lines: _l, ...h }) => h).sort((a, b) => b.savedAt - a.savedAt || b.id - a.id); }
  async keptGet(id: number) { return this.kept.find((k) => k.id === id) ?? null; }
  async keptAdd(k: Omit<Kept, "id">, check: (u: KeptUsage) => void) { check(usageOf(this.kept)); const id = this.keptNext++; this.kept.push({ ...k, id }); this.rev++; return id; }
  async keptDelete(id: number) { this.kept = this.kept.filter((k) => k.id !== id); this.rev++; }
  async keptClear() { this.kept = []; this.rev++; }
  async keptUsage() { return usageOf(this.kept); }
  async dbBytes() { return null; }
  private sec: SecEvent[] = [];
  async secLog(e: Omit<SecEvent, "id">) {
    this.sec.push({ ...e, id: (this.sec.at(-1)?.id ?? 0) + 1 });
    if (this.sec.length > SECURITY_KEPT) this.sec = this.sec.slice(-SECURITY_KEPT);
  }
  async secWrong(key: string, since: number) {
    const pass = Math.max(0, ...this.sec.filter((x) => x.key === key && x.kind === "pass").map((x) => x.at));
    return this.sec.filter((x) => x.key === key && x.kind === "wrong" && x.at > since && x.at > pass).length;
  }
  async secRecent(limit = 20) { return this.sec.slice(-limit).reverse(); }
  async exportAll(): Promise<Backup> {
    return { format: "scalpel-backup-1", at: Date.now(), audit: [...this.log], notes: [...this.ns], clock: this.clk, kept: [...this.kept], security: [...this.sec] };
  }
  async importAll(b: Backup) {
    this.log = [...b.audit]; this.ns = [...b.notes]; this.clk = b.clock; this.kept = [...b.kept]; this.sec = [...b.security];
    this.noteId = Math.max(0, ...this.ns.map((n) => n.id)); this.keptNext = Math.max(0, ...this.kept.map((k) => k.id)) + 1; this.rev++;
  }
}

/** Numbered database changes. Each runs once per database and is recorded in schema_migrations; every statement is
 *  also safe to run twice, so two servers starting together can't break anything. Add new ones at the end only. */
export const MIGRATIONS: { id: number; what: string; sql: string[] }[] = [
  { id: 1, what: "First tables: the record, the bell, settings, History", sql: [
  `create table if not exists audit (seq integer primary key, at bigint not null, actor text not null, type text not null,
     case_id text not null, payload jsonb not null, prev_hash text not null unique, hash text not null)`,
  `create table if not exists notes (id serial primary key, at bigint not null, recipient text not null, text text not null,
     link text not null, read boolean not null default false)`,
  `create table if not exists kv (k text primary key, v jsonb not null)`,
  `alter table audit add column if not exists prev_case_hash text`,
  `create table if not exists kept (id serial primary key, owner text not null, case_id text not null, title text not null,
     note text not null, lines jsonb not null, from_seq integer not null, from_hash text not null, bytes integer not null, saved_at bigint not null)`,
  ] },
  { id: 2, what: "Security events (sign-ins, wrong guesses), kept apart from the record", sql: [
    `create table if not exists security_events (id serial primary key, at bigint not null, kind text not null, who text not null, key text not null)`,
    `create index if not exists security_events_key on security_events (key, kind, at)`,
  ] },
  { id: 3, what: "Indexes for the bell and History look-ups", sql: [
    `create index if not exists notes_recipient on notes (recipient, id)`,
    `create index if not exists kept_owner on kept (owner)`,
  ] },
];
const toHead = (r: Record<string, unknown>): KeptHead => ({
  id: Number(r.id), owner: String(r.owner), caseId: String(r.case_id), title: String(r.title), note: String(r.note),
  fromSeq: Number(r.from_seq), fromHash: String(r.from_hash), bytes: Number(r.bytes), savedAt: Number(r.saved_at),
});

const toEntry = (r: Record<string, unknown>): AuditEntry => ({
  seq: Number(r.seq), at: Number(r.at), actor: String(r.actor), type: String(r.type), caseId: String(r.case_id),
  payload: (typeof r.payload === "string" ? JSON.parse(r.payload) : r.payload) as Json, prevHash: String(r.prev_hash), ...(r.prev_case_hash ? { prevCaseHash: String(r.prev_case_hash) } : {}), hash: String(r.hash),
});

export class PgStore implements Store {
  kind = "postgres" as const;
  private ready: Promise<void> | null = null;
  constructor(private raw: Q) {}
  /** Every query goes through here; a write forgets the cached version so this server sees its own change at once. */
  private q: Q = (text, params) => { if (!/^\s*(select|with)\b/i.test(text)) this.ver = null; return this.raw(text, params); };
  /** The log only grows (until a reset), so keep it here and fetch just the new rows: one small round trip per read. */
  private cached: AuditEntry[] = [];
  private init() {
    return (this.ready ??= (async () => {
      await this.raw("create table if not exists schema_migrations (id integer primary key, what text not null, at bigint not null)");
      const done = new Set((await this.raw("select id from schema_migrations")).map((r) => Number(r.id)));
      for (const m of MIGRATIONS) {
        if (done.has(m.id)) continue;
        for (const sql of m.sql) await this.raw(sql);
        await this.raw("insert into schema_migrations (id, what, at) values ($1, $2, $3) on conflict (id) do nothing", [m.id, m.what, Date.now()]);
      }
    })().catch((e) => { this.ready = null; throw e; }));
  }
  async chain() {
    await this.init();
    const after = this.cached.length ? this.cached[this.cached.length - 1]!.seq : -1;
    const rows = await this.q(
      "with c as (select count(*)::int as n, (select hash from audit where seq = $1) as tip from audit) select c.n, c.tip, a.* from c left join audit a on a.seq > $1 order by a.seq",
      [after],
    );
    const n = Number(rows[0]?.n ?? 0);
    const tip = rows[0]?.tip ?? null;
    const fresh = rows.filter((r) => r.seq !== null && r.seq !== undefined).map(toEntry);
    // Our copy is good only if the database still has our last record, unchanged, and nothing else went missing.
    const same = this.cached.length === 0 || tip === this.cached[this.cached.length - 1]!.hash;
    if (same && n === this.cached.length + fresh.length) this.cached = [...this.cached, ...fresh];
    // Someone reset the demo, or our copy is out of step: read it all again.
    else this.cached = (await this.q("select * from audit order by seq")).map(toEntry);
    return [...this.cached];
  }
  async append(drafts: Draft[], check?: (chain: AuditEntry[]) => void) {
    await this.init();
    for (let attempt = 0; attempt < 5; attempt++) {
      const chain = await this.chain();
      check?.(chain);
      checkAppend(chain.length, drafts.map((d) => d.payload));
      const out: AuditEntry[] = [];
      const work = [...chain];
      for (const d of drafts) { const e = await appendEntry(work, d); work.push(e); out.push(e); }
      try {
        // One statement, so the batch lands whole or not at all. seq and prev_hash are unique: a writer that raced us
        // makes this fail, and we rebuild on the new head.
        const cols = out.flatMap((e) => [e.seq, e.at, e.actor, e.type, e.caseId, JSON.stringify(e.payload), e.prevHash, e.prevCaseHash ?? null, e.hash]);
        const rows = out.map((_, i) => `(${Array.from({ length: 9 }, (_, j) => `$${i * 9 + j + 1}`).join(",")})`).join(",");
        await this.q(`insert into audit (seq, at, actor, type, case_id, payload, prev_hash, prev_case_hash, hash) values ${rows}`, cols);
        return out;
      } catch (err) {
        if (!/duplicate|unique/i.test(String(err))) throw err;
      }
    }
    throw new DeskError("Too many people acted at once. Please try again.");
  }
  async notify(notes: Omit<Note, "id" | "read">[]) {
    await this.init();
    if (!notes.length) return;
    const rows = notes.map((_, i) => `($${i * 4 + 1},$${i * 4 + 2},$${i * 4 + 3},$${i * 4 + 4})`).join(",");
    await this.q(`insert into notes (at, recipient, text, link) values ${rows}`, notes.flatMap((n) => [n.at, n.to, n.text, n.link]));
    // The bell keeps only the newest messages, so nobody can fill the database through it.
    await this.q("delete from notes where id <= (select max(id) from notes) - $1", [GUARD.notesKept]);
  }
  async notes(to: string, limit = 30) {
    await this.init();
    return (await this.q("select * from notes where recipient = $1 order by id desc limit $2", [to, limit]))
      .map((r) => ({ id: Number(r.id), at: Number(r.at), to: String(r.recipient), text: String(r.text), link: String(r.link), read: Boolean(r.read) }));
  }
  async markRead(to: string) { await this.init(); await this.q("update notes set read = true where recipient = $1 and read = false", [to]); await this.bump(); }
  async clock() {
    await this.init();
    const r = await this.q("select v from kv where k = 'clock'");
    if (r[0]) return (typeof r[0].v === "string" ? JSON.parse(r[0].v) : r[0].v) as Clock;
    const c = { offsetMs: 0, startedAt: Date.now() };
    await this.setClock(c);
    return c;
  }
  async setClock(c: Clock) {
    await this.init();
    await this.q("insert into kv (k, v) values ('clock', $1) on conflict (k) do update set v = excluded.v", [JSON.stringify(c)]);
    await this.bump();
  }
  private async bump() { await this.q("insert into kv (k, v) values ('rev', '1') on conflict (k) do update set v = to_jsonb((kv.v)::text::int + 1)"); }
  /** Every signed-in browser polls this about once a second: one database read per second per server is enough. */
  private ver: { at: number; v: Promise<string> } | null = null;
  async version() {
    const now = Date.now();
    if (this.ver && now - this.ver.at < 1_000) return this.ver.v;
    const v = this.readVersion();
    this.ver = { at: now, v };
    v.catch(() => { if (this.ver?.v === v) this.ver = null; });
    return v;
  }
  private async readVersion() {
    await this.init();
    const r = await this.q("select (select coalesce(max(seq), -1) from audit) as a, (select coalesce(max(id), 0) from notes) as n, (select v from kv where k = 'rev') as r");
    return `p${r[0]?.a}.${r[0]?.n}.${JSON.stringify(r[0]?.r ?? 0)}`;
  }
  async reset() {
    await this.init();
    await this.q("delete from audit");
    this.cached = [];
    await this.q("delete from notes");
    await this.setClock({ offsetMs: 0, startedAt: Date.now() });
  }
  async keptList() {
    await this.init();
    return (await this.q("select id, owner, case_id, title, note, from_seq, from_hash, bytes, saved_at from kept order by saved_at desc, id desc")).map(toHead);
  }
  async keptGet(id: number) {
    await this.init();
    const r = (await this.q("select * from kept where id = $1", [id]))[0];
    if (!r) return null;
    return { ...toHead(r), lines: (typeof r.lines === "string" ? JSON.parse(r.lines) : r.lines) as Kept["lines"] };
  }
  async keptAdd(k: Omit<Kept, "id">, check: (u: KeptUsage) => void) {
    await this.init();
    check(await this.keptUsage());
    // A second check inside the insert: two saves at once cannot both slip past the total limit.
    const r = await this.q(
      `insert into kept (owner, case_id, title, note, lines, from_seq, from_hash, bytes, saved_at)
       select $1::text, $2::text, $3::text, $4::text, $5::jsonb, $6::int, $7::text, $8::int, $9::bigint
       where (select coalesce(sum(bytes), 0) from kept) + $8::int <= $10::bigint
         and (select count(*) from kept where owner = $1::text) < $11::int returning id`,
      [k.owner, k.caseId, k.title, k.note, JSON.stringify(k.lines), k.fromSeq, k.fromHash, k.bytes, k.savedAt, KEPT_HARD.bytes, KEPT_HARD.perOwner],
    );
    if (!r[0]) { check({ bytes: Infinity, count: Infinity, byOwner: {} }); throw new Error("History is full."); }
    await this.bump();
    return Number(r[0].id);
  }
  async keptDelete(id: number) { await this.init(); await this.q("delete from kept where id = $1", [id]); await this.bump(); }
  async keptClear() { await this.init(); await this.q("delete from kept"); await this.bump(); }
  async keptUsage() {
    await this.init();
    return usageOf((await this.q("select owner, bytes from kept")).map((r) => ({ owner: String(r.owner), bytes: Number(r.bytes) })));
  }
  async dbBytes() {
    await this.init();
    const r = await this.q("select pg_database_size(current_database())::bigint as n");
    return Number(r[0]?.n ?? 0);
  }
  async secLog(e: Omit<SecEvent, "id">) {
    await this.init();
    await this.raw("insert into security_events (at, kind, who, key) values ($1, $2, $3, $4)", [e.at, e.kind, e.who.slice(0, 80), e.key.slice(0, 80)]);
    await this.raw("delete from security_events where id <= (select max(id) from security_events) - $1", [SECURITY_KEPT]);
  }
  async secWrong(key: string, since: number) {
    await this.init();
    const r = await this.raw(
      `select count(*)::int as n from security_events where key = $1 and kind = 'wrong'
         and at > greatest($2::bigint, coalesce((select max(at) from security_events where key = $1 and kind = 'pass'), 0))`, [key, since]);
    return Number(r[0]?.n ?? 0);
  }
  async secRecent(limit = 20) {
    await this.init();
    return (await this.raw("select * from security_events order by id desc limit $1", [limit]))
      .map((r) => ({ id: Number(r.id), at: Number(r.at), kind: String(r.kind) as SecEvent["kind"], who: String(r.who), key: String(r.key) }));
  }
  async exportAll(): Promise<Backup> {
    await this.init();
    const kept = await Promise.all((await this.keptList()).map((h) => this.keptGet(h.id)));
    const clk = (await this.q("select v from kv where k = 'clock'"))[0];
    return {
      format: "scalpel-backup-1", at: Date.now(), audit: await this.chain(), notes: (await this.q("select * from notes order by id")).map((r) => ({ id: Number(r.id), at: Number(r.at), to: String(r.recipient), text: String(r.text), link: String(r.link), read: Boolean(r.read) })),
      clock: clk ? ((typeof clk.v === "string" ? JSON.parse(clk.v) : clk.v) as Clock) : null,
      kept: kept.filter((k): k is Kept => Boolean(k)), security: (await this.secRecent(SECURITY_KEPT)).reverse(),
    };
  }
  async importAll(b: Backup) {
    await this.init();
    for (const t of ["audit", "notes", "kept", "security_events"]) await this.q(`delete from ${t}`);
    this.cached = [];
    for (const e of b.audit) await this.q("insert into audit (seq, at, actor, type, case_id, payload, prev_hash, prev_case_hash, hash) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [e.seq, e.at, e.actor, e.type, e.caseId, JSON.stringify(e.payload), e.prevHash, e.prevCaseHash ?? null, e.hash]);
    for (const n of b.notes) await this.q("insert into notes (id, at, recipient, text, link, read) values ($1,$2,$3,$4,$5,$6)", [n.id, n.at, n.to, n.text, n.link, n.read]);
    for (const k of b.kept) await this.q("insert into kept (id, owner, case_id, title, note, lines, from_seq, from_hash, bytes, saved_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [k.id, k.owner, k.caseId, k.title, k.note, JSON.stringify(k.lines), k.fromSeq, k.fromHash, k.bytes, k.savedAt]);
    for (const x of b.security) await this.q("insert into security_events (id, at, kind, who, key) values ($1,$2,$3,$4,$5)", [x.id, x.at, x.kind, x.who, x.key]);
    // Serial counters continue after the restored rows.
    for (const [t, c] of [["notes", "id"], ["kept", "id"], ["security_events", "id"]]) await this.q(`select setval(pg_get_serial_sequence('${t}', '${c}'), coalesce((select max(${c}) from ${t}), 0) + 1, false)`);
    if (b.clock) await this.setClock(b.clock);
    await this.bump();
  }
}

/** The limits the database itself enforces on History (the friendly checks live in history.ts). */
export const KEPT_HARD = { bytes: 10 * 1024 * 1024, perOwner: 50 };

const g = globalThis as unknown as { __scalpelStore?: Store };

/**
 * The database the desk writes to. Vercel previews share the live site's database settings, so a
 * preview would write to live data: previews use the in-memory desk unless PREVIEW_USES_DB=1.
 */
export function databaseUrl(env: Record<string, string | undefined> = process.env): string | undefined {
  if (env.VERCEL_ENV === "preview" && env.PREVIEW_USES_DB !== "1") return undefined;
  return env.DATABASE_URL ?? env.POSTGRES_URL;
}

export async function store(): Promise<Store> {
  if (g.__scalpelStore) return g.__scalpelStore;
  const url = databaseUrl();
  if (url) {
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(url);
    g.__scalpelStore = new PgStore(async (text, params = []) => (await sql.query(text, params)) as Record<string, unknown>[]);
  } else {
    g.__scalpelStore = new MemoryStore();
  }
  return g.__scalpelStore;
}

/** For tests. */
export function useStore(s: Store) { g.__scalpelStore = s; }
