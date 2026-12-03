/**
 * The police desk. Police decide what happens to money held on their requests: order it back to the victims, or keep
 * the hold with reasons. A refund needs the SP's approval (MHA SOP Para 11); the bank then carries it out through its
 * own two-person check, and compliance closes the case. No AI here: this is a decision for the police.
 */
import type { User } from "@/lib/users";
import { store } from "./store";
import { demoNow, fold, must, id, type ActionResult } from "./desk";
import { model, holderName, originalView } from "./world";
import { policeDraft, storyCheck, spBrief, sentBack } from "./policework";
import { ORDER_KINDS, POLICE_RESTORE_BELOW, returnSplit, type OrderKind } from "./closing";
import { inr } from "@/lib/format";

export const KEEP_REASONS = ["Investigation still open", "Waiting for the holder's explanation", "The holder's explanation does not hold up", "Waiting for a court order", "Other"] as const;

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
  const story = storyCheck(row);
  const draft = policeDraft(row, story).kind;
  await s.append([{ at: now, actor: u.id, type: "POLICE_ORDER", caseId: row.caseId, payload: { oid: id("PO"), holdId, kind: "REFUND", orderKind, ref, fir: fir.trim().slice(0, 40), note: ORDER_KINDS[orderKind], draft, story: story.verdict } }],
    (c) => { const o = fold(c, now).policeByHold.get(holdId); must(!o || !["pending", "approved"].includes(o.status), "There is already a refund order on this hold."); });
  await s.notify([{ at: now, to: "sp", text: `${u.name} ordered ${inr(row.hold.amount)} on ${row.ref} back to the victims. Needs your approval.`, link: "/police" }]);
  return { message: `Refund order ${ref} sent to the SP for approval.` };
}

/** The IO keeps the hold and records why. This is the IO's decision under the SOP's 15-day step. */
export async function keepHold(u: User, holdId: string, reason: string, note: string): Promise<ActionResult> {
  must(u.role === "police", "Only the investigating officer decides this.");
  must((KEEP_REASONS as readonly string[]).includes(reason), "Pick a reason.");
  must(reason !== "Other" || note.trim().length >= 5, "Say why the hold stays.");
  const s = await store();
  const now = await demoNow(s);
  const kd = fold(await s.chain(), now);
  const row = kd.holds.find((h) => h.hold.id === holdId);
  must(row && row.hold.state === "ACTIVE", "This hold is not active.");
  const open = kd.policeByHold.get(holdId);
  must(!open || !["pending", "approved"].includes(open.status), "There is already a refund order on this hold.");
  const story = storyCheck(row);
  const draft = policeDraft(row, story).kind;
  const why = note.trim() ? `${reason}: ${note.trim().slice(0, 300)}` : reason;
  await s.append([{ at: now, actor: u.id, type: "POLICE_ORDER", caseId: row.caseId, payload: { oid: id("PO"), holdId, kind: "KEEP", orderKind: null, ref: "", fir: "", note: why, draft, story: story.verdict } }]);
  await s.notify([{ at: now, to: "priya", text: `Police kept the hold on ${row.ref}: ${why}`, link: "/holds" }]);
  return { message: `Hold ${row.ref} kept. Your reasons are on the record.` };
}

/** The SP approves or sends back a refund order. Approval goes to the bank, which carries it out. */
export async function spDecide(u: User, oid: string, approved: boolean, note: string, answers: Record<string, string> = {}): Promise<ActionResult> {
  must(u.role === "sp", "Only the SP approves refund orders.");
  must(approved || note.trim().length >= 5, "Tell the officer why you are sending it back.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const o = d.police.find((x) => x.oid === oid);
  must(o && o.status === "pending", "Nothing waiting here.");
  must(o.by !== u.id, "You can't approve your own order.");
  // Approving means answering every check the brief asks for: the flagged ones and the one picked at random.
  const brief = spBrief(d, o);
  const kept: Record<string, string> = {};
  for (const c of brief) if (answers[c.key] === "agree" || answers[c.key] === "disagree") kept[c.key] = answers[c.key]!;
  const left = brief.filter((c) => c.must && !kept[c.key]).map((c) => c.title.toLowerCase());
  must(!approved || !left.length, `Answer the brief first: ${left.join(", ")}.`);
  const row = d.holds.find((h) => h.hold.id === o.holdId)!;
  await s.append([{ at: now, actor: u.id, type: "POLICE_SP", caseId: o.caseId, payload: { oid, approved, note: note.trim().slice(0, 500), answers: kept } }],
    (c) => must(fold(c, now).police.find((x) => x.oid === oid)?.status === "pending", "Someone already decided this."));
  const label = holderName(model().accounts.get(row.hold.account)!.a);
  await s.notify(approved
    ? [{ at: now, to: "priya", text: `Police refund order ${o.ref} on ${row.ref} (${label}) approved by the SP. Carry it out.`, link: "/holds" }, { at: now, to: o.by, text: `The SP approved your refund order on ${row.ref}.`, link: "/police" }]
    : [{ at: now, to: o.by, text: `The SP sent back your refund order on ${row.ref}: "${note.trim()}"`, link: "/police" }]);
  return { message: approved ? `Approved. The bank has been told to carry out ${o.ref}.` : "Sent back to the officer." };
}

/** The officer sends a corrected request for an account the bank sent back: signed and dated with the Magistrate told,
 *  for exactly the victims' money traced, and with the Magistrate's order where the state's court requires it. The bank's
 *  rule checks run on it again; the officer at the bank decides it again. */
export async function reviseRequest(u: User, account: string, orderRef: string): Promise<ActionResult> {
  must(u.role === "police", "Only the investigating officer sends a corrected request.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const sb = sentBack(d).find((x) => x.account === account);
  must(sb, "The bank hasn't sent this request back.");
  must(!sb.revised, "You already sent a corrected request for this account.");
  const ref = orderRef.trim();
  must(sb.fix !== "ORDER" || ref.length >= 4, "Type the Magistrate's order number.");
  const v = originalView(account)!;
  await s.append([{ at: now, actor: u.id, type: "POLICE_REVISE", caseId: sb.caseId, payload: { account, fix: sb.fix, orderRef: sb.fix === "ORDER" ? ref.slice(0, 60) : null, amount: Math.floor(v.traced / 100) * 100 } }],
    (c) => must(!fold(c, now).revisions.has(account) || fold(c, now).revisions.get(account)!.at < sb.at, "Someone already sent a corrected request."));
  await s.notify([{ at: now, to: "priya", text: `Police sent a corrected request for ${sb.name} (${sb.caseId}): ${sb.fix === "ORDER" ? `with the Magistrate's order ${ref}` : "signed, Magistrate told"}, for ${inr(Math.floor(v.traced / 100) * 100)}. Decide it again.`, link: `/case/${sb.caseId}` }]);
  return { message: `Corrected request sent to the bank for ${inr(Math.floor(v.traced / 100) * 100)}.` };
}
