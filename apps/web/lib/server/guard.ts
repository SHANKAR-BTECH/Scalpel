/**
 * Guards that keep one visitor from filling the free database or hogging the desk. The record and the bell have a
 * hard size, each record entry has a size limit, and every browser address may only change so much per minute.
 * The limits are far above what a person clicking through the desk ever reaches.
 */
import { DeskError } from "./validate";

export const GUARD = {
  /** Record entries before the desk stops taking new work (the admin's reset starts a fresh record). */
  auditRows: 8_000,
  /** The largest one record entry may be, as JSON. The biggest seeded entry is about 12 KB. */
  entryBytes: 48 * 1024,
  /** Bell messages kept; older ones are deleted as new ones arrive. */
  notesKept: 2_000,
  /** Changes one browser address may make: per minute, and per hour. */
  perMinute: 40,
  perHour: 600,
};

/** Throws a plain-words DeskError when these entries would make the record too big. */
export function checkAppend(rows: number, payloads: unknown[]) {
  if (rows + payloads.length > GUARD.auditRows) throw new DeskError("The shared record is full. Ask the admin to reset the environment.");
  for (const p of payloads) if (JSON.stringify(p ?? null).length > GUARD.entryBytes) throw new DeskError("That is too much text for one step. Shorten it and try again.");
}

const hits = new Map<string, number[]>();
/** True when this key (a browser address) may make one more change now; records the change when it may. */
export function allow(key: string, now = Date.now()): boolean {
  const xs = (hits.get(key) ?? []).filter((t) => now - t < 3_600_000);
  const lastMinute = xs.filter((t) => now - t < 60_000).length;
  if (lastMinute >= GUARD.perMinute || xs.length >= GUARD.perHour) { hits.set(key, xs); return false; }
  xs.push(now);
  hits.set(key, xs);
  if (hits.size > 5_000) for (const [k, v] of hits) if (!v.some((t) => now - t < 3_600_000)) hits.delete(k);
  return true;
}
export function resetAllowance() { hits.clear(); }

/** The visitor's address as Vercel reports it (Vercel sets these headers itself, so a browser cannot fake them). */
export async function clientKey(): Promise<string> {
  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    return (h.get("x-real-ip") || h.get("x-forwarded-for")?.split(",")[0] || "local").trim().slice(0, 64);
  } catch {
    return "local";
  }
}

/** This computer itself: a local run or a test, never a visitor on the live site. */
export const isLocal = (k: string) => k === "local" || k === "::1" || k === "127.0.0.1" || k === "::ffff:127.0.0.1";

const slowNoted = new Map<string, number>();
/** True the first time an address is slowed down in a minute (so the log notes it once, not on every request). */
export function firstSlowThisMinute(key: string, now = Date.now()): boolean {
  const last = slowNoted.get(key) ?? 0;
  if (now - last < 60_000) return false;
  slowNoted.set(key, now);
  if (slowNoted.size > 5_000) for (const [k, t] of slowNoted) if (now - t > 60_000) slowNoted.delete(k);
  return true;
}
