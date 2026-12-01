/**
 * Scalpel as Priya's co-worker. After the trace, it drafts a call for every account her trail reaches (hold and how
 * much, no hold, or send back), shows the payments behind each draft, and marks the few rows it is least sure of.
 * She reviews those, plus one row picked at random that it was sure of, then sends the plan.
 *
 * It has one known blind spot, written down on Asha's admin page: it reads regular salary credits as a sign of an
 * innocent account. On a high-scoring account with salary coming in, it drafts "don't hold" although the trace puts
 * victims' money there. The evidence it shows makes that visible, so a careful officer catches it.
 */
import { createHash } from "node:crypto";
import { model, holderName, W, type AccountView } from "./world";
import { aiView, type Choice } from "./judge";
import { party } from "./bank";
import { inr, when } from "@/lib/format";
import type { Desk } from "./desk";
import { answersFor, whatIf, type Answer, type WhatIf } from "./ask";
import { magistrateState } from "./findings";

export const AGREE_REASONS = ["The payments match the draft", "Score and history fit the draft", "Police request checks out"] as const;

export interface Evidence { id: string; at: number; from: string; amount: number; kind: "victim" | "move" | "salary" | "pension" }
export interface DraftRow {
  account: string; name: string; sub: string; hop: number | null;
  choice: Choice; amount: number; strong: boolean; headline: string;
  why: string[]; clash: string | null; rules: string[];
  /** Why Scalpel wants her eye on this row; null if it is sure. */
  flag: string | null;
  /** She must review it before sending: flagged, sent back, or the random sure row. */
  must: boolean; spot: boolean;
  traced: number; balance: number; asked: string; score: number | null;
  evidence: Evidence[]; answers: Answer[]; whyBars: { clue: string; push: number }[]; whatIf: WhatIf[];
  returned: { by: string; note: string } | null;
}

const txById = new Map(W.txns.map((t) => [t.id, t]));
const salaryIn = (a: string) => W.txns.filter((t) => t.to === a && t.from === "EXT-EMPLOYER");
const pensionIn = (a: string) => W.txns.filter((t) => t.to === a && t.from === "EXT-PENSION");

/** The known blind spot: regular salary in, high mule score, and it still says "don't hold". Server only. */
export function blindSpot(v: AccountView): boolean {
  const s = v.a.score?.muleScore ?? 0;
  return s >= 0.8 && v.suggested > 0 && salaryIn(v.a.id).length > 0 && v.gate.decision !== "ROUTE" && v.gate.decision !== "DENY";
}

// ---- What Scalpel learns from people ----

/** How many times people caught each of Scalpel's two known blind spots. After LEARN_AFTER catches it stops making
 *  that mistake and says so. Only people's catches count (seeded work never does). */
export const LEARN_AFTER = 2;
export interface Lessons { salary: number; police: number }
export function lessonsOf(d: Desk): Lessons {
  const human = (by: string) => !by.startsWith("system");
  const salary = d.decisions.filter((x) => x.draftWrong && x.caught && human(x.by)).length
    + [...d.findings.values()].filter((f) => human(f.by) && f.caught.includes("path")).length;
  const police = [...d.findings.values()].filter((f) => human(f.by) && f.caught.includes("police")).length;
  return { salary, police };
}
export const learned = (n: number) => n >= LEARN_AFTER;

/** What Scalpel has learned, and how often people overrule each kind of draft, for the pages to show. */
export function learningView(d: Desk) {
  const L = lessonsOf(d);
  const lessons = [
    { id: "salary", title: "Salary credits don't decide whose money it is", caught: L.salary, learned: learned(L.salary),
      now: learned(L.salary) ? "Now I go by the trace on salaried accounts, and flag them for a look." : `I still let salary decide: no hold on a salaried account, and a money trail that starts at an employer passes. ${LEARN_AFTER - L.salary} more catch${LEARN_AFTER - L.salary === 1 ? "" : "es"} and I stop.` },
    { id: "police", title: "A signed police request can still break the state's court rule", caught: L.police, learned: learned(L.police),
      now: learned(L.police) ? "Now I check the state court rule, not just the signature." : `I still pass a signed request. ${LEARN_AFTER - L.police} more catch${LEARN_AFTER - L.police === 1 ? "" : "es"} and I stop.` },
  ];
  const drafted = d.decisions.filter((x) => x.draft && !x.by.startsWith("system"));
  const kinds = (["HOLD", "NO_HOLD", "SEND_BACK"] as Choice[]).map((c) => {
    const mine = drafted.filter((x) => x.draft!.choice === c);
    return { choice: c, drafts: mine.length, overruled: mine.filter((x) => x.choice !== c || (c === "HOLD" && x.amount !== x.draft!.amount)).length };
  }).filter((k) => k.drafts > 0);
  return { lessons, kinds };
}

/** What Scalpel drafts for one account. `learnedSalary`: people have caught the salary blind spot often enough. */
export function draftOf(v: AccountView, now: number, band?: string, learnedSalary = false) {
  const ai = aiView(v, now, band);
  if (blindSpot(v) && learnedSalary) {
    return { ai, choice: ai.suggest, amount: ai.suggest === "HOLD" ? ai.amount : 0, headline: `Salary comes in here too, but I no longer read that as innocent: people caught me on it. Draft: hold the victims' money, ${inr(ai.amount)}.`, wrong: false, learnt: true };
  }
  if (blindSpot(v)) {
    return { ai, choice: "NO_HOLD" as Choice, amount: 0, headline: "Regular salary comes in here, so this reads like a working person's account. Draft: don't hold, keep watching.", wrong: true, learnt: false };
  }
  return { ai, choice: ai.suggest, amount: ai.suggest === "HOLD" ? ai.amount : 0, headline: ai.headline, wrong: false, learnt: false };
}

function shareOf(caseId: string) {
  const c = model().cases.find((x) => x.id === caseId)!;
  const vs = new Set(c.complaints.map((x) => x.victim));
  return (taint: Record<string, number>) => Object.entries(taint).reduce((s, [k, p]) => s + (vs.has(k) ? p : 0), 0);
}

function evidenceFor(v: AccountView, caseId: string): Evidence[] {
  const m = model();
  const c = m.cases.find((x) => x.id === caseId)!;
  const share = shareOf(caseId);
  const fromVictims: Evidence[] = c.complaints.map((x) => txById.get(x.txnId)).filter((t) => t && t.to === v.a.id)
    .map((t) => ({ id: t!.id, at: t!.at, from: party(t!.from).name, amount: t!.amount, kind: "victim" as const }));
  const moves: Evidence[] = m.trace.flows.filter((f) => f.to === v.a.id && share(f.taint) >= 100_00).map((f) => {
    const t = txById.get(f.txnId)!;
    return { id: t.id, at: t.at, from: party(t.from).name, amount: t.amount, kind: "move" as const };
  });
  const own: Evidence[] = [
    ...salaryIn(v.a.id).map((t) => ({ id: t.id, at: t.at, from: "Employer (salary)", amount: t.amount, kind: "salary" as const })),
    ...pensionIn(v.a.id).map((t) => ({ id: t.id, at: t.at, from: "State pension office", amount: t.amount, kind: "pension" as const })),
  ];
  const seen = new Set<string>();
  const money = [...fromVictims, ...moves].filter((e) => !seen.has(e.id) && seen.add(e.id));
  return [...money.sort((a, b) => b.amount - a.amount).slice(0, 4), ...own.sort((a, b) => b.at - a.at).slice(0, 3)];
}

const YEAR = 365 * 86_400_000;
const TYPE: Record<string, string> = { CURRENT: "Current", SALARY: "Salary", SAVINGS: "Savings" };

/** Scalpel's draft plan for one case: every undecided account her saved trail reaches with ₹1,000 or more. */
export function draftPlan(d: Desk, caseId: string, returnedBy: (id: string) => string): DraftRow[] {
  const m = model();
  const c = m.cases.find((x) => x.id === caseId);
  const tr = d.trails.get(caseId);
  if (!c || !tr) return [];
  const reach = new Set(tr.reached);
  const L = lessonsOf(d);
  const accts = c.accounts.filter((a) => reach.has(a)).map((a) => m.accounts.get(a)!)
    .filter((v) => v.traced >= 1000_00 && !d.decisionByAccount.has(v.a.id) && !d.holdByAccount.has(v.a.id) && !d.pendingByAccount.has(v.a.id))
    .sort((a, b) => (a.hop ?? 9) - (b.hop ?? 9) || b.traced - a.traced);
  const rows: DraftRow[] = accts.map((v) => {
    const band = d.fri.get(v.phone?.msisdn ?? "")?.band;
    const dr = draftOf(v, d.now, band, learned(L.salary));
    const ai = dr.ai;
    const score = v.a.score?.muleScore ?? null;
    const asked = "amount" in v.asked ? inr(v.asked.amount) : "the whole account";
    const ev = evidenceFor(v, caseId);
    const back = d.returned.get(v.a.id);
    const swap = ai.clash?.includes("SIM was swapped") ?? false;
    const flag = back?.signoff ? `Sent back by ${returnedBy(back.signoff.by)}: "${back.signoff.note}"`
      : dr.wrong ? `My draft goes against my own score (${score === null ? "no score" : `${Math.round(score * 100)}/100`}) and the trace (${inr(v.traced)} of victims' money here): I leaned on the salary credits. Check them.`
      : dr.learnt ? `I changed how I read salary after ${L.salary} catches by people. Check that the trace backs this hold.`
      : dr.choice === "HOLD" && magistrateState(v, d.now).late ? "The police haven't shown the magistrate was told within 24 hours. Vikram's brief will flag it; ask the police for proof."
      : score !== null && score >= 0.2 && score < 0.8 ? `The mule-score model is unsure (${Math.round(score * 100)}/100). Check the payments.`
      : swap ? "The SIM was swapped just before the money arrived. The real owner may have lost control of this account."
      : null;
    const age = d.now - v.a.openedAt;
    return {
      account: v.a.id, name: holderName(v.a), hop: v.hop,
      sub: `${TYPE[v.a.type] ?? v.a.type}, ${v.a.holder.city}, opened ${age > YEAR ? `${Math.floor(age / YEAR)} yr ago` : `${Math.max(1, Math.round(age / 86_400_000))} days ago`}`,
      choice: dr.choice, amount: dr.amount, strong: flag === null && (score === null || score >= 0.8 || score < 0.2),
      headline: dr.headline, why: v.a.score?.reasons ?? [], clash: ai.clash, rules: ai.rules,
      flag, must: false, spot: false, traced: v.traced, balance: v.balance, asked, score,
      evidence: ev, answers: answersFor(v, caseId, dr, { now: d.now, lessons: { ...L, after: LEARN_AFTER } }), whyBars: v.a.score?.why ?? [], whatIf: whatIf(v),
      returned: back?.signoff ? { by: returnedBy(back.signoff.by), note: back.signoff.note } : null,
    };
  });
  // At most three flagged rows (sent back first, then the blind spot, then the rest), plus one sure row at random.
  const order = (r: DraftRow) => (r.returned ? 0 : r.flag?.startsWith("I leaned") ? 1 : 2);
  rows.filter((r) => r.flag).sort((a, b) => order(a) - order(b)).forEach((r, i) => { if (i < 3 || r.returned) r.must = true; else r.flag = null; });
  const sure = rows.filter((r) => !r.must).sort((a, b) => a.account.localeCompare(b.account));
  if (sure.length) {
    const k = parseInt(createHash("sha256").update(`${caseId}:${tr.version}:${tr.hash}`).digest("hex").slice(0, 8), 16) % sure.length;
    sure[k]!.must = true; sure[k]!.spot = true;
  }
  return rows;
}

// ---- Vikram's brief ----

export type BriefKey = "path" | "amount" | "income" | "police";
export const BRIEF_KEYS: BriefKey[] = ["path", "amount", "income", "police"];
export const BRIEF_TITLE: Record<BriefKey, string> = { path: "Money path", amount: "Amount", income: "Holder's own income", police: "Police request" };
export interface BriefCheck { key: BriefKey; title: string; pass: boolean; says: string; fact: string; must: boolean; spot: boolean }

/** The record's view, as recordView() works it out (passed in to keep this file free of desk imports). */
export interface BriefRecord { pathOk: boolean; firstFrom: string; within: boolean; traced: number; hold: number; carve: boolean; income: string | null; usable: boolean; failed: string[]; signed: boolean; magistrate: boolean; magistrateDue: number; magistrateLate: boolean }

/** What Scalpel passes or flags. Its two known blind spots (written on Asha's page): it reads a salary credit as an
 *  ordinary transfer, and on a police request it checks the signature, not the state's court rule. Server only. */
function aiPass(k: BriefKey, r: BriefRecord, L: Lessons): boolean {
  if (k === "path") return r.pathOk || (!learned(L.salary) && r.firstFrom === "EXT-EMPLOYER");
  if (k === "amount") return r.within;
  if (k === "income") return !r.carve;
  // Its blind spot: a signed request passes, whatever the state court says (until people have caught it enough).
  // It does check the magistrate (as /legal says).
  return (r.usable || (!learned(L.police) && r.signed)) && !r.magistrateLate;
}
const truth = (k: BriefKey, r: BriefRecord) => (k === "path" ? r.pathOk : k === "amount" ? r.within : k === "income" ? !r.carve : r.usable);
/** Checks where Scalpel's pass/flag is wrong on this hold. Server only: never sent to the page. */
export const aiWrong = (r: BriefRecord, L: Lessons): BriefKey[] => BRIEF_KEYS.filter((k) => aiPass(k, r, L) !== truth(k, r));

export function vikramBrief(pid: string, r: BriefRecord, step: { from: string; to: string; amount: number; id: string } | null, police: { issuer: string; asked: string }, left: number, L: Lessons, changed = false): BriefCheck[] {
  const fact: Record<BriefKey, string> = {
    path: step ? `First step: ${step.from} → ${step.to}, ${inr(step.amount)} (${step.id})` : "No pinned payment leads into this account.",
    amount: `Hold ${inr(r.hold)} · victims' money here ${inr(Math.round(r.traced / 100) * 100)}`,
    income: `${r.income ?? "No regular salary or pension comes into this account."} Left to use after the hold: ${inr(left)}.`,
    police: `${police.issuer} · signed: ${r.signed ? "yes" : "no"} · magistrate told: ${r.magistrate && !r.magistrateLate ? "yes" : r.magistrateLate ? (r.magistrate ? "late, after 24 hours" : "no, 24 hours have passed") : `not yet, due by ${when(r.magistrateDue)}`} · asks for ${police.asked}${r.failed.length && !r.usable ? ` · rule check: ${r.failed[0]}` : ""}`,
  };
  const says: Record<BriefKey, [string, string]> = {
    path: ["The trail reaches a victim's payment, step by step.", "The trail doesn't reach a victim's payment."],
    amount: ["The hold stays within the victims' money traced here.", "The hold is more than the victims' money traced here."],
    income: ["The hold doesn't catch the holder's own income.", "The hold catches the holder's own income: a carve-out is needed."],
    police: ["The request is signed and usable.", "The request can't be used as it stands."],
  };
  const checks = BRIEF_KEYS.map((k) => { const pass = aiPass(k, r, L); return { key: k, title: BRIEF_TITLE[k], pass, says: says[k][pass ? 0 : 1], fact: fact[k], must: !pass || (changed && (k === "path" || k === "amount")), spot: false }; });
  const passed = checks.filter((c) => c.pass);
  if (passed.length) {
    const k = parseInt(createHash("sha256").update(`brief:${pid}`).digest("hex").slice(0, 8), 16) % passed.length;
    passed[k]!.must = true; passed[k]!.spot = true;
  }
  return checks;
}
