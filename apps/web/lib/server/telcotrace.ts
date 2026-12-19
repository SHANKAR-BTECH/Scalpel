/**
 * The trace at the top of an alert: device, SIMs, the people they called, what each paid and where that money is now
 * at the bank. Telco-A's AI draws it; Imran keeps or rules out each link in his own words, and the counts and the
 * AI's note are worked out again from what he kept. Money figures come from the bank's one money rule (money.ts).
 */
import { traceLinks, paymentOwner, ACTION_LABEL, type Alert, type TraceLinkBase } from "./telco";
import { returnedOf, victimOnHoldTrace } from "./money";
import type { Desk, LinkReview } from "./desk";

export interface TraceLink extends TraceLinkBase {
  /** Victim's money from this payment still at the bank (fair share), when the payment is on a bank case. */
  stillHere: number | null;
  review: LinkReview | null; opened: boolean;
  /** The payment is counted on another alert (that line called last before it): shown, but not added up here. */
  alsoOn: string | null;
}
export interface AlertTrace {
  links: TraceLink[];
  all: { people: number; calls: number; paid: number; paidLinks: number; here: number };
  kept: { people: number; calls: number; paid: number; paidLinks: number; here: number };
  ruledOut: number; reviewed: number;
  /** The AI's note, worked out again from the links he kept. */
  aiNote: string;
}

type DeskLike = Pick<Desk, "trails" | "intakes" | "linkReviews" | "linkOpened" | "linkOpenedBy"> & Partial<Pick<Desk, "holds">>;
/** Whole rupees (money is kept in paise): every figure on the trace is rounded once, so the tiles add up exactly. */
/** Rounded to the nearest rupee, not down: summed over a dozen links, flooring drifted a few rupees below the bank's
 *  own figure for the same money. */
const rupees = (p: number) => Math.round(p / 100) * 100;
/** The alert that counts this payment, when it isn't this one. */
const elsewhere = (a: Alert, l: TraceLinkBase) => { if (!l.paid || l.paidAt === null) return null; const o = paymentOwner(l.phone, l.paidAt); return o && o !== a.id ? o : null; };

/** Victims' money still at the bank, per victim: the same figure as the victim's own page (the trace the holds use,
 *  less what was already sent back to her). */
export function hereByVictim(d: Pick<Desk, "trails" | "intakes"> & Partial<Pick<Desk, "holds">>, links: TraceLinkBase[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of links) if (l.caseId && l.victim && !out.has(l.victim))
    out.set(l.victim, Math.max(0, victimOnHoldTrace(d, l.caseId, l.victim) - returnedOf(d, l.caseId, l.victim)));
  return out;
}

/** The trace as one person sees it: "opened" is that person's own opens (the analyst's, or the shift lead's). */
export function alertTrace(d: DeskLike, a: Alert, viewer?: string): AlertTrace {
  const base = traceLinks(a);
  const here = hereByVictim(d, base);
  const reviews = d.linkReviews.get(a.id);
  const opened = viewer ? new Set(d.linkOpenedBy.get(a.id)?.get(viewer)?.keys() ?? []) : d.linkOpened.get(a.id);
  const links: TraceLink[] = base.map((l) => ({ ...l, stillHere: l.victim && l.paid ? rupees(Math.min(here.get(l.victim) ?? 0, l.paid)) : null, review: reviews?.get(l.key) ?? null, opened: Boolean(opened?.has(l.key)), alsoOn: elsewhere(a, l) }));
  const mine = (x: TraceLink) => !x.alsoOn;
  const sum = (xs: TraceLink[]) => ({ people: xs.length, calls: xs.reduce((t, x) => t + x.calls, 0), paid: xs.filter(mine).reduce((t, x) => t + rupees(x.paid ?? 0), 0), paidLinks: xs.filter((x) => x.paid && mine(x)).length, here: xs.filter(mine).reduce((t, x) => t + (x.stillHere ?? 0), 0) });
  const keptLinks = links.filter((l) => l.review?.verdict !== "ruled-out");
  const all = sum(links), kept = sum(keptLinks);
  const ruledOut = links.length - keptLinks.length;
  const verb = ACTION_LABEL[a.ai.suggest];
  const other = links.filter((l) => l.paid && l.alsoOn).length;
  const aiNote = all.paidLinks === 0
    ? `No call on this line led to a payment on a bank case. The AI's suggestion rests on the network signals: ${verb}.`
    : kept.paidLinks === 0
      ? `Every paid link is ruled out, so nothing left on this trace shows money lost. The AI no longer backs a cut on the money: its suggestion (${verb}) now rests on the network signals alone.`
      : ruledOut
        ? `With ${ruledOut} link${ruledOut === 1 ? "" : "s"} ruled out, ${kept.paidLinks} paid link${kept.paidLinks === 1 ? "" : "s"} remain. The AI still suggests: ${verb}.`
        : `${all.paidLinks} of ${all.people} people paid after a call and are counted here${other ? ` (${other} more paid, but another line called them last, so they count there)` : ""}. The AI suggests: ${verb}.`;
  return { links, all, kept, ruledOut, reviewed: links.filter((l) => l.review).length, aiNote };
}

/** Money the bank can still hold for the people this alert's line called (the queue sorts on it). */
export function alertHere(d: Pick<Desk, "trails" | "intakes"> & Partial<Pick<Desk, "holds">>, a: Alert): number {
  const base = traceLinks(a).filter((l) => l.paid && l.victim && !elsewhere(a, l));
  const here = hereByVictim(d, base);
  return base.reduce((t, l) => t + rupees(Math.min(here.get(l.victim!) ?? 0, l.paid!)), 0);
}
