/** The victim's own view of their complaint, worked out from the live record (the same one staff work on). */
import type { User } from "@/lib/users";
import type { Desk } from "./desk";
import { model, W } from "./world";
import { lossOf, returnSplit } from "./closing";
import { victimOnHoldTrace } from "./money";

/** The demo victim is a real complaint in CASE-001's world. */
export const VICTIM_COMPLAINT = "C00012";

export const steps = ["Complaint filed", "Money traced", "Money on hold", "Return ordered", "Money returned"] as const;

const NEXT = [
  "The bank is tracing where your money went.",
  "The bank is deciding which accounts to hold, and a supervisor checks each hold.",
  "Your money stays on hold. It comes back to you once a court (or, for small amounts, the police) orders its return.",
  "A return of your money has been ordered. The bank records the order and its supervisor checks it, then the money is sent back to your account.",
  "Money has been sent back to you. The bank closes the case once every hold is settled.",
];

export function victimStatus(user: User, d: Desk) {
  if (user.role !== "victim") return null;
  const m = model();
  const cp = W.complaints.find((c) => c.id === VICTIM_COMPLAINT);
  if (!cp) return null;
  const c = m.cases.find((x) => x.complaints.some((y) => y.id === cp.id));
  if (!c) return null;
  const mine = (account: string, amount: number) => returnSplit(d, account, c.id, amount).find((l) => l.victim === cp.victim)?.amount ?? 0;
  // Her own money still at the bank on the same trace the holds were sized on (lib/server/money.ts), so what is on
  // hold for her can never be more than what is traced, nor more than she lost.
  const rows = d.holds.filter((h) => h.caseId === c.id);
  const held = rows.filter((h) => h.hold.state === "ACTIVE").reduce((t, h) => t + mine(h.hold.account, h.hold.amount), 0);
  const returned = rows.filter((h) => h.returned).reduce((t, h) => t + (h.returned!.split.find((l) => l.victim === cp.victim)?.amount ?? 0), 0);
  // What was sent back to her has left the accounts we traced, so it is no longer "still in" them.
  const traced = Math.max(0, victimOnHoldTrace(d, c.id, cp.victim) - returned);
  const ordered = d.proposals.some((p) => p.caseId === c.id && p.kind === "RETURN" && p.status === "pending" && (p.split ?? []).some((l) => l.victim === cp.victim));
  const current = returned > 0 ? 4 : ordered ? 3 : held > 0 ? 2 : d.trails.has(c.id) ? 1 : 0;
  const v = m.victimById.get(cp.victim)!;
  // The holds that contain her money (never whose account, never its reference: those belong to the holder).
  const trail = d.trails.get(c.id);
  const placed = (h: (typeof rows)[number]) => h.hold.events[0]?.at ?? 0;
  const holds = rows.map((h) => ({ id: h.hold.id, mine: mine(h.hold.account, h.hold.amount), at: placed(h), state: h.returned ? "Sent back to you" : h.hold.state === "ACTIVE" ? "On hold" : "Released" }))
    .filter((h) => h.mine > 0).sort((a, b) => a.at - b.at);
  const timeline = [
    { at: cp.reportedAt, text: "You filed the complaint." },
    ...(trail ? [{ at: trail.at, text: "The bank traced where your money went." }] : []),
    ...holds.map((h, i) => ({ at: h.at, text: `Hold ${i + 1} placed on an account that holds part of your money.` })),
    ...rows.filter((h) => h.returned && (h.returned.split.find((l) => l.victim === cp.victim)?.amount ?? 0) > 0).map((h) => ({ at: h.returned!.at, text: "Money was sent back to your account." })),
  ].sort((a, b) => a.at - b.at);
  return {
    tracedYet: Boolean(trail), holds, timeline,
    complaint: cp.id, ack: cp.ack, name: v.name, reportedAt: cp.reportedAt, asOf: d.now, scamType: cp.scamType,
    lost: lossOf(cp.id), traced, held, returned, current, next: NEXT[current]!, closed: d.closed.has(c.id),
  };
}
