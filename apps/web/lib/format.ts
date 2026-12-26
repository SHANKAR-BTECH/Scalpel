/** Display helpers, safe in the browser. Money is in paise. Times are shown in Indian time. */
export function inr(p: number, opts: { paise?: boolean } = {}): string {
  const abs = Math.abs(Math.round(p));
  const r = Math.floor(abs / 100), ps = abs % 100;
  const s = String(r), last3 = s.slice(-3), rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${p < 0 ? "-" : ""}₹${rest ? `${rest},${last3}` : last3}${opts.paise && ps ? "." + String(ps).padStart(2, "0") : ""}`;
}
/** Short form for big totals: ₹6.79 lakh, ₹1.2 crore. */
/** The difference of two amounts as the screen shows them (each rounded down to the rupee), so "a + b = c" adds up
 *  on screen to the rupee. */
export const shownDiff = (a: number, b: number) => Math.floor(Math.round(a) / 100) * 100 - Math.floor(Math.round(b) / 100) * 100;

/** A plan row's "+" top-up as the screen shows it: what mule calls (hers, or upstream) add to Scalpel's fair share.
 *  On an unsigned mule row it is what a Sign would record. Every row of the plan uses this, batch rows included. */
export const rowTopUp = (r: { choice: string; amount: number; draft: number; ifMule: number }, unsignedMule = false) =>
  r.choice === "HOLD" ? shownDiff(unsignedMule ? r.ifMule : r.amount, r.draft) : 0;

export function inrShort(p: number): string {
  const r = p / 100;
  // Rounded down like every other figure, so a short form never reads more than the exact one.
  if (r >= 1e7) return `₹${(Math.floor(r / 1e5) / 100).toFixed(2)} crore`;
  if (r >= 1e5) return `₹${(Math.floor(r / 1e3) / 100).toFixed(2)} lakh`;
  return inr(p);
}
const IST = 5.5 * 3_600_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function when(t: number, withYear = false): string {
  const d = new Date(t + IST);
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${withYear ? ` ${d.getUTCFullYear()}` : ""}, ${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
export function day(t: number): string {
  const d = new Date(t + IST);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
export function ago(from: number, now: number): string {
  const mins = Math.round((now - from) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
export function inDays(due: number, now: number): string {
  // Count calendar days in IST: a deadline is the end of its day, so 'now + 90 days' reads "in 90 days", not 91.
  const dayNo = (t: number) => Math.floor((t + IST) / 86_400_000);
  if (due < now && dayNo(due) === dayNo(now)) {
    // Missed earlier today: say how long ago, not "1 day late".
    const h = Math.floor((now - due) / 3_600_000);
    return h >= 1 ? `${h} hour${h === 1 ? "" : "s"} late` : `${Math.max(1, Math.floor((now - due) / 60_000))} min late`;
  }
  const d = dayNo(due) - dayNo(now);
  if (d < 0) return `${-d} day${d === -1 ? "" : "s"} late`;
  if (d === 0) return "today";
  return `in ${d} day${d === 1 ? "" : "s"}`;
}
export const pct = (x: number) => `${Math.round(x * 100)}%`;
/** "1 decision", "2 decisions": the word is given in its plural form. */
export const count = (n: number, plural: string) => `${n} ${n === 1 && plural === "people" ? "person" : n === 1 ? plural.replace(/ies$/, "y").replace(/s$/, "") : plural}`;

/** A scam type inside a sentence: "a fake KYC update scam", "an investment scam". */
export const scamName = (type: string) => { const t = type[0]!.toLowerCase() + type.slice(1); return `${/^[aeiou]/.test(t) ? "an" : "a"} ${t}${/scam$/i.test(t) ? "" : " scam"}`; };
/** "2026-12-11" as "11 Dec 2026"; two dates as one when they are the same day. */
export const dayText = (ymd: string) => day(Date.parse(`${ymd}T12:00:00+05:30`));
export const dayRange = (from: string, to: string) => from === to ? from : `${from} to ${to}`;

/** A model clue as people say it: "24 hours", not "1440 minutes"; "8 years", not "2920 days". The model keeps its own words. */
export const plainClue = (s: string) => s
  .replace(/(\d+) minutes/g, (t, n) => Number(n) >= 120 ? `${Math.round(Number(n) / 60)} hours` : t)
  .replace(/(\d+) days/g, (t, n) => Number(n) >= 730 ? `${Math.round(Number(n) / 365)} years` : t);

/** The block rule's short code text, said in plain words for people. */
export function plainRefusal(r: string): string {
  const m = r.match(/^(\d+) signals \((\d+) telecom\); needs (\d+) incl\. (\d+) telecom/);
  return m ? `Not enough signs yet: ${m[1]} found (${m[2]} from the phone network). Telco-A needs ${m[3]}, including ${m[4]} from the phone network.` : r;
}

/** Is anything left free after a hold, as the screen shows it? Under ₹1 shows as "Free to use ₹0", so no "rest of
 *  your balance" line goes with it. */
export const restIsFree = (balance: number, hold: number) => balance - hold >= 100;
/** The calendar year of a moment in Indian time (1 Jan 00:00 IST is already the new year). */
export const istYear = (t: number) => new Date(t + 19_800_000).getUTCFullYear();
/** Shortens a card line to n characters by cutting the words, never a rupee figure. */
export function clipKeepMoney(s: string, n: number): string {
  if (s.length <= n) return s;
  const m = /[+−-]?₹[\d,]+(?:\.\d+)?/.exec(s);
  if (!m) return s.slice(0, Math.max(0, n - 1)) + "…";
  const pre = s.slice(0, m.index), money = s.slice(m.index);
  if (money.length >= n - 1) return (pre ? "…" : "") + money;
  const room = n - money.length;
  return pre.length <= room ? pre + money : pre.slice(0, Math.max(0, room - 2)).trimEnd() + "… " + money;
}

/** A reply clock in words: "1 h 40 min left", or "late by 22 h 5 min" once past due. */
export function clockLeft(due: number, now: number): string {
  const m = Math.round((due - now) / 60_000);
  const span = (x: number) => (x >= 60 ? `${Math.floor(x / 60)} h ${x % 60} min` : `${x} min`);
  return m >= 0 ? `${span(m)} left` : `late by ${span(-m)}`;
}
