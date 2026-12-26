/** One audit record in plain words: the case page's activity list and the History desk both read it this way. */
import { model, holderName } from "@/lib/server/world";
import { inr, count } from "@/lib/format";
import { userById } from "@/lib/users";
import { ACTION_LABEL, actLabel, type TAction } from "@/lib/server/telco";

export function describe(e: { type: string; actor: string; payload: unknown }): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p = e.payload as Record<string, any>;
  const who = userById(e.actor)?.name ?? (e.actor.startsWith("holder:") ? "The account holder" : e.actor === "system" ? "Scalpel" : e.actor);
  const acct = p.account ? holderName(model().accounts.get(p.account)!.a) : "";
  switch (e.type) {
    case "PROPOSE": return `${who} proposed ${p.kind === "HOLD" ? `a hold of ${inr(p.amount)}` : p.kind === "RETURN" ? `returning ${inr(p.amount)} to the victims` : "a release"} on ${acct}`;
    case "DECIDE": return `${who} ${p.approved ? "approved" : "rejected"} it${p.note ? `: "${p.note}"` : ""}`;
    case "PROPOSAL_WITHDRAWN": return `${who} took back the ${p.what} on ${acct} before it was approved`;
    case "TELCO_WITHDRAWN": return `Telco-A (${who}) took back the request to sign off ${p.action in ACTION_LABEL ? actLabel(p.action as TAction, Boolean(p.ceir)).toLowerCase() : "an action"} on ${p.alert}`;
    case "HOLD_PLACED": return `Hold ${p.ref} placed: ${inr(p.amount)} on ${acct}`;
    case "NOTICE_SENT": return `Account holder told by ${p.channel} (${p.ref})`;
    case "REPLY_RECEIVED": return `Account holder explained (${p.ref})`;
    case "GRM_UPLOADED": return `${who} sent the explanation to the police (${p.ref})`;
    case "RELEASED": return `Hold released`;
    case "RETURNED": return `Held money returned to ${count((p.split as unknown[] ?? []).length, "victims")}`;
    case "CASE_CLOSED": return `${who} signed the case closed`;
    case "TELCO_ASK": return `${who} asked Telco-A to block ${p.kind === "IMEI" ? "handset" : "number"} ${p.value}`;
    case "TELCO_ACTION": return `Telco-A ${p.outcome === "BLOCKED" ? "blocked" : p.outcome === "LIMITED" ? "limited" : "refused to block"} ${p.value}`;
    case "EVIDENCE_EXPORTED": return `${who} downloaded the evidence file`;
    case "TRACE_SAVED": return `${who} saved the SIM trace for ${p.alert}, version ${p.version}`;
    case "TRAIL_SAVED": return p.source === "scalpel" ? `${who} ${p.version === 1 ? "started Scalpel's trace" : `re-ran the trace (version ${p.version})`}${typeof p.note === "string" && p.version !== 1 ? `: ${p.note}` : ""}` : `${who} saved the money trail, version ${p.version} (${count((p.pins as unknown[]).length, "pins")})`;
    case "DECISION": return `${who} decided ${acct}: ${p.choice === "HOLD" ? `hold${p.amount ? ` ${inr(p.amount)}` : ""}` : p.choice === "NO_HOLD" ? "no hold, watch" : "send back to police"}${p.trail ? ` (trail v${p.trail.version})` : ""}`;
    case "TELCO_DECISION": return `Telco-A (${who}) decided ${p.alert}: ${p.action in ACTION_LABEL ? actLabel(p.action as TAction, Boolean(p.ceir)).toLowerCase() : p.action}`;
    case "TELCO_GROUP": return `Telco-A (${who}) acted on ${(p.sims as unknown[]).length} linked SIMs from ${p.alert}`;
    case "TELCO_SHOP": return `Telco-A (${who}) ${p.outcome === "SUSPENDED" ? "suspended" : "could not suspend"} shop ${p.pos}`;
    case "POLICE_PACKET": return `Telco-A packed call records for ${p.alert} for the police (not shared with the bank)`;
    case "DRAFT_SIGNED": return `Telco-A (${who}) signed its report to DoT on ${p.alert}`;
    case "TELCO_PENDING": return `Telco-A (${who}) asked Ravi Menon, the shift lead, to sign off: ${p.action in ACTION_LABEL ? actLabel(p.action as TAction, Boolean(p.ceir)) : "an action"} on ${p.alert}`;
    case "TELCO_SIGNOFF": return `${who} ${p.approved ? "signed off" : "sent back"} Telco-A's call${p.note ? `: "${p.note}"` : ""}`;
    case "TELCO_LINK": return `Telco-A (${who}) ${p.ok ? "linked" : "could not link"} ${p.alert} to ${p.to}`;
    case "CEIR_REQUEST": return `Telco-A asked DoT's stolen-handset register to bar handset ${p.imei} (${p.alert})`;
    case "DOT_FRI": return `DoT raised the fraud-risk rating of ${count((p.msisdns as unknown[] ?? []).length, "numbers")} to high after Telco-A's report on ${p.alert}`;
    case "SIM_CHECK": return `${who} checked whether ${p.msisdn}'s SIM was swapped: ${p.swappedHoursAgo === null ? "no recent swap" : `swapped ${p.swappedHoursAgo} hours ago`}`;
    case "SIGNOFF": return `${who} ${p.approved ? "signed off" : "turned down"} a change to Scalpel's draft${p.note ? `: "${p.note}"` : ""}`;
    case "REVIEW_FINDINGS": return `${who} recorded their checks of the hold${p.afterAssistant ? " (revised)" : ""}`;
    case "PROOF_CHECK": return `${who} spot-checked a hold on ${acct}: ${p.ok ? "it matched the record" : "it did not match the record"}`;
    case "PROOF_SIGNED": return `${who} signed the proof of the case's holds`;
    case "SEED_HOLDS": return "Four holds were waiting for the supervisor's review";
    case "CLOCK_MOVED": return `${who} moved the clock on ${count(Number(p.days) || 0, "days")}`;
    case "LEA_CHECK": return `${who} checked ${p.kind === "callback" ? "the call-back on" : p.kind === "officer" ? "the officer on" : p.kind === "number" ? "the number on" : ""} police request ${p.req ?? ""}${p.ref ? ` (${p.ref})` : ""}: ${p.ok ? "it matched" : "it did not match"}`.replace(/ {2,}/g, " ");
    case "TRACE_LINK": return `${who} ${p.verdict === "kept" ? "kept" : p.verdict === "ruled-out" ? "ruled out" : "opened"} a link on ${p.alert}${p.reason && p.verdict !== "opened" ? `: ${p.reason}` : ""}`;
    case "TELCO_SPOT": return `${who} spot-checked ${p.alert}: ${p.verdict}`;
    case "TELCO_RECHECK": return `${who} re-checked ${p.alert}: ${p.outcome}`;
    case "TELCO_BLIND": return `${who} made a blind call before seeing Scalpel's draft${p.action in ACTION_LABEL ? `: ${actLabel(p.action as TAction, Boolean(p.ceir)).toLowerCase()}` : ""}`;
    case "TELCO_COUNT": return `${who} counted the SIMs on ${p.alert}: ${p.ok ? "matched" : "did not match"}`;
    case "TELCO_HANDOFF": return `${who} handed ${count((p.links as unknown[] ?? []).length, "accounts")} on ${p.alert} to the bank`;
    case "HANDOFF_REPLY": return `${who} answered Telco-A's handoff: ${p.reply === "HELD" ? `held${p.amount ? ` ${inr(p.amount)}` : ""}` : p.reply === "TOO_LATE" ? "too late, the money had left" : "not this case's payment"}`;
    case "RULEOUT_VERDICT": return `${who} ${p.verdict === "putback" ? "put back some links Telco-A ruled out" : "agreed with Telco-A's ruled-out links"}`;
    case "RULEOUT_REVIEW": return `${who} sent ${count((p.links as unknown[] ?? []).length, "ruled-out links")} on ${p.alert} for the bank to review`;
    case "RULEOUT_REFUSED": return `Scalpel refused to rule out a link on ${p.alert}`;

    case "LEA_DECISION": return `${who} decided a police request: ${String(p.outcome).toLowerCase().replace(/_/g, " ")}`;
    case "RETURN_CHECK": return `${who} checked a request to bring numbers back into service`;
    case "RETURN_DECISION": return `${who} decided a request to bring numbers back into service: ${String(p.outcome).toLowerCase().replace(/_/g, " ")}`;
    case "HOLDER_CALL": return p.call ? `${who} called ${acct || "an account"}: ${String((p.call as { role: string }).role) === "mule" ? "acting as a mule (suspected)" : String((p.call as { role: string }).role) === "innocent" ? "innocent receiver" : String((p.call as { role: string }).role) === "takeover" ? "account taken over" : "can't tell yet"}` : `${who} took back a call on ${acct || "an account"}`;
    case "POLICE_ASK": return `${who} asked ${p.to} for the ${p.what}`;
    case "EVIDENCE_TAKEN": return `${who} took in the evidence: the complaints and the police requests`;
    case "INTAKE_SAVED": return `${who} checked the complaints: ${count(Object.keys((p.answers as object) ?? {}).length, "exceptions")} settled${(p.leftOut as unknown[])?.length ? `, ${count((p.leftOut as unknown[]).length, "payments")} left out` : ""}`;
    case "ACCOUNT_OPENED": return `${who} opened ${acct || "an account"} on the plan`;
    case "PLAN_NOTE": return `${who} sent the handover note to Vikram${(p.warnings as unknown[])?.length ? ` (past ${count((p.warnings as unknown[]).length, "warnings")} from Scalpel's check)` : ""}`;
    default: return `${who} made a change to the case`;
  }
}
