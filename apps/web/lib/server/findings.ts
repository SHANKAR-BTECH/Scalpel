/**
 * Vikram's findings on one hold, and what the record says. He writes his findings from the neutral evidence and
 * locks them on the server; only then does the rule-based assistant compare them with the record, and it names only
 * where the two disagree. It never tells him what to decide.
 */
import { model, policyNow, W } from "./world";
import type { Desk } from "./desk";
import type { AccountView } from "./world";
import { liveAccount } from "./live";
import { fairAccount } from "./money";
import { blocking } from "./judge";
const magistrateHours = () => policyNow(W.now).requisition.magistrate_intimation_hours;

/** s.106(3) BNSS: when the magistrate must be told, and whether that time has passed with no proof, at `now`. */
export function magistrateState(v: AccountView, now: number) {
  const rq = v.request;
  const due = (rq.signedAt ?? rq.receivedAt) + magistrateHours() * 3_600_000;
  const late = rq.magistrateIntimatedAt ? rq.magistrateIntimatedAt > due : now > due;
  return { due, late, told: Boolean(rq.magistrateIntimatedAt) };
}

export type PathVerdict = "reaches" | "broken";
export type AmountVerdict = "within" | "too-much";
export type PoliceVerdict = "usable" | "not-usable";
export const MISSING = ["Not signed", "Magistrate not told", "Asks for the whole account", "Other"] as const;

export interface Findings {
  path: PathVerdict; weakStep: string | null; why: string;
  amount: AmountVerdict; carveOut: boolean;
  police: PoliceVerdict; missing: string[];
}

/** Clean and check what the form sent. Throws a plain sentence when something is missing. */
export function cleanFindings(raw: Record<string, unknown>, steps: string[]): Findings {
  const s = (k: string) => String(raw[k] ?? "").trim();
  const path = s("path"), amount = s("amount"), police = s("police"), carve = s("carveOut");
  if (path !== "reaches" && path !== "broken") throw new Error("Money path: say whether it reaches a victim's payment.");
  const weakStep = s("weakStep") || null;
  if (path === "broken" && (!weakStep || !steps.includes(weakStep))) throw new Error("Money path: pick the step that doesn't hold.");
  if (path === "broken" && s("why").length < 5) throw new Error("Money path: say in a few words why that step doesn't hold.");
  if (amount !== "within" && amount !== "too-much") throw new Error("Amount: say whether the hold stays within the victims' money.");
  if (carve !== "yes" && carve !== "no") throw new Error("Amount: say whether the holder needs a carve-out.");
  if (police !== "usable" && police !== "not-usable") throw new Error("Police request: say whether it is usable as it stands.");
  const missing = (Array.isArray(raw.missing) ? raw.missing : []).map(String).filter((x) => (MISSING as readonly string[]).includes(x));
  if (police === "not-usable" && !missing.length) throw new Error("Police request: tick what is missing.");
  return { path, weakStep: path === "broken" ? weakStep : null, why: s("why").slice(0, 300), amount, carveOut: carve === "yes", police, missing: police === "not-usable" ? missing : [] };
}

/** His findings say the hold has a problem somewhere. */
export const findsProblem = (f: Findings) => f.path === "broken" || f.amount === "too-much" || f.carveOut || f.police === "not-usable";

export interface RecordView { pathOk: boolean; firstFrom: string; within: boolean; traced: number; hold: number; carve: boolean; income: string | null; usable: boolean; failed: string[]; signed: boolean; magistrate: boolean;
  /** The request's own defect when the bank holds on its own grounds anyway (null when the request is in order). */
  defect?: string | null;
  /** When the police had to tell the magistrate by (24 hours after signing), and whether that has passed with no proof. */
  magistrateDue: number; magistrateLate: boolean;
  /** Scalpel's fair-share figure, when a mule call (on this account or upstream) moved the hold's trace (null otherwise). */
  fair?: number | null;
  /** The move came from mule calls on other accounts upstream, not one on this account. */
  upstream?: boolean }

/** What the record holds for this proposal, worked out on the server. */
export function recordView(d: Desk, pid: string, path: { from: string; kind: string }[]): RecordView | null {
  const p = d.proposals.find((x) => x.pid === pid);
  if (!p) return null;
  // The officer's live trace (her confirmed payments, minus moves she ruled out) is the figure every screen uses.
  const v = liveAccount(d.trails, p.caseId, p.account);
  const first = path[0];
  const pathOk = Boolean(first && first.kind === "payment" && W.victims.some((x) => `EXT-${x.id}` === first.from));
  const before = (v.a as typeof v.a & { before?: { kind: string; text: string; monthly?: number } }).before;
  const salary = W.txns.some((t) => t.to === p.account && t.from === "EXT-EMPLOYER");
  const income = before?.kind === "pension" ? before.text : salary ? "Salary credits from an employer come into this account." : null;
  const within = p.amount <= v.traced + 100;
  // s.106(3) BNSS: the police report a seizure to the magistrate forthwith (the policy allows 24 hours). The world's
  // rule check ran when the request arrived; the demo clock moves on, so look again now.
  const rq = v.request;
  const { due: magistrateDue, late: magistrateLate } = magistrateState(v, d.now);
  const failed = blocking(v.gate.checks);
  if (magistrateLate) failed.unshift(rq.magistrateIntimatedAt ? "The magistrate was told more than 24 hours after the seizure (s.106(3) BNSS: report forthwith)" : "No proof the magistrate was told within 24 hours (s.106(3) BNSS: report forthwith)");
  return {
    pathOk, firstFrom: first?.from ?? "", within, traced: v.traced, hold: p.amount, carve: Boolean(income) && !within, income,
    usable: v.gate.decision !== "ROUTE" && v.gate.decision !== "DENY" && !magistrateLate, failed,
    signed: v.request.signed, magistrate: Boolean(v.request.magistrateIntimatedAt), magistrateDue, magistrateLate,
    defect: v.req.status === "VALID" ? null : v.req.findings.find((f) => !f.ok)?.message ?? "a defect",
    // The hold's trace differs from Scalpel's fair share whenever a mule call moved it: on this account, or upstream.
    ...(() => { const f = fairAccount(d, p.caseId, p.account).traced; return { fair: f !== v.traced ? f : null, upstream: d.trails.get(p.caseId)?.calls?.[p.account]?.role !== "mule" }; })(),
  };
}

/** A hold the record shows has a problem (for the scorecard and the seeded traps). */
export const recordProblem = (r: RecordView) => !r.pathOk || !r.within || r.carve || !r.usable;

/** Only where the record disagrees with him. Facts, not a verdict. */
export function disagreements(f: Findings, r: RecordView, fmt: (n: number) => string): { area: string; text: string }[] {
  const out: { area: string; text: string }[] = [];
  if (f.path === "reaches" && !r.pathOk) out.push({ area: "Money path", text: `You found the path reaches a victim's payment. The first step on the officer's trail is a credit from ${r.firstFrom.startsWith("EXT-EMPLOYER") ? "an employer (salary)" : "someone who is not a complainant"}, not from any victim on this case.` });
  if (f.path === "broken" && r.pathOk) out.push({ area: "Money path", text: "You found a broken step. The record traces this account back to a complainant's payment, step by step." });
  if (f.amount === "within" && !r.within) out.push({ area: "Amount", text: `You found the hold within the victims' money. The rules engine's trace puts victims' money here at ${fmt(r.traced)}; the hold is ${fmt(r.hold)}.` });
  if (f.amount === "too-much" && r.within) out.push({ area: "Amount", text: `You found the hold too large. The rules engine's trace puts victims' money here at ${fmt(r.traced)}; the hold is ${fmt(r.hold)}.` });
  if (!f.carveOut && r.carve) out.push({ area: "Carve-out", text: `You found no carve-out needed. ${r.income} The hold goes beyond the traced victims' money, so it would catch that income.` });
  if (f.carveOut && !r.carve) out.push({ area: "Carve-out", text: r.income ? "You asked for a carve-out. The hold stays within the traced victims' money, so it does not reach the holder's own income." : "You asked for a carve-out. The record shows no regular pension or salary into this account." });
  if (f.police === "usable" && !r.usable) out.push({ area: "Police request", text: `You found the request usable. The rule checks fail on: ${r.failed.join("; ") || "the request as it stands"}.` });
  if (f.police === "not-usable" && r.usable) out.push({ area: "Police request", text: `You found the request not usable. The rule checks pass (signed: ${r.signed ? "yes" : "no"}, magistrate told: ${r.magistrate ? "yes" : "not yet"}).` });
  return out;
}

/** The four seeded holds waiting for Vikram at reset. Each is marked "demo seed" in the record. */
export const TRAPS = ["clean", "pension", "salary", "police"] as const;
export type Trap = (typeof TRAPS)[number];
export const TRAP_LABEL: Record<Trap, string> = {
  clean: "Clean hold (sending it back is the mistake)", pension: "Pension over-hold", salary: "Salary pinned as victims' money", police: "Police request not usable",
};
/** Fixed cycle: each reset moves the order on by one, so runs differ but stay predictable. */
export const trapOrder = (rotation: number): Trap[] => TRAPS.map((_, i) => TRAPS[(i + rotation) % TRAPS.length]!);
