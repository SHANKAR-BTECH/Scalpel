/**
 * The History desk: anyone on staff keeps a copy of the work they finished, case by case, so it outlives a reset
 * of the environment. It is the one store that grows on its own, so it has firm limits sized for Neon's free plan
 * (1 GB of storage per project, 5 GB of data out a month, as of Dec 2026): History may use 1% of the storage, and
 * no one can keep anything once the whole database passes 80%.
 */
import type { AuditEntry } from "@scalpel/engine";
import type { User } from "@/lib/users";
import { store, KEPT_HARD, type Kept, type KeptHead, type KeptUsage } from "@/lib/server/store";
import { describe } from "@/lib/server/describe";
import { caseById } from "@/lib/server/world";
import { DeskError } from "@/lib/server/desk";

const MB = 1024 * 1024;
export const LIMITS = {
  /** Neon free plan: storage per project. */
  planBytes: 1024 * MB,
  /** No new History item once the whole database is past this (80% of the plan). */
  safetyBytes: 800 * MB,
  /** All History together (1% of the plan). */
  totalBytes: KEPT_HARD.bytes,
  perPerson: KEPT_HARD.perOwner,
  itemBytes: 16 * 1024,
  /** Lines kept per item: the latest ones. */
  itemLines: 60,
  lineChars: 240,
  noteChars: 300,
} as const;

/** Looking at something is not finished work: opening a record, a SIM or a link only to read it. */
const LOOK_ONLY = new Set(["SIM_OPENED", "EVIDENCE_OPENED", "ACCOUNT_OPENED"]);
const isWork = (e: AuditEntry, u: User) =>
  e.actor === u.id && e.caseId !== "ADMIN" && !LOOK_ONLY.has(e.type) &&
  !(e.type === "TRACE_LINK" && (e.payload as { verdict?: string } | null)?.verdict === "opened");

export function titleOf(caseId: string): string {
  if (caseId === "TELCO") return "Telco-A desk work";
  if (caseId === "LEA") return "Police record requests";
  return caseById(caseId) ? `Case ${caseId}` : caseId;
}

export interface WorkGroup { caseId: string; title: string; entries: AuditEntry[]; last: AuditEntry; kept: boolean }

/** This person's work in the current record, one group per case, latest first. */
export function myWork(u: User, chain: AuditEntry[], kept: KeptHead[]): WorkGroup[] {
  const by = new Map<string, AuditEntry[]>();
  for (const e of chain) if (isWork(e, u)) by.set(e.caseId, [...(by.get(e.caseId) ?? []), e]);
  return [...by.entries()]
    .map(([caseId, entries]) => {
      const last = entries.at(-1)!;
      return { caseId, title: titleOf(caseId), entries, last, kept: kept.some((k) => k.owner === u.id && k.caseId === caseId && k.fromHash === last.hash) };
    })
    .sort((a, b) => b.last.seq - a.last.seq);
}

const bytesOf = (x: unknown) => Buffer.byteLength(JSON.stringify(x), "utf8");
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** What would be saved: the latest lines in plain words, trimmed until it fits the per-item limit. */
export function snapshot(u: User, g: { caseId: string; entries: AuditEntry[] }, note: string, at: number): Omit<Kept, "id"> {
  let lines = g.entries.slice(-LIMITS.itemLines).map((e) => ({ at: e.at, text: clip(describe(e), LIMITS.lineChars) }));
  const last = g.entries.at(-1)!;
  const base = { owner: u.id, caseId: g.caseId, title: titleOf(g.caseId), note: clip(note.trim(), LIMITS.noteChars), fromSeq: last.seq, fromHash: last.hash, savedAt: at };
  while (lines.length > 1 && bytesOf({ ...base, lines }) > LIMITS.itemBytes) lines = lines.slice(1);
  return { ...base, lines, bytes: bytesOf({ ...base, lines }) };
}

/** Why a save would be refused, in words, or null when it fits. */
export function refusal(u: User, bytes: number, use: KeptUsage, db: number | null): string | null {
  if ((use.byOwner[u.id] ?? 0) >= LIMITS.perPerson) return `You already keep ${LIMITS.perPerson} items, the most one person can. Delete an old one first.`;
  if (use.bytes + bytes > LIMITS.totalBytes) return `History is full (${mb(use.bytes)} of ${mb(LIMITS.totalBytes)}). Delete old items first.`;
  if (db !== null && db >= LIMITS.safetyBytes) return `The database is at ${mb(db)} of the free plan's ${mb(LIMITS.planBytes)}. New History items are paused to keep the site working; ask the admin to reset or clear History.`;
  return null;
}

export const mb = (b: number) => (b >= 100 * MB ? `${Math.round(b / MB)} MB` : b >= MB ? `${(b / MB).toFixed(1)} MB` : b === 0 ? "0 KB" : `${Math.max(1, Math.round(b / 1024))} KB`);

export interface Usage { use: KeptUsage; db: number | null }
export async function usage(): Promise<Usage> {
  const s = await store();
  const [use, db] = await Promise.all([s.keptUsage(), s.dbBytes()]);
  return { use, db };
}

export async function keep(u: User, caseId: string, note: string, at = Date.now()): Promise<{ message: string }> {
  const s = await store();
  const g = myWork(u, await s.chain(), []).find((x) => x.caseId === caseId);
  if (!g) throw new DeskError("There is no finished work of yours on that case to keep.");
  if ((await s.keptList()).some((k) => k.owner === u.id && k.caseId === caseId && k.fromHash === g.last.hash)) throw new DeskError("Already kept: nothing new since you kept it.");
  const item = snapshot(u, g, note, at);
  const db = await s.dbBytes();
  await s.keptAdd(item, (use) => {
    const why = refusal(u, item.bytes, use, db);
    if (why) throw new DeskError(why);
  });
  return { message: `Kept "${item.title}" in History (${item.lines.length} steps, ${mb(item.bytes)}).` };
}

/** Each person deletes their own items; the admin may delete anyone's. */
export async function drop(u: User, id: number): Promise<{ message: string }> {
  const s = await store();
  const k = await s.keptGet(id);
  if (!k) throw new DeskError("That item is already gone.");
  if (k.owner !== u.id && u.role !== "admin") throw new DeskError("You can delete only your own items.");
  await s.keptDelete(id);
  return { message: `Deleted "${k.title}" from History.` };
}

export async function clearAll(u: User): Promise<{ message: string }> {
  if (u.role !== "admin") throw new DeskError("Only the admin can clear History.");
  await (await store()).keptClear();
  return { message: "History cleared." };
}
