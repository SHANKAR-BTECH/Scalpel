/**
 * Scalpel as Priya's co-worker. After the trace, it drafts a call for every account her trail reaches (hold and how
 * much, no hold, or send back), shows the payments behind each draft, and marks the few rows it is least sure of.
 * She reviews those, plus one row picked at random that it was sure of, then sends the plan.
 *
 * Nothing is wrong on purpose. The draft comes from the rules, the money trace and the mule-score model (logistic
 * regression, 17 clues) as they are. Where the model is unsure, or disagrees with the trace or the phone rating, the
 * row goes to her: those are the model's real weak spots.
 */
import { reasonChecks, type CallRole, type ReasonCheck } from "./reasons";
import { createHash } from "node:crypto";
import { model, holderName, W, type AccountView } from "./world";
import { aiView, clueClash, type Choice } from "./judge";
import { party } from "./bank";
import { inr, plainClue, when, shownDiff } from "@/lib/format";
import type { Desk, Decision } from "./desk";
import { liveCase, liveOfTrails, type LiveCase } from "./live";
import { magistrateState } from "./findings";

/** A figure that moves by less than this after another call (rounding, a few rupees of pro-rata) keeps her signature.
 *  Stated policy: Rs 100. The server's send check and the page use the same rule. */
export const RESIGN_TOLERANCE = 100_00;
export const movedPast = (signed: number, now: number) => Math.abs(signed - now) >= RESIGN_TOLERANCE;
/** Small enough to sign with others: a fair share under Rs 10,000 on an ordinary-looking holder (score under 20). */
export const MAG_FLAG = "The police haven't shown the magistrate was told within 24 hours. Vikram's brief will flag it; ask the police for proof.";
export const BATCH_UNDER = 10_000_00;

export const AGREE_REASONS = ["The payments match the draft", "Score and history fit the draft", "Police request checks out"] as const;

export interface Evidence { id: string; at: number; from: string; amount: number; kind: "victim" | "move" | "salary" | "pension" | "out";
  /** The other account's id, when it is one of ours (an arrow she can rule "not scam money"). */
  other?: string; to?: string;
  /** Victims' money in this payment (for "move" and "out" rows). */
  victims?: number }
/** A fact about the holder she can cite. `dir`: which way it points (towards a mule, or towards an ordinary holder). */
export interface Fact { id: string; label: string; dir: "up" | "down" | null;
  /** A model clue the account's own statement disproves: what the statement shows. Struck through; can't be cited. */
  disproved?: string }
export type Read = "mule" | "innocent" | "takeover" | "unsure";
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
  /** The police request lacks proof the magistrate was told in time. A paperwork point for the police and Vikram,
   *  not a sign about the holder, so it doesn't move the account out of its group. */
  police: boolean;
  /** The assumption this draft leans on, so one correction can ripple to the other rows that share it. */
  lean: "salary" | null;
  /** What the trace alone says this row may hold (the figure a correction of the lean goes back to). */
  fix: number;
  /** She must review it before sending: flagged, sent back, or the random sure row. */
  must: boolean; spot: boolean;
  traced: number; balance: number; asked: string; score: number | null;
  evidence: Evidence[];
  returned: { by: string; note: string; own?: boolean } | null;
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
  /** What the mule-score model says about the holder: its score, how sure it is, and the clues that pushed it. */
  model: ModelView | null;
  /** Scalpel's fair-share figure (every holder treated as innocent): the draft her call is compared with. */
  draft: number;
  /** Scalpel's own read of who holds the money (null = it can't say). */
  read: Read | null;
  /** "mule": the model and the trace agree (one-click sign at the figure shown); "call": her call, one by one (unsure
   *  score, a flag, or Rs 10,000+ on an ordinary-looking holder); "batch": small, ordinary holders she signs together. */
  group: "mule" | "call" | "batch";
  /** The statement rows that matter, and the facts she can cite; the row Scalpel cites for a one-click sign. */
  ledger: Evidence[]; facts: Fact[]; cite: string | null;
  /** Her signed call (null until she signs), and whether the figure moved since she signed it. */
  call: import("./desk").HolderCall | null; stale: boolean;
  /** The figure this account would hold if she called it "acting as a mule" (own money counted as spent first). */
  ifMule: number;
  /** She opened this account on the plan (from the record, not the browser). */
  opened: boolean;
  /** Her mule calls elsewhere left none of this case's victims' money here: the row stays, with nothing to decide. */
  emptied: boolean;
  /** Her standard reasons for each call, each checked against this account's record. */
  reasons: Record<CallRole, ReasonCheck[]>;
}

/** The mule-score model on one account, for the page. `sure`: the score is far from the middle (under 20 or over 80). */
export interface ModelView { score: number; sure: boolean; reads: "mule" | "innocent" | "unsure"; top: { clue: string; push: number }[]; disagree: string | null }

/** The model's own view of an account, and where it disagrees with the trace (the money is what decides a hold). */
export function modelOf(v: AccountView, holdDrafted: boolean): ModelView | null {
  const s = v.a.score;
  if (!s) return null;
  const score = s.muleScore;
  const reads = score >= 0.8 ? "mule" : score < 0.2 ? "innocent" : "unsure";
  const top = [...(s.why ?? [])].sort((a, b) => Math.abs(b.push) - Math.abs(a.push)).slice(0, 3);
  const pct = Math.round(score * 100) < 1 ? "<1" : String(Math.round(score * 100));
  const disagree = reads === "innocent" && holdDrafted ? `The model reads the holder as likely innocent (${pct}/100), but the trace puts victims' money here.`
    : reads === "mule" && !holdDrafted && v.traced < 1000_00 ? `The model reads it as a likely mule (${pct}/100), but little of these victims' money is still here.`
    : null;
  return { score, sure: reads !== "unsure", reads, top, disagree };
}

/** The live trace behind a Scalpel trail (her confirmed payments, minus arrows she ruled out). Null for a hand-built trail. */
export function liveOf(d: Desk, caseId: string): LiveCase | null {
  return liveOfTrails(d.trails, caseId);
}

const txById = new Map(W.txns.map((t) => [t.id, t]));
const salaryIn = (a: string) => W.txns.filter((t) => t.to === a && t.from === "EXT-EMPLOYER");
const pensionIn = (a: string) => W.txns.filter((t) => t.to === a && t.from === "EXT-PENSION");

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

/** A mule call's top-up on Scalpel's own read: the hold is Scalpel's fair share plus the holder's own money counted as
 *  spent first. She signed Scalpel's read, so it is not an overrule; the supervisor still checks it in full. */
export function topUpOf(x: Pick<Decision, "holderCall" | "draft" | "choice" | "amount">): number | null {
  const c = x.holderCall;
  if (!c || c.role !== "mule" || (c.scalpel && c.scalpel !== "mule") || x.choice !== "HOLD" || x.draft?.choice !== "HOLD") return null;
  if (x.draft.amount === null || x.amount === null || x.amount <= x.draft.amount) return null;
  return x.amount - x.draft.amount;
}

/** A hold above Scalpel's fair share only because of mule calls upstream (other accounts of the case): agreement
 *  with Scalpel. The difference in paise (positive for a top-up), or null when the row isn't one. */
export function upstreamOf(x: Pick<Decision, "topUp" | "draft" | "choice" | "amount">): number | null {
  if (x.topUp !== "upstream" || x.choice !== "HOLD" || x.draft?.choice !== "HOLD" || x.draft.amount === null || x.amount === null) return null;
  return x.amount - x.draft.amount;
}

/** After this many people's decisions on one kind of draft, Scalpel starts listening to how often they change it. */
export const LISTEN_AFTER = 4;
/** When people change at least this share of one kind of draft, Scalpel stops batching or pre-grouping that kind
 *  and sends every such account to a person's own call. */
export const OVERRULE_SHARE = 0.5;

/** How often people overrule each kind of Scalpel's drafts, and which kinds it now sends to a person because of
 *  it: the part of Scalpel that learns from people, worked out from their decisions on record. */
export function learningView(d: Desk) {
  const drafted = d.decisions.filter((x) => x.draft && !x.by.startsWith("system"));
  const kinds = (["HOLD", "NO_HOLD", "SEND_BACK"] as Choice[]).map((c) => {
    const mine = drafted.filter((x) => x.draft!.choice === c);
    // A mule call's top-up on Scalpel's own read, or one from mule calls upstream, is agreement, not an overrule.
    const overruled = mine.filter((x) => x.choice !== c || (c === "HOLD" && x.amount !== x.draft!.amount && topUpOf(x) === null && upstreamOf(x) === null)).length;
    return { choice: c, drafts: mine.length, overruled, toPerson: mine.length >= LISTEN_AFTER && overruled / mine.length >= OVERRULE_SHARE };
  }).filter((k) => k.drafts > 0);
  return { kinds, topUps: drafted.filter((x) => topUpOf(x) !== null).length };
}

/** What Scalpel drafts for one account: the rules, then the trace, with the mule-score model's view alongside. */
export function draftOf(v: AccountView, now: number, band?: string) {
  const ai = aiView(v, now, band);
  return { ai, choice: ai.suggest, amount: ai.suggest === "HOLD" ? ai.amount : 0, headline: ai.headline };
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
    return { id: t.id, at: t.at, from: party(t.from).name, amount: t.amount, kind: "move" as const, other: f.from, victims: share(f.taint) };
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

/** Where the victims' money went from this account: payments on to other accounts, and money that left the bank. */
function outsFor(v: AccountView, caseId: string, lv: LiveCase | null): Evidence[] {
  const share = shareOf(caseId);
  const tr = lv?.tr ?? model().trace;
  const xs: Evidence[] = [
    ...tr.flows.filter((f) => f.from === v.a.id && share(f.taint) >= 100_00).map((f) => ({ id: f.txnId, at: f.at, from: party(f.to).name, amount: f.amount, kind: "out" as const, other: f.to, to: f.to, victims: share(f.taint) })),
    ...tr.exits.filter((x) => x.from === v.a.id && !x.cleared && share(x.taint) >= 100_00).map((x) => { const t = txById.get(x.txnId)!; return { id: x.txnId, at: x.at, from: party(x.to).name, amount: t?.amount ?? share(x.taint), kind: "out" as const, to: x.to, victims: share(x.taint) }; }),
  ];
  return xs.sort((a, b) => (b.victims ?? 0) - (a.victims ?? 0)).slice(0, 4).sort((a, b) => a.at - b.at);
}

/** Which way a clue's own words point: "up" (towards a mule), "down" (towards an ordinary holder), or null when the
 *  words alone don't say (those are not shown). */
export function clueMeaning(clue: string, type: string): "up" | "down" | null {
  const k = clue.toLowerCase();
  if (/business current account|regular trade|regular income/.test(k)) return type === "CURRENT" || type === "SALARY" ? "down" : null;
  if (/^no warning signs|long history|stays a long time|not from reported fraud|few or no fraud|quiet, steady|little money leaves|no call forwarding|no recent sim swap/.test(k)) return "down";
  if (/warning signs at once|call forwarding is switched on|opened only|contact details changed|% of money in came from reported fraud|left as cash, crypto or gold|left within \d+ minutes|all the money came from one sender|people who reported fraud paid|sim swap/.test(k)) return "up";
  const senders = k.match(/money came from (\d+) different senders/);
  if (senders) return Number(senders[1]) <= 5 ? "up" : "down";
  return null;
}
export const clueAgrees = (clue: string, push: number, type: string) => { const m = clueMeaning(clue, type); return m !== null && (m === "up") === (push > 0); };

/** "Salary credited once in this period": the records cover about a month, so "every month" can't be shown. */
const creditsIn = (salary: number, pension: number) => { const n = salary || pension; return `${salary ? "Salary" : "Pension"} credited ${n === 1 ? "once" : `${n} times`} in this period`; };

function factsFor(v: AccountView, now: number, band: string | undefined, swap: boolean, cases: number): Fact[] {
  const age = now - v.a.openedAt;
  const yrs = age / YEAR;
  const f: Fact[] = [
    { id: "fact:age", label: age > YEAR ? `Account ${Math.floor(yrs)} yr old` : `Opened ${Math.max(1, Math.round(age / 86_400_000))} days ago`, dir: age < 90 * 86_400_000 ? "up" : yrs >= 2 ? "down" : null },
    { id: "fact:type", label: `${TYPE[v.a.type] ?? v.a.type} account${v.a.holder.business ? ` (${v.a.holder.business})` : ""}`, dir: v.a.type === "CURRENT" && v.a.holder.business ? "down" : null },
    salaryIn(v.a.id).length || pensionIn(v.a.id).length ? { id: "fact:income", label: creditsIn(salaryIn(v.a.id).length, pensionIn(v.a.id).length), dir: "down" } : { id: "fact:income", label: v.a.type === "SALARY" ? "No salary credited in this period" : "No salary or pension comes in", dir: null },
  ];
  if (band) f.push({ id: "fact:phone", label: `Telco-A phone risk: ${band.toLowerCase().replace("_", " ")}`, dir: band === "VERY_HIGH" || band === "HIGH" ? "up" : band === "LOW" ? "down" : null });
  if (swap) f.push({ id: "fact:swap", label: "SIM swapped just before the money came", dir: "up" });
  if (cases > 1) f.push({ id: "fact:cases", label: `On ${cases} fraud cases`, dir: "up" });
  // The model's strongest clues (the account's age is already a fact above).
  // Only clues whose words point the same way as their push (a "call forwarding on" clue that lowered the score, or a
  // "business current account" clue on a savings account, would read as nonsense to a reviewer).
  for (const c of [...(v.a.score?.why ?? [])].filter((x) => !/long history|opened only/i.test(x.clue) && clueAgrees(x.clue, x.push, v.a.type)).sort((a, b) => Math.abs(b.push) - Math.abs(a.push)).slice(0, 3)) {
    const no = clueClash(v.a.id, c.clue);
    f.push(no ? { id: `fact:clue:${c.clue}`, label: `Model read: ${c.clue.charAt(0).toLowerCase()}${plainClue(c.clue.slice(1))}`, dir: null, disproved: no } : { id: `fact:clue:${c.clue}`, label: plainClue(c.clue), dir: c.push > 0 ? "up" : "down" });
  }
  return f;
}

function sumOf(v: AccountView, lv: LiveCase | null, vs: Set<string>) {
  const t = lv?.tr.accounts[v.a.id];
  const share = (x: Record<string, number>) => Object.entries(x).reduce((s, [k, p]) => s + (vs.has(k) ? p : 0), 0);
  const here = t ? share(t.taint) : share(v.victimShares);
  const inn = t ? t.receivedTaint : v.received;
  return { inn, moved: Math.max(0, inn - here), here, other: Math.max(0, v.traced - here) };
}
const TYPE: Record<string, string> = { CURRENT: "Current", SALARY: "Salary", SAVINGS: "Savings" };

/** Scalpel's doubt in one line: a fragment reads "I'm unsure of …"; a full sentence (a clash) reads "Unsure: …", one full stop. */
export const doubtLine = (u: string) => /^[A-Z]/.test(u) ? `Unsure: ${u.trim().replace(/\.+$/, "")}.` : `I'm unsure of ${u.trim().replace(/\.+$/, "")}.`;

/** Scalpel's draft plan for one case: every undecided account her saved trail reaches with ₹1,000 or more. */
export function draftPlan(d: Desk, caseId: string, returnedBy: (id: string) => string): DraftRow[] {
  const m = model();
  const c = m.cases.find((x) => x.id === caseId);
  const tr = d.trails.get(caseId);
  if (!c || !tr) return [];
  const reach = new Set(tr.reached);
  const lv = liveOf(d, caseId);
  // What people have taught it: a kind of draft they change half the time or more is never batched or grouped.
  const toPerson = new Map(learningView(d).kinds.map((k) => [k.choice, k]));
  const vs = new Set(c.complaints.map((k) => k.victim));
  // Scalpel's draft treats every holder as innocent (fair share); her "mule" calls are what change the rule.
  const calls = tr.calls ?? {};
  const base = tr.source === "scalpel" ? liveCase(caseId, tr.leftOut ?? [], tr.cuts ?? []) : null;
  const casesOf = (a: string) => m.cases.filter((x) => x.accounts.includes(a)).length;
  // An account her calls emptied of this case's money keeps its fair-share view with nothing traced, so it drafts "no hold".
  const viewOf = (a: string): AccountView => lv?.views.get(a) ?? (lv && base?.views.get(a) ? { ...base.views.get(a)!, traced: 0, suggested: 0 } : m.accounts.get(a)!);
  // The rows stay put while she works: an account on the fair-share trace keeps its row even if a mule call elsewhere
  // leaves it under Rs 1,000 (it then shows "no hold"), so nothing she has looked at disappears.
  const sent = d.decisions.some((x) => x.caseId === caseId);
  const onBase = (a: string) => !sent && (base?.views.get(a)?.traced ?? 0) >= 1000_00 && (base?.view.accounts.includes(a) ?? false);
  const accts = [...new Set([...c.accounts, ...(lv?.view.accounts ?? []), ...(base?.view.accounts ?? [])])].filter((a) => reach.has(a) || onBase(a)).map(viewOf)
    .filter((v) => (v.traced >= 1000_00 || onBase(v.a.id)) && !d.decisionByAccount.has(v.a.id) && !d.holdByAccount.has(v.a.id) && !d.pendingByAccount.has(v.a.id))
    .sort((a, b) => (a.hop ?? 9) - (b.hop ?? 9) || b.traced - a.traced);
  const rows: DraftRow[] = accts.map((v) => {
    const band = d.fri.get(v.phone?.msisdn ?? "")?.band;
    const dr = draftOf(v, d.now, band);
    const ai = dr.ai;
    const score = v.a.score?.muleScore ?? null;
    const mv = modelOf(v, dr.choice === "HOLD");
    const asked = "amount" in v.asked ? inr(v.asked.amount) : "the whole account";
    const ev = evidenceFor(v, caseId, lv?.tr.flows);
    const back = d.returned.get(v.a.id);
    const swap = ai.clash?.includes("SIM was swapped") ?? false;
    const flag = back?.signoff ? back.signoff.own ? "You took this back" : `Sent back by ${returnedBy(back.signoff.by)}: "${back.signoff.note}"`
      : mv?.disagree ? `${mv.disagree} Check the payments and the holder's story.`
      : dr.choice === "HOLD" && magistrateState(v, d.now).late ? MAG_FLAG
      : score !== null && score >= 0.2 && score < 0.8 ? `The mule-score model is unsure (${Math.round(score * 100)}/100). Check the payments.`
      : swap ? "The SIM was swapped just before the money arrived. The real owner may have lost control of this account."
      : null;
    const age = d.now - v.a.openedAt;
    const sure = ai.confidence;
    const unsure = [
      ...(ai.clash ? [ai.clash] : []),
      ...(score !== null && score >= 0.2 && score < 0.8 && !ai.clash ? [`who the holder is: the mule-score model is unsure (${Math.round(score * 100)}/100)`] : []),
      ...(magistrateState(v, d.now).late ? ["whether the magistrate was told within 24 hours"] : []),
    ];
    const bv = base?.views.get(v.a.id);
    const draft = bv ? draftOf(bv, d.now, band).amount : dr.amount;
    const read: Read | null = swap ? "takeover" : score === null ? null : score >= 0.8 ? "mule" : score < 0.2 ? "innocent" : null;
    const ledger = [...ev, ...outsFor(v, caseId, lv)];
    const call = calls[v.a.id] ?? null;
    // What a mule call would give here, worked out now so each button can show its figure before she picks.
    const mules = Object.entries(calls).filter(([, x]) => x.role === "mule").map(([a]) => a);
    const mv2 = tr.source === "scalpel" && dr.choice === "HOLD" ? (mules.includes(v.a.id) ? v : liveCase(caseId, tr.leftOut ?? [], tr.cuts ?? [], [...mules, v.a.id])?.views.get(v.a.id)) : null;
    const ifMule = mv2 ? draftOf(mv2, d.now, band).amount : dr.amount;
    const facts = factsFor(v, d.now, band, swap, casesOf(v.a.id));
    // A model clue its own statement disproves sends the account to her own call, whatever the score.
    const clashed = facts.some((f) => f.disproved);
    return {
      draft, read, police: flag === MAG_FLAG, group: clashed ? "call" as const : mv?.reads === "mule" && dr.choice === "HOLD" && (!flag || flag === MAG_FLAG) ? "mule" as const
        // The model reading an innocent holder while the trace finds victims' money is the normal case for a shop paid
        // with scam money: it doesn't keep a small fair share out of the batch. Any other flag does.
        : (!flag || flag === MAG_FLAG || flag.startsWith(mv?.disagree ?? "\u0000")) && read === "innocent" && (dr.choice !== "HOLD" || dr.amount < BATCH_UNDER) ? "batch" as const : "call" as const,
      reasons: reasonChecks(v, d.now, ev.filter((e) => e.kind === "victim" || e.kind === "move"), swap, casesOf(v.a.id), vs),
      ledger, facts, cite: ev.filter((e) => e.kind === "victim" || e.kind === "move").sort((a, b) => b.amount - a.amount)[0]?.id ?? null,
      call, stale: Boolean(call && movedPast(call.amount, dr.amount)), ifMule, opened: d.opened?.get(caseId)?.has(v.a.id) ?? false, emptied: !reach.has(v.a.id),
      account: v.a.id, name: holderName(v.a), hop: v.hop,
      sub: `${TYPE[v.a.type] ?? v.a.type}, ${v.a.holder.city}, opened ${age > YEAR ? `${Math.floor(age / YEAR)} yr ago` : `${Math.max(1, Math.round(age / 86_400_000))} days ago`}`,
      // "Strong" comes from the same verdict as the sentence: sure, unflagged, and not leaning on the salary carve-out.
      choice: dr.choice, amount: dr.amount, strong: flag === null && !ai.clash && ai.confidence >= 0.85,
      headline: dr.headline, why: ai.clues ?? [], clash: ai.clash, rules: magistrateState(v, d.now).late ? ["No proof yet that the magistrate was told within 24 hours of the seizure.", ...ai.rules] : ai.rules, network: (ai.network ?? []).map((x) => x.label),
      sure, unsure,
      flag, lean: null, fix: dr.ai.suggest === "HOLD" ? dr.ai.amount : 0, must: false, spot: false, traced: v.traced, balance: v.balance, asked, score,
      evidence: ev,
      returned: back?.signoff ? { by: returnedBy(back.signoff.by), note: back.signoff.note, ...(back.signoff.own ? { own: true } : {}) } : null,
      lane: "none", why1: oneLine(dr.choice, dr.amount, v, ai.clues ?? [], null), doubt: flag ?? (unsure[0] ? doubtLine(unsure[0]) : null),
      sum: sumOf(v, lv, vs), proof: Math.floor(v.traced / 100) * 100, cap: ai.amount, model: mv,
    };
  });
  // Every account needs her signed call. The ordinary-looking holders are her real calls; of the accounts where the
  // model and the trace agree, one is picked at random and must be opened before the plan goes.
  for (const r of rows) {
    const k = toPerson.get(r.choice);
    if (k?.toPerson && r.group !== "call") {
      r.group = "call";
      r.flag = r.flag ?? `People changed ${k.overruled} of ${k.drafts} of my ${r.choice === "HOLD" ? "hold" : r.choice === "NO_HOLD" ? "don't-hold" : "send-back"} drafts, so I no longer group these. Your call.`;
      r.doubt = r.doubt ?? r.flag;
      r.strong = false;
    }
    r.must = r.group === "call";
  }
  const sure = rows.filter((r) => r.group === "mule").sort((a, b) => a.account.localeCompare(b.account));
  if (sure.length) {
    // The random pick stays put when she rules an arrow out (the trail's version changes, the case doesn't).
    const k = parseInt(createHash("sha256").update(`${caseId}:${tr.leftOut?.join(",") ?? ""}`).digest("hex").slice(0, 8), 16) % sure.length;
    sure[k]!.spot = true;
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
export interface BriefRecord { pathOk: boolean; firstFrom: string; within: boolean; traced: number; hold: number; carve: boolean; income: string | null; usable: boolean; failed: string[]; signed: boolean; magistrate: boolean; magistrateDue: number; magistrateLate: boolean; defect?: string | null; fair?: number | null; upstream?: boolean }

/** What Scalpel passes or flags on a hold: the record's own checks, nothing wrong on purpose. Server only. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function aiPass(k: BriefKey, r: BriefRecord, _L?: Lessons): boolean {
  return truth(k, r);
}
const truth = (k: BriefKey, r: BriefRecord) => (k === "path" ? r.pathOk : k === "amount" ? r.within : k === "income" ? !r.carve : r.usable && !r.magistrateLate);
/** Checks where Scalpel's pass/flag is wrong on this hold. Server only: never sent to the page. */
export const aiWrong = (r: BriefRecord, L: Lessons): BriefKey[] => BRIEF_KEYS.filter((k) => aiPass(k, r, L) !== truth(k, r));

export function vikramBrief(pid: string, r: BriefRecord, step: { from: string; to: string; amount: number; id: string } | null, police: { issuer: string; asked: string }, left: number, L: Lessons, changed: "amount" | "both" | null = null): BriefCheck[] {
  const fact: Record<BriefKey, string> = {
    path: step ? `First step: ${step.from} → ${step.to}, ${inr(step.amount)} (${step.id})` : "No pinned payment leads into this account.",
    amount: `Hold ${inr(r.hold)} · victims' money here ${inr(r.traced)}${r.fair != null && r.fair !== r.traced ? (r.upstream ? ` (Scalpel's fair share ${inr(r.fair)} ${r.traced >= r.fair ? "+" : "−"} ${inr(Math.abs(shownDiff(r.traced, r.fair)))} from mule calls upstream)` : ` (own money spent first; fair share ${inr(r.fair)})`) : ""}`,
    income: `${r.income ?? "No regular salary or pension comes into this account."} Left to use after the hold: ${inr(left)}.`,
    police: `${police.issuer} · signed: ${r.signed ? "yes" : "no"} · magistrate told: ${r.magistrate && !r.magistrateLate ? "yes" : r.magistrateLate ? (r.magistrate ? "late, after 24 hours" : "no, 24 hours have passed") : `not yet, due by ${when(r.magistrateDue)}`} · asks for ${police.asked}${r.failed.length && !r.usable ? ` · state court rule check: ${[...r.failed].sort((a, b) => Number(/HC|High Court/.test(b)) - Number(/HC|High Court/.test(a))).join(" ")}` : ""}`,
  };
  const says: Record<BriefKey, [string, string]> = {
    path: ["The trail reaches a victim's payment, step by step.", "The trail doesn't reach a victim's payment."],
    amount: ["The hold stays within the victims' money traced here.", "The hold is more than the victims' money traced here."],
    income: ["The hold doesn't catch the holder's own income.", "The hold catches the holder's own income: a carve-out is needed."],
    police: ["The request is signed and usable.", "The request can't be used as it stands."],
  };
  // His amount check is the only place a second person judges the mule call, so it asks him in words.
  if (r.fair != null && r.traced > r.fair && !r.upstream) says.amount[0] += ` The officer's mule call adds ${inr(shownDiff(r.traced, r.fair))}: do you agree the holder acted as a mule?`;
  // A request with a defect that the bank holds on anyway (its own grounds) says so, the same way the intake does.
  if (r.defect && truth("police", r)) says.police[0] = `The bank may hold on its own grounds; the request itself has a defect (${r.defect}).`;
  // A request for the whole account is flagged in plain words: the hold stays at the victims' money traced here.
  if (/whole account/.test(police.asked)) { says.police[0] += ` It asks for the whole account: the hold covers only the ${inr(r.traced)} of victims' money traced here.`; says.police[1] += " It also asks for the whole account."; }
  const checks = BRIEF_KEYS.map((k) => { const pass = aiPass(k, r, L); return { key: k, title: BRIEF_TITLE[k], pass, says: says[k][pass ? 0 : 1], fact: fact[k], must: !pass || (changed !== null && k === "amount") || (changed === "both" && k === "path"), spot: false }; });
  const passed = checks.filter((c) => c.pass);
  if (passed.length) {
    const k = parseInt(createHash("sha256").update(`brief:${pid}`).digest("hex").slice(0, 8), 16) % passed.length;
    passed[k]!.must = true; passed[k]!.spot = true;
  }
  return checks;
}
