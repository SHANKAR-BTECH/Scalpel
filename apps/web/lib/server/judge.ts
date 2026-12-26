/** What the AI side says about one account: the suggestion, how sure it is, the clues behind it, and whether
 *  the evidence clashes so a person should look. Built from the mule-score model (run live on the statement, lib/server/mulemodel.ts) and the
 *  rules engine (run live on the police request). Nothing here is random. */
import { W, model, type AccountView } from "./world";
import { inr, plainClue } from "@/lib/format";

export type Choice = "HOLD" | "NO_HOLD" | "SEND_BACK";
export interface AiView {
  suggest: Choice; amount: number; confidence: number; headline: string;
  why: { clue: string; push: number }[]; rules: string[]; clash: string | null; point: boolean;
  /** Set when a telecom report changed what the AI sees since the case opened. */
  update?: string | null;
  /** Which step of the fixed order decided it: the law and police-request rules, then the money trace. The mule
   *  score never decides a hold; it only says who the holder probably is. */
  basis?: "rules" | "trace";
  /** Named money-network rules that fired, shown as reasons. */
  network?: NamedRule[];
  /** The mule-score model's clues, minus any that contradict the account itself. */
  clues?: string[];
}

/** A named rule from the money network (the one clear gain from the model tests, kept as plain rules). */
export interface NamedRule { id: "direct" | "near" | "traces" | "early"; label: string }

export const REASONS = [
  "My trail shows victims' money here",
  "Long-standing account with normal history",
  "Looks like account takeover (SIM swap), not a mule",
  "Police request can't be used as it is",
  "Score unclear: hold now, check more",
  "Phone risk rating disagrees",
  "Other",
] as const;

export const CHOICE_LABEL: Record<Choice, string> = { HOLD: "Hold the victims' money", NO_HOLD: "Don't hold, keep watching", SEND_BACK: "Send the request back to police" };
export const SIGNOFF_AT = 0.8;
const YEAR = 365 * 86_400_000;

const inTotal = new Map<string, { sum: number; n: number }>();
for (const t of W.txns) {
  const x = inTotal.get(t.to) ?? { sum: 0, n: 0 };
  x.sum += t.amount; x.n++; inTotal.set(t.to, x);
}
/** When victims' money first reached each account (a victim's payment, or a move carrying traced victims' money).
 *  A SIM swap "just before the money" is measured against this, not against the account's ordinary history. */
let firstVictim: Map<string, number> | null = null;
function firstVictimIn(account: string): number | undefined {
  if (!firstVictim) {
    firstVictim = new Map();
    const tx = new Map(W.txns.map((t) => [t.id, t]));
    const seen = (a: string, at: number) => { if (!firstVictim!.has(a) || firstVictim!.get(a)! > at) firstVictim!.set(a, at); };
    for (const k of W.complaints) { const t = tx.get(k.txnId); if (t) seen(t.to, t.at); }
    for (const f of model().trace.flows) if (Object.values(f.taint).some((p) => p > 0)) seen(f.to, f.at);
  }
  return firstVictim.get(account);
}

/** The smallest hold: under ₹1,000 there is nothing worth holding. */
export const MIN_HOLD = 1000_00;
/** "New" for the early-warning rule, and how few payments still count as "only a few". */
const EARLY_DAYS = 90, EARLY_PAYMENTS = 5;

/** The money-network rules for one account, in plain words. */
export function networkRules(v: AccountView, now: number): NamedRule[] {
  const out: NamedRule[] = [];
  if (v.hop === 1) out.push({ id: "direct", label: "Received a reported victim's payment directly" });
  else if (v.hop === 2) out.push({ id: "near", label: "2 hops from a reported victim's payment" });
  const tot = inTotal.get(v.a.id);
  const share = tot && tot.sum > 0 ? v.received / tot.sum : 0;
  if (share >= 0.5) out.push({ id: "traces", label: `Most of its money traces back to complaints (${Math.round(share * 100)}% of what came in)` });
  const age = (now - v.a.openedAt) / 86_400_000;
  if (out.length && tot && age <= EARLY_DAYS && tot.n <= EARLY_PAYMENTS) {
    out.push({ id: "early", label: `Early warning: a new account (${Math.max(1, Math.round(age))} days) with only ${tot.n} payment${tot.n === 1 ? "" : "s"} in already matches this. Watch this one.` });
  }
  return out;
}

/** Minutes the victims' money stayed: from each payment that brought victims' money into the account (a victim's own
 *  payment, or a move carrying traced victims' money) to the next payment out, from its own statement (in order).
 *  The mule-score model reads the account's whole 30-day statement; this reads only the victims' money in it. */
export function statementDwell(account: string): number[] {
  const tr = model().trace;
  const victimPay = new Set(W.complaints.map((k) => k.txnId));
  const carried = new Set(tr.flows.filter((f) => f.to === account && Object.values(f.taint).some((p) => p > 0)).map((f) => f.txnId));
  const ins = W.txns.filter((t) => t.to === account && (victimPay.has(t.id) || carried.has(t.id))).sort((a, b) => a.at - b.at);
  const outs = W.txns.filter((t) => t.from === account).sort((a, b) => a.at - b.at);
  return ins.map((t) => outs.find((o) => o.at >= t.at)).map((o, i) => (o ? Math.round((o.at - ins[i]!.at) / 60_000) : null)).filter((x): x is number => x !== null);
}
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]!; };
const minsList = (xs: number[]) => { const s = xs.slice(0, 4).map((x) => (x >= 120 ? `${Math.round(x / 60)} h` : `${x} min`)); return s.length > 1 ? `${s.slice(0, -1).join(", ")} and ${s.at(-1)}` : s[0] ?? ""; };
/**
 * A model clue checked against what the victims' money did on the account's own statement before it is shown. The
 * model's dwell clue describes all the money over 30 days; when the victims' money behaved the other way (the account
 * usually keeps money, but the victims' money left within the hour), the clue would mislead a reviewer. Returns what
 * the statement shows when it disproves the clue for the victims' money, or null. A disproved clue is shown struck
 * through, can't be cited, and the account goes to her own call whatever its score.
 */
export function clueClash(account: string, clue: string): string | null {
  const stays = clue.match(/stays a long time \((\d+) minutes or more\)/i);
  const leaves = clue.match(/left within (\d+) minutes of arriving/i);
  if (!stays && !leaves) return null;
  const dw = statementDwell(account);
  if (!dw.length) return null;
  const med = median(dw);
  if (stays && med < Number(stays[1]) / 2) return `Statement: victims' money left after ${minsList(dw)}${dw.length > 4 ? ` (half within ${med >= 120 ? `${Math.round(med / 60)} h` : `${med} min`})` : ""}.`;
  if (leaves && med > 2 * Number(leaves[1])) return `Statement: victims' money stayed ${minsList(dw)}${dw.length > 4 ? ` (half over ${med >= 120 ? `${Math.round(med / 60)} h` : `${med} min`})` : ""}.`;
  return null;
}
/** Every model clue on an account that its own statement disproves, with what the statement shows. */
export function clueClashes(v: AccountView): { clue: string; fact: string }[] {
  const all = [...new Set([...(v.a.score?.reasons ?? []), ...(v.a.score?.why ?? []).map((w) => w.clue)])];
  return all.map((clue) => ({ clue, fact: clueClash(v.a.id, clue) })).filter((x): x is { clue: string; fact: string } => x.fact !== null);
}

export function muleClues(v: AccountView, now: number): string[] {
  const age = (now - v.a.openedAt) / 86_400_000;
  return (v.a.score?.reasons ?? []).filter((r) => {
    if (clueClash(v.a.id, r)) return false;
    if (/current account/i.test(r) && v.a.type !== "CURRENT") return false;
    if (/salary account/i.test(r) && v.a.type !== "SALARY") return false;
    const only = r.match(/opened only (\d+) days/i);
    if (only && (Number(only[1]) > 180 || Math.abs(Number(only[1]) - age) > 30)) return false;
    const long = r.match(/long history \((\d+) days\)/i);
    if (long && age < 365) return false;
    return true;
  }).map(plainClue);
}

/** A rule check that cut the hold down to what is allowed is not a failure of the police request: the request is
 *  still usable, at the smaller amount. Everything else that did not pass is something to fix. */
export const isReduction = (c: { rule: string; ok: boolean; note: string }) => !c.ok && c.rule === "R1" && /Hold reduced/.test(c.note);
export const blocking = (checks: { rule: string; ok: boolean; note: string }[]) => checks.filter((c) => !c.ok && !isReduction(c)).map((c) => c.note);

/** `fri` is DoT's current rating for the account's phone when it changed after a telecom report. */
export function aiView(v: AccountView, now: number, fri?: string): AiView {
  const score = v.a.score?.muleScore ?? null;
  const why = v.a.score?.why ?? [];
  const failed = v.gate.checks.filter((c) => !c.ok).map((c) => c.note);
  if (v.gate.decision === "ROUTE") {
    return { suggest: "SEND_BACK", amount: 0, confidence: 0.95, headline: "The police request can't be used as it is. Send it back with what is missing.", why, rules: failed, clash: null, point: true, basis: "rules", network: networkRules(v, now), clues: muleClues(v, now) };
  }
  if (v.gate.decision === "DENY") {
    return { suggest: "NO_HOLD", amount: 0, confidence: 0.9, headline: "The rules don't allow a hold here.", why, rules: failed, clash: null, point: false, basis: "rules", network: networkRules(v, now), clues: muleClues(v, now) };
  }
  // One verdict, in a fixed order: the rules above, then the money trace. The trace decides hold or not and how much;
  // the mule score only says who the holder probably is, in the same sentence.
  const network = networkRules(v, now);
  const hold = v.suggested >= MIN_HOLD;
  const who = score === null ? "" : v.role === "mule"
    ? ` The mule-score model reads it as a likely mule (${Math.round(score * 100)}/100).`
    : v.role === "shield"
      ? ` The mule-score model reads the holder as likely innocent (${Math.round(score * 100)}/100): hold only this and tell them.`
      : ` The mule-score model is unsure who the holder is (${Math.round(score * 100)}/100).`;
  const headline = hold
    ? `Hold ${inr(v.suggested)}: the trace puts victims' money here.${who}`
    : `Don't hold: the trace finds under ${inr(MIN_HOLD)} of victims' money here. Keep watching.${who}`;
  const clashes: string[] = [];
  const age = now - v.a.openedAt;
  if (score !== null && score >= 0.5 && age > YEAR) clashes.push(`${score >= 0.8 ? "High mule score" : "The mule score leans mule"}, but the account is ${Math.floor(age / YEAR)} year${age >= 2 * YEAR ? "s" : ""} old. Mule accounts are usually new.`);
  const friNow = fri ?? v.phone?.fri;
  const raised = fri !== undefined && fri !== v.phone?.fri;
  if (score !== null && score < 0.5 && friNow === "VERY_HIGH") clashes.push("Low mule score, but the phone's fraud-risk rating is Very High.");
  if (score !== null && score >= 0.5 && friNow === "LOW") clashes.push(`${score >= 0.8 ? "High mule score" : "The mule score leans mule"}, but the phone's fraud-risk rating is Low.`);
  if (score !== null && score >= 0.2 && score < 0.8) clashes.push(`The mule-score model is unsure (${Math.round(score * 100)}/100).`);
  const swap = v.phone?.swappedAt, first = firstVictimIn(v.a.id);
  if (swap && first && swap <= first && first - swap < 30 * 86_400_000) clashes.push("The SIM was swapped just before the money arrived: the real owner may have lost control of the account.");
  const clash = clashes.length ? clashes.join(" ") : null;
  // How sure the draft is comes from the trace alone: a direct or mostly-complaint account is surest. Clashes about
  // who the holder is (mule score, account age, risk rating, a SIM swap) are shown as doubts, and send the row to a
  // person, but they don't change how sure the trace is.
  const confidence = network.some((r) => r.id === "direct" || r.id === "traces") ? 0.92 : hold ? 0.85 : 0.8;
  // A rating raised by DoT after a telecom report agrees with a high mule score: the AI is surer.
  const sure = raised && score !== null && score >= 0.5 ? Math.min(0.97, confidence + 0.05) : confidence;
  const update = raised ? `DoT raised this phone's fraud-risk rating to ${friNow === "HIGH" ? "High" : friNow} after Telco-A's report.` : null;
  return { suggest: hold ? "HOLD" : "NO_HOLD", amount: hold ? v.suggested : 0, confidence: sure, headline, why, rules: failed, clash, point: clash !== null, update, basis: "trace", network, clues: muleClues(v, now) };
}
