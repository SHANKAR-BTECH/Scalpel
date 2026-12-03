/**
 * One validation layer for everything a person types or a form sends. Server actions read form fields through
 * these helpers, and the desk re-checks amounts with the same rules, so a page that skips its own checks (or a
 * hand-made request) meets the same answer.
 */
export class DeskError extends Error {}
export function must(cond: unknown, message: string): asserts cond { if (!cond) throw new DeskError(message); }

/** The longest text a field may carry (a plan or a trail is JSON; notes are far shorter and trimmed again later). */
export const MAX_FIELD = 20_000;
export const MAX_NOTE = 500;

/** A form field as text, capped so nobody can post megabytes into the record. */
export function field(f: FormData, k: string, max = MAX_FIELD): string {
  const v = f.get(k);
  return typeof v === "string" ? v.slice(0, max) : "";
}

/** An id from a form (account, case, hold, alert): letters, digits and a few separators only, else "". */
export function idOf(s: string): string {
  const t = s.trim();
  return /^[A-Za-z0-9][A-Za-z0-9_.:|-]{0,79}$/.test(t) ? t : "";
}

/** Rupees as a person types them ("85,000", "₹ 1,20,000") to paise. Whole rupees only: no letters, decimals,
 *  negatives or zero. Throws a plain-words DeskError the page shows as it is. */
export function wholeRupees(s: string): number {
  const t = s.replace(/[₹,\s]/g, "");
  must(t !== "", "Type the amount in rupees.");
  must(/^\d+$/.test(t), "Type whole rupees, digits only (no letters, decimals or minus).");
  must(t.length <= 12, "That amount is too large.");
  const n = Number(t);
  must(n > 0, "The amount must be more than zero.");
  return n * 100;
}

/** A hold amount in paise against the rules every screen uses: at least ₹1,000 and at most what may be held here. */
export function holdAmountProblem(paise: number, max: number): string | null {
  if (!Number.isSafeInteger(paise) || paise <= 0) return "Type the hold amount in rupees.";
  if (paise < 1000_00) return "A hold must be at least ₹1,000.";
  if (paise > max) return "That is more than this account may hold.";
  return null;
}

/** Rupees with optional paise ("4,321.50") to paise, for figures checked against the record (Meera's re-check,
 *  a spot figure). Never a hold amount: holds are whole rupees. */
export function exactRupees(s: string): number {
  const t = s.replace(/[₹,\s]/g, "");
  must(/^\d{1,12}(\.\d{1,2})?$/.test(t), "Type the amount in rupees (digits, up to 2 decimals).");
  return Math.round(Number(t) * 100);
}
