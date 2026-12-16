/**
 * Closing a case: held money goes back to the victims (on an order), or is released to the holder. Scalpel drafts the
 * split between victims pro rata to each victim's money still traced in the account; a person checks it.
 */
import { model, W } from "./world";
import { holdBasis } from "./money";
import type { Desk } from "./desk";

/** Below this, the press and the MHA SOP (unverified) describe a police restoration route without a court order. */
export const POLICE_RESTORE_BELOW = 50_000_00;
export const ORDER_KINDS = { COURT: "Court order to return the money", POLICE: "Police restoration order (under ₹50,000)" } as const;
export type OrderKind = keyof typeof ORDER_KINDS;

export interface SplitLine { victim: string; complaint: string; name: string; amount: number }

/**
 * Split `amount` held on `account` between the victims, pro rata to what each still has in it on the trace the hold
 * was sized on (holdBasis). Sums to `amount`; no victim's line is more than her own money traced in the account.
 */
export function returnSplit(d: Pick<Desk, "trails">, account: string, caseId: string, amount: number): SplitLine[] {
  const m = model();
  const c = m.cases.find((x) => x.id === caseId);
  if (!c || !m.accounts.has(account)) return [];
  const v = holdBasis(d, caseId, account);
  const shares = Object.entries(v.victimShares).filter(([, s]) => s > 0)
    .map(([victim, s]) => ({ cp: c.complaints.find((x) => x.victim === victim) ?? W.complaints.find((x) => x.victim === victim)!, s }))
    .filter((x) => x.cp);
  const total = shares.reduce((t, x) => t + x.s, 0);
  if (!total) return [];
  // Split in whole rupees, so the lines shown add up exactly to the total shown; any paise go to the largest line.
  const rupees = Math.floor(amount / 100);
  const lines = shares.map(({ cp, s }) => ({ victim: cp.victim, complaint: cp.id, name: m.victimById.get(cp.victim)?.name ?? cp.victim, amount: Math.floor((rupees * s) / total) * 100 }));
  let left = rupees - lines.reduce((t, l) => t + l.amount / 100, 0);
  for (const l of [...lines].sort((a, b) => b.amount - a.amount)) { if (left <= 0) break; l.amount += 100; left -= 1; }
  lines.sort((a, b) => b.amount - a.amount);
  if (lines[0]) lines[0].amount += amount - rupees * 100;
  return lines;
}

export const lossOf = (complaintId: string) => {
  const cp = W.complaints.find((c) => c.id === complaintId);
  return cp ? W.txns.find((t) => t.id === cp.txnId)?.amount ?? 0 : 0;
};

