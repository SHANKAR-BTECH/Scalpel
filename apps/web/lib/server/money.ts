/**
 * The one place a case's money is worked out. Every screen that shows "still here", "gone", "accounts holding it"
 * or a victim's own figure reads these functions, so two screens can never disagree.
 *
 * The rule: the headline is the trace's facts with every holder counted at a fair share (her labels never move it),
 * on the payments she confirmed and minus arrows she ruled "not scam money". Her mule calls show as a second figure.
 */
import { liveAccount, liveCase, liveOfTrails, ruledOutMoney, type LiveCase } from "./live";
import { model, W, type AccountView } from "./world";
import type { Desk } from "./desk";

/** Under this, victims' money in an account is too small to hold (Scalpel drafts no hold). */
export const HOLDABLE = 1000_00;

type DeskLike = Pick<Desk, "trails" | "intakes"> & Partial<Pick<Desk, "holds">>;

/** Whether a victim complained on this case: a return can also pay victims of another case whose money sat in the same account. */
const onCase = (caseId: string, victim: string) => model().cases.find((c) => c.id === caseId)?.complaints.some((x) => x.victim === victim) ?? false;

/** Money sent back to this case's victims on an order from its holds (it left the bank, to them). Per victim when given. */
export function returnedOf(d: DeskLike, caseId: string, victim?: string): number {
  return (d.holds ?? []).filter((h) => h.caseId === caseId && h.returned)
    .reduce((t, h) => t + h.returned!.split.reduce((s, l) => s + ((victim === undefined ? onCase(caseId, l.victim) : l.victim === victim) ? l.amount : 0), 0), 0);
}

/** The active holds an account list carries on this case: a hold filed under another case is that case's. */
export function heldOnCase(d: Pick<Desk, "holdByAccount">, caseId: string, accounts: Iterable<string>): { accounts: string[]; amount: number } {
  const xs = [...accounts].filter((a) => d.holdByAccount.get(a)?.caseId === caseId);
  return { accounts: xs, amount: xs.reduce((t, a) => t + d.holdByAccount.get(a)!.hold.amount, 0) };
}

export interface CaseMoney {
  /** What the victims paid, at the bank's record of each payment. */
  lost: number;
  /** Victims' money still in accounts at this bank (fair share), including small amounts too small to draw. */
  here: number;
  /** Of `here`, the part in accounts too small to draw on the map. */
  scattered: number;
  /** Victims' money that left the bank (cash, crypto, gold, other banks). */
  gone: number;
  /** Money she took out of the trace: arrows ruled "not scam money" and complaints left out at the check. */
  takenOut: number;
  /** Victims' money sent back to them on an order (no longer at the bank, and not gone either). */
  returned: number;
  /** Accounts holding at least HOLDABLE of this case's money, and how many more hold something smaller. */
  holding: string[]; small: number;
  /** The same figures with her mule calls (own money counted as spent first). Null when she made none. */
  withCalls: { here: number; gone: number; calls: number } | null;
  /** When this case's victims' money last moved (any payment or exit carrying it). */
  lastMoveAt: number | null;
}

/** The fair-share live trace for a case as it stands on the desk (her intake and trail, no mule calls). */
export function fairTrace(d: DeskLike, caseId: string): LiveCase | null {
  const tr = d.trails.get(caseId);
  const leftOut = tr?.leftOut ?? d.intakes.get(caseId)?.leftOut ?? [];
  return liveCase(caseId, leftOut, tr?.source === "scalpel" ? tr.cuts ?? [] : []);
}

const shareIn = (lv: LiveCase) => {
  const vs = new Set(lv.view.complaints.map((k) => k.victim));
  return (taint: Record<string, number> | undefined) => Object.entries(taint ?? {}).reduce((s, [v, p]) => s + (vs.has(v) ? p : 0), 0);
};

/** Every account (on the map or not) that still holds some of this case's victims' money, with the amount. */
function holders(lv: LiveCase): Map<string, number> {
  const share = shareIn(lv);
  const out = new Map<string, number>();
  for (const [a, t] of Object.entries(lv.tr.accounts)) {
    const amt = share(t?.taint);
    if (amt >= 100 && model().accounts.has(a)) out.set(a, amt);
  }
  return out;
}

export function caseMoney(d: DeskLike, caseId: string): CaseMoney | null {
  const c = model().cases.find((x) => x.id === caseId);
  const base = fairTrace(d, caseId);
  if (!c || !base) return null;
  const tr = d.trails.get(caseId);
  const returned = returnedOf(d, caseId);
  const here = Math.max(0, base.view.catchable + base.scattered - returned);
  const h = holders(base);
  // The holder list's own rule (coworker draftPlan): an account on the trace whose victims' money (this case's and any
  // other case's) is at least HOLDABLE. Everything else still holding some of this case's money counts as "small".
  // With mule calls, an account can cross HOLDABLE on her calls' trace; the holder list keeps it, so this does too.
  const calls = Object.values(tr?.calls ?? {}).filter((x) => x.role === "mule").length;
  const lv = calls ? liveOfTrails(d.trails, caseId) : null;
  const tracedOf = (a: string) => Math.max(base.views.get(a)?.traced ?? 0, lv?.views.get(a)?.traced ?? 0);
  const holding = [...new Set([...c.accounts, ...base.view.accounts, ...(lv?.view.accounts ?? []), ...h.keys()])]
    .filter((a) => (base.views.has(a) || lv?.views.has(a)) && tracedOf(a) >= HOLDABLE)
    .sort((a, b) => tracedOf(b) - tracedOf(a));
  const inList = new Set(holding);
  const leftOutPays = (tr?.leftOut ?? d.intakes.get(caseId)?.leftOut ?? []).reduce((t, id) => t + (W.txns.find((x) => x.id === id)?.amount ?? 0), 0);
  const takenOut = (tr ? ruledOutMoney(base) : 0) + leftOutPays;
  const share = shareIn(base);
  let lastMoveAt: number | null = null;
  // A real move: at least Rs 500 of this case's money in one payment (the map's own threshold), not a few rupees of it
  // riding along in an account's everyday spending.
  for (const f of base.tr.flows) if (share(f.taint) >= 500_00) lastMoveAt = Math.max(lastMoveAt ?? 0, f.at);
  for (const x of base.tr.exits) if (share(x.taint) >= 500_00) lastMoveAt = Math.max(lastMoveAt ?? 0, x.at);
  // Shown in whole rupees, the parts add up to the total to the rupee: "gone" is what is left of the loss once the
  // other shown figures are taken away (it differs from the raw trace figure by at most a rupee or two of rounding).
  const rup = (x: number) => Math.floor(Math.round(x) / 100) * 100;
  return {
    lost: c.reported, here, scattered: base.scattered, gone: rup(c.reported) - rup(here) - rup(takenOut) - rup(returned), takenOut, returned,
    holding, small: [...h.keys()].filter((a) => !inList.has(a)).length,
    // Derived the same way as "gone" above, so the mule-call line's parts add up to the loss to the rupee.
    withCalls: lv ? (() => { const wh = Math.max(0, lv.view.catchable + lv.scattered - returned); return { here: wh, gone: rup(c.reported) - rup(wh) - rup(takenOut) - rup(returned), calls }; })() : null,
    lastMoveAt,
  };
}

/**
 * What is left on a case once holds are counted, account by account (a hold on one account never covers the money
 * left free in another). Read on the same trace the holds were sized on: with the officer's mule calls, if any.
 */
export interface CaseLeft {
  /** Victims' money on this case that no hold covers. */
  notHeld: number;
  /** Of `notHeld`, the part in accounts of HOLDABLE or more that nobody has decided yet: the work still to do. */
  toDecide: number;
  /** Of `notHeld`, the part under a hold the officer proposed and the supervisor hasn't decided. */
  waiting: number;
}
export function caseLeft(d: DeskLike & Pick<Desk, "holdByAccount" | "pendingByAccount" | "decisionByAccount">, caseId: string): CaseLeft | null {
  const mo = caseMoney(d, caseId);
  const lv = liveOfTrails(d.trails, caseId) ?? fairTrace(d, caseId);
  if (!mo || !lv) return null;
  const holding = new Set(mo.holding);
  let notHeld = 0, toDecide = 0, waiting = 0;
  for (const [a, share] of holders(lv)) {
    const left = share - returnedOnAccount(d, caseId, a) - (d.holdByAccount.get(a)?.hold.amount ?? 0);
    // Holds are whole rupees: the paise left under one are not money left free.
    if (left < 100) continue;
    notHeld += left;
    const pending = d.pendingByAccount.get(a);
    if (pending?.kind === "HOLD") waiting += Math.min(left, pending.amount);
    // An account her mule calls left under HOLDABLE is too small to decide, like the rest of the small ones.
    else if (holding.has(a) && !d.holdByAccount.has(a) && !d.decisionByAccount.has(a) && (lv.views.get(a)?.traced ?? 0) >= HOLDABLE) toDecide += left;
  }
  return { notHeld, toDecide, waiting };
}

/** All cases together on the basis the holds use: what is here (with mule calls, where she made any) and what no hold covers. */
export function allLeft(d: Parameters<typeof caseLeft>[0]): { here: number; notHeld: number; calls: number } {
  const out = { here: 0, notHeld: 0, calls: 0 };
  for (const c of model().cases) {
    const mo = caseMoney(d, c.id);
    out.here += mo?.withCalls?.here ?? mo?.here ?? 0;
    out.calls += mo?.withCalls?.calls ?? 0;
    out.notHeld += caseLeft(d, c.id)?.notHeld ?? 0;
  }
  return out;
}

/** All cases together: the figure on the landing page, the inbox line, the Mules page and Meera's page. */
export function allHere(d: DeskLike): number {
  return model().cases.reduce((s, c) => s + (caseMoney(d, c.id)?.here ?? 0), 0);
}

/** One account's fair-share figures on its case's trace as the desk stands (what "victims' money here" means). */
export function fairAccount(d: DeskLike, caseId: string, account: string): AccountView {
  return fairTrace(d, caseId)?.views.get(account) ?? model().accounts.get(account)!;
}

/** One victim's own money still at the bank on her case's trace (every account, however small). */
export function victimHere(d: DeskLike, caseId: string, victim: string): number {
  const lv = fairTrace(d, caseId);
  if (!lv) return 0;
  return Object.values(lv.tr.accounts).reduce((s, t) => s + (t?.taint?.[victim] ?? 0), 0);
}

/**
 * The figures a hold is sized on: the officer's live trace for the case as one whole (her confirmed payments, the
 * arrows she ruled out and her holder calls), the same view the hold check, Vikram's brief and the proof read.
 * A victim's split, Meera's ratio and the victim's own page read this too, so a held share can never be more than
 * the traced money it was sized on.
 */
export function holdBasis(d: Pick<Desk, "trails">, caseId: string, account: string): AccountView {
  return liveAccount(d.trails, caseId, account);
}

/** One victim's own money at the bank on the trace the holds use (with the case's holder calls, if any). */
export function victimOnHoldTrace(d: DeskLike, caseId: string, victim: string): number {
  const lv = liveOfTrails(d.trails, caseId);
  if (!lv) return victimHere(d, caseId, victim);
  return Object.values(lv.tr.accounts).reduce((s, t) => s + (t?.taint?.[victim] ?? 0), 0);
}

/** What this case's holds paid back to victims of other cases. */
export function returnedElsewhere(d: DeskLike, caseId: string): number {
  return (d.holds ?? []).filter((h) => h.caseId === caseId && h.returned)
    .reduce((t, h) => t + h.returned!.split.reduce((s, l) => s + (onCase(caseId, l.victim) ? 0 : l.amount), 0), 0);
}

/** Money sent back to this case's victims from this account's holds on it (it left the account, to them). */
export function returnedOnAccount(d: Partial<Pick<Desk, "holds">>, caseId: string, account: string): number {
  return (d.holds ?? []).filter((h) => h.caseId === caseId && h.hold.account === account && h.returned)
    .reduce((t, h) => t + h.returned!.split.reduce((s, l) => s + (onCase(caseId, l.victim) ? l.amount : 0), 0), 0);
}

/**
 * An account's victims' money still here on a case, net of what was returned from it: the fair share, and the
 * figure with her mule calls. `over` is the part of a return above the fair share (a hold sized with a mule call),
 * which the case's own "still here" also takes off, so per-account figures add up to it.
 */
export function accountHere(d: DeskLike, caseId: string, account: string): { traced: number; withCall: number; returned: number; over: number } {
  const fair = fairAccount(d, caseId, account).traced;
  const hb = holdBasis(d, caseId, account).traced;
  const returned = returnedOnAccount(d, caseId, account);
  // Holds are whole rupees, so paise left under a returned hold are not money still here.
  const net = (x: number) => (returned && x < 100 ? 0 : Math.max(0, x));
  return { traced: net(fair - returned), withCall: net(hb - returned), returned, over: Math.max(0, returned - fair) };
}
