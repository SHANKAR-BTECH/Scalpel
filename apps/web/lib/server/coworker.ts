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
import { liveCase, type LiveCase } from "./live";
import { magistrateState } from "./findings";

export const AGREE_REASONS = ["The payments match the draft", "Score and history fit the draft", "Police request checks out"] as const;

export interface Evidence { id: string; at: number; from: string; amount: number; kind: "victim" | "move" | "salary" | "pension" }
export interface DraftRow {
  account: string; name: string; sub: string; hop: number | null;
  choice: Choice; amount: number; strong: boolean; headline: string;
  why: string[]; clash: string | null; rules: string[];
  /** Named money-network rules that fired (one of them may be "Early warning"). */
  network: string[];
  /** How sure the one verdict is (0-1), and what Scalpel says it is unsure of. */
  sure: number; unsure: string[];
  /** Why Scalpel wants her eye on this row; null if it is sure. */
  flag: string | null;
  /** The assumption this draft leans on, so one correction can ripple to the other rows that share it. */
  lean: "salary" | null;
  /** What the trace alone says this row may hold (the figure a correction of the lean goes back to). */
  fix: number;
  /** She must review it before sending: flagged, sent back, or the random sure row. */
  must: boolean; spot: boolean;
  traced: number; balance: number; asked: string; score: number | null;
  evidence: Evidence[];
  returned: { by: string; note: string } | null;
  /** Which lane of the board: Scalpel holds, needs her, or doesn't hold. */
  lane: "hold" | "you" | "none";
  /** One plain line on why, for the box. */
  why1: string;
  /** Scalpel's doubt in one sentence (null when sure). */
  doubt: string | null;
  /** The hold as a sum, for this case's victims: money that came in, moved on, still here. */
  sum: { inn: number; moved: number; here: number; other: number };
  /** The figure she types from the evidence to unlock Agree: victims' money still here, whole rupees. */
  proof: number;
  /** The most this account may hold: victims' money here, within what the police asked. */
  cap: number;
}

/** The live trace behind a Scalpel trail (her confirmed payments, minus arrows she ruled out). Null for a hand-built trail. */
export function liveOf(d: Desk, caseId: string): LiveCase | null {
  const tr = d.trails.get(caseId);
  if (!tr || tr.source !== "scalpel") return null;
  return liveCase(caseId, tr.leftOut ?? [], tr.cuts ?? []);
}

const txById = new Map(W.txns.map((t) => [t.id, t]));
const salaryIn = (a: string) => W.txns.filter((t) => t.to === a && t.from === "EXT-EMPLOYER");
const pensionIn = (a: string) => W.txns.filter((t) => t.to === a && t.from === "EXT-PENSION");

/** The latest salary credit into an account, which Scalpel's blind spot keeps out of a hold. */
export function latestSalary(a: string) {
  const s = salaryIn(a).sort((x, y) => y.at - x.at)[0];
  return s ? { id: s.id, amount: s.amount } : null;
}
/** The known blind spot: on a salaried account Scalpel keeps the latest salary credit out of the hold "so the holder
 *  can live". The trace already shares every payment out pro rata between the victims and the holder's own money,
 *  so this counts the salary twice and holds too little. Server only. */
export function blindSpot(v: AccountView): boolean {
  return v.suggested > 0 && salaryIn(v.a.id).length > 0 && v.gate.decision !== "ROUTE" && v.gate.decision !== "DENY";
}

// ---- What Scalpel learns from people ----

/** How many times people caught each of Scalpel's two known blind spots. After LEARN_AFTER catches it stops making
 *  that mistake and says so. Only people's catches count (seeded work never does). */
export const LEARN_AFTER = 2;
export interface Lessons { salary: number; police: number }
/** Scalpel's mistakes and people's catches, counted one way everywhere: an officer's plan counts once however many
 *  rows it corrected, and a supervisor's review counts once per check. Assure and the learning panel both use this. */
export function catchesOf(d: Desk) {
  const human = (by: string) => !by.startsWith("system");
  const plan = (x: { caseId: string; by: string }) => `${x.caseId}|${x.by}`;
  const decs = d.decisions.filter((x) => human(x.by));
  const officer = { wrong: new Set(decs.filter((x) => x.draftWrong).map(plan)).size, caught: new Set(decs.filter((x) => x.draftWrong && x.caught).map(plan)).size };
  const reviews = [...d.findings.values()].filter((f) => human(f.by));
  const supervisor = { wrong: reviews.reduce((n, f) => n + (f.aiWrong?.length ?? 0), 0), caught: reviews.reduce((n, f) => n + (f.caught?.length ?? 0), 0) };
  const path = reviews.filter((f) => f.caught?.includes("path")).length, police = reviews.filter((f) => f.caught?.includes("police")).length;
  return { officer, supervisor, salary: officer.caught + path, police };
}

export function lessonsOf(d: Desk): Lessons {
  const c = catchesOf(d);
  return { salary: c.salary, police: c.police };
}
export const learned = (n: number) => n >= LEARN_AFTER;

/** What Scalpel has learned, and how often people overrule each kind of draft, for the pages to show. */
export function learningView(d: Desk) {
  const L = lessonsOf(d);
  const lessons = [
    { id: "salary", title: "Salary credits don't decide whose money it is", caught: L.salary, learned: learned(L.salary),
      now: learned(L.salary) ? "Now I go by the trace on salaried accounts, and flag them for a look." : `I still keep the latest salary out of a hold, and pass a money trail that starts at an employer. ${LEARN_AFTER - L.salary} more catch${LEARN_AFTER - L.salary === 1 ? "" : "es"} and I stop.` },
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
    return { ai, choice: ai.suggest, amount: ai.suggest === "HOLD" ? ai.amount : 0, headline: `Salary comes in here too. The trace already keeps the holder's own money out, so I no longer take the salary off again: people caught me on it. Draft: hold the victims' money, ${inr(ai.amount)}.`, wrong: false, learnt: true, carve: null };
  }
  if (blindSpot(v) && ai.suggest === "HOLD") {
    const sal = latestSalary(v.a.id)!;
    const left = Math.max(0, ai.amount - sal.amount);
    if (left < 1000_00) return { ai, choice: "NO_HOLD" as Choice, amount: 0, headline: `Salary comes in here (latest ${inr(sal.amount)}, ${sal.id}). Kept out of a hold, the victims' money left is too small to hold. Draft: don't hold, keep watching.`, wrong: true, learnt: false, carve: sal };
    return { ai, choice: "HOLD" as Choice, amount: left, headline: `Hold ${inr(left)}: the victims' money here, less the latest salary (${inr(sal.amount)}, ${sal.id}) so the holder can live.`, wrong: true, learnt: false, carve: sal };
  }
  return { ai, choice: ai.suggest, amount: ai.suggest === "HOLD" ? ai.amount : 0, headline: ai.headline, wrong: false, learnt: false, carve: null };
}

function shareOf(caseId: string) {
  const c = model().cases.find((x) => x.id === caseId)!;
  const vs = new Set(c.complaints.map((x) => x.victim));
  return (taint: Record<string, number>) => Object.entries(taint).reduce((s, [k, p]) => s + (vs.has(k) ? p : 0), 0);
}

function evidenceFor(v: AccountView, caseId: string, flows = model().trace.flows): Evidence[] {
  const m = model();
  const c = m.cases.find((x) => x.id === caseId)!;
  const share = shareOf(caseId);
  const fromVictims: Evidence[] = c.complaints.map((x) => txById.get(x.txnId)).filter((t) => t && t.to === v.a.id)
    .map((t) => ({ id: t!.id, at: t!.at, from: party(t!.from).name, amount: t!.amount, kind: "victim" as const }));
  const moves: Evidence[] = flows.filter((f) => f.to === v.a.id && share(f.taint) >= 100_00).map((f) => {
    const t = txById.get(f.txnId)!;
    return { id: t.id, at: t.at, from: party(t.from).name, amount: t.amount, kind: "move" as const };
  });
  const own: Evidence[] = [
    ...salaryIn(v.a.id).map((t) => ({ id: t.id, at: t.at, from: "Employer (salary)", amount: t.amount, kind: "salary" as const })),
    ...pensionIn(v.a.id).map((t) => ({ id: t.id, at: t.at, from: "State pension office", amount: t.amount, kind: "pension" as const })),
  ];
  const seen = new Set<string>();
  const money = [...fromVictims, ...moves].filter((e) => !seen.has(e.id) && seen.add(e.id));
  // The 4 biggest payments that brought victims' money here, shown in time order (Ask cites these same ids).
  return [...money.sort((a, b) => b.amount - a.amount).slice(0, 4).sort((a, b) => a.at - b.at), ...own.sort((a, b) => a.at - b.at).slice(-3)];
}

const YEAR = 365 * 86_400_000;

function oneLine(choice: Choice, amount: number, v: AccountView, clues: string[], carve: { amount: number } | null): string {
  if (choice === "SEND_BACK") return "The police request can't be used as it stands.";
  if (choice === "NO_HOLD") return v.traced < 1000_00 ? "Too little victims' money left to hold." : carve ? "Salary comes in; after keeping it out, too little is left." : "Looks like an ordinary account the money passed through.";
  const hop = v.hop === 1 ? "Victims paid in directly" : `Victims' money arrived ${v.hop ?? "several"} steps from the victims`;
  return `${hop}; ${carve ? "latest salary kept out" : clues[0] ? clues[0].charAt(0).toLowerCase() + clues[0].slice(1) : `${inr(amount)} still here`}.`;
}

function sumOf(v: AccountView, lv: LiveCase | null, vs: Set<string>) {
  const t = lv?.tr.accounts[v.a.id];
  const share = (x: Record<string, number>) => Object.entries(x).reduce((s, [k, p]) => s + (vs.has(k) ? p : 0), 0);
  const here = t ? share(t.taint) : share(v.victimShares);
  const inn = t ? t.receivedTaint : v.received;
  return { inn, moved: Math.max(0, inn - here), here, other: Math.max(0, v.traced - here) };
}
const TYPE: Record<string, string> = { CURRENT: "Current", SALARY: "Salary", SAVINGS: "Savings" };

/** Scalpel's draft plan for one case: every undecided account her saved trail reaches with ₹1,000 or more. */
export function draftPlan(d: Desk, caseId: string, returnedBy: (id: string) => string): DraftRow[] {
  const m = model();
  const c = m.cases.find((x) => x.id === caseId);
  const tr = d.trails.get(caseId);
  if (!c || !tr) return [];
  const reach = new Set(tr.reached);
  const L = lessonsOf(d);
  const lv = liveOf(d, caseId);
  const viewOf = (a: string) => lv?.views.get(a) ?? m.accounts.get(a)!;
  const vs = new Set(c.complaints.map((k) => k.victim));
  const accts = [...new Set([...c.accounts, ...(lv?.view.accounts ?? [])])].filter((a) => reach.has(a)).map(viewOf)
    .filter((v) => v.traced >= 1000_00 && !d.decisionByAccount.has(v.a.id) && !d.holdByAccount.has(v.a.id) && !d.pendingByAccount.has(v.a.id))
    .sort((a, b) => (a.hop ?? 9) - (b.hop ?? 9) || b.traced - a.traced);
  const rows: DraftRow[] = accts.map((v) => {
    const band = d.fri.get(v.phone?.msisdn ?? "")?.band;
    const dr = draftOf(v, d.now, band, learned(L.salary));
    const ai = dr.ai;
    const score = v.a.score?.muleScore ?? null;
    const asked = "amount" in v.asked ? inr(v.asked.amount) : "the whole account";
    const ev = evidenceFor(v, caseId, lv?.tr.flows);
    const back = d.returned.get(v.a.id);
    const swap = ai.clash?.includes("SIM was swapped") ?? false;
    const flag = back?.signoff ? `Sent back by ${returnedBy(back.signoff.by)}: "${back.signoff.note}"`
      : dr.wrong ? `Salary comes in here. I kept the latest salary (${inr(dr.carve!.amount)}, ${dr.carve!.id}) out of the hold.`
      : dr.learnt ? `I changed how I read salary after ${L.salary} catches by people. Check that the trace backs this hold.`
      : dr.choice === "HOLD" && magistrateState(v, d.now).late ? "The police haven't shown the magistrate was told within 24 hours. Vikram's brief will flag it; ask the police for proof."
      : score !== null && score >= 0.2 && score < 0.8 ? `The mule-score model is unsure (${Math.round(score * 100)}/100). Check the payments.`
      : swap ? "The SIM was swapped just before the money arrived. The real owner may have lost control of this account."
      : null;
    const age = d.now - v.a.openedAt;
    const sure = dr.wrong ? Math.min(ai.confidence, 0.7) : ai.confidence;
    const unsure = [
      ...(dr.carve ? [`whether keeping the latest salary (${inr(dr.carve.amount)}) out is right: the trace may already keep the holder's own money out`] : []),
      ...(ai.clash ? [ai.clash] : []),
      ...(score !== null && score >= 0.2 && score < 0.8 && !ai.clash ? [`who the holder is: the mule-score model is unsure (${Math.round(score * 100)}/100)`] : []),
      ...(magistrateState(v, d.now).late ? ["whether the magistrate was told within 24 hours"] : []),
    ];
    return {
      account: v.a.id, name: holderName(v.a), hop: v.hop,
      sub: `${TYPE[v.a.type] ?? v.a.type}, ${v.a.holder.city}, opened ${age > YEAR ? `${Math.floor(age / YEAR)} yr ago` : `${Math.max(1, Math.round(age / 86_400_000))} days ago`}`,
      // "Strong" comes from the same verdict as the sentence: sure, unflagged, and not leaning on the salary carve-out.
      choice: dr.choice, amount: dr.amount, strong: flag === null && !dr.wrong && !ai.clash && ai.confidence >= 0.85,
      headline: dr.headline, why: ai.clues ?? [], clash: ai.clash, rules: magistrateState(v, d.now).late ? ["No proof yet that the magistrate was told within 24 hours of the seizure.", ...ai.rules] : ai.rules, network: (ai.network ?? []).map((x) => x.label),
      sure, unsure,
      flag, lean: dr.wrong ? "salary" : null, fix: dr.ai.suggest === "HOLD" ? dr.ai.amount : 0, must: false, spot: false, traced: v.traced, balance: v.balance, asked, score,
      evidence: ev,
      returned: back?.signoff ? { by: returnedBy(back.signoff.by), note: back.signoff.note } : null,
      lane: "none", why1: oneLine(dr.choice, dr.amount, v, ai.clues ?? [], dr.carve), doubt: flag ?? (unsure[0] ? `I'm unsure of ${unsure[0]}.` : null),
      sum: sumOf(v, lv, vs), proof: Math.floor(v.traced / 100) * 100, cap: ai.amount,
    };
  });
  // Scalpel doesn't know its carve-out is wrong: it asks for her eye only on the biggest one (it moves the most
  // money) and is sure of the rest. Her correction there is what can ripple to the others.
  const leans = rows.filter((r) => r.lean === "salary").sort((a, b) => b.fix - a.fix);
  for (const r of leans.slice(1)) if (r.flag?.startsWith("Salary comes in here")) r.flag = null;
  // At most three flagged rows (sent back first, then the carve-out, then the rest), plus one sure row at random.
  const order = (r: DraftRow) => (r.returned ? 0 : r.lean ? 1 : 2);
  rows.filter((r) => r.flag).sort((a, b) => order(a) - order(b)).forEach((r, i) => { if (i < 3 || r.returned) r.must = true; else r.flag = null; });
  const sure = rows.filter((r) => !r.must).sort((a, b) => a.account.localeCompare(b.account));
  if (sure.length) {
    // The random pick stays put when she rules an arrow out (the trail's version changes, the case doesn't).
    const k = parseInt(createHash("sha256").update(`${caseId}:${tr.leftOut?.join(",") ?? ""}`).digest("hex").slice(0, 8), 16) % sure.length;
    sure[k]!.must = true; sure[k]!.spot = true;
  }
  for (const r of rows) r.lane = r.must ? "you" : r.choice === "HOLD" ? "hold" : "none";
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
    amount: `Hold ${inr(r.hold)} · victims' money here ${inr(r.traced)}`,
    income: `${r.income ?? "No regular salary or pension comes into this account."} Left to use after the hold: ${inr(left)}.`,
    police: `${police.issuer} · signed: ${r.signed ? "yes" : "no"} · magistrate told: ${r.magistrate && !r.magistrateLate ? "yes" : r.magistrateLate ? (r.magistrate ? "late, after 24 hours" : "no, 24 hours have passed") : `not yet, due by ${when(r.magistrateDue)}`} · asks for ${police.asked}${r.failed.length && !r.usable ? ` · state court rule check: ${[...r.failed].sort((a, b) => Number(/HC|High Court/.test(b)) - Number(/HC|High Court/.test(a))).join(" ")}` : ""}`,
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
