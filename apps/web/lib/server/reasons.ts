/** Priya's standard reasons for a call on who holds the money. Each one is checked against the account's own record
 *  the moment she picks it: a tick when the data backs it, a cross (with the fact that disagrees) when it doesn't.
 *  A crossed reason can still be signed, with a few words on why; Vikram then sees that it doesn't match the data. */
import { W, type AccountView } from "./world";

export type CallRole = "mule" | "innocent" | "takeover" | "unsure";
export interface ReasonCheck { id: string; label: string; ok: boolean | null; fact: string }

const DAY = 86_400_000, YEAR = 365 * DAY;
const inr = (p: number) => `₹${Math.round(p / 100).toLocaleString("en-IN")}`;
const n = (k: number, w: string) => `${k} ${w}${k === 1 ? "" : "s"}`;
const days = (ms: number) => Math.max(1, Math.round(ms / DAY));
const age = (ms: number) => ms >= YEAR ? `${Math.floor(ms / YEAR)} yr` : `${days(ms)} days`;
const mins = (ms: number) => ms < 3_600_000 ? `${Math.max(1, Math.round(ms / 60_000))} min` : ms < 2 * DAY ? `${Math.round(ms / 3_600_000)} h` : `${days(ms)} days`;

/** Every reason for every call, checked on this account. `victimTxns`: the payments that brought this case's victims'
 *  money here (statement rows); `swap`: the SIM was swapped just before the money; `cases`: fraud cases it is on. */
export function reasonChecks(v: AccountView, now: number, victimTxns: { at: number }[], swap: boolean, cases: number, caseVictims: Set<string>): Record<CallRole, ReasonCheck[]> {
  const id = v.a.id;
  const old = now - v.a.openedAt;
  const ins = W.txns.filter((t) => t.to === id), outs = W.txns.filter((t) => t.from === id);
  const first = victimTxns.length ? Math.min(...victimTxns.map((t) => t.at)) : null;
  // How fast the money left after the first victims' money came in.
  const firstOut = first === null ? null : outs.filter((t) => t.at >= first).sort((a, b) => a.at - b.at)[0] ?? null;
  const passOn = first !== null && firstOut ? firstOut.at - first : null;
  // Ordinary trade before the scam: credits and distinct payers in the 90 days before the first victims' money.
  const before = first === null ? [] : ins.filter((t) => t.at < first && t.at >= first - 90 * DAY);
  const payers = new Set(before.map((t) => t.from)).size;
  const income = ins.filter((t) => t.from === "EXT-EMPLOYER" || t.from === "EXT-PENSION");
  const victims = Object.entries(v.victimShares).filter(([k, p]) => caseVictims.has(k) && p > 0).length;
  const trade = payers >= 10 || (Boolean(v.a.holder.business) && payers >= 3);
  const tradeFact = payers ? `${n(before.length, "payment")} from ${n(payers, "payer")} in the 90 days before${v.a.holder.business ? ` (${v.a.holder.business})` : ""}` : v.a.holder.business ? `${v.a.holder.business}, but no payments in the 90 days before` : "No payments came in during the 90 days before";

  const fast: ReasonCheck = { id: "fast", label: "Money passed on within an hour", ok: passOn === null ? null : passOn <= 3_600_000,
    fact: passOn === null ? "Nothing has left since the victims' money came" : `First money left ${mins(passOn)} after the victims' money came` };
  const slow: ReasonCheck = { id: "slow", label: "Money stayed, not passed on", ok: passOn === null ? true : passOn > DAY,
    fact: fast.fact };
  return {
    mule: [
      fast,
      { id: "new", label: "New account", ok: old < 180 * DAY, fact: `Opened ${age(old)} ago` },
      { id: "direct", label: "Victims paid in directly", ok: v.hop === 1, fact: v.hop === 1 ? `Victims paid this account directly (${n(victims, "victim")} of this case)` : `The money arrived ${v.hop ?? "several"} steps from the victims` },
      { id: "cases", label: "On other fraud cases", ok: cases > 1, fact: `On ${cases} fraud case${cases === 1 ? "" : "s"}` },
    ],
    innocent: [
      { id: "trade", label: "Shop or business with regular trade", ok: trade, fact: tradeFact },
      { id: "income", label: "Salary or pension comes in", ok: income.length > 0, fact: income.length ? `${n(income.length, "salary or pension credit")}, last ${inr(income.at(-1)!.amount)}` : "No salary or pension credited" },
      { id: "long", label: "Long-standing account, normal history", ok: old >= 2 * YEAR && (trade || income.length > 0), fact: `Opened ${age(old)} ago; ${trade ? "regular trade" : income.length ? "steady income" : "no steady income or trade"}` },
      slow,
    ],
    takeover: [
      { id: "swap", label: "SIM swapped just before the money", ok: swap, fact: swap ? "The SIM was swapped shortly before the money came" : "No SIM swap before the money came" },
      { id: "history", label: "Years of ordinary use before this", ok: old >= YEAR && (trade || income.length > 0), fact: `Opened ${age(old)} ago; ${trade ? "regular trade" : income.length ? "steady income" : "no steady income or trade"}` },
    ],
    unsure: [
      { id: "both", label: "Signs point both ways", ok: null, fact: "" },
      { id: "reply", label: "Waiting for the holder's reply", ok: null, fact: "" },
    ],
  };
}

/** The pick she signed, checked again on the server (never taken from the browser). "other" has no check. */
export function checkPick(all: Record<CallRole, ReasonCheck[]>, role: CallRole, pick: string): ReasonCheck | null {
  return all[role].find((r) => r.id === pick) ?? null;
}
