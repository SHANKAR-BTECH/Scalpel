/**
 * The police desk. Police decide what happens to money held on their requests: order it back to the victims, or keep
 * the hold with reasons. A refund needs the SP's approval (MHA SOP Para 11); the bank then carries it out through its
 * own two-person check, and compliance closes the case. No AI here: this is a decision for the police.
 */
import type { User } from "@/lib/users";
import { store } from "./store";
import { demoNow, fold, must, id, type ActionResult } from "./desk";
import { model, holderName } from "./world";
import { ORDER_KINDS, POLICE_RESTORE_BELOW, returnSplit, type OrderKind } from "./closing";
import { formatINR } from "@scalpel/engine";

export const KEEP_REASONS = ["Investigation still open", "The holder's explanation does not hold up", "Waiting for a court order", "Other"] as const;

/** The IO orders the held amount back to the victims. Below ₹50,000 a police restoration order is enough; from
 *  ₹50,000 up the IO must quote the court's order. Either way the SP approves before the bank acts. */
export async function orderRefund(u: User, holdId: string, fir: string, courtRef: string): Promise<ActionResult> {
  must(u.role === "police", "Only the investigating officer orders a refund.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const row = d.holds.find((h) => h.hold.id === holdId);
  must(row && row.hold.state === "ACTIVE", "This hold is not active.");
  must(fir.trim().length >= 4, "Type the FIR or NCRP acknowledgement number.");
  const open = d.policeByHold.get(holdId);
  must(!open || !["pending", "approved"].includes(open.status), "There is already a refund order on this hold.");
  must(returnSplit(row.hold.account, row.caseId, row.hold.amount).length > 0, "No victim's money is traced in this account, so there is nobody to refund.");
  const small = row.hold.amount < POLICE_RESTORE_BELOW;
  must(small || courtRef.trim().length >= 4, "From ₹50,000 up, quote the court's order to return the money.");
  const orderKind: OrderKind = small ? "POLICE" : "COURT";
  const ref = small ? `PRO/${row.ref}/${new Date(now).getUTCFullYear()}` : courtRef.trim().slice(0, 60);
  await s.append([{ at: now, actor: u.id, type: "POLICE_ORDER", caseId: row.caseId, payload: { oid: id("PO"), holdId, kind: "REFUND", orderKind, ref, fir: fir.trim().slice(0, 40), note: ORDER_KINDS[orderKind] } }],
    (c) => { const o = fold(c, now).policeByHold.get(holdId); must(!o || !["pending", "approved"].includes(o.status), "There is already a refund order on this hold."); });
  await s.notify([{ at: now, to: "sp", text: `${u.name} ordered ${formatINR(row.hold.amount)} on ${row.ref} back to the victims. Needs your approval.`, link: "/police" }]);
  return { message: `Refund order ${ref} sent to the SP for approval.` };
}

/** The IO keeps the hold and records why. This is the IO's decision under the SOP's 15-day step. */
export async function keepHold(u: User, holdId: string, reason: string, note: string): Promise<ActionResult> {
  must(u.role === "police", "Only the investigating officer decides this.");
  must((KEEP_REASONS as readonly string[]).includes(reason), "Pick a reason.");
  must(reason !== "Other" || note.trim().length >= 5, "Say why the hold stays.");
  const s = await store();
  const now = await demoNow(s);
  const row = fold(await s.chain(), now).holds.find((h) => h.hold.id === holdId);
  must(row && row.hold.state === "ACTIVE", "This hold is not active.");
  const why = note.trim() ? `${reason}: ${note.trim().slice(0, 300)}` : reason;
  await s.append([{ at: now, actor: u.id, type: "POLICE_ORDER", caseId: row.caseId, payload: { oid: id("PO"), holdId, kind: "KEEP", orderKind: null, ref: "", fir: "", note: why } }]);
  await s.notify([{ at: now, to: "priya", text: `Police kept the hold on ${row.ref}: ${why}`, link: "/holds" }]);
  return { message: `Hold ${row.ref} kept. Your reasons are on the record.` };
}

/** The SP approves or sends back a refund order. Approval goes to the bank, which carries it out. */
export async function spDecide(u: User, oid: string, approved: boolean, note: string): Promise<ActionResult> {
  must(u.role === "sp", "Only the SP approves refund orders.");
  must(approved || note.trim().length >= 5, "Tell the officer why you are sending it back.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const o = d.police.find((x) => x.oid === oid);
  must(o && o.status === "pending", "Nothing waiting here.");
  must(o.by !== u.id, "You can't approve your own order.");
  const row = d.holds.find((h) => h.hold.id === o.holdId)!;
  await s.append([{ at: now, actor: u.id, type: "POLICE_SP", caseId: o.caseId, payload: { oid, approved, note: note.trim().slice(0, 500) } }],
    (c) => must(fold(c, now).police.find((x) => x.oid === oid)?.status === "pending", "Someone already decided this."));
  const label = holderName(model().accounts.get(row.hold.account)!.a);
  await s.notify(approved
    ? [{ at: now, to: "priya", text: `Police refund order ${o.ref} on ${row.ref} (${label}) approved by the SP. Carry it out.`, link: "/holds" }, { at: now, to: o.by, text: `The SP approved your refund order on ${row.ref}.`, link: "/police" }]
    : [{ at: now, to: o.by, text: `The SP sent back your refund order on ${row.ref}: "${note.trim()}"`, link: "/police" }]);
  return { message: approved ? `Approved. The bank has been told to carry out ${o.ref}.` : "Sent back to the officer." };
}
