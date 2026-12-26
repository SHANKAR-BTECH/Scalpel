/**
 * The desk: what has happened so far, worked out from the audit log, and the actions people can take.
 * Every action re-reads the log and checks the rules again before it writes, so two people clicking at once
 * cannot approve the same proposal twice or approve their own proposal.
 */
import { DeskError, must } from "./validate";
import { count as plural, inr, istYear, restIsFree, shownDiff, when as whenOf } from "@/lib/format";
import { createHash } from "node:crypto";
import {
  verifyChain, createHold, applyEvent, clockViews, settle, evaluateGate,
  type AuditEntry, type Hold, type ClockView, type HoldEvent, type Signal, type GateResult,
} from "@scalpel/engine";
import { cache } from "react";
import { store, type Store, type Note } from "./store";
import { caseById, model, policyNow, START, W, isProtectedNumber, holderName, GATEWAY, type AccountView, type WRig } from "./world";
import type { User } from "@/lib/users";
import { isLead } from "@/lib/users";
import { aiView, REASONS, SIGNOFF_AT, CHOICE_LABEL, type Choice } from "./judge";
import { alertById, alertForTarget, alertShown, traceLinks, paymentOwner, ACTION_LABEL, actLabel, TREASONS, TREASONS_FOR, reasonsFor, TELCO_PEERS, LIGHT_STEPS, LADDER, type TAction, type Linked } from "./telco";
import { returnById, returnShown, returnCheck, outcomeLabel, type ReturnOutcome, type ReturnCheckKind } from "./returns";
import { dotDraft, checkDraft, REPORTED } from "./drafts";
import { leaById, officerLookup, LEA_MAX_DAYS, RANK_OK, type LeaOutcome } from "./lea";
import { subscriber } from "./lookup";
import { checkTrace, checkCall, cleanPins, traceHash, overlap, aiDraftTrace, autoChecks, pinKey, type PinRef, type CallCheck } from "./tracecheck";
import { checkTrail, cleanTrail, reachedOf, trailHash } from "./trailcheck";
import type { Json } from "@scalpel/engine";
import { REVIEW_CHECKS, SEND_BACK_CODES, holdReview } from "./review";
import { cleanFindings, findsProblem, recordView, recordProblem, trapOrder, TRAPS, type Findings, type Trap } from "./findings";
import { sisters, protectedReason, shopAbuse, shopDocCount, blast, genuineInBar } from "./telcogroup";
import { alertEvidence, countAnswer, pieceKeys, PIECE_TITLE, type PieceKey } from "./telcoevidence";
import { caseProof, pickAnswer, MATCH } from "./proof";
import { movedPast, draftPlan, topUpOf, upstreamOf, BATCH_UNDER, AGREE_REASONS, vikramBrief, aiWrong, BRIEF_KEYS, lessonsOf, type BriefKey } from "./coworker";
import { norm as tnorm, T, I } from "./telcodata";
import { returnSplit, ORDER_KINDS, POLICE_RESTORE_BELOW, type OrderKind, type SplitLine } from "./closing";
const REVIEW_LABEL: Record<string, string> = { path: "money path", amount: "amount", police: "police request", impact: "holder impact" };
import type { TrailPin, TrailHolds } from "@/lib/trail";
import { intakeChecks, leftOutOf, liveCase, liveAccount, mulesOf, txnsOfArrow, endName, type Intake, type Cut, type CheckChoice } from "./live";

/** Lower-case only the first letter, so acronyms (CEIR, SIMs, DoT) keep their case inside a sentence. */
const lc = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

export const DAY = 86_400_000;

/** While a reset seeds earlier work, the clock reads that many ms in the past, so seeded work shows when it was done. */
let seedShift = 0;

export async function demoNow(s?: Store): Promise<number> {
  const c = await (s ?? (await store())).clock();
  return START + c.offsetMs + (Date.now() - c.startedAt) - seedShift;
}

export interface Proposal {
  pid: string; kind: "HOLD" | "RELEASE" | "RETURN"; account: string; caseId: string; amount: number; holdId?: string; note: string;
  order?: { kind: OrderKind; ref: string } | null; split?: SplitLine[];
  by: string; at: number; status: "pending" | "approved" | "rejected"; decidedBy?: string; decidedAt?: number; decisionNote?: string;
  review?: { checks: string[]; spot: { typed: number | null; expected: number; ok: boolean | null } | null; seconds: number; code: string | null;
    findings?: Findings; revisedAfter?: number; against?: boolean; recordProblem?: boolean;
    /** Approved together with other clean holds, on his full review of one of them picked at random. */
    batch?: { size: number; spot: string } };
  /** Set on the holds seeded at reset for the demo; the record says so. */
  seed?: Trap | null;
}
/** Vikram's locked findings on a hold: the latest lock, and how many times he changed them after the assistant spoke. */
export interface LockedFindings { pid: string; by: string; at: number; findings: Findings; version: number; revisedAfter: number; answers: Record<string, { verdict: string; note: string }>; aiWrong: string[]; caught: string[];
  /** Scalpel's pass/flag on each check as he saw it when he answered, so a later lesson never changes what his answers meant. */
  passAt: Record<string, boolean> | null; viewed: string[]; shown: string[]; seconds: number }
export interface HoldRow { hold: Hold; ref: string; caseId: string; requestId: string; clocks: ClockView[]; reply?: { text: string; fileName: string; at: number }; grmUploaded: boolean; placedBy: string; approvedBy: string;
  returned?: { at: number; by: string; order: { kind: OrderKind; ref: string }; split: SplitLine[] } }
export interface CaseClosed { caseId: string; by: string; at: number; returned: number; released: number; holds: number; hash: string }
export interface TelcoAsk { aid: string; caseId: string; kind: "IMEI" | "MSISDN" | "ROUTE"; value: string; note: string; by: string; at: number; done?: TelcoAction }
export interface TelcoAction { kind: "IMEI" | "MSISDN" | "ROUTE"; value: string; outcome: "BLOCKED" | "LIMITED" | "REFUSED"; reasons: string[]; by: string; at: number; aid?: string }
export interface SimCheck { msisdn: string; swappedHoursAgo: number | null; at: number; by: string }

/** One person-vs-AI decision on an account. Overruling a confident AI needs the supervisor's sign-off. */
export interface Decision { holderCall: HolderCall | null; changedAfterAi: boolean;
  /** "upstream": the hold is above Scalpel's fair share only because of mule calls on other accounts of the case. */
  topUp?: "own" | "upstream" | null; draft: { choice: Choice; amount: number | null } | null; reviewed: string | null; draftWrong: boolean; caught: boolean; flagged: boolean;
  did: string; account: string; caseId: string; by: string; at: number;
  ai: { suggest: Choice; confidence: number; clash: string | null };
  choice: Choice; reason: string; note: string; agreed: boolean; needsSignoff: boolean; pid?: string;
  trail: { caseId: string; version: number; hash: string } | null; amount: number | null;
  signoff?: { by: string; at: number; approved: boolean; note: string;
    /** The officer took her own call back before the supervisor started on it. */
    own?: boolean };
  open: boolean; // false once a send-back reopened the account
}

/** Imran's call on one Telco-A alert, next to what Telco-A's AI suggested. */
export interface TelcoDecision {
  tid: string; alert: string; by: string; at: number; ai: { suggest: TAction; confidence: number };
  action: TAction; reason: string; note: string; agreed: boolean; reported: string[]; packet: boolean;
  trace: { version: number; hash: string } | null; ceir: boolean; cutOff: number; second: string | null;
  /** A lighter step than the AI suggested (on Telco-A's ladder): not agreed, but protective, so not an overrule. */
  lighter?: boolean;
  /** The pins he said his call rests on, and how he answered each pin that argued against it. */
  cited: string[]; answers: { against: string; with: string | null }[];
  /** The earlier alert he linked this one to, if any. */
  linkedTo: string | null;
  /** What he opened, counted and reviewed himself, as it stood when he decided. */
  record: DecisionRecord | null;
}
/** A Telco-A call waiting for a second analyst: a red check overruled in words, or a high-impact step. Nothing
 *  happens on the network until the second person signs it on their own login. */
export interface TelcoPending { sid: string; alert: string; by: string; at: number; action: TAction; reason: string; note: string; report: boolean; ceir: boolean;
  cite: string[]; rests?: string[]; answers: Record<string, string>; why: string[]; status: "pending" | "signed" | "sent-back"; signedBy?: string; signedAt?: number; paidVerdicts?: Record<string, string>; signNote?: string;
  /** The trace and his link reviews as they were when he asked: the sign-off is refused if either changed since. */
  trace: { version: number; hash: string } | null; reviews: string | null;
  /** The shift lead's own call, recorded before he sees the analyst's. */
  blind?: { by: string; action: TAction; note: string; at: number; piece?: string; opened: string[]; ceir?: boolean };
  /** His one-line answer to the shift lead's last send-back on this alert, when there was one. */
  reply?: string }
/** Imran's word on one link of the trace (a person the line called): kept, or ruled out in his own words. */
/** One count Imran typed from the evidence before agreeing with the AI: the figure, and whether it matched the records. */
export interface TelcoCount { alert: string; typed: number; ok: boolean; by: string; at: number }
export interface LinkReview { alert: string; link: string; verdict: "kept" | "ruled-out"; reason: string; by: string; at: number;
  /** When the person who kept it had opened the link's evidence, and whether it was one of a bulk "keep all I opened". */
  openedAt?: number | null; bulk?: boolean;
  /** His blind answer on a sample row, before he saw the AI's. */
  blind?: "match" | "nomatch" | null;
  /** The checked reason a paid link was ruled out for (RULEOUT_CODES), tested against the link's own records. */
  code?: string | null; recordsDisagree?: boolean;
  /** Kept again by the shift lead, overturning the analyst's rule-out. */
  putBack?: boolean;
  /** How a kept link was judged: "spot" (one of the AI's links he checked himself), "analyst-fits" (one of the AI's
   *  doubts he kept in his own words), "ai-rules" (accepted on the AI's rules after his spot-checks passed). */
  basis?: "spot" | "analyst-fits" | "ai-rules" | null }
/** What the decision rests on, written into the record with it: the decider's own opens, counts and link reviews. */
export interface DecisionRecord { reviews: string; pieces: { piece: string; at: number }[]; linksOpened: number; paidLinks: number; kept: number; ruledOut: number;
  counts: { typed: number; ok: boolean; at: number }[]; countLocked: boolean; reply: string | null; fastBulk: boolean;
  /** Among the paid links counted on this alert: how many he kept and ruled out; paid links counted on another alert. */
  paidKept?: number; paidRuledOut?: number; otherAlert?: number;
  /** Of his kept paid links: by hand, on the AI's rules after his spot-checks, and the AI's doubts he kept in his words. */
  paidKeptByHand?: number; paidKeptOnAiRules?: number; spotChecked?: number; fitsAgainstRules?: number; noTie?: number;
  /** The shift lead's part, when he signed: his own call before seeing the analyst's, and what he opened himself. */
  lead?: { by: string; action: string; ceir?: boolean; piece: string | null; note: string; pieces: string[]; opened?: { piece: string; at: number; before: boolean }[]; linksOpened: number; same: boolean;
    /** His own verdict on each paid link the analyst ruled out ("putback" links went to the bank with the cut). */
    verdicts?: Record<string, "agree" | "putback">; counted?: boolean; countLocked?: boolean } | null;
  /** Rule-out reasons the records refused before he settled on one. */
  refused?: { link: string; code: string }[];
  /** The shift lead's sign-off in his own words. */
  linkReasons?: Record<string, string>; leadNote?: string | null }
/** The shift lead's spot-check of a call the analyst made alone (every overrule of the AI, and 1 in 5 of the rest). */
export interface TelcoSpot { tid: string; alert: string; verdict: "agree" | "flag"; note: string; by: string; at: number }
/** The 24-hour re-check Telco-A sets after a line is cut: did the calls stop, or did the gang come back? */
export interface RuleoutReview { rid: string; tid: string; alert: string; links: string[]; by: string; at: number;
  done: { verdict: "agree" | "putback"; note: string; by: string; at: number; per?: Record<string, string> } | null }
export interface TelcoRecheck { tid: string; alert: string; outcome: "stopped" | "linked" | "extended"; note: string; by: string; at: number }
/** After a line is cut, the bank hears which of its cases' payments followed calls on that line, with a clock to reply. */
export interface Handoff { hid: string; alert: string; action: TAction; ceir: boolean; by: string; at: number; due: number;
  links: { caseId: string; who: string; paid: number; paidAt: number; stillHere: number }[];
  replies: Record<string, { reply: HandoffReply; by: string; at: number; amount?: number }> }
export const HANDOFF_REPLIES = ["HELD", "TOO_LATE", "NOT_OURS"] as const;
export type HandoffReply = (typeof HANDOFF_REPLIES)[number];
export const HANDOFF_LABEL: Record<HandoffReply, string> = { HELD: "Held", TOO_LATE: "Too late: the money had left", NOT_OURS: "Not ours: not this case's payment" };
/** The bank's answer as both sides read it: "Held" always names the amount placed on the case when it answered. */
export const handoffSaid = (r: { reply: HandoffReply; amount?: number }) =>
  r.reply === "HELD" && typeof r.amount === "number" ? `Held ${inr(r.amount)}` : HANDOFF_LABEL[r.reply];
/** How long the bank has to answer a handoff, and Telco-A to answer a bank's request. */
export const HANDOFF_CLOCK = 2 * 3600_000;
export const ASK_CLOCK = 2 * 3600_000;
/** A link he tried between a watch alert and an earlier alert, kept whether the server accepted it or not. */
export interface TelcoLink { alert: string; to: string; ok: boolean; docs: string[]; towers: string[]; shops: string[]; why: string; by: string; at: number }
/** One past decision coming back: the check he ran and what he decided. */
export interface ReturnCheck { rid: string; kind: ReturnCheckKind; lines: string[]; by: string; at: number }
export interface ReturnDecision { rid: string; outcome: ReturnOutcome; numbers: string[]; reason: string; note: string; flags: string[]; by: string; at: number; from?: string | null }
/** Decisions on a returning customer that changed what an earlier alert's call did (restore or disconnect). */
export const returnsAfter = (d: Pick<Desk, "returnByItem">, alertId: string) => [...d.returnByItem.values()].filter((x) => x.from === alertId && x.outcome !== "KEEP");
export const RETURN_REASONS = ["The ID matches the record", "The ID does not match the record", "The evidence still holds", "The evidence was wrong: a genuine customer", "Only the reporter's own line is hers", "Other"] as const;
type ReturnReason = (typeof RETURN_REASONS)[number];
/** The reasons that fit each outcome on a returning customer or a report. */
export const RETURN_REASONS_FOR: Record<ReturnOutcome, ReturnReason[]> = {
  CUT_OTHERS: ["Only the reporter's own line is hers", "Other"],
  RESTORE: ["The ID matches the record", "The evidence was wrong: a genuine customer", "Other"],
  DISCONNECT: ["The ID does not match the record", "The evidence still holds", "Other"],
  KEEP: ["The ID does not match the record", "The evidence still holds", "Other"],
};
/** The reasons listed for an item: every reason that fits one of its own outcomes, in one order. */
export const returnReasonsOf = (options: ReturnOutcome[]): ReturnReason[] => RETURN_REASONS.filter((x) => options.some((o) => RETURN_REASONS_FOR[o].includes(x)));
/** A report draft he signed: the lines he kept, each with the pin it rests on. */
export interface SignedDraft { alert: string; lines: { text: string; pin: string }[]; removed: number; hash: string; by: string; at: number }

/** One check Imran ran on a police request: the officer directory, the call back, or a number lookup. */
export interface LeaCheck { req: string; kind: "officer" | "callback" | "number"; ref: string; ok: boolean; text: string; by: string; at: number }
/** His answer to a police request. Flags are mistakes the desk itself can see (never hidden truth). */
export interface LeaDecision { req: string; outcome: LeaOutcome; numbers: string[]; from: number; to: number; reason: string; note: string; flags: string[]; hash: string | null; by: string; at: number }
export const LEA_REASONS = ["The request checks out", "Some numbers are not in the case", "Dates wider than the purpose needs", "Rank below Superintendent of Police", "The station did not send it", "No FIR or case behind it", "Other"] as const;
/** The reasons that fit each answer to a police request: a release never rests on a reason to refuse. */
export const LEA_REASONS_FOR: Record<"RELEASE" | "NARROW" | "REFUSE", (typeof LEA_REASONS)[number][]> = {
  RELEASE: ["The request checks out", "Other"],
  NARROW: ["Some numbers are not in the case", "Dates wider than the purpose needs", "Other"],
  REFUSE: ["Rank below Superintendent of Police", "The station did not send it", "No FIR or case behind it", "Other"],
};

/** A group action on the "sister" SIMs of one alert (bought on the same ID or in the same batch). */
export interface TelcoGroup { gid: string; alert: string; anchor: string; action: GroupAction; sims: string[]; outcome: "DONE" | "REFUSED"; refused: string[]; note: string; by: string; at: number }
export const GROUP_ACTIONS = ["BLOCK", "REVERIFY", "LEAVE"] as const;
export type GroupAction = (typeof GROUP_ACTIONS)[number];
export const GROUP_LABEL: Record<GroupAction, string> = { BLOCK: "Block them: disconnect and add to the revoked list", REVERIFY: "Stop outgoing calls and re-verify each owner", LEAVE: "Leave them alone" };
/** Meera's re-check of one sampled line on a case's proof page. */
export interface ProofCheck { caseId: string; pid: string; typed: number; ok: boolean; issues: string[]; sentTo: string[]; by: string; at: number }
/** A shop (point of sale) suspended and reported to DoT, or a refused attempt. */
export interface TelcoShop { pos: string; alert: string; outcome: "SUSPENDED" | "REFUSED"; why: string; docs: string[]; by: string; at: number }

/** An engineer's saved trace for one alert (latest version wins; every version stays in the record). */
export interface SavedTrace { alert: string; version: number; hash: string; pins: PinRef[]; ticks: string[]; note: string; by: string; at: number;
  /** How the saved trace compares with Telco-A's AI draft: its pins he kept, and pins he added himself. */
  vsAi: { drafted: number; kept: number; added: number } | null }

/** An officer's saved money trail for one case (latest version wins; every version stays in the record). */
export interface SavedTrail { caseId: string; version: number; hash: string; pins: TrailPin[]; holds: TrailHolds; note: string; by: string; at: number; reached: string[]; source: "scalpel" | "hand";
  /** Scalpel trails only: complaints she left out at intake (their payments) and arrows she ruled "not scam money". */
  leftOut: string[]; cuts: Cut[];
  /** Scalpel trails only: her signed call on who holds the money in each account (see callHolder). */
  calls: Record<string, HolderCall> }

/** Who the officer says holds the money in one account. Only "mule" changes the counting rule. */
export type HolderRole = "mule" | "innocent" | "takeover" | "unsure";
export const HOLDER_ROLES: HolderRole[] = ["mule", "innocent", "takeover", "unsure"];
export const ROLE_LABEL: Record<HolderRole, string> = { mule: "Acting as a mule (suspected)", innocent: "Innocent receiver", takeover: "Account taken over", unsure: "Can't tell yet" };
export interface HolderCall { role: HolderRole; cited: string[]; reason: string; review: number | null; finding: string;
  /** Her standard reason (an id from reasons.ts, or "other") and its check against the account's record when signed. */
  pick?: string; check?: { label: string; ok: boolean | null; fact: string } | null;
  /** The figure on the account when she signed (paise) and Scalpel's fair-share draft then: a later call that moves it reopens it. */
  amount: number; draft: number; scalpel: HolderRole | null; by: string; at: number;
  /** How she signed it: in the open account, from the list in one click, or with the small group. */
  how?: "panel" | "list" | "group";
  /** Scalpel filled in the cited rows and the reason (her pick was its own read) and she kept them as they were. */
  kept?: boolean }

/** Signed from the list or with the small group: the account itself was not opened for it. (Older records don't say how.) */
export const quickSigned = (c: HolderCall | null | undefined) => c?.how === "list" || c?.how === "group" || (Boolean(c) && !c!.how && c!.cited[0] === "batch");

export interface Desk {
  now: number; chain: AuditEntry[];
  telco: TelcoDecision[]; telcoByAlert: Map<string, TelcoDecision>;
  /** Telco-A calls waiting for (or given) a second analyst's sign-off, oldest first. */
  telcoPending: TelcoPending[];
  /** DoT's fraud-risk rating for a number, raised after Telco-A reported it (overrides the starting rating). */
  fri: Map<string, { band: string; at: number; alert: string }>;
  /** Alerts whose call records were packed for the police, and when. */
  packets: Map<string, number>;
  traces: Map<string, SavedTrace>;
  /** Alert -> link -> his latest review; alert -> links he opened. */
  linkReviews: Map<string, Map<string, LinkReview>>; linkOpened: Map<string, Set<string>>; reviewLog: LinkReview[];
  /** Alert -> person -> link -> when that person opened it. Every gate reads the deciding person's own opens. */
  linkOpenedBy: Map<string, Map<string, Map<string, number>>>;
  /** Alert -> evidence piece -> who opened it first, and when (Imran opens each piece before he relies on it). */
  evidenceOpened: Map<string, Map<string, { by: string; at: number }>>;
  /** Alert -> person -> piece -> when that person opened it. */
  evidenceBy: Map<string, Map<string, Map<string, number>>>;
  spots: TelcoSpot[]; rechecks: TelcoRecheck[];
  /** Cuts made at once while the shift lead reviews the paid links ruled out (he agrees, or puts them back). */
  ruleoutReviews: RuleoutReview[];
  /** Rule-out reasons the records refused: kept so the shift lead sees what was tried before "Other". */
  ruleoutRefused: { alert: string; link: string; code: string; clash: string; by: string; at: number }[];
  /** Alert -> his own counts of one figure from the evidence, oldest first (wrong tries stay in the record). */
  telcoCounts: Map<string, TelcoCount[]>;
  handoffs: Handoff[];
  groups: TelcoGroup[]; shops: TelcoShop[];
  proofChecks: ProofCheck[]; proofSigned: Map<string, { by: string; at: number; hash: string; issues: number }>;
  leaChecks: LeaCheck[]; leaByReq: Map<string, LeaDecision>;
  links: TelcoLink[]; linkOf: Map<string, TelcoLink>;
  returnChecks: ReturnCheck[]; returnByItem: Map<string, ReturnDecision>; drafts: Map<string, SignedDraft>;
  trails: Map<string, SavedTrail>;
  /** Account -> the saved trail (case) that reached it. */
  trailOfAccount: Map<string, SavedTrail>;
  decisions: Decision[]; decisionByAccount: Map<string, Decision>; returned: Map<string, Decision>;
  proposals: Proposal[]; holds: HoldRow[]; asks: TelcoAsk[]; actions: TelcoAction[]; checks: SimCheck[];
  holdByAccount: Map<string, HoldRow>; pendingByAccount: Map<string, Proposal>;
  findings: Map<string, LockedFindings>; seedRotation: number | null;
  closed: Map<string, CaseClosed>;
  /** Priya's intake of each case: her answers to the exceptions, and the payments she left out. */
  intakes: Map<string, Intake>;
  /** Cases whose evidence (complaints + police requests) she has taken in (older records only: tickets now arrive on their own). */
  taken: Map<string, { by: string; at: number }>;
  /** What she asked the police for on each case (the FIR copy, a court hold order). */
  policeAsks: Map<string, { what: string; to: string; by: string; at: number }[]>;
  /** Her handover note to Vikram, per case (latest wins). */
  handovers: Map<string, { text: string; by: string; at: number; warnings: string[] }>;
  /** Accounts she opened on each case's plan, as the record shows them (the random check is proven from this). */
  opened: Map<string, Set<string>>;
  /** Alert -> person -> genuine lines inside a handset that person opened before a bar. */
  simOpened: Map<string, Map<string, Set<string>>>;
}



export const holdRef = (seq: number) => `H-${((48211 + seq * 7919) % 90000) + 10000}`;

export function fold(chain: AuditEntry[], now: number): Desk {
  const proposals = new Map<string, Proposal>();
  const intakes = new Map<string, Intake>();
  const taken = new Map<string, { by: string; at: number }>();
  const policeAsks = new Map<string, { what: string; to: string; by: string; at: number }[]>();
  const handovers = new Map<string, { text: string; by: string; at: number; warnings: string[] }>();
  const opened = new Map<string, Set<string>>();
  const findings = new Map<string, LockedFindings>();
  let seedRotation: number | null = null;
  let setupOrder: string[] = [];
  const holds = new Map<string, HoldRow>();
  const asks = new Map<string, TelcoAsk>();
  const actions: TelcoAction[] = [];
  const checks: SimCheck[] = [];
  const decisions = new Map<string, Decision>();
  const telco: TelcoDecision[] = [];
  const telcoPending = new Map<string, TelcoPending>();
  const linkReviews = new Map<string, Map<string, LinkReview>>();
  const linkOpened = new Map<string, Set<string>>();
  const linkOpenedBy = new Map<string, Map<string, Map<string, number>>>();
  const evidenceOpened = new Map<string, Map<string, { by: string; at: number }>>();
  const evidenceBy = new Map<string, Map<string, Map<string, number>>>();
  const simOpened = new Map<string, Map<string, Set<string>>>();
  const spots: TelcoSpot[] = [];
  const rechecks: TelcoRecheck[] = [];
  const ruleoutReviews: RuleoutReview[] = [];
  const ruleoutRefused: Desk["ruleoutRefused"] = [];
  const mark = (m: Map<string, Map<string, Map<string, number>>>, alert: string, who: string, k: string, at: number) => {
    const a = m.get(alert) ?? new Map<string, Map<string, number>>(); const p = a.get(who) ?? new Map<string, number>();
    if (!p.has(k)) p.set(k, at); a.set(who, p); m.set(alert, a);
  };
  const telcoCounts = new Map<string, TelcoCount[]>();
  const reviewLog: LinkReview[] = [];
  const handoffs = new Map<string, Handoff>();
  const fri = new Map<string, { band: string; at: number; alert: string }>();
  const packets = new Map<string, number>();
  const groups: TelcoGroup[] = [];
  const shops: TelcoShop[] = [];
  const proofChecks: ProofCheck[] = [];
  const proofSigned = new Map<string, { by: string; at: number; hash: string; issues: number }>();
  const leaChecks: LeaCheck[] = [];
  const leaByReq = new Map<string, LeaDecision>();
  const traces = new Map<string, SavedTrace>();
  const links: TelcoLink[] = [];
  const returnChecks: ReturnCheck[] = [];
  const returnByItem = new Map<string, ReturnDecision>();
  const drafts = new Map<string, SignedDraft>();
  const trails = new Map<string, SavedTrail>();
  const closed = new Map<string, CaseClosed>();
  const ev = (row: HoldRow, type: HoldEvent, e: AuditEntry, note?: string) => {
    row.hold = applyEvent(row.hold, { type, at: e.at, by: e.actor, note }, policyNow(row.hold.events[0]!.at));
  };
  for (const e of chain) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = e.payload as Record<string, any>;
    switch (e.type) {
      case "PROPOSE":
        proposals.set(p.pid, { pid: p.pid, kind: p.kind, account: p.account, caseId: e.caseId, amount: p.amount, holdId: p.holdId, note: p.note ?? "", by: e.actor, at: e.at, status: "pending", seed: p.seed ?? (typeof p.setup === "number" ? (setupOrder[p.setup] ?? null) : null), order: p.order ?? null, split: p.split ?? undefined });
        break;
      case "REVIEW_FINDINGS": {
        const prev = findings.get(p.pid);
        findings.set(p.pid, { pid: p.pid, by: e.actor, at: e.at, findings: p.findings, version: (prev?.version ?? 0) + 1, revisedAfter: (prev?.revisedAfter ?? 0) + (prev ? 1 : 0), answers: p.answers ?? {}, aiWrong: p.aiWrong ?? [], caught: p.caught ?? [], passAt: p.passAt ?? null, viewed: Array.isArray(p.viewed) ? p.viewed : [], shown: Array.isArray(p.shown) ? p.shown : [], seconds: Number(p.seconds) || 0 });
        break;
      }
      case "SEED_HOLDS":
        seedRotation = p.rotation;
        setupOrder = Array.isArray(p.order) ? p.order : [];
        break;
      case "DECIDE": {
        const x = proposals.get(p.pid);
        if (x) Object.assign(x, { status: p.approved ? "approved" : "rejected", decidedBy: e.actor, decidedAt: e.at, decisionNote: p.note ?? "", review: p.review });
        // Deciding the hold that came from a decision is also the sign-off on that decision.
        for (const dd of decisions.values()) if (dd.pid === p.pid && dd.open) {
          dd.signoff = { by: e.actor, at: e.at, approved: p.approved, note: p.note ?? "" };
          if (!p.approved) dd.open = false;
        }
        break;
      }
      case "PROPOSAL_WITHDRAWN":
        // Nothing waits any more; a decided account goes back to its officer, the way a sent-back call does.
        proposals.delete(p.pid);
        for (const dd of decisions.values()) if (dd.open && (p.did ? dd.did === p.did : dd.pid === p.pid)) {
          dd.signoff = { by: e.actor, at: e.at, approved: false, note: "Taken back", own: true };
          dd.open = false;
        }
        break;
      case "DECISION":
        decisions.set(p.did, { did: p.did, account: p.account, caseId: e.caseId, by: e.actor, at: e.at, ai: p.ai, choice: p.choice, reason: p.reason, note: p.note ?? "", agreed: p.agreed, needsSignoff: p.needsSignoff, pid: p.pid ?? undefined, open: true, trail: p.trail ?? null, amount: p.amount ?? null, changedAfterAi: Boolean(p.changedAfterAi), draft: p.draft ?? null, reviewed: p.reviewed ?? null, draftWrong: Boolean(p.draftWrong), caught: Boolean(p.caught), flagged: Boolean(p.flagged), holderCall: p.holderCall ?? null, topUp: p.topUp ?? null });
        break;
      case "SIGNOFF": {
        const dd = decisions.get(p.did);
        if (dd && dd.open && !dd.signoff) {
          dd.signoff = { by: e.actor, at: e.at, approved: p.approved, note: p.note ?? "" };
          if (!p.approved) dd.open = false;
        }
        break;
      }
      case "HOLD_PLACED": {
        const policy = policyNow(e.at);
        const pr = proposals.get(p.pid);
        holds.set(p.holdId, {
          hold: createHold({ id: p.holdId, account: p.account, amount: p.amount, regime: "MHA_POLICE", at: e.at, by: e.actor, policy }),
          ref: p.ref, caseId: e.caseId, requestId: p.requestId, clocks: [], grmUploaded: false, placedBy: pr?.by ?? "", approvedBy: e.actor,
        });
        break;
      }
      case "NOTICE_SENT": case "GRM_UPLOADED": case "RELEASED": case "REVIEWED": {
        const row = holds.get(p.holdId);
        if (!row || row.hold.state === "RELEASED") break;
        ev(row, e.type as HoldEvent, e, p.note);
        if (e.type === "GRM_UPLOADED") row.grmUploaded = true;
        break;
      }
      case "RETURNED": {
        const row = holds.get(p.holdId);
        if (!row || row.hold.state === "RELEASED") break;
        ev(row, "RELEASED", e, "Returned to the victims");
        row.returned = { at: e.at, by: e.actor, order: p.order, split: p.split ?? [] };
        break;
      }
      case "CASE_CLOSED":
        closed.set(e.caseId, { caseId: e.caseId, by: e.actor, at: e.at, returned: p.returned ?? 0, released: p.released ?? 0, holds: p.holds ?? 0, hash: e.hash });
        break;
      case "REPLY_RECEIVED": {
        const row = holds.get(p.holdId);
        if (!row || row.hold.state === "RELEASED") break;
        ev(row, "REPLY_RECEIVED", e);
        row.reply = { text: p.text, fileName: typeof p.fileName === "string" && p.fileName !== "undefined" && p.fileName !== "null" ? p.fileName : "", at: e.at };
        break;
      }
      case "TELCO_ASK":
        asks.set(p.aid, { aid: p.aid, caseId: e.caseId, kind: p.kind, value: p.value, note: p.note ?? "", by: e.actor, at: e.at });
        break;
      case "TELCO_ACTION": {
        const a: TelcoAction = { kind: p.kind, value: p.value, outcome: p.outcome, reasons: p.reasons, by: e.actor, at: e.at, aid: p.aid };
        actions.push(a);
        for (const k of asks.values()) if (!k.done && k.kind === a.kind && k.value === a.value) k.done = a;
        break;
      }
      case "TELCO_DECISION":
        telco.push({ tid: p.tid, alert: p.alert, by: e.actor, at: e.at, ai: p.ai, action: p.action, reason: p.reason, note: p.note ?? "", agreed: p.agreed, reported: p.reported ?? [], packet: Boolean(p.packet), trace: p.trace ?? null, ceir: Boolean(p.ceir), cutOff: p.cutOff ?? 0, second: p.second ?? null, cited: p.cited ?? [], answers: p.answers ?? [], linkedTo: p.linkedTo ?? null, record: p.record ?? null, lighter: Boolean(p.lighter) });
        break;
      case "TELCO_PENDING":
        telcoPending.set(p.sid, { sid: p.sid, alert: p.alert, by: e.actor, at: e.at, action: p.action, reason: p.reason, note: p.note ?? "", report: Boolean(p.report), ceir: Boolean(p.ceir),
          cite: p.cite ?? [], rests: p.rests ?? undefined, answers: p.answers ?? {}, why: p.why ?? [], status: "pending", trace: p.trace ?? null, reviews: p.reviews ?? null, paidVerdicts: Object.fromEntries([...(linkReviews.get(p.alert) ?? [])].map(([k, r]) => [k, r.verdict])), reply: p.reply ?? undefined });
        break;
      case "TELCO_SPOT":
        spots.push({ tid: p.tid, alert: p.alert, verdict: p.verdict, note: p.note ?? "", by: e.actor, at: e.at });
        break;
      case "RULEOUT_REVIEW":
        ruleoutReviews.push({ rid: p.rid, tid: p.tid, alert: p.alert, links: p.links ?? [], by: e.actor, at: e.at, done: null });
        break;
      case "RULEOUT_REFUSED":
        ruleoutRefused.push({ alert: p.alert, link: p.link, code: p.code, clash: p.clash ?? "", by: e.actor, at: e.at });
        break;
      case "RULEOUT_VERDICT": {
        const r = ruleoutReviews.find((x) => x.rid === p.rid);
        if (r) r.done = { verdict: p.verdict, note: p.note ?? "", by: e.actor, at: e.at, per: p.per ?? undefined };
        break;
      }
      case "TELCO_RECHECK":
        rechecks.push({ tid: p.tid, alert: p.alert, outcome: p.outcome, note: p.note ?? "", by: e.actor, at: e.at });
        break;
      case "TELCO_BLIND": {
        const x = telcoPending.get(p.sid);
        if (x) x.blind = { by: e.actor, action: p.action, note: p.note ?? "", at: e.at, piece: p.piece ?? undefined, opened: [...(evidenceBy.get(x.alert)?.get(e.actor)?.keys() ?? [])], ...(typeof p.ceir === "boolean" ? { ceir: p.ceir } : {}) };
        break;
      }
      case "SIM_OPENED": {
        const m = simOpened.get(p.alert) ?? new Map<string, Set<string>>();
        m.set(e.actor, (m.get(e.actor) ?? new Set<string>()).add(tnorm(p.msisdn)));
        simOpened.set(p.alert, m);
        break;
      }
      case "EVIDENCE_OPENED": {
        const m = evidenceOpened.get(p.alert) ?? new Map<string, { by: string; at: number }>();
        if (!m.has(p.piece)) m.set(p.piece, { by: e.actor, at: e.at });
        evidenceOpened.set(p.alert, m);
        mark(evidenceBy, p.alert, e.actor, p.piece, e.at);
        break;
      }
      case "TELCO_COUNT": {
        telcoCounts.set(p.alert, [...(telcoCounts.get(p.alert) ?? []), { alert: p.alert, typed: p.typed, ok: Boolean(p.ok), by: e.actor, at: e.at }]);
        break;
      }
      case "TRACE_LINK": {
        if (p.verdict === "opened") { const o = linkOpened.get(p.alert) ?? new Set<string>(); o.add(p.link); linkOpened.set(p.alert, o); mark(linkOpenedBy, p.alert, e.actor, p.link, e.at); break; }
        const r: LinkReview = { alert: p.alert, link: p.link, verdict: p.verdict, reason: p.reason ?? "", by: e.actor, at: e.at, openedAt: p.openedAt ?? null, bulk: Boolean(p.bulk), code: p.code ?? null, recordsDisagree: Boolean(p.recordsDisagree), putBack: Boolean(p.putBack), basis: p.basis ?? null, blind: p.blind ?? null };
        reviewLog.push(r);
        const m = linkReviews.get(p.alert) ?? new Map<string, LinkReview>();
        m.set(p.link, r); linkReviews.set(p.alert, m);
        break;
      }
      case "TELCO_HANDOFF":
        // Older hand-offs carry no CEIR flag: the decision on the same alert says whether DoT was asked.
        handoffs.set(p.hid, { hid: p.hid, alert: p.alert, action: p.action, ceir: typeof p.ceir === "boolean" ? p.ceir : Boolean([...telco].reverse().find((t) => t.alert === p.alert)?.ceir), by: e.actor, at: e.at, due: p.due, links: p.links ?? [], replies: {} });
        break;
      case "HANDOFF_REPLY": {
        const h = handoffs.get(p.hid);
        if (h) h.replies[p.caseId] = { reply: p.reply, by: e.actor, at: e.at, ...(typeof p.amount === "number" ? { amount: p.amount } : {}) };
        break;
      }
      case "TELCO_SIGNOFF": {
        const x = telcoPending.get(p.sid);
        if (x) Object.assign(x, { status: p.approved ? "signed" : "sent-back", signedBy: e.actor, signedAt: e.at, signNote: p.note ?? "" });
        break;
      }
      case "TELCO_WITHDRAWN":
        // The ask is gone; an earlier send-back on the alert, if any, is again the last word he has to answer.
        telcoPending.delete(p.sid);
        break;
      case "TELCO_LINK":
        links.push({ alert: p.alert, to: p.to, ok: Boolean(p.ok), docs: p.docs ?? [], towers: p.towers ?? [], shops: p.shops ?? [], why: p.why ?? "", by: e.actor, at: e.at });
        break;
      case "RETURN_CHECK":
        returnChecks.push({ rid: p.rid, kind: p.kind, lines: p.lines ?? [], by: e.actor, at: e.at });
        break;
      case "RETURN_DECISION":
        returnByItem.set(p.rid, { rid: p.rid, outcome: p.outcome, numbers: p.numbers ?? [], reason: p.reason ?? "", note: p.note ?? "", flags: p.flags ?? [], by: e.actor, at: e.at, from: p.from ?? null });
        break;
      case "DRAFT_SIGNED":
        drafts.set(p.alert, { alert: p.alert, lines: p.lines ?? [], removed: p.removed ?? 0, hash: p.hash, by: e.actor, at: e.at });
        break;
      case "TRACE_SAVED":
        traces.set(p.alert, { alert: p.alert, version: p.version, hash: p.hash, pins: p.pins, ticks: p.ticks ?? [], note: p.note ?? "", by: e.actor, at: e.at, vsAi: p.vsAi ?? null });
        break;
      case "TRAIL_SAVED":
        trails.set(p.caseId, { caseId: p.caseId, version: p.version, hash: p.hash, pins: p.pins, holds: p.holds ?? {}, note: p.note ?? "", by: e.actor, at: e.at, reached: Array.isArray(p.reached) ? p.reached : reachedOf(p.pins), source: p.source === "scalpel" ? "scalpel" : "hand",
          leftOut: Array.isArray(p.leftOut) ? p.leftOut : [], cuts: Array.isArray(p.cuts) ? p.cuts : [], calls: p.calls && typeof p.calls === "object" ? p.calls : {} });
        break;
      case "HOLDER_CALL": {
        const t = trails.get(p.caseId);
        if (t) {
          const calls = { ...t.calls };
          if (p.call) calls[p.account] = p.call; else delete calls[p.account];
          trails.set(p.caseId, { ...t, version: p.version, hash: p.hash ?? t.hash, reached: Array.isArray(p.reached) ? p.reached : t.reached, calls, by: e.actor, at: e.at });
        }
        break;
      }
      case "POLICE_ASK":
        policeAsks.set(p.caseId, [...(policeAsks.get(p.caseId) ?? []), { what: String(p.what), to: String(p.to), by: e.actor, at: e.at }]);
        break;
      case "EVIDENCE_TAKEN":
        taken.set(p.caseId, { by: e.actor, at: e.at });
        break;
      case "INTAKE_SAVED":
        intakes.set(p.caseId, { caseId: p.caseId, by: e.actor, at: e.at, answers: p.answers ?? {}, leftOut: Array.isArray(p.leftOut) ? p.leftOut : [] });
        break;
      case "ACCOUNT_OPENED":
        opened.set(p.caseId, (opened.get(p.caseId) ?? new Set()).add(String(p.account)));
        break;
      case "PLAN_NOTE":
        handovers.set(p.caseId, { text: String(p.text ?? ""), by: e.actor, at: e.at, warnings: Array.isArray(p.warnings) ? p.warnings : [] });
        break;
      case "DOT_FRI":
        for (const n of p.msisdns as string[]) fri.set(n, { band: p.band, at: e.at, alert: p.alert });
        break;
      case "TELCO_GROUP":
        groups.push({ gid: p.gid, alert: p.alert, anchor: p.anchor, action: p.action, sims: p.sims ?? [], outcome: p.outcome, refused: p.refused ?? [], note: p.note ?? "", by: e.actor, at: e.at });
        break;
      case "TELCO_SHOP":
        shops.push({ pos: p.pos, alert: p.alert, outcome: p.outcome, why: p.why, docs: p.docs ?? [], by: e.actor, at: e.at });
        break;
      case "PROOF_CHECK":
        proofChecks.push({ caseId: e.caseId, pid: p.pid, typed: p.typed, ok: p.ok, issues: p.issues ?? [], sentTo: p.sentTo ?? [], by: e.actor, at: e.at });
        break;
      case "LEA_CHECK":
        leaChecks.push({ req: p.req, kind: p.kind, ref: p.ref ?? "", ok: Boolean(p.ok), text: p.text ?? "", by: e.actor, at: e.at });
        break;
      case "LEA_DECISION":
        leaByReq.set(p.req, { req: p.req, outcome: p.outcome, numbers: p.numbers ?? [], from: p.from ?? 0, to: p.to ?? 0, reason: p.reason ?? "", note: p.note ?? "", flags: p.flags ?? [], hash: p.hash ?? null, by: e.actor, at: e.at });
        break;
      case "PROOF_SIGNED":
        proofSigned.set(e.caseId, { by: e.actor, at: e.at, hash: p.hash, issues: p.issues ?? 0 });
        break;
      case "POLICE_PACKET":
        packets.set(p.alert, e.at);
        break;
      case "SIM_CHECK":
        checks.push({ msisdn: p.msisdn, swappedHoursAgo: p.swappedHoursAgo, at: e.at, by: e.actor });
        break;
    }
  }
  for (const row of holds.values()) {
    const policy = policyNow(row.hold.events[0]!.at);
    row.hold = settle(row.hold, policy, now).hold;
    row.clocks = clockViews(row.hold, policy, now);
  }
  const holdByAccount = new Map<string, HoldRow>();
  for (const h of holds.values()) if (h.hold.state === "ACTIVE") holdByAccount.set(h.hold.account, h);
  const pendingByAccount = new Map<string, Proposal>();
  for (const pr of proposals.values()) if (pr.status === "pending") pendingByAccount.set(pr.account, pr);
  const decisionByAccount = new Map<string, Decision>();
  const returned = new Map<string, Decision>();
  for (const dd of decisions.values()) {
    if (dd.open) { decisionByAccount.set(dd.account, dd); returned.delete(dd.account); }
    else if (!decisionByAccount.has(dd.account)) returned.set(dd.account, dd);
  }
  const telcoByAlert = new Map(telco.map((t) => [t.alert, t] as const));
  const linkOf = new Map(links.filter((l) => l.ok).map((l) => [l.alert, l] as const));
  const trailOfAccount = new Map<string, SavedTrail>();
  for (const t of trails.values()) for (const a of t.reached) if (!trailOfAccount.has(a)) trailOfAccount.set(a, t);
  return { now, chain, telco, telcoByAlert, telcoPending: [...telcoPending.values()], fri, packets, traces, linkReviews, linkOpened, linkOpenedBy, evidenceOpened, evidenceBy, spots, rechecks, ruleoutReviews, ruleoutRefused, telcoCounts, reviewLog, handoffs: [...handoffs.values()], groups, shops, proofChecks, proofSigned, leaChecks, leaByReq, links, linkOf, returnChecks, returnByItem, drafts, trails, trailOfAccount, decisions: [...decisions.values()], decisionByAccount, returned, proposals: [...proposals.values()], holds: [...holds.values()], asks: [...asks.values()], actions, checks, holdByAccount, pendingByAccount, findings, seedRotation, closed, intakes, taken, policeAsks, handovers, opened, simOpened };
}

/** Read once per page render: the header and the page share it instead of each asking the database. */
export const desk = cache(async (): Promise<Desk> => {
  const s = await store();
  const [chain, now] = await Promise.all([s.chain(), demoNow(s)]);
  return fold(chain, now);
});

// ---------- telecom ----------

export interface PhoneTarget { kind: "IMEI" | "MSISDN" | "ROUTE"; value: string; label: string; signals: Signal[]; gate: GateResult | null; refusal: string[]; collateral: string | null }

/** The rules on a telecom block: R5 (protected numbers), R6 (spoofed numbers), R7 (enough signs, one from the network), plus a collateral check for routes. */
export function phoneTarget(kind: PhoneTarget["kind"], value: string, now: number, checks: SimCheck[] = []): PhoneTarget {
  const m = model();
  const policy = policyNow(now);
  const rig: WRig | undefined = kind === "IMEI" ? m.rigByImei.get(value) : kind === "ROUTE" ? W.rigs.find((r) => r.route === value) : m.rigOfSim.get(value);
  const solo = kind === "MSISDN" ? m.soloByNumber.get(value) : undefined;
  const calls = W.calls.filter((c) => (kind === "IMEI" ? c.imei === value : kind === "ROUTE" ? c.imei === rig?.imei : c.realSim === value || c.shownCaller === value));
  const victimsCalled = new Set(calls.map((c) => c.to)).size;
  const signals: Signal[] = [];
  if (rig && rig.sims.length > 5) signals.push("HANDSET_GT5_SIMS");
  if (rig?.kind === "simbox") signals.push("SIMBOX_ROUTE");
  const swapAt = solo?.swappedAt ?? m.phoneByNumber.get(value)?.swappedAt ?? null;
  const checked = checks.filter((c) => c.msisdn === value).at(-1);
  if ((checked ? checked.swappedHoursAgo !== null && checked.swappedHoursAgo <= 72 : swapAt !== null && now - swapAt <= 72 * 3_600_000)) signals.push("SIM_SWAP_LT_72H");
  if (victimsCalled >= 3) signals.push("GE3_CASE_LINKED_SENDERS");
  const shownOnly = kind === "MSISDN" && m.spoofed.has(value) && !calls.some((c) => c.realSim === value);
  const label = kind === "IMEI" ? `Handset ${value}${rig ? ` (${rig.kind === "simbox" ? "SIM box" : "phone"} with ${rig.sims.length} SIMs)` : ""}`
    : kind === "ROUTE" ? value : `Number ${value}`;
  const refusal: string[] = [];
  let collateral: string | null = null;
  let gate: GateResult | null = null;
  if (kind === "ROUTE") {
    if (!rig) refusal.push("Unknown route");
    else if (rig.genuineLinesOnRoute > 0) {
      collateral = `${rig.genuineLinesOnRoute} genuine business lines also use this route. Blocking it would cut them off: block the SIM box handset instead.`;
      refusal.push(collateral);
    }
    if (signals.length < 2) refusal.push(`Only ${plural(signals.length, "warning signs")}; a block needs 2, one of them from the network`);
  } else {
    const action = kind === "IMEI" ? { kind: "IMEI_BLOCK" as const, imei: value } : { kind: "MSISDN_BLOCK" as const, msisdn: value };
    gate = evaluateGate(action, {
      at: now, requester: "TELCO_SELF", assessment: { role: "normal", muleScore: 0, signals }, officerConfirmed: false,
      evidenceRecordId: `CDR-${value}`, msisdn: kind === "MSISDN" ? { number: value, spoofSuspected: shownOnly } : undefined,
    }, policy);
    if (gate.decision === "DENY" || gate.decision === "ROUTE") refusal.push(...gate.checks.filter((c) => !c.ok).map((c) => c.note));
  }
  return { kind, value, label, signals, gate, refusal, collateral };
}

export function simSwapLookup(msisdn: string, now: number): number | null {
  const m = model();
  const at = m.soloByNumber.get(msisdn)?.swappedAt ?? m.phoneByNumber.get(msisdn)?.swappedAt ?? null;
  if (at === null || at > now) return null;
  return Math.round((now - at) / 3_600_000);
}

// ---------- actions ----------

export { DeskError, must };
export const id = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export interface ActionResult { message: string }

export async function proposeHold(u: User, account: string, amount: number, note: string): Promise<ActionResult> {
  must(u.role === "officer", "Only the fraud officer proposes holds.");
  const m = model();
  const v = m.accounts.get(account);
  must(v, "Unknown account.");
  const caseId = m.caseOfAccount.get(account) ?? "CASE-?";
  must(Number.isSafeInteger(amount) && amount > 0, "Enter an amount.");
  must(amount <= v.traced, `The hold can't be more than the victim money still in the account (${inr(v.traced)}).`);
  must(amount % 100 === 0, "Holds are whole rupees.");
  const s = await store();
  const now = await demoNow(s);
  const pid = id("P");
  const ai = aiView(v, now);
  must(ai.suggest !== "SEND_BACK", "The police request can't be used as it is: send it back instead of holding.");
  const agreed = ai.suggest === "HOLD";
  await s.append([
    { at: now, actor: u.id, type: "DECISION", caseId, payload: { did: id("D"), account, ai: { suggest: ai.suggest, confidence: ai.confidence, clash: ai.clash }, choice: "HOLD", reason: agreed ? REASONS[0] : "Other", note, agreed, needsSignoff: !agreed && ai.confidence >= SIGNOFF_AT, pid } },
    { at: now, actor: u.id, type: "PROPOSE", caseId, payload: { pid, kind: "HOLD", account, amount, note } },
  ], (chain) => {
    const d = fold(chain, now);
    must(!d.pendingByAccount.has(account), "A proposal for this account is already waiting for the supervisor.");
    must(!d.holdByAccount.has(account), "This account already has an active hold.");
  });
  await s.notify([{ at: now, to: "vikram", text: `${u.name} proposed a hold of ${inr(amount)} on ${holderName(v.a)} (${caseId})`, link: "/approvals" }]);
  return { message: `Sent to the supervisor: hold ${inr(amount)} on ${holderName(v.a)}.` };
}

export async function proposeRelease(u: User, holdId: string, note: string): Promise<ActionResult> {
  must(u.role === "officer", "Only the fraud officer proposes a release.");
  const s = await store();
  const now = await demoNow(s);
  const row = fold(await s.chain(), now).holds.find((h) => h.hold.id === holdId);
  must(row && row.hold.state === "ACTIVE", "This hold is not active.");
  must(note.trim().length >= 10, "Say in your own words why the money should go back to the holder.");
  const label = holderName(model().accounts.get(row.hold.account)!.a);
  await s.append([{ at: now, actor: u.id, type: "PROPOSE", caseId: row.caseId, payload: { pid: id("P"), kind: "RELEASE", account: row.hold.account, amount: row.hold.amount, holdId, note } }], (c) => {
    must(!fold(c, now).pendingByAccount.has(row.hold.account), "A proposal for this account is already waiting.");
  });
  await s.notify([{ at: now, to: "vikram", text: `${u.name} proposed releasing the hold on ${label} (${row.ref})`, link: "/approvals" }]);
  return { message: `Release of ${row.ref} sent to the supervisor.` };
}

/** An order reference as courts and police write it: letters, a number, then the year (CMM/123/2026, PS-42-2026, Cr. 45/2026). */
const ORDER_REF = /^[A-Za-z][A-Za-z.\s]*[\/\- ]\s*\d+\s*[\/\-]\s*20\d\d$/;

/** Priya asks to send held money back to the victims. It needs an order; Scalpel drafts the split, Vikram approves. */
export async function proposeReturn(u: User, holdId: string, orderKind: string, orderRef: string): Promise<ActionResult> {
  must(u.role === "officer", "Only the fraud officer proposes a return.");
  must(orderKind in ORDER_KINDS, "Pick the order you have.");
  const ref = orderRef.trim();
  must(ref.length > 0, "Type the order's reference number.");
  must(ORDER_REF.test(ref), "Type the reference as it is written on the order: court or office letters, the order number and the year, e.g. CMM/123/2026.");
  const s = await store();
  const now = await demoNow(s);
  const dk = fold(await s.chain(), now);
  const row = dk.holds.find((h) => h.hold.id === holdId);
  must(row && row.hold.state === "ACTIVE", "This hold is not active.");
  must(orderKind !== "POLICE" || row.hold.amount < POLICE_RESTORE_BELOW, "From ₹50,000 up, the money goes back only on a court order.");
  const split = returnSplit(dk, row.hold.account, row.caseId, row.hold.amount);
  must(split.length > 0, "No victim's money is traced in this account, so there is nobody to return it to.");
  const label = holderName(model().accounts.get(row.hold.account)!.a);
  await s.append([{ at: now, actor: u.id, type: "PROPOSE", caseId: row.caseId, payload: { pid: id("P"), kind: "RETURN", account: row.hold.account, amount: row.hold.amount, holdId, note: `${ORDER_KINDS[orderKind as OrderKind]}: ${ref}`, order: { kind: orderKind, ref }, split: split as unknown as Json } }], (c) => {
    must(!fold(c, now).pendingByAccount.has(row.hold.account), "A proposal for this account is already waiting.");
  });
  await s.notify([{ at: now, to: "vikram", text: `${u.name} proposed returning ${inr(row.hold.amount)} from ${label} to ${plural(split.length, "victims")} (${row.ref})`, link: "/approvals" }]);
  return { message: `Return of ${row.ref} sent to the supervisor, split between ${plural(split.length, "victims")}.` };
}

/** What still stops a case from closing; empty when Meera can sign it closed. */
export function closeBlockers(d: Desk, caseId: string): string[] {
  const rows = d.holds.filter((h) => h.caseId === caseId);
  const out: string[] = [];
  if (!rows.length) out.push("No hold was ever placed on this case.");
  const live = rows.filter((h) => h.hold.state === "ACTIVE").length;
  if (live) out.push(`${live} ${live === 1 ? "hold is" : "holds are"} still active: return or release ${live === 1 ? "it" : "them"} first.`);
  const waiting = d.proposals.filter((p) => p.caseId === caseId && p.status === "pending").length;
  if (waiting) out.push(`${waiting} ${waiting === 1 ? "proposal is" : "proposals are"} still waiting for the supervisor.`);
  // Work the officer or the supervisor still owes: a case isn't over because its first holds were settled.
  if (rows.length) {
    if (!d.trails.has(caseId)) out.push("The officer hasn't traced this case yet.");
    const open = draftPlan(d, caseId, (x) => x).filter((r) => !r.emptied).length;
    if (open) out.push(`${count(open, "accounts")} still to decide: the officer hasn't settled ${open === 1 ? "it" : "them"} yet.`);
    const calls = d.decisions.filter((x) => x.caseId === caseId && x.open && x.needsSignoff && !x.signoff && !x.pid).length;
    if (calls) out.push(`${count(calls, "calls")} still ${calls === 1 ? "waits" : "wait"} for the supervisor's sign-off.`);
  }
  if (d.closed.has(caseId)) out.push("Already signed closed.");
  return out;
}

/** Meera signs a case closed: every hold is returned or released, and the totals go into the record. */
export async function closeCase(u: User, caseId: string): Promise<ActionResult> {
  must(u.role === "auditor", "Only compliance signs a case closed.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const block = closeBlockers(d, caseId);
  must(!block.length, block[0] ?? "");
  const rows = d.holds.filter((h) => h.caseId === caseId);
  const returned = rows.filter((h) => h.returned).reduce((t, h) => t + h.hold.amount, 0);
  const released = rows.filter((h) => !h.returned).reduce((t, h) => t + h.hold.amount, 0);
  await s.append([{ at: now, actor: u.id, type: "CASE_CLOSED", caseId, payload: { returned, released, holds: rows.length } }],
    (c) => must(!fold(c, now).closed.has(caseId), "Already signed closed."));
  await s.notify([{ at: now, to: "priya", text: `${u.name} signed ${caseId} closed: ${inr(returned)} back to victims.`, link: `/case/${caseId}` }]);
  return { message: `${caseId} signed closed: ${inr(returned)} returned to victims, ${inr(released)} released to holders.` };
}

export interface ReviewInput { checks: string[]; spot: number | null; seconds: number; code: string }

const refsOf = (c: AuditEntry[]) => new Set(c.filter((e) => e.type === "HOLD_PLACED").map((e) => String((e.payload as { ref?: string }).ref ?? "")));
const REF_TAKEN = "Another hold took this reference at the same moment. Please try again.";
/** The supervisor's decision. Two approvals at the same moment would work out the same hold reference (the number the
 *  holder signs in with), so the one that lands second is worked out again on the longer record. */
export async function decide(...args: Parameters<typeof decideOnce>): Promise<ActionResult> {
  return retryRef(() => decideOnce(...args));
}
async function retryRef<T>(fn: () => Promise<T>): Promise<T> {
  for (let n = 0; ; n++) {
    try { return await fn(); }
    catch (e) { if (n >= 8 || !(e instanceof DeskError) || e.message !== REF_TAKEN) throw e; }
  }
}
type EntryDraft = Omit<AuditEntry, "seq" | "prevHash" | "hash">;
/** The chain as it will stand once these entries are written (their hashes are worked out at the real write). */
const withDrafts = (chain: AuditEntry[], drafts: EntryDraft[]): AuditEntry[] => [...chain, ...drafts.map((x, i) => ({ ...x, seq: chain.length + 1 + i, prevHash: "", hash: "" }) as AuditEntry)];

async function decideOnce(u: User, pid: string, approved: boolean, note: string, review: ReviewInput = { checks: [], spot: null, seconds: 0, code: "" }, batch: { size: number; spot: string } | null = null, first: EntryDraft[] = []): Promise<ActionResult> {
  const s = await store();
  const now = await demoNow(s);
  const x = decideDrafts(u, pid, approved, note, review, batch, withDrafts(await s.chain(), first), now);
  await s.append([...first, ...x.drafts], (c) => x.check(c));
  await s.notify(x.notes.map((n) => ({ ...n, at: now })));
  return { message: x.msg };
}
/** Everything one decision writes, worked out against the chain it is given; nothing is stored here. */
function decideDrafts(u: User, pid: string, approved: boolean, note: string, review: ReviewInput, batch: { size: number; spot: string } | null, chain: AuditEntry[], now: number) {
  must(u.role === "supervisor", "Only the supervisor approves.");
  let msg = "", newRef: string | null = null;
  const notes: { to: string; text: string; link: string }[] = [];
  const pre = fold(chain, now).proposals.find((p) => p.pid === pid);
  must(pre, "Unknown proposal.");
  must(pre.by !== u.id, "You proposed this yourself. Someone else must approve it (two-person rule).");
  const v = model().accounts.get(pre.account)!;
  // A hold is approved only after the supervisor has checked the evidence himself (four checks and a spot-check).
  let rv: { [k: string]: Json } | null = null;
  if (pre.kind === "HOLD") {
    // A hold is decided only on his own locked findings. Going against them needs a written reason Meera sees.
    const d0 = fold(chain, now);
    if (batch) {
      // Only approveClean calls with a batch: it has checked the group and his full review of the picked hold.
      const hr = holdReview(d0, pid);
      const rec = hr ? recordView(d0, pid, hr.path.map((x) => ({ from: x.fromId, kind: x.kind }))) : null;
      rv = { checks: [], spot: null, seconds: Math.max(0, Math.min(36_000, Math.round(review.seconds))), code: null, recordProblem: rec ? recordProblem(rec) : null, batch };
    }
    const lf = batch ? null : d0.findings.get(pid);
    if (!batch) must(lf && lf.by === u.id, "Save your review of Scalpel's brief first.");
    if (lf) {
    if (!approved) {
      must((SEND_BACK_CODES as readonly string[]).includes(review.code), "Pick why you are sending it back.");
      must(review.code !== "Other" || note.trim().length >= 5, "Write a short note for 'Other'.");
    }
    const problem = findsProblem(lf.findings);
    const against = approved ? problem : !problem;
    must(!against || note.trim().length >= 10, approved
      ? "Your own answers say this hold has a problem. Write why you approve it anyway (Meera sees this)."
      : "Your own answers found no problem. Write why you send it back anyway (Meera sees this).");
    const hr = holdReview(d0, pid);
    const rec = hr ? recordView(d0, pid, hr.path.map((x) => ({ from: x.fromId, kind: x.kind }))) : null;
    rv = { checks: [...REVIEW_CHECKS], spot: null, seconds: Math.max(0, Math.min(36_000, Math.round(review.seconds))), code: approved ? null : review.code,
      findings: lf.findings as unknown as Json, revisedAfter: lf.revisedAfter, against, recordProblem: rec ? recordProblem(rec) : null };
    }
  }
  const why = approved ? note : [review.code, note.trim()].filter(Boolean).join(": ");
  const drafts: Omit<AuditEntry, "seq" | "prevHash" | "hash">[] = [{ at: now, actor: u.id, type: "DECIDE", caseId: pre.caseId, payload: { pid, approved, note: why, ...(rv ? { review: rv } : {}) } }];
  if (approved && pre.kind === "HOLD") {
    const holdId = id("HOLD");
    const used = refsOf(chain);
    let seq = chain.length + 1;
    while (used.has(holdRef(seq))) seq++;
    const ref = holdRef(seq);
    newRef = ref;
    drafts.push({ at: now, actor: u.id, type: "HOLD_PLACED", caseId: pre.caseId, payload: { pid, holdId, ref, account: pre.account, amount: pre.amount, requestId: v.request.id } });
    drafts.push({ at: now, actor: "system", type: "NOTICE_SENT", caseId: pre.caseId, payload: { holdId, ref, channel: "SMS and email" } });
    notes.push({ to: `holder:${ref}`, text: `SDB Bank: ${inr(pre.amount)} in your account is on hold because of a police request linked to a fraud complaint.${restIsFree(model().accounts.get(pre.account)!.balance, pre.amount) ? " The rest of your money is free to use." : ""} Reference ${ref}. Reply at the SDB Bank hold page.`, link: "/portal/status" });
    notes.push({ to: pre.by, text: `${u.name} approved your hold of ${inr(pre.amount)} on ${holderName(v.a)}. Hold ${ref} placed and the holder told.`, link: `/case/${pre.caseId}` });
    notes.push({ to: "meera", text: `New hold ${ref}: ${inr(pre.amount)} on ${holderName(v.a)}`, link: "/assure" });
    msg = `Approved. Hold ${ref} placed and the account holder notified.`;
  } else if (approved && pre.kind === "RETURN") {
    drafts.push({ at: now, actor: u.id, type: "RETURNED", caseId: pre.caseId, payload: { holdId: pre.holdId!, order: pre.order as unknown as Json, split: (pre.split ?? []) as unknown as Json } });
    const row = fold(chain, now).holds.find((h) => h.hold.id === pre.holdId);
    if (row) notes.push({ to: `holder:${row.ref}`, text: `SDB Bank: on ${pre.order?.ref ?? "an order"}, ${inr(pre.amount)} held under ${row.ref} has been returned to the fraud victims. The hold is closed.`, link: "/portal/status" });
    notes.push({ to: pre.by, text: `${u.name} approved returning ${inr(pre.amount)} from ${holderName(v.a)} to ${pre.split?.length ?? 0} victims.`, link: "/holds" });
    notes.push({ to: "meera", text: `${inr(pre.amount)} returned to victims on ${pre.caseId}`, link: "/assure" });
    msg = `Approved. ${inr(pre.amount)} returned to ${plural(pre.split?.length ?? 0, "victims")}.`;
  } else if (approved && pre.kind === "RELEASE") {
    drafts.push({ at: now, actor: u.id, type: "RELEASED", caseId: pre.caseId, payload: { holdId: pre.holdId!, note: pre.note } });
    const row = fold(chain, now).holds.find((h) => h.hold.id === pre.holdId);
    if (row) notes.push({ to: `holder:${row.ref}`, text: `SDB Bank: the hold ${row.ref} on your account has been lifted. Your full balance is available.`, link: "/portal/status" });
    notes.push({ to: pre.by, text: `${u.name} approved the release on ${holderName(v.a)}.`, link: "/holds" });
    msg = "Approved. Hold released and the holder told.";
  } else {
    notes.push({ to: pre.by, text: `${u.name} sent back your ${pre.kind === "HOLD" ? "hold" : pre.kind === "RETURN" ? "return to victims" : "release"} on ${holderName(v.a)}${why ? `: "${why}"` : ""}`, link: `/case/${pre.caseId}` });
    msg = "Sent back. The officer has been told.";
  }
  return { drafts, notes, msg, check: (c: AuditEntry[]) => {
    const p = fold(c, now).proposals.find((x) => x.pid === pid);
    must(p && p.status === "pending", "Someone already decided this proposal.");
    must(!newRef || !refsOf(c).has(newRef), REF_TAKEN);
  } };
}

export async function decideAccount(u: User, account: string, choice: Choice, reason: string, note: string, amount: number | null = null, first: { choice: Choice; amount: number | null } | null = null, extra: { [k: string]: Json } = {}, quiet = false, onCase: string | null = null, into: { drafts: EntryDraft[]; checks: ((c: AuditEntry[]) => void)[] } | null = null): Promise<ActionResult> {
  must(u.role === "officer", "Only the fraud officer decides on accounts.");
  must(["HOLD", "NO_HOLD", "SEND_BACK"].includes(choice), "Pick what to do.");
  must((REASONS as readonly string[]).includes(reason), "Pick a reason.");
  const m = model();
  must(m.accounts.get(account), "Unknown account.");
  const s = await store();
  const now = await demoNow(s);
  const d0 = fold(await s.chain(), now);
  // A plan names its own case: the account is decided on that case's trail, never on whichever trail reached it first.
  const tr = onCase ? d0.trails.get(onCase) : d0.trailOfAccount.get(account);
  must(tr, "Follow the money to this account in the trail workbench and save your trail before deciding.");
  must(!onCase || tr.reached.includes(account), `This account is not on the ${onCase} trail.`);
  const caseId = tr.caseId;
  // The account as her trail sees it: her ruled-out arrows and her holder calls are already in the figures.
  const v = liveAccount(d0.trails, caseId, account);
  const ai = aiView(v, now, d0.fri.get(v.phone?.msisdn ?? "")?.band);
  // Holds are whole rupees on every path: a typed amount must be, and a trail or draft figure is floored once here.
  const hold = choice === "HOLD" ? (amount ?? Math.floor((tr.holds[account] ?? ai.amount) / 100) * 100) : 0;
  must(Number.isInteger(hold) && hold >= 0 && hold % 100 === 0, "Type the hold amount in whole rupees.");
  must(!(choice === "HOLD" && hold > ai.amount), `That is more than this account may hold: at most ${inr(ai.amount)} (the victims' money here, within what the police asked).`);
  // The hard cap, whatever counting rule her call picked: never more than the victims' money that came in, nor the balance.
  must(!(choice === "HOLD" && (hold > v.traced || hold > v.balance)), `That is more than this account may hold: victims' money here ${inr(v.traced)}, balance ${inr(v.balance)}.`);
  must(!(choice === "HOLD" && hold < 1000_00 && ai.amount >= 1000_00), "A hold must be at least ₹1,000.");
  must(!(choice === "HOLD" && ai.suggest === "SEND_BACK"), `This police request can't be used as it is (${ai.rules[0] ?? "rules"}). Send it back, or wait for a valid one.`);
  must(!(choice === "HOLD" && ai.amount <= 0), "There is no victims' money left here to hold.");
  must(!(choice === "HOLD" && v.gate.decision === "DENY"), `The rules don't allow a hold here: ${ai.rules[0] ?? ""}`);
  must(choice !== "SEND_BACK" || ai.rules.length > 0 || note.trim().length >= 5, "Say what the police must fix.");
  must(reason !== "Other" || note.trim().length >= 5, "Write a short note for 'Other'.");
  // "Overrule" means a person went against what was drafted: Scalpel's plan draft when there is one (a row sent
  // as drafted, opened or not, is never an overrule), else the AI's suggestion.
  const drafted = (extra.draft as { choice?: Choice } | undefined)?.choice ?? ai.suggest;
  const agreed = choice === drafted;
  // What she locked before Scalpel's view opened, and whether she moved after seeing it.
  const locked = first ?? { choice, amount: choice === "HOLD" ? hold : null };
  must(["HOLD", "NO_HOLD", "SEND_BACK"].includes(locked.choice), "Lock your own call before you see Scalpel's view.");
  const changedAfterAi = locked.choice !== choice || (choice === "HOLD" && locked.amount !== null && locked.amount !== hold);
  // A second look is needed whenever the final call differs from what the trace says, overrule or not: a draft can be
  // wrong too (Scalpel's salary carve-out), and an unopened row must not slip past.
  const needsSignoff = choice !== ai.suggest && ai.confidence >= SIGNOFF_AT;
  const did = id("D"), pid = choice === "HOLD" ? id("P") : undefined;
  const drafts: Omit<AuditEntry, "seq" | "prevHash" | "hash">[] = [
    { at: now, actor: u.id, type: "DECISION", caseId, payload: { did, account, ai: { suggest: ai.suggest, confidence: ai.confidence, clash: ai.clash }, choice, reason, note: note.trim().slice(0, 500), agreed, needsSignoff, first: locked, changedAfterAi, ...extra, pid: pid ?? null, trail: { caseId: tr.caseId, version: tr.version, hash: tr.hash }, amount: choice === "HOLD" ? hold : null } },
  ];
  if (pid) drafts.push({ at: now, actor: u.id, type: "PROPOSE", caseId, payload: { pid, kind: "HOLD", account, amount: hold, note: `${reason}${note ? `: ${note}` : ""}` } });
  const check = (c: AuditEntry[]) => {
    const d = fold(c, now);
    must(!d.decisionByAccount.has(account), "This account has already been decided.");
    must(!d.holdByAccount.has(account) && !d.pendingByAccount.has(account), "This account already has a hold or one waiting.");
  };
  // A plan collects every account's entries and writes them together.
  if (into) { into.drafts.push(...drafts); into.checks.push(check); }
  else await s.append(drafts, check);
  const who = holderName(v.a);
  // A plan sends one notification for all its rows (sendPlan); a single decision sends its own.
  if (quiet) { /* sendPlan notifies once */ }
  else if (pid) await s.notify([{ at: now, to: "vikram", text: `${u.name} proposed a hold of ${inr(hold)} on ${who} (${caseId})${agreed ? "" : ", overruling the AI"}`, link: "/approvals" }]);
  else if (needsSignoff) await s.notify([{ at: now, to: "vikram", text: `${u.name} overruled a confident AI on ${who} (${caseId}): ${CHOICE_LABEL[choice]}. Needs your sign-off.`, link: "/approvals" }]);
  return { message: pid ? `Sent to the supervisor: hold ${inr(hold)} on ${who}.` : needsSignoff ? `Recorded. You overruled a confident AI, so the supervisor will check it.` : `Recorded: ${CHOICE_LABEL[choice].toLowerCase()} for ${who}.` };
}

/** She asks the police who sent the hold requests for more: the FIR copy, or a court hold order. Recorded on the
 *  case; the police reply outside Scalpel. */
export async function askPolice(u: User, caseId: string, what: string): Promise<ActionResult> {
  must(u.role === "officer", "Only the fraud officer works a case.");
  const c = model().cases.find((x) => x.id === caseId);
  must(c, "Unknown case.");
  const label = what === "fir" ? "FIR copy" : what === "order" ? "court hold order" : "";
  must(label, "Pick what to ask for.");
  const req = c.accounts.map((a) => model().accounts.get(a)!).find((v) => c.complaints.some((k) => W.txns.find((t) => t.id === k.txnId)?.to === v.a.id));
  must(req, "No police request on this case to reply to.");
  const to = `${req.request.issuer.rank ?? ""} ${req.request.issuer.name}, ${req.request.issuer.station}`.trim();
  const s = await store();
  const now = await demoNow(s);
  await s.append([{ at: now, actor: u.id, type: "POLICE_ASK", caseId, payload: { caseId, what: label, to } }],
    (ch) => must(!(fold(ch, now).policeAsks.get(caseId) ?? []).some((x) => x.what === label), `You already asked for the ${label}.`));
  return { message: `Asked ${to} for the ${label}. It is on the case record.` };
}

/** She types a payment reference from a new complaint or a police letter; Scalpel looks it up in the bank's records.
 *  Read only: it says where the payment went and which case (if any) it belongs to. */
export async function lookupPaymentRef(u: User, caseId: string, raw: string): Promise<ActionResult> {
  must(u.role === "officer" || u.role === "supervisor", "Only bank staff can look up payments.");
  const ref = String(raw ?? "").trim().toUpperCase().replace(/\s+/g, "");
  must(ref.length >= 4, "Type the payment reference (for example TP0002794).");
  const t = W.txns.find((x) => x.id.toUpperCase() === ref);
  must(t, `${ref}: no such payment in the bank's records. Check the reference with the victim or the police.`);
  const m = model();
  const to = m.accounts.get(t.to);
  const here = m.cases.find((x) => x.complaints.some((k) => k.txnId === t.id));
  const paidTo = to ? holderName(to.a) : "an account outside this bank";
  const where = here ? (here.id === caseId ? "It is already on this case, so it is in the trace." : `It is already on ${here.id}.`)
    : to && m.cases.find((x) => x.accounts.includes(t.to)) ? `No complaint names it yet, but ${paidTo}'s account is on ${m.cases.find((x) => x.accounts.includes(t.to))!.id}. Send it to the complaints desk to add it as a new complaint.`
    : "No complaint or case names it yet. Send it to the complaints desk to open one.";
  return { message: `${t.id}: ${inr(t.amount)} on ${whenOf(t.at)} to ${paidTo}. ${where}` };
}

/** Priya's intake: her answer to every exception Scalpel found in the complaints. The trace stays locked until each
 *  one is settled; a complaint she leaves out drops its payment from the trace. */
export async function saveIntake(u: User, caseId: string, raw: Record<string, { choice?: string; note?: string }>): Promise<ActionResult> {
  must(u.role === "officer", "Only the fraud officer works a case.");
  const c = model().cases.find((x) => x.id === caseId);
  must(c, "Unknown case.");
  const checks = intakeChecks(caseId).filter((k) => !k.ok && k.choices.length);
  const answers: Intake["answers"] = {};
  for (const k of checks) {
    const a = raw?.[k.id];
    must(a && k.choices.includes(a.choice as CheckChoice), `${k.title}: pick what to do.`);
    const note = String(a.note ?? "").trim().slice(0, 300);
    must(note.length >= 5, `${k.title}: write a short note on why.`);
    answers[k.id] = { choice: a.choice as CheckChoice, note };
  }
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  must(!d.trails.has(caseId), "The trace has already started on this case.");
  const leftOut = leftOutOf(caseId, answers);
  must(leftOut.length < c.complaints.length, "Keep at least one victim's payment to trace from.");
  await s.append([{ at: now, actor: u.id, type: "INTAKE_SAVED", caseId, payload: { caseId, answers, leftOut } }]);
  return { message: checks.length ? `Intake saved: ${checks.length} exception${checks.length === 1 ? "" : "s"} settled${leftOut.length ? `, ${leftOut.length} payment${leftOut.length === 1 ? "" : "s"} left out` : ""}. You can start the trace.` : "Intake saved. You can start the trace." };
}

function livePins(caseId: string, leftOut: string[], cuts: Cut[], mules: string[] = []) {
  const lv = liveCase(caseId, leftOut, cuts, mules)!;
  const out = new Set(leftOut);
  const c = model().cases.find((x) => x.id === caseId)!;
  const vs = new Set(c.complaints.filter((k) => !out.has(k.txnId)).map((k) => k.victim));
  const ours = new Set(lv.view.accounts);
  const lab = (id: string) => { const t = W.txns.find((x) => x.id === id)!; return `${id} · ${inr(t.amount)}`; };
  const pins: TrailPin[] = [
    ...c.complaints.filter((k) => !out.has(k.txnId)).map((k) => ({ kind: "payment" as const, ref: k.txnId, label: lab(k.txnId) })),
    ...lv.tr.flows.filter((f) => ours.has(f.to) && Object.entries(f.taint).some(([v, q]) => vs.has(v) && q > 0)).map((f) => ({ kind: "move" as const, ref: f.txnId, label: lab(f.txnId) })),
  ];
  return { lv, pins, reached: lv.view.accounts.filter((a) => (lv.view.shareOf[a] ?? 0) > 0) };
}

/** She starts the trace after intake: the engine runs now, on the payments she confirmed. */
export async function runTrace(u: User, caseId: string): Promise<ActionResult> {
  must(u.role === "officer", "Only the fraud officer works a case.");
  const c = model().cases.find((x) => x.id === caseId);
  must(c, "Unknown case.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const intake = d.intakes.get(caseId);
  must(intake, "Check the complaints first: the trace starts from the payments you confirm.");
  const prev = d.trails.get(caseId);
  must(!prev, "Scalpel's trace is already your trail for this case.");
  const { lv, pins, reached } = livePins(caseId, intake.leftOut, []);
  const hash = trailHash(pins, {});
  await s.append([{ at: now, actor: u.id, type: "TRAIL_SAVED", caseId, payload: { caseId, version: 1, hash, pins, holds: {}, note: "Traced by Scalpel from the payments you confirmed.", reached, source: "scalpel", leftOut: intake.leftOut, cuts: [], calls: {} } }],
    (ch) => must(!fold(ch, now).trails.has(caseId), "Someone started this trace at the same time. Reload and try again."));
  return { message: `Traced from ${count(lv.stats.payments, "payments")}: ${lv.stats.reached} accounts still hold victims' money. Scalpel's draft is ready for your review.` };
}

/** One click: save her answers to the exceptions, then run the trace from the payments she kept. */
export async function saveAndTrace(u: User, caseId: string, raw: Record<string, { choice?: string; note?: string }>): Promise<ActionResult> {
  const s = await store();
  const d = fold(await s.chain(), await demoNow(s));
  if (!d.intakes.has(caseId)) await saveIntake(u, caseId, raw);
  return runTrace(u, caseId);
}

const count = (n: number, w: string) => `${n} ${n === 1 ? w.replace(/s$/, "") : w}`;

/** She rules an arrow on the map "not scam money" (or takes that back). Scalpel re-runs the trace and says what moved. */
export async function cutArrow(u: User, caseId: string, from: string, to: string, reason: string, undo = false): Promise<ActionResult> {
  must(u.role === "officer", "Only the fraud officer works a case.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const tr = d.trails.get(caseId);
  must(tr && tr.source === "scalpel", "Start the trace first.");
  must(model().accounts.has(from) && txnsOfArrow(from, to).length > 0, "That arrow isn't a payment between two accounts.");
  must(!d.decisions.some((x) => x.caseId === caseId) && !d.proposals.some((p) => p.caseId === caseId && !p.seed), "The plan for this case is sent: the trail is fixed now.");
  const has = tr.cuts.some((x) => x.from === from && x.to === to);
  must(undo ? has : !has, undo ? "That arrow isn't ruled out." : "You already ruled that arrow out.");
  const why = reason.trim().slice(0, 300);
  must(undo || why.length >= 5, "Say why this payment isn't scam money (for example: the holder sold goods, invoice seen).");
  const busy = [...new Set(txnsOfArrow(from, to).map((t) => W.txns.find((x) => x.id === t)!.to))].some((a) => d.holdByAccount.has(a) || d.pendingByAccount.has(a) || d.decisionByAccount.has(a));
  must(!busy, "That account is already decided; this arrow can't change now.");
  const cuts = undo ? tr.cuts.filter((x) => !(x.from === from && x.to === to)) : [...tr.cuts, { from, to, reason: why }];
  const before = draftTotal(d, caseId);
  const { pins, reached } = livePins(caseId, tr.leftOut, cuts, mulesOf(tr));
  const version = tr.version + 1;
  await s.append([{ at: now, actor: u.id, type: "TRAIL_SAVED", caseId, payload: { caseId, version, hash: trailHash(pins, {}), pins, holds: {}, note: undo ? `Put back ${endName(from)} → ${endName(to)}.` : `Ruled out ${endName(from)} → ${endName(to)}: ${why}`, reached, source: "scalpel", leftOut: tr.leftOut, cuts: cuts as unknown as Json, calls: tr.calls as unknown as Json } }],
    (ch) => must((fold(ch, now).trails.get(caseId)?.version ?? 0) === version - 1, "Someone changed this trail at the same time. Reload and try again."));
  const after = draftTotal(fold(await s.chain(), now), caseId);
  const diff = after.total - before.total, gone = before.accounts - after.accounts;
  return { message: `${undo ? "Put back" : "Ruled out"} ${endName(from)} → ${endName(to)}. Scalpel re-ran the trace: holds ${diff === 0 ? "unchanged" : `${diff < 0 ? "down" : "up"} ${inr(Math.abs(diff))}`}${gone > 0 ? `, ${count(gone, "accounts")} dropped out` : gone < 0 ? `, ${count(-gone, "accounts")} back on the trail` : ""}.` };
}

function draftTotal(d: Desk, caseId: string) {
  const rows = draftPlan(d, caseId, (x) => x);
  return { total: rows.reduce((t, r) => t + (r.choice === "HOLD" ? r.amount : 0), 0), accounts: rows.length };
}

/** What she sends with the plan: the handover note, Scalpel's pre-send warnings and her answer to them, and the
 *  accounts she opened (the random check must be one of them). */
export interface PlanExtra { handover?: string; warnings?: string[]; override?: string; opened?: string[] }
export type PlanAnswer = { account: string };

const ROLE_REASON: Record<HolderRole, string> = { mule: REASONS[0], innocent: REASONS[0], takeover: REASONS[2], unsure: REASONS[4] };

/** Her call on who holds the money in one account, signed with the rows and facts she cites. A "mule" call makes the
 *  trace count that holder's own money as spent first, so the whole case re-traces; the answer says what moved. */
export async function callHolder(u: User, caseId: string, account: string, role: string, cited: string[], reason: string, review: number | null, finding: string, pick = "", via: { how?: "panel" | "list"; kept?: boolean; expect?: number | null } = {}): Promise<ActionResult> {
  must(u.role === "officer", "Only the fraud officer works a case.");
  const { userById } = await import("@/lib/users");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const tr = d.trails.get(caseId);
  must(tr && tr.source === "scalpel", "Start the trace first.");
  must(!d.decisions.some((x) => x.caseId === caseId) && !d.proposals.some((p) => p.caseId === caseId && !p.seed), "The plan for this case is sent: the calls are fixed now.");
  const name = (id: string) => userById(id)?.name ?? id;
  const before = draftPlan(d, caseId, name);
  const row = before.find((r) => r.account === account);
  must(row, "That account isn't on this case's draft.");
  const calls: Record<string, HolderCall> = { ...tr.calls };
  let message: string;
  if (role === "") {
    must(calls[account], "There is no call to take back.");
    delete calls[account];
    message = `Took back your call on ${row.name}.`;
  } else {
    must((HOLDER_ROLES as string[]).includes(role), "Pick who holds the money.");
    const r = role as HolderRole;
    must(!(cited ?? []).some((x) => row.facts.some((f) => f.id === x && f.disproved)), "That model clue is disproved by the account's own statement: it can't be cited.");
    const ids = new Set([...row.ledger.map((e) => e.id), ...row.facts.filter((f) => !f.disproved).map((f) => f.id)]);
    const cites = [...new Set((cited ?? []).map(String))].filter((x) => ids.has(x)).slice(0, 6);
    must(cites.length > 0, "Click the statement row or fact that convinced you.");
    must(r !== "mule" || cites.some((x) => row.ledger.some((e) => e.id === x)), "A mule call raises the hold: cite at least one statement row.");
    const why = reason.trim().slice(0, 300);
    // Her standard reason is checked again here, on the record: a reason the data doesn't back needs her own words.
    const std = pick && pick !== "other" ? row.reasons[r].find((x) => x.id === pick) ?? null : null;
    must(!pick || pick === "other" || std, "Pick one of the reasons shown.");
    must(!std || std.ok !== false || why.length >= 5, `"${std?.label}" doesn't match the data (${std?.fact}): say why in a few words.`);
    must(Boolean(std) || r === "mule" || why.length >= 5, pick === "other" ? "Say your reason in a few words." : "Pick a reason, or say in a few words why.");
    must(!row.read || row.read === r || std?.ok === true || why.length >= 5, "You are going against Scalpel's read: pick a reason the data backs, or say why.");
    if (r === "unsure") must(review !== null && Number.isFinite(review) && review > now && review <= now + 30 * DAY, "Pick a review date within 30 days.");
    calls[account] = { role: r, cited: cites, reason: std ? `${std.label}${why ? `: ${why}` : ""}` : why, pick: pick || undefined, check: std ? { label: std.label, ok: std.ok, fact: std.fact } : null, review: r === "unsure" ? review : null, finding: finding.trim().slice(0, 300), amount: 0, draft: row.draft, scalpel: row.read, by: u.id, at: now, how: via.how === "list" ? "list" : "panel", kept: Boolean(via.kept) && row.read === r };
    message = "";
  }
  // Re-trace with her calls, and sign the figure as it now stands.
  const mules = Object.entries(calls).filter(([, c]) => c.role === "mule").map(([a]) => a);
  const after = draftPlan({ ...d, trails: new Map(d.trails).set(caseId, { ...tr, calls }) } as Desk, caseId, name);
  const now1 = after.find((x) => x.account === account);
  if (calls[account]) {
    calls[account]!.amount = now1?.amount ?? 0;
    // The button showed a figure: if it has moved since the page was drawn, she sees the new one before she signs.
    must(via.expect == null || !movedPast(via.expect, now1?.amount ?? 0), `The figure on ${row.name} has moved to ${inr(now1?.amount ?? 0)} since this page was drawn. Look at it again, then sign.`);
    if (!calls[account]!.finding) calls[account]!.finding = `${ROLE_LABEL[calls[account]!.role]}: ${now1?.choice === "HOLD" ? `hold ${inr(now1.amount)}` : now1?.choice === "SEND_BACK" ? "send the police request back" : "no hold"}.`;
    message = `${row.name}: ${ROLE_LABEL[calls[account]!.role].toLowerCase()}. ${now1?.choice === "HOLD" ? `Hold ${inr(now1.amount)}` : now1?.choice === "SEND_BACK" ? "The police request goes back to them" : "No hold"}${now1 && now1.amount !== row.draft ? ` (Scalpel's fair-share draft was ${inr(row.draft)})` : ""}.`;
  }
  const moved = after.filter((x) => x.account !== account).map((x) => ({ x, was: before.find((b) => b.account === x.account)?.amount ?? 0 })).filter(({ x, was }) => Math.abs(x.amount - was) >= 100);
  const reopened = moved.filter(({ x }) => calls[x.account] && calls[x.account]!.amount !== x.amount);
  if (moved.length) message += ` Your call moved money elsewhere: ${moved.slice(0, 3).map(({ x, was }) => `${x.name} ${inr(was)} → ${inr(x.amount)}`).join(", ")}${moved.length > 3 ? ` and ${moved.length - 3} more` : ""}.`;
  if (reopened.length) message += ` Sign ${reopened.map(({ x }) => x.name).join(", ")} again: the figure changed.`;
  // One small entry per call (not the whole trail again): the trail's version moves on and the accounts it reaches
  // are worked out again, since a mule call can carry victims' money further or keep it back.
  const { pins, reached } = livePins(caseId, tr.leftOut, tr.cuts, mules);
  const version = tr.version + 1;
  await s.append([{ at: now, actor: u.id, type: "HOLDER_CALL", caseId, payload: { caseId, version, account, call: (calls[account] ?? null) as unknown as Json, hash: trailHash(pins, {}), reached } }],
    (ch) => must((fold(ch, now).trails.get(caseId)?.version ?? 0) === version - 1, "Someone changed this trail at the same time. Reload and try again."));
  return { message: message.trim() };
}

/** "Sign again": the same call at the figure as it stands now, for a row another call moved. The server keeps the rows
 *  and the reason that still hold; anything that no longer does sends her back to the open account. */
export async function resignHolder(u: User, caseId: string, account: string, expect: number): Promise<ActionResult> {
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const { userById } = await import("@/lib/users");
  const old = d.trails.get(caseId)?.calls?.[account];
  must(old, "There is no call to sign again.");
  const row = draftPlan(d, caseId, (id) => userById(id)?.name ?? id).find((r) => r.account === account);
  must(row, "That account isn't on this case's draft.");
  if (old.how === "group") {
    // Signed with the small group: it stays there while it is still small; past that it needs her own look.
    must(row.group === "batch", `${row.name} is no longer a small, ordinary holder. Open it and make your own call.`);
    must(!movedPast(expect, row.amount), `The figure on ${row.name} has moved to ${inr(row.amount)} since this page was drawn. Look at it again, then sign.`);
    return callBatch(u, caseId, [account], old.reason);
  }
  const ids = new Set([...row.ledger.map((e) => e.id), ...row.facts.filter((f) => !f.disproved).map((f) => f.id)]);
  const cited = old.cited.filter((x) => ids.has(x));
  must(cited.length > 0, `What you cited on ${row.name} is no longer on its statement. Open it and look again.`);
  const std = old.pick && old.pick !== "other" ? row.reasons[old.role].find((x) => x.id === old.pick) ?? null : null;
  must((std?.ok ?? null) === (old.check?.ok ?? null), `Your reason on ${row.name} no longer fits the record. Open it and look again.`);
  const words = std && old.reason.startsWith(std.label) ? old.reason.slice(std.label.length).replace(/^: /, "") : old.reason;
  return callHolder(u, caseId, account, old.role, cited, words, old.review, "", old.pick ?? "", { how: old.how === "list" ? "list" : "panel", kept: old.kept, expect });
}

/** She opened an account on the plan. Recorded once per account, so the random check can be proven later. */
export async function openAccount(u: User, caseId: string, account: string): Promise<ActionResult> {
  must(u.role === "officer", "Only the fraud officer works a case.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  if (d.opened.get(caseId)?.has(account)) return { message: "" };
  must(d.trails.get(caseId)?.source === "scalpel", "Start the trace first.");
  await s.append([{ at: now, actor: u.id, type: "ACCOUNT_OPENED", caseId, payload: { caseId, account } }]);
  return { message: "" };
}

/** One signature for the small, ordinary holders (score under 20, under Rs 10,000, or a police request going back):
 *  each account still gets its own call on the record, with the same reason and the batch marked. Scalpel decides
 *  which rows may go in the batch; the server re-checks every one. */
export async function callBatch(u: User, caseId: string, accounts: string[], reason: string): Promise<ActionResult> {
  must(u.role === "officer", "Only the fraud officer works a case.");
  const { userById } = await import("@/lib/users");
  const why = reason.trim().slice(0, 300);
  must(why.length >= 5, "Say in a few words why these holders look ordinary.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const tr = d.trails.get(caseId);
  must(tr && tr.source === "scalpel", "Start the trace first.");
  must(!d.decisions.some((x) => x.caseId === caseId) && !d.proposals.some((p) => p.caseId === caseId && !p.seed), "The plan for this case is sent: the calls are fixed now.");
  const rows = draftPlan(d, caseId, (id) => userById(id)?.name ?? id);
  const want = new Set(accounts.map(String));
  const batch = rows.filter((r) => want.has(r.account));
  must(batch.length > 0 && batch.length === want.size, "Those accounts aren't on this case's plan.");
  must(batch.every((r) => r.group === "batch"), "Only the small, ordinary holders can be signed together.");
  const calls: Record<string, HolderCall> = { ...tr.calls };
  for (const r of batch) {
    calls[r.account] = { role: "innocent", cited: ["batch"], reason: why, review: null, finding: `Innocent receiver (signed with ${batch.length - 1} other small holders): ${r.choice === "HOLD" ? `hold ${inr(r.amount)}` : r.choice === "SEND_BACK" ? "send the police request back" : "no hold"}.`,
      amount: r.amount, draft: r.draft, scalpel: r.read, by: u.id, at: now, how: "group" };
  }
  // Innocent calls never change the counting rule, so no figure moves: one entry per account, same trail version.
  const mules = Object.entries(calls).filter(([, c]) => c.role === "mule").map(([a]) => a);
  const { pins, reached } = livePins(caseId, tr.leftOut, tr.cuts, mules);
  let version = tr.version;
  const entries = batch.map((r) => ({ at: now, actor: u.id, type: "HOLDER_CALL" as const, caseId, payload: { caseId, version: ++version, account: r.account, call: calls[r.account] as unknown as Json, hash: trailHash(pins, {}), reached, batch: true } }));
  await s.append(entries, (ch) => must((fold(ch, now).trails.get(caseId)?.version ?? 0) === tr.version, "Someone changed this trail at the same time. Reload and try again."));
  return { message: `Signed ${plural(batch.length, "small holders")} as innocent receivers.` };
}

/** She sends the plan. Every account needs her signed call, at the figure it has now; the random check must have
 *  been opened. The record keeps Scalpel's fair-share draft, her call, the rows she cited and the final figure. */
export async function sendPlan(u: User, caseId: string, _raw: PlanAnswer[] = [], extra: PlanExtra = {}): Promise<ActionResult> {
  must(u.role === "officer", "Only the fraud officer decides on accounts.");
  const { userById } = await import("@/lib/users");
  const s = await store();
  const d = fold(await s.chain(), await demoNow(s));
  const tr = d.trails.get(caseId);
  const rows = draftPlan(d, caseId, (id) => userById(id)?.name ?? id);
  must(rows.length > 0, "Nothing left to decide on this case.");
  // A call the supervisor sent back is answered one by one (answerSendBack), never resent unchanged with a plan.
  const back = rows.filter((r) => r.returned);
  must(!back.length, back.every((r) => r.returned!.own) ? `Decide ${back.map((r) => r.name).join(", ")} again first: you took it back.` : `Answer the supervisor's note on ${back.map((r) => r.name).join(", ")} first.`);
  const calls = tr?.calls ?? {};
  const unsigned = rows.filter((r) => !calls[r.account] && !r.emptied);
  must(!unsigned.length, `Sign ${unsigned.map((r) => r.name).join(", ")} first.`);
  const stale = rows.filter((r) => calls[r.account] && movedPast(calls[r.account]!.amount, r.amount));
  must(!stale.length, `Sign ${stale.map((r) => r.name).join(", ")} again: the figure changed after another call.`);
  // The random check is proven from the record (she opened it on the server), never from what the browser says.
  const opened = d.opened.get(caseId) ?? new Set<string>();
  const spot = rows.find((r) => r.spot);
  must(!spot || opened.has(spot.account), `Open ${spot?.name} first: Scalpel picked it for a random check.`);
  const warnings = (extra.warnings ?? []).map((w) => String(w).slice(0, 300)).slice(0, 10);
  must(!warnings.length || (extra.override ?? "").trim().length >= 5, "Scalpel's check before sending found something: write a short note on why you send anyway.");
  // The whole plan lands in one write: the supervisor never sees half of it, which would move his random check to
  // another hold while he is answering, and a failure never leaves some accounts sent and others not.
  const plan: { drafts: EntryDraft[]; checks: ((c: AuditEntry[]) => void)[] } = { drafts: [], checks: [] };
  let holds = 0, decided = 0;
  for (const r of rows) {
    const c = calls[r.account]!;
    if (!c) continue;
    // A row her mule calls emptied (no victims' money reaches it any more) stays on her screen, but there is nothing to decide.
    if (r.emptied && r.choice !== "HOLD") continue;
    // Scalpel's draft as the record keeps it is always its fair share. A mule call on Scalpel's own read adds the
    // holder's own money counted as spent first: that top-up is agreement with Scalpel, not a change, but the amount
    // differs from the draft, so the hold never rides in Vikram's group of clean holds and his brief asks for the path
    // and amount checks. On any other row, mule calls on accounts upstream can move more victims' money here: that is
    // recorded as agreement with an "upstream" top-up, shown to Vikram, and never counted as a change she made. (When
    // they leave less here than the fair share, the row showed that lower figure as Scalpel's draft, and it is kept.)
    const upstream = c.role !== "mule" && r.choice === "HOLD" && r.amount > r.draft;
    const draft = { choice: r.choice, amount: r.choice === "HOLD" ? (c.role !== "mule" && r.amount < r.draft ? r.amount : r.draft) : null };
    const topUp = c.role === "mule" && (!c.scalpel || c.scalpel === "mule") && r.choice === "HOLD" && r.amount > r.draft;
    const note = [c.role === "mule" && r.amount !== r.draft ? `Mule call: own money counted as spent first (fair share ${inr(r.draft)} + top-up ${inr(shownDiff(r.amount, r.draft))})` : "", c.finding, c.reason].filter(Boolean).join(" · ");
    await decideAccount(u, r.account, r.choice, ROLE_REASON[c.role], note, r.choice === "HOLD" ? r.amount : null, topUp || upstream ? { choice: r.choice, amount: r.amount } : draft,
      { draft, topUp: upstream ? "upstream" : topUp ? "own" : null, reviewed: (c.scalpel && c.scalpel !== c.role) || (r.choice === "HOLD" && r.amount !== draft.amount && !topUp && !upstream) ? "change" : "agree", flagged: (r.flag !== null && !(r.model?.disagree && r.flag.startsWith(r.model.disagree))) || c.check?.ok === false, spot: r.spot, draftWrong: false, caught: false,
        holderCall: c as unknown as Json, method: c.role === "mule" ? "own money first" : "fair share", draftAmount: r.draft }, true, caseId, plan);
    decided++;
    if (r.choice === "HOLD") holds++;
  }
  const text = (extra.handover ?? "").trim().slice(0, 1500);
  if (text || warnings.length) plan.drafts.push({ at: await demoNow(s), actor: u.id, type: "PLAN_NOTE", caseId, payload: { caseId, text: text || "(no handover note)", warnings, override: (extra.override ?? "").trim().slice(0, 300) } });
  if (plan.drafts.length) await s.append(plan.drafts, (c) => plan.checks.forEach((x) => x(c)));
  const after = fold(await s.chain(), await demoNow(s));
  const signoffs = rows.filter((r) => { const dd = after.decisionByAccount.get(r.account); return Boolean(dd?.needsSignoff && !dd.pid); }).length;
  if (holds || signoffs) await s.notify([{ at: await demoNow(s), to: "vikram", link: "/approvals",
    text: `${u.name} sent the plan for ${caseId}: ${[holds && `${holds} hold${holds === 1 ? "" : "s"} to approve`, signoffs && `${signoffs} call${signoffs === 1 ? "" : "s"} to sign off`].filter(Boolean).join(" and ")}.` }]);
  return { message: `Plan sent: ${decided} account${decided === 1 ? "" : "s"} decided, ${holds} hold${holds === 1 ? "" : "s"} with Vikram.` };
}

/** The supervisor sent a call back: she answers it. Her calls and arrows stay as the plan recorded them; what she can
 *  change is what happens to this account (a smaller or equal hold, no hold, or the request back to the police),
 *  always with her answer in words. A new hold goes to the supervisor again. */
export async function answerSendBack(u: User, caseId: string, account: string, choice: Choice, amount: number | null, answer: string): Promise<ActionResult> {
  must(u.role === "officer", "Only the fraud officer decides on accounts.");
  const { userById } = await import("@/lib/users");
  const s = await store();
  const d = fold(await s.chain(), await demoNow(s));
  const prev = d.returned.get(account);
  must(prev && prev.caseId === caseId && prev.signoff, "This account wasn't sent back.");
  const text = answer.trim().slice(0, 400);
  const boss = userById(prev.signoff.by)?.name.split(" ")[0] ?? "the supervisor";
  const own = Boolean(prev.signoff.own);
  must(text.length >= 10, own ? "Say in a few words why you changed it (at least 10 letters)." : `Answer ${boss}'s note in a few words (at least 10 letters).`);
  must(choice !== "HOLD" || amount !== null, "Type the amount to hold.");
  const r = draftPlan(d, caseId, (x) => userById(x)?.name ?? x).find((x) => x.account === account);
  must(r, "That account isn't on this case's plan.");
  const c = prev.holderCall as { role?: string } | null;
  const above = choice === "HOLD" && amount! > r.draft;
  const same = choice === r.choice && (choice !== "HOLD" || amount === r.amount);
  const res = await decideAccount(u, account, choice, "Other", own ? `Changed after taking it back: ${text}` : `Answer to ${boss}'s send-back: ${text}`, choice === "HOLD" ? amount : null, { choice, amount: choice === "HOLD" ? amount : null },
    { draft: { choice: r.choice, amount: r.choice === "HOLD" ? r.draft : null }, draftAmount: r.draft, topUp: above ? (c?.role === "mule" ? "own" : "upstream") : null, reviewed: same ? "agree" : "change", holderCall: (prev.holderCall ?? null) as Json, method: c?.role === "mule" ? "own money first" : "fair share" }, false, caseId);
  // A hold or an overrule already rings his bell; a plain "no hold" answers his note, so he hears that too.
  const now = fold(await s.chain(), await demoNow(s)).decisionByAccount.get(account);
  if (!own && !now?.pid && !now?.needsSignoff) await s.notify([{ at: await demoNow(s), to: prev.signoff.by, link: `/case/${caseId}`, text: `${u.name} answered your note on ${r.name} (${caseId}): ${CHOICE_LABEL[choice].toLowerCase()}. "${text}"` }]);
  return res;
}

export async function signoff(u: User, did: string, approved: boolean, note: string): Promise<ActionResult> {
  must(u.role === "supervisor", "Only the supervisor signs off.");
  const s = await store();
  const now = await demoNow(s);
  const pre = fold(await s.chain(), now).decisions.find((x) => x.did === did);
  must(pre && pre.open && pre.needsSignoff && !pre.signoff && !pre.pid, "Nothing to sign off here.");
  must(pre.by !== u.id, "You can't sign off your own decision.");
  must(approved || note.trim().length >= 5, "Tell the officer why you're sending it back.");
  await s.append([{ at: now, actor: u.id, type: "SIGNOFF", caseId: pre.caseId, payload: { did, approved, note: note.trim().slice(0, 500) } }], (c) => {
    const x = fold(c, now).decisions.find((y) => y.did === did);
    must(x && x.open && !x.signoff, "Someone already signed this off.");
  });
  const who = holderName(model().accounts.get(pre.account)!.a);
  await s.notify([{ at: now, to: pre.by, text: approved ? `${u.name} agreed with your call on ${who}.` : `${u.name} sent back your call on ${who}: "${note.trim()}". Please decide again.`, link: `/case/${pre.caseId}#acct-${pre.account}` }]);
  return { message: approved ? "Signed off." : "Sent back to the officer with your note." };
}

export async function uploadGrievance(u: User, holdId: string): Promise<ActionResult> {
  must(u.role === "officer", "Only the fraud officer does this.");
  const s = await store();
  const now = await demoNow(s);
  const row = fold(await s.chain(), now).holds.find((h) => h.hold.id === holdId);
  must(row && row.reply && !row.grmUploaded && row.hold.state === "ACTIVE", "Nothing to upload for this hold.");
  await s.append([{ at: now, actor: u.id, type: "GRM_UPLOADED", caseId: row.caseId, payload: { holdId, ref: row.ref } }], (c) => must(!fold(c, now).holds.find((h) => h.hold.id === holdId)?.grmUploaded, "Already sent to the police."));
  await s.notify([{ at: now, to: `holder:${row.ref}`, text: `Your explanation for ${row.ref} has been sent to the investigating police officer, who has 15 days to decide.`, link: "/portal/status" }]);
  return { message: `Explanation for ${row.ref} sent to the police grievance module. The officer's 15-day clock has started.` };
}

export async function holderReply(ref: string, text: string, fileName: string): Promise<ActionResult> {
  const s = await store();
  const now = await demoNow(s);
  const row = fold(await s.chain(), now).holds.find((h) => h.ref === ref);
  must(row && row.hold.state === "ACTIVE", "This hold is not active.");
  must(!row.reply, "You have already sent an explanation.");
  must(text.trim().length >= 10, "Please write a few words about the payment.");
  await s.append([{ at: now, actor: `holder:${ref}`, type: "REPLY_RECEIVED", caseId: row.caseId, payload: { holdId: row.hold.id, ref, text: text.trim().slice(0, 2000), fileName: fileName.slice(0, 120) } }], (c) => must(!fold(c, now).holds.find((h) => h.ref === ref)?.reply, "You have already sent an explanation."));
  await s.notify([{ at: now, to: "priya", text: `The holder of ${ref} sent an explanation${fileName ? ` with ${fileName}` : ""}. Upload it to the police grievance module within 7 days.`, link: "/holds" }]);
  return { message: "Thank you. Your explanation reached the bank's fraud officer." };
}

export async function askTelco(u: User, caseId: string, kind: TelcoAsk["kind"], value: string, note: string): Promise<ActionResult> {
  must(u.role === "officer", "Only the fraud officer sends requests to Telco-A.");
  must(caseById(caseId), "Unknown case.");
  must(["IMEI", "MSISDN", "ROUTE"].includes(kind), "Pick a handset, a number or a route.");
  must(/^[A-Za-z0-9+ _.:-]{3,40}$/.test(value), "That is not a handset, number or route.");
  note = note.slice(0, 300);
  const s = await store();
  const now = await demoNow(s);
  await s.append([{ at: now, actor: u.id, type: "TELCO_ASK", caseId, payload: { aid: id("T"), kind, value, note } }], (c) => {
    const d = fold(c, now);
    must(!d.asks.some((a) => !a.done && a.kind === kind && a.value === value), "Already asked; Telco-A has it.");
  });
  await s.notify([{ at: now, to: "imran", text: `${u.name} (SDB Bank) asks Telco-A to look at ${kind === "IMEI" ? "handset" : kind === "ROUTE" ? "route" : "number"} ${value} (${caseId})`, link: "/telco" }]);
  return { message: "Sent to Telco-A." };
}

export async function telcoAct(u: User, kind: TelcoAction["kind"], value: string): Promise<ActionResult> {
  must(u.role === "telco", "Only the Telco-A analyst blocks phones.");
  must(!isLead(u), "The shift lead reads and signs; the analyst works the alert.");
  must(["IMEI", "MSISDN", "ROUTE"].includes(kind), "Pick a handset, a number or a route.");
  must(/^[A-Za-z0-9+ _.:-]{3,40}$/.test(value), "That is not a handset, number or route.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  must(!d.actions.some((a) => a.kind === kind && a.value === value && a.outcome === "BLOCKED"), "Already blocked.");
  // A phone with an alert is decided on the alert (checks, who gets hurt, a second analyst), never by one click.
  const al = alertForTarget(value);
  must(!al || d.telcoByAlert.has(al.id), `Decide this on alert ${al?.id}: its checks and sign-off apply.`);
  const t0 = phoneTarget(kind, value, now, d.checks);
  // Already decided on its alert: the bank gets that decision, not a second, possibly different one.
  const done = al ? d.telcoByAlert.get(al.id) : undefined;
  const cut = done && ["BAR_IMEI", "BLOCK_ROUTE", "SUSPEND_TRUNK", "DISCONNECT"].includes(done.action);
  const t = done ? { ...t0, refusal: cut ? [] : [`Telco-A decided this on alert ${al!.id}: ${lc(actLabel(done.action, done.ceir))}.`] } : t0;
  const outcome = t.refusal.length ? "REFUSED" : "BLOCKED";
  const ask = d.asks.find((a) => !a.done && a.kind === kind && a.value === value);
  const caseId = ask?.caseId ?? (model().casesOfRig.get(model().rigByImei.get(value)?.id ?? value)?.[0] ?? "TELCO");
  await s.append([{ at: now, actor: u.id, type: "TELCO_ACTION", caseId, payload: { kind, value, outcome, reasons: t.refusal, aid: ask?.aid ?? null, signals: t.signals } }]);
  if (ask) await s.notify([{ at: now, to: ask.by, text: `Telco-A ${outcome === "BLOCKED" ? "blocked" : "refused to block"} ${t.label}${outcome === "REFUSED" ? `: ${t.refusal[0]}` : ""}`, link: `/case/${ask.caseId}` }]);
  return { message: outcome === "BLOCKED" ? `${t.label} blocked.` : `Not blocked: ${t.refusal.join(" ")}` };
}

/** Imran decides an alert with Telco-A's AI. Reporting to DoT raises the fraud-risk rating banks receive for the
 *  linked numbers; call records never go to the bank (a police packet is a separate, police-only step). */
export interface DecideOpts { ceir?: boolean; second?: string; cite?: string[]; answers?: Record<string, string>;
  /** The one or two pins he picked as what his call rests on (the gate still checks the full `cite`). */
  rests?: string[];
  /** Set only by telcoSignoff: the second analyst who signed this call on their own login. */
  signedBy?: string;
  /** His one-line answer to the shift lead's send-back, when there was one. */
  reply?: string;
  /** Set only by telcoSignoff: the lead's verdict on each paid link the analyst ruled out, and his sign-off words. */
  verdicts?: Record<string, "agree" | "putback">; leadNote?: string;
  /** The lead’s explanation for each agreement or put-back. */
  linkReasons?: Record<string, string> }
/** His reply stored on the ask the shift lead is signing (carried into the final record). */
const waitingReply = (d: Pick<Desk, "telcoPending">, alert: string) => d.telcoPending.find((x) => x.alert === alert && x.status === "pending")?.reply;
/** What the decision rests on, from his own opens, counts and reviews: written into the record with the decision. */
async function decisionRecord(d: Desk, a: NonNullable<ReturnType<typeof alertById>>, uid: string, reply?: string, act?: string, verdicts?: Record<string, "agree" | "putback">): Promise<DecisionRecord> {
  const { alertTrace } = await import("./telcotrace");
  const at = alertTrace(d, a, uid);
  const pieces = [...myPieces(d, a.id, uid).entries()].map(([piece, t]) => ({ piece, at: t })).sort((x, y) => x.at - y.at);
  const mine = [...(d.linkReviews.get(a.id)?.values() ?? [])].filter((r) => r.by === uid);
  const fast = fastKeeps(d, a, uid).length;
  // The fingerprint covers the shift lead's put-backs, written in the same append as the decision.
  const withBack = (() => { const m = new Map(d.linkReviews.get(a.id) ?? []); for (const [k, w] of Object.entries(verdicts ?? {})) if (w === "putback") { const r = m.get(k); m.set(k, { ...(r ?? { alert: a.id, link: k, reason: "", at: 0 }), verdict: "kept", by: d.telcoPending.find((x) => x.alert === a.id && x.status === "pending")?.blind?.by ?? "lead", putBack: true } as LinkReview); } return new Map([[a.id, m]]); })();
  return { reviews: reviewsHash({ linkReviews: withBack }, a.id), pieces, linksOpened: myLinks(d, a.id, uid).size, paidLinks: at.all.paidLinks,
    kept: mine.filter((r) => r.verdict === "kept").length, ruledOut: mine.filter((r) => r.verdict === "ruled-out").length,
    counts: (d.telcoCounts.get(a.id) ?? []).filter((c) => c.by === uid).map((c) => ({ typed: c.typed, ok: c.ok, at: c.at })),
    countLocked: countLocked(d, a.id, uid), reply: reply?.trim() || null,
    fastBulk: fast >= 2,
    refused: d.ruleoutRefused.filter((x) => x.alert === a.id && x.by === uid).map((x) => ({ link: x.link, code: x.code })),
    // His own last verdict on each paid link here (a link the shift lead later put back still counts as his rule-out).
    ...(() => { const own = new Map<string, string>(); for (const r of d.reviewLog) if (r.alert === a.id && r.by === uid) own.set(r.link, r.verdict);
      const here = at.links.filter((l) => l.paid && !l.alsoOn);
      const ai = new Set(mine.filter((r) => r.basis === "ai-rules" && r.verdict === "kept").map((r) => r.link));
      const kept = here.filter((l) => own.get(l.key) === "kept");
      return { paidKept: kept.length, paidRuledOut: here.filter((l) => own.get(l.key) === "ruled-out").length,
        paidKeptByHand: kept.filter((l) => !ai.has(l.key)).length, paidKeptOnAiRules: kept.filter((l) => ai.has(l.key)).length,
        spotChecked: mine.filter((r) => r.basis === "spot").length, fitsAgainstRules: mine.filter((r) => r.basis === "analyst-fits" && r.verdict === "kept").length,
        noTie: here.filter((l) => own.get(l.key) === "ruled-out" && d.linkReviews.get(a.id)?.get(l.key)?.code === "NO_TIE").length }; })(),
    otherAlert: at.links.filter((l) => l.paid && l.alsoOn).length,
    lead: leadBlock(d, a.id, act, verdicts) };
}
/** The shift lead's blind call matches the ask only when the action and, on a handset block, the national block
 *  (CEIR) both match. A blind call recorded without the switch is read as matching the ask's CEIR. */
export function blindSame(x: Pick<TelcoPending, "action" | "ceir" | "blind">, act: TAction = x.action, ceir: boolean = x.ceir): boolean {
  if (!x.blind || x.blind.action !== act) return false;
  return act !== "BAR_IMEI" || (x.blind.ceir ?? ceir) === ceir;
}
/** What differs between the shift lead's blind call and the ask, in a few words, or null when they match. */
export function blindDiff(x: Pick<TelcoPending, "action" | "ceir" | "blind">): string | null {
  if (!x.blind || blindSame(x)) return null;
  return x.blind.action === x.action ? "national block (CEIR)" : lc(actLabel(x.blind.action, x.blind.ceir));
}
/** The shift lead's part of a signed call, from the ask he is signing. */
function leadBlock(d: Desk, alert: string, act?: string, verdicts?: Record<string, "agree" | "putback">): DecisionRecord["lead"] {
  const x = d.telcoPending.find((y) => y.alert === alert && y.status === "pending");
  if (!x?.blind) return null;
  const by = x.blind.by;
  return { by, action: x.blind.action, ...(x.blind.ceir === undefined ? {} : { ceir: x.blind.ceir }), piece: x.blind.piece ?? null, note: x.blind.note, pieces: [...myPieces(d, alert, by).keys()],
    opened: [...myPieces(d, alert, by)].map(([piece, at]) => ({ piece, at, before: x.blind!.opened.includes(piece) })),
    linksOpened: myLinks(d, alert, by).size, same: blindSame(x, (act as TAction | undefined) ?? x.action),
    verdicts: verdicts ?? {}, counted: Boolean(d.telcoCounts.get(alert)?.some((c) => c.by === by && c.ok)), countLocked: countLocked(d, alert, by) };
}
/** What the shift lead must still open before he can sign this ask: every paid link the analyst ruled out, two pieces
 *  of evidence, and when the analyst bulk-kept too fast, two of the bulk-kept paid links (picked by the server). */
export async function signoffNeeds(d: Desk, x: TelcoPending, uid: string): Promise<{ missing: string[]; links: string[]; conflicts: string[] }> {
  const al = alertById(x.alert);
  if (!al) return { missing: [], links: [], conflicts: [] };
  const { alertTrace } = await import("./telcotrace");
  const links = alertTrace(d, al).links;
  const mine = myLinks(d, al.id, uid);
  const unread = links.filter((l) => l.paid && !l.alsoOn && l.review?.verdict === "ruled-out" && !mine.has(l.key));
  const rec = await decisionRecord(d, al, x.by);
  const quick = new Set(fastKeeps(d, al, x.by).map((r) => r.link));
  const bulk = rec.fastBulk ? links.filter((l) => quick.has(l.key))
    .sort((p, q) => createHash("sha256").update(x.sid + p.key).digest("hex").localeCompare(createHash("sha256").update(x.sid + q.key).digest("hex"))).slice(0, 2)
    .filter((l) => !mine.has(l.key)) : [];
  // Links he accepted on the AI's rules: the shift lead opens two of them himself (picked by the ask, not by the analyst).
  const onRules = links.filter((l) => l.review?.basis === "ai-rules" && l.review.by === x.by)
    .sort((p, q) => createHash("sha256").update(x.sid + p.key).digest("hex").localeCompare(createHash("sha256").update(x.sid + q.key).digest("hex"))).slice(0, 2)
    .filter((l) => !mine.has(l.key));
  // The AI's doubts he kept in his own words: the shift lead reads each one.
  const fits = links.filter((l) => l.review?.basis === "analyst-fits" && l.review.verdict === "kept" && !l.alsoOn && !mine.has(l.key));
  const missing: string[] = [];
  if (unread.length) missing.push(`Open the paid links the analyst ruled out: ${unread.map((l) => l.who).join(", ")}.`);
  if (onRules.length) missing.push(`Open ${count(onRules.length, "links")} accepted on the AI's rule: ${onRules.map((l) => l.who).join(" and ")}.`);
  if (fits.length) missing.push(`Open the links he linked against the AI's rule: ${fits.map((l) => l.who).join(", ")}.`);
  const noTie = links.filter((l) => l.review?.verdict === "ruled-out" && l.review.code === "NO_TIE" && !l.alsoOn && !mine.has(l.key) && !unread.includes(l));
  if (noTie.length) missing.push(`Open the links marked Not linked: ${noTie.map((l) => l.who).join(", ")}.`);
  if (bulk.length) missing.push(`The analyst kept paid links within seconds of opening them: open ${bulk.map((l) => l.who).join(" and ")} to check them.`);
  // A bar cuts off every SIM in the handset: he opens each one that looks genuine before he signs.
  const genuine = x.action === "BAR_IMEI" && al.kind === "IMEI" ? genuineInBar(al.value).filter((g) => !d.simOpened.get(al.id)?.get(uid)?.has(tnorm(g.msisdn))) : [];
  if (genuine.length) missing.push(`Open the genuine line${genuine.length === 1 ? "" : "s"}: ${genuine.map((g) => g.msisdn).join(", ")}.`);
  if (countLocked(d, al.id, x.by) && !countLocked(d, al.id, uid) && !d.telcoCounts.get(al.id)?.some((c) => c.by === uid && c.ok)) missing.push(`The analyst's count is locked: count it yourself in the ${PIECE_TITLE[alertEvidence(al).count.piece].toLowerCase().replace(/\bsim\b/, "SIM")}.`);
  // A big step or an overruled red check: he reads every piece himself, not just two.
  const all = x.why.some((w) => w.startsWith("Overrules") || w.startsWith("Cuts off") || w.startsWith("Blocks") || w.startsWith("Bars"));
  const left = pieceKeys(al).filter((k) => !myPieces(d, al.id, uid).has(k));
  if (all && left.length) missing.push(`This call ${x.why.some((w) => w.startsWith("Overrules")) ? "overrules a red check" : "is a big step"}: open every piece of the evidence (${left.map((k) => PIECE_TITLE[k].toLowerCase().replace(/\bsim\b/, "SIM")).join(", ")}).`);
  const n = myPieces(d, al.id, uid).size;
  if (!all && n < 2) missing.push(`Open ${2 - n} more piece${2 - n === 1 ? "" : "s"} of the evidence yourself.`);
  return { missing, conflicts: links.filter(l => l.review?.recordsDisagree && !l.alsoOn).map(l => l.key), links: [...unread, ...bulk, ...onRules, ...fits, ...noTie].map((l) => l.key) };
}
/** A fingerprint of his link reviews on one alert: the shift lead's sign-off is tied to it. */
export function reviewsHash(d: Pick<Desk, "linkReviews">, alert: string): string {
  const m = d.linkReviews.get(alert);
  const rows = m ? [...m.values()].map((r) => [r.link, r.verdict, r.by, r.putBack ? 1 : 0]).sort((x, y) => String(x[0]).localeCompare(String(y[0]))) : [];
  return createHash("sha256").update(JSON.stringify(rows)).digest("hex").slice(0, 16);
}
/** Whether he put his own hand on the trace: a link he kept or ruled out, or a pin that is neither the AI's draft nor
 *  an automatic check. One click on "Run the checks" alone never unlocks a decision. */
export function humanTouch(d: Pick<Desk, "linkReviews" | "traces">, alert: string, uid: string): boolean {
  if ([...(d.linkReviews.get(alert)?.values() ?? [])].some((r) => r.by === uid)) return true;
  const machine = new Set([...(aiDraftTrace(alert)?.pins ?? []), ...autoChecks(alert).pins].map(pinKey));
  return (d.traces.get(alert)?.pins ?? []).some((p) => !machine.has(pinKey(p)));
}
/** On an alert where no call led to a payment there is no money link to keep or rule out: his own hand on it is an
 *  evidence piece he opened himself (his cited pin is checked by the call check). Otherwise as humanTouch. */
export function handOnAlert(d: Pick<Desk, "linkReviews" | "traces" | "evidenceBy">, alert: string, uid: string): boolean {
  if (humanTouch(d, alert, uid)) return true;
  const a = alertById(alert);
  return Boolean(a && !traceLinks(a).some((l) => l.paid) && myPieces(d, alert, uid).size > 0);
}
export const HAND_MISSING = (noPaid: boolean) => noPaid
  ? "Open at least one piece of the evidence yourself first. The AI drew the trace; the call rests on your own check."
  : "Check at least one link of the trace yourself first: keep it or rule it out. The AI drew the trace; the call rests on your own check.";
const frozen = (d: Pick<Desk, "telcoPending">, alert: string) => d.telcoPending.find((x) => x.alert === alert && x.status === "pending");
/** The evidence pieces and trace links this person opened themselves (every gate reads only the deciding person's own). */
export const myPieces = (d: Pick<Desk, "evidenceBy">, alert: string, uid: string) => new Map(d.evidenceBy.get(alert)?.get(uid) ?? []);
export const myLinks = (d: Pick<Desk, "linkOpenedBy">, alert: string, uid: string) => new Map(d.linkOpenedBy.get(alert)?.get(uid) ?? []);
/** After this many wrong tries his count is locked, and his call then needs the shift lead's signature. */
export const COUNT_TRIES = 3;
export const countLocked = (d: Pick<Desk, "telcoCounts">, alert: string, uid: string) => {
  const mine = d.telcoCounts.get(alert)?.filter((c) => c.by === uid) ?? [];
  return !mine.some((c) => c.ok) && mine.filter((c) => !c.ok).length >= COUNT_TRIES;
};
/** Cutting actions: the line stops working. */
export const CUTS = ["BAR_IMEI", "BLOCK_ROUTE", "SUSPEND_TRUNK", "DISCONNECT"] as const;
const cuts = (act: string) => (CUTS as readonly string[]).includes(act);
/** Paid links on this alert (counted here, not on another alert) that have no kept or ruled-out verdict yet. */
export async function unreviewedPaid(d: Pick<Desk, "trails" | "intakes" | "linkReviews" | "linkOpened" | "linkOpenedBy">, a: ReturnType<typeof alertById> & object) {
  const { alertTrace } = await import("./telcotrace");
  return alertTrace(d, a).links.filter((l) => l.paid && !l.alsoOn && !l.review);
}
/** Why a paid link doesn't belong to the line, in terms the records can test. "OTHER" is accepted but always goes to
 *  the shift lead before anything is cut. */
export const RULEOUT_CODES = {
  PAID_BEFORE: "The payment came before the first call",
  CALLED_IN: "The person called this line first",
  SHORT: "Every call was under a minute",
  LATE: "The payment came more than a day after the call",
  NO_TIE: "Not linked: paid more than an hour after the call",
  OTHER: "Other",
} as const;
export type RuleoutCode = keyof typeof RULEOUT_CODES;
/** Whether the link's own records allow this reason; a contradiction is named in plain words. */
export function ruleoutCheck(a: NonNullable<ReturnType<typeof alertById>>, l: ReturnType<typeof traceLinks>[number], code: string): string | null {
  const calls = a.calls.filter((c) => tnorm(c.to) === tnorm(l.phone));
  if (code !== "OTHER" && (l.paidAt === null || l.firstAt === null || !calls.length)) return "The records for this link are incomplete, so they can't test that reason. Pick Other: the shift lead checks it.";
  if (code === "PAID_BEFORE") return l.paidAt! >= l.firstAt! ? `The records show the payment ${l.mins ?? "some"} min after a call, not before.` : null;
  if (code === "CALLED_IN") {
    const line = new Set([...a.sims.map((x) => tnorm(x.msisdn)), tnorm(a.value), ...calls.map((c) => tnorm(c.sim))]);
    const inFirst = (I().byNumber.get(tnorm(l.phone)) ?? []).some((c) => tnorm(c.from) === tnorm(l.phone) && line.has(tnorm(c.to)) && (l.firstAt === null || c.at < l.firstAt));
    return inFirst ? null : "The call records show no call from this person to the line before the line called them.";
  }
  if (code === "SHORT") { const long = calls.filter((c) => c.seconds >= 60).length; return long ? `${long} of the calls lasted a minute or more.` : null; }
  if (code === "LATE") return l.mins === null || l.mins <= 24 * 60 ? `The payment came ${l.mins ?? "under a day's"} min after the call, within a day.` : null;
  if (code === "NO_TIE") return l.mins === null || l.mins <= AI_TIE_MIN ? `The payment came ${l.mins ?? "an unknown number of"} min after the call, within the hour the AI ties a payment to a call.` : null;
  if (code === "OTHER") return null;
  return "Pick a reason the records can check.";
}
/** What the records say about a link for each reason they can test: shown beside an "Other" rule-out. */
export function ruleoutFacts(a: NonNullable<ReturnType<typeof alertById>>, l: ReturnType<typeof traceLinks>[number]): { code: string; label: string; fits: boolean; says: string }[] {
  return (Object.keys(RULEOUT_CODES) as RuleoutCode[]).filter((c) => c !== "OTHER").map((c) => {
    const clash = ruleoutCheck(a, l, c);
    return { code: c, label: RULEOUT_CODES[c], fits: !clash, says: clash ?? "The records allow this." };
  });
}
type AlertSource = NonNullable<ReturnType<typeof alertById>>;
type PaidLink = ReturnType<typeof traceLinks>[number];

function contradicts(a: AlertSource, l: PaidLink, code: string) {
  if (l.firstAt == null || l.paidAt == null || !l.calls) return false;
  return code === "OTHER" ? ruleoutFacts(a, l).every(f => !f.fits) : Boolean(ruleoutCheck(a, l, code));
}

export function needsLinkReason(a: AlertSource, l: PaidLink, review?: LinkReview) {
  return !review?.code || review.code === "OTHER" || !!review.recordsDisagree || contradicts(a, l, review.code);
}

function paidVerdicts(d: Desk, a: AlertSource) {
  return Object.fromEntries(traceLinks(a).filter(l => l.paid && l.paidAt && (paymentOwner(l.phone, l.paidAt) ?? a.id) === a.id)
    .map(l => [l.key, d.linkReviews.get(a.id)?.get(l.key)?.verdict ?? "open"]));
}

/** The AI ties a payment to a call only when it comes within this many minutes. */
export const AI_TIE_MIN = 60;
/** The AI's own rules for one paid link: what doesn't fit them is one of its doubts, for the analyst to settle. */
export function aiRuleCheck(a: AlertSource, l: PaidLink): { pass: boolean; fails: string[] } {
  if (!l.paid) return { pass: true, fails: [] };
  const fails: string[] = [];
  if (l.mins !== null && l.mins > AI_TIE_MIN) fails.push(`Paid ${l.mins} min after the call; the AI ties a payment to a call only within an hour.`);
  for (const f of ruleoutFacts(a, l)) if (f.fits && f.code !== "NO_TIE") fails.push(`${f.label}: the records allow it.`);
  return { pass: !fails.length, fails };
}
/** Paid links counted on this alert (not on another one). */
export const paidHereOf = (a: AlertSource) => traceLinks(a).filter((l) => l.paid && l.paidAt && (paymentOwner(l.phone, l.paidAt) ?? a.id) === a.id);
const SPOT_SECRET = process.env.SPOT_SECRET ?? process.env.DATABASE_URL ?? "scalpel-spot-checks";
/** The AI's links he checks himself before accepting the rest: the biggest payment, plus links picked by a secret
 *  hash (he can't guess them): at least 3, or a tenth of the paid links. All of them when there are only that many. */
export function spotSample(a: AlertSource, uid: string): string[] {
  const paid = paidHereOf(a);
  const pool = paid.filter((l) => aiRuleCheck(a, l).pass);
  const n = Math.max(3, Math.ceil(paid.length / 10));
  if (pool.length <= n) return pool.map((l) => l.key);
  const big = [...pool].sort((x, y) => (y.paid ?? 0) - (x.paid ?? 0))[0]!;
  const h = (k: string) => createHash("sha256").update(`${SPOT_SECRET}|${a.id}|${uid}|${k}`).digest("hex");
  return [big.key, ...pool.filter((l) => l.key !== big.key).sort((x, y) => h(x.key).localeCompare(h(y.key))).slice(0, n - 1).map((l) => l.key)];
}
/** The blind sample he checks, with the redraw: one miss in the first draw adds the same number again (picked by
 *  the same secret order, never a row already drawn); a second miss turns the AI's shortcut off. */
export function crossSample(a: AlertSource, uid: string, revs?: Map<string, LinkReview>): { keys: string[]; misses: string[]; redrawn: boolean; passed: boolean } {
  const first = spotSample(a, uid);
  const miss = (k: string) => revs?.get(k)?.verdict === "ruled-out";
  const m1 = first.filter(miss);
  if (m1.length !== 1) return { keys: first, misses: m1, redrawn: false, passed: !m1.length && first.every((k) => revs?.get(k)?.verdict === "kept") };
  const paid = paidHereOf(a);
  const pool = paid.filter((l) => aiRuleCheck(a, l).pass && !first.includes(l.key));
  const h = (k: string) => createHash("sha256").update(`${SPOT_SECRET}|redraw|${a.id}|${uid}|${k}`).digest("hex");
  const extra = pool.sort((x, y) => h(x.key).localeCompare(h(y.key))).slice(0, first.length).map((l) => l.key);
  const keys = [...first, ...extra];
  const misses = keys.filter(miss);
  return { keys, misses, redrawn: true, passed: misses.length === 1 && extra.length > 0 && extra.every((k) => revs?.get(k)?.verdict === "kept") };
}
/** The cross-check in one save: each row is Linked or Not linked. On a sample row he never sees
 *  the AI's answer first; on a doubt, Linked needs his own words. Every row must be set; the rows were shown inline, so they count as opened. */
export async function crossCheck(u: User, alertId: string, picks: Record<string, string>, words: Record<string, string>, codes: Record<string, string> = {}, together = false): Promise<ActionResult> {
  must(u.role === "telco" && !isLead(u), "The trace is the analyst's: the shift lead reads it and signs or sends back the call.");
  const a = alertById(alertId);
  must(a, "Unknown alert.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  must(!d.telcoByAlert.has(a.id), "This alert is already decided, so its trace is locked as the evidence on file.");
  must(!frozen(d, a.id), "This alert waits for the shift lead's sign-off, so the trace is frozen until he signs or sends it back.");
  const revs = d.linkReviews.get(a.id);
  const paid = paidHereOf(a);
  const sample = crossSample(a, u.id, revs).keys.filter((k) => !revs?.get(k));
  const doubts = paid.filter((l) => !aiRuleCheck(a, l).pass && !revs?.get(l.key)).map((l) => l.key);
  const todo = [...sample, ...doubts];
  must(todo.length, "Every row of the cross-check already has your answer.");
  const by = (k: string) => paid.find((l) => l.key === k)!;
  const unset = todo.filter((k) => !picks[k]);
  must(!unset.length, `Answer every row first: ${unset.map((k) => by(k).who).join(", ")}.`);
  const { ownWords } = await import("./tracecheck");
  const drafts: Omit<AuditEntry, "seq" | "prevHash" | "hash">[] = [];
  // "Not linked" pressed once for every doubt: the record says so on each of them.
  const noTies = doubts.filter((k) => picks[k] === "notie").length;
  const oncePress = together && noTies > 1;
  for (const k of todo) {
    const l = by(k), pick = picks[k]!, w = (words[k] ?? "").trim();
    const caseId = l.caseId ?? a.cases[0] ?? "TELCO";
    const isDoubt = doubts.includes(k);
    must(isDoubt ? ["tie", "notie"].includes(pick) : ["match", "nomatch"].includes(pick), "Pick Linked or Not linked.");
    if (!myLinks(d, a.id, u.id).has(k)) drafts.push({ at: now, actor: u.id, type: "TRACE_LINK", caseId, payload: { alert: a.id, link: k, verdict: "opened" } });
    if (pick === "match") drafts.push({ at: now, actor: u.id, type: "TRACE_LINK", caseId, payload: { alert: a.id, link: k, verdict: "kept", openedAt: now, basis: "spot", reason: "Blind check: the call and payment times match", blind: "match" } });
    else if (pick === "nomatch") {
      const code = codes[k] || "OTHER";
      const clash = ruleoutCheck(a, l, code);
      must(!clash, `${l.who}: the records disagree: ${clash}`);
      must(ownWords(w), `${l.who}: say in a few words why it isn't linked (at least 6 words).`);
      drafts.push({ at: now, actor: u.id, type: "TRACE_LINK", caseId, payload: { alert: a.id, link: k, verdict: "ruled-out", openedAt: now, basis: "spot", code, reason: w.slice(0, 300), blind: "nomatch" } });
    } else if (pick === "tie") {
      must(ownWords(w), `${l.who}: say in your own words why this call led to the payment (at least 6 words).`);
      drafts.push({ at: now, actor: u.id, type: "TRACE_LINK", caseId, payload: { alert: a.id, link: k, verdict: "kept", openedAt: now, basis: "analyst-fits", reason: w.slice(0, 300) } });
    } else {
      const clash = ruleoutCheck(a, l, "NO_TIE");
      must(!clash, `${l.who}: ${clash}`);
      drafts.push({ at: now, actor: u.id, type: "TRACE_LINK", caseId, payload: { alert: a.id, link: k, verdict: "ruled-out", openedAt: now, code: "NO_TIE", ...(oncePress ? { together: true } : {}), reason: `Paid ${l.mins} min after the call: not linked to this line under the AI's own rule.${oncePress ? ` Set in one press for ${noTies} people.` : ""}` } });
    }
  }
  await s.append(drafts);
  const d2 = fold(await s.chain(), now);
  const x = crossSample(a, u.id, d2.linkReviews.get(a.id));
  const agreed = x.keys.filter((k) => d2.linkReviews.get(a.id)?.get(k)?.verdict === "kept").length;
  const left = x.keys.filter((k) => !d2.linkReviews.get(a.id)?.get(k)).length;
  return { message: left ? `1 miss: check ${left} more rows.` : x.misses.length >= 2 ? `The AI missed ${x.misses.length}: judge the rest under Every link the AI drew.` : "Cross-check saved." };
}
/** Saving the cross-check, and then the checks run on their own once no row is left for him. A press he made, so the
 *  record says who ran them; if they can't run now, his answers stay saved and the page keeps its button. */
export async function crossCheckThenRun(u: User, alertId: string, picks: Record<string, string>, words: Record<string, string>, codes: Record<string, string> = {}, opts: { together?: boolean; shown?: string[] } = {}): Promise<ActionResult> {
  const r = await crossCheck(u, alertId, picks, words, codes, opts.together);
  await readShown(u, alertId, opts.shown);
  const s = await store();
  const d = fold(await s.chain(), await demoNow(s));
  if (rowsLeft(d, alertById(alertId)!, u.id) || d.traces.get(alertId)?.pins.some((p) => p.kind === "police")) return r;
  try { await runAlertChecks(u, alertId); } catch { return r; }
  return { message: `${r.message} The checks ran too: see them below, then make your call.` };
}
/** The records that don't fit the alert lie open on his page. His press (saving his check, or running the checks) logs
 *  them as read together, never one by one. Only those records count: any other piece is opened by hand. */
export async function readShown(u: User, alertId: string, shown: string[] = []): Promise<ActionResult> {
  must(u.role === "telco" && !isLead(u), "The analyst reads these records on the alert.");
  const a = alertById(alertId);
  must(a, "Unknown alert.");
  const s = await store();
  const now = await demoNow(s);
  const mine = myPieces(fold(await s.chain(), now), a.id, u.id);
  const fits = new Set<string>(alertEvidence(a).exceptions.map((x) => x.piece).filter((k) => k !== "checks"));
  const drafts = [...new Set(shown)].filter((k) => fits.has(k) && !mine.has(k)).map((piece): EntryDraft => ({ at: now, actor: u.id, type: "EVIDENCE_OPENED", caseId: a.cases[0] ?? "TELCO", payload: { alert: a.id, piece, together: true } }));
  if (drafts.length) await s.append(drafts);
  return { message: "Records read." };
}
/** Rows of the cross-check that still wait for his answer. */
export function rowsLeft(d: Desk, a: NonNullable<ReturnType<typeof alertById>>, uid: string): number {
  const revs = d.linkReviews.get(a.id);
  const doubts = paidHereOf(a).filter((l) => !aiRuleCheck(a, l).pass && !revs?.get(l.key)).length;
  return crossSample(a, uid, revs).keys.filter((k) => !revs?.get(k)).length + doubts;
}
/** The AI-rule keeps for every paid link still without a verdict, once his blind sample passed and the doubts are set. */
export function acceptRestDrafts(d: Desk, a: NonNullable<ReturnType<typeof alertById>>, uid: string, now: number): Omit<AuditEntry, "seq" | "prevHash" | "hash">[] {
  const revs = d.linkReviews.get(a.id);
  const x = crossSample(a, uid, revs);
  const paid = paidHereOf(a);
  if (!x.passed || paid.some((l) => !aiRuleCheck(a, l).pass && !revs?.get(l.key))) return [];
  return paid.filter((l) => !revs?.get(l.key)).map((l) => ({ at: now, actor: uid, type: "TRACE_LINK", caseId: l.caseId ?? a.cases[0] ?? "TELCO",
    payload: { alert: a.id, link: l.key, verdict: "kept", reason: `Kept on the AI's rule after a blind sample of ${x.keys.length}${x.redrawn ? " (redrawn once)" : ""}`, openedAt: null, basis: "ai-rules", spot: x.keys } }));
}
/** After his spot-checks pass and every doubt is settled, he accepts the AI's other paid links in one logged act. */
export async function acceptAiLinks(u: User, alertId: string): Promise<ActionResult> {
  must(u.role === "telco" && !isLead(u), "The trace is the analyst's: the shift lead reads it and signs or sends back the call.");
  const a = alertById(alertId);
  must(a, "Unknown alert.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  must(!d.telcoByAlert.has(a.id), "This alert is already decided, so its trace is locked as the evidence on file.");
  must(!frozen(d, a.id), "This alert waits for the shift lead's sign-off, so the trace is frozen until he signs or sends it back.");
  const revs = d.linkReviews.get(a.id);
  const paid = paidHereOf(a);
  const name = (k: string) => paid.find((l) => l.key === k)?.who ?? k;
  const spots = spotSample(a, u.id);
  const failed = spots.filter((k) => revs?.get(k)?.verdict === "ruled-out");
  must(!failed.length, `The AI got ${failed.map(name).join(", ")} wrong, so its other links can't be taken on its word: give each one your own verdict in the full record.`);
  const unchecked = spots.filter((k) => !(revs?.get(k)?.verdict === "kept" && revs.get(k)!.by === u.id));
  must(!unchecked.length, `Check the AI's links first: ${unchecked.map(name).join(", ")}.`);
  const doubts = paid.filter((l) => !aiRuleCheck(a, l).pass && !revs?.get(l.key));
  must(!doubts.length, `Settle the AI's doubts first: ${doubts.map((l) => l.who).join(", ")}.`);
  const todo = paid.filter((l) => !revs?.get(l.key));
  must(todo.length, "Every paid link already has a verdict.");
  await s.append(todo.map((l) => ({ at: now, actor: u.id, type: "TRACE_LINK", caseId: l.caseId ?? a.cases[0] ?? "TELCO",
    payload: { alert: a.id, link: l.key, verdict: "kept", reason: `Kept on the AI's rules after ${spots.length} spot-checks`, openedAt: null, basis: "ai-rules", spot: spots } })));
  return { message: `Accepted ${todo.length} of the AI's links after your ${spots.length} checks.` };
}

/** A paid link kept within this long of its own open was not read: two or more are flagged to the shift lead. */
export const FAST_BULK_MS = 10_000;
/** Paid links on this alert he kept (one at a time or in bulk) without time to read them. */
export function fastKeeps(d: Pick<Desk, "linkReviews"> & Partial<Pick<Desk, "linkOpenedBy">>, a: NonNullable<ReturnType<typeof alertById>>, uid: string): LinkReview[] {
  const paid = new Set(traceLinks(a).filter((l) => l.paid && l.paidAt && (paymentOwner(l.phone, l.paidAt) ?? a.id) === a.id).map((l) => l.key));
  // Opens in a burst (under 3 s apart) were clicked through, not read, even if the keep came later.
  const opens = [...(d.linkOpenedBy?.get(a.id)?.get(uid) ?? new Map<string, number>()).entries()].sort((x, y) => x[1] - y[1]);
  const burst = new Set(opens.filter(([, t], i) => (i > 0 && t - opens[i - 1]![1] < 3_000) || (i + 1 < opens.length && opens[i + 1]![1] - t < 3_000)).map(([k]) => k));
  return [...(d.linkReviews.get(a.id)?.values() ?? [])].filter((r) => r.by === uid && r.verdict === "kept" && !r.putBack && r.basis !== "ai-rules" && !(r.basis === "spot" && r.blind) && paid.has(r.link) && (r.openedAt == null || r.at - r.openedAt < FAST_BULK_MS || burst.has(r.link)));
}

/** Steps that always need a second Telco-A analyst: blocking a whole gateway, or barring a handset many SIMs used. */
/** Telco-A acts that cut a line off. */
export const CUTS_LINE = ["BAR_IMEI", "BLOCK_ROUTE", "SUSPEND_TRUNK", "DISCONNECT"] as const;
/** The linked bank customers Telco-A may report to DoT: only accounts on which the bank's officer signed a mule call
 *  on the case (never on the mule-score model alone). */
export function reportableLinks(d: Pick<Desk, "trails">, a: { linked: Linked[] }): Linked[] {
  return a.linked.filter((l) => l.caseId && d.trails.get(l.caseId)?.calls?.[l.account]?.role === "mule");
}

export function highImpact(a: { kind: string; sims: unknown[] }, act: TAction): boolean {
  return act === "BLOCK_ROUTE" || (act === "BAR_IMEI" && a.kind === "IMEI" && a.sims.length > 2);
}
export async function telcoDecide(u: User, alertId: string, action: string, reason: string, note: string, report: boolean, opts: DecideOpts = {}): Promise<ActionResult> {
  const { ceir = false } = opts;
  must(u.role === "telco", "Only the Telco-A analyst decides alerts.");
  must(!isLead(u), "The shift lead signs calls; the analyst decides the alert.");
  const a = alertById(alertId);
  must(a, "Unknown alert.");
  must((a.options as string[]).includes(action), "Pick one of the actions.");
  must((TREASONS as readonly string[]).includes(reason), "Pick a reason.");
  must(reason !== "Other" || note.trim().length >= 5, "Write a short note for 'Other'.");
  const s = await store();
  const now = await demoNow(s);
  const act = action as TAction;
  const dk0 = fold(await s.chain(), now);
  let dk = dk0;
  must(!dk.telcoByAlert.has(a.id), "This alert has already been decided.");
  must(alertShown(a, dk.telcoByAlert), "This alert is not on the queue yet.");
  const waiting = dk.telcoPending.find((x) => x.alert === a.id && x.status === "pending");
  must(!waiting || opts.signedBy, `This alert is waiting for a second analyst's sign-off on ${lc(ACTION_LABEL[waiting?.action ?? "CLOSE"])}.`);
  const tr = dk.traces.get(a.id);
  must(tr, "Build and save your trace in the workbench before deciding.");
  // The reasons that fit the call ("Signals match the suggestion" is checked against the AI's suggestion below).
  must((TREASONS_FOR[act] as string[]).includes(reason), `That reason doesn't fit this call. Pick one of: ${reasonsFor(act, a.ai.suggest).join("; ")}.`);
  // "The genuine owner lost the SIM" must be what his own trace shows: a long-time owner's SIM, swapped.
  must(reason !== "Genuine owner lost the SIM (swap)" || checkTrace(a.id, tr.pins).pins.some((m) => m.kind === "swap" && m.positive && m.says === "a long-time owner's SIM was swapped"),
    "The SIM papers show a new connection, not a long-time owner. Pick another reason.");
  const ready = checkTrace(a.id, tr.pins).actions.find((x) => x.action === act);
  must(ready?.ready, `Your saved trace doesn't yet support this. Still missing: ${ready?.missing.join("; ")}.`);
  // Commit first: the pins his call rests on, and an answer for every pin of his that argues against it.
  const call = checkCall(a.id, tr.pins, act, opts.cite ?? [], opts.answers ?? {});
  must(call.ready, call.problems.join(" "));
  // The record names what he said his call rests on (his picks, when he made them); the gate above checked them all.
  const rests = (opts.rests ?? []).filter((k) => call.cited.includes(k)).slice(0, 2);
  // A step that cuts no one off (keep live, re-verify) rests on its own record, checked above: no cross-check needed.
  const light = LIGHT_STEPS.includes(act);
  must(light || handOnAlert(dk, a.id, u.id), HAND_MISSING(!traceLinks(a).some((l) => l.paid)));
  const gaps = light ? [] : evidenceGaps(dk0, a.id, u.id);
  must(!gaps.length, gaps.join(" "));
  // His blind sample passed and the doubts are set: the AI's other links are kept on its rule, logged before the call.
  const rest = acceptRestDrafts(dk0, a, u.id, now);
  if (rest.length) await s.append(rest);
  if (rest.length) dk = fold(await s.chain(), now);
  // Before a line is cut, every payment on it has his word: kept (after reading it) or ruled out in his own words.
  const open = cuts(act) ? await unreviewedPaid(dk, a) : [];
  must(!open.length, `Give every paid link a verdict before cutting the line: ${open.length} left (${open.slice(0, 3).map((l) => l.who).join(", ")}${open.length > 3 ? "…" : ""}). Keep it after opening it, or rule it out.`);
  // After a send-back he answers the shift lead in a line, and something on the alert must have changed.
  const back = [...dk.telcoPending].reverse().find((x) => x.alert === a.id && x.by === u.id);
  const reply = (opts.reply ?? "").trim();
  if (back?.status === "sent-back" && !opts.signedBy) {
    const { ownWords } = await import("./tracecheck");
    must(ownWords(reply), `Answer ${(await import("@/lib/users")).userById(back.signedBy ?? "")?.name.split(" ")[0] ?? "the shift lead"}'s note in your own words first (at least 6 words): "${back.signNote ?? ""}"`);
    // The fold takes a snapshot when the ask is logged, including for older records.
    const changedPaid = Object.entries(paidVerdicts(dk, a)).some(([key, verdict]) =>
      (back.paidVerdicts?.[key] ?? "open") !== verdict);
    must(back.action !== act || back.trace?.hash !== tr.hash || changedPaid, "Nothing changed since it was sent back: change the call, the trace or a paid link's verdict before asking again.");
  }
  must(act === a.ai.suggest || reason !== TREASONS[0], "Pick a reason that explains why you disagree with the suggestion.");
  const locked = countLocked(dk, a.id, u.id);
  const radius = blast(a, act);
  const paidOut = traceLinks(a).filter((l) => l.paid && dk.linkReviews.get(a.id)?.get(l.key)?.verdict === "ruled-out" && (paymentOwner(l.phone, l.paidAt!) ?? a.id) === a.id);
  // A second Telco-A analyst signs, on their own login, whenever: a red check was overruled (in his own words), the
  // step cuts off lines that look genuine, or it is high impact. Until then nothing happens on the network.
  const why = [
    // One answer given for several red checks is told once, with every check it covers.
    ...[...new Set(call.against.map((x) => x.answer))].map((w) => {
      const xs = call.against.filter((x) => x.answer === w), said = `${u.name.split(" ")[0]}'s words: "${w}"`;
      return xs.length === 1 ? `Overrules a red check: ${xs[0]!.label} shows ${xs[0]!.says}. ${said}` : `Overrules ${xs.length} red checks with one answer: ${xs.map((x) => `${x.label} shows ${x.says}`).join("; ")}. ${said}`;
    }),
    ...(radius.second ? [`Cuts off ${radius.genuine} line${radius.genuine === 1 ? "" : "s"} that look${radius.genuine === 1 ? "s" : ""} genuine.`] : []),
    ...(highImpact(a, act) ? [act === "BLOCK_ROUTE" ? "Blocks a whole gateway: every line on it." : `Bars a handset ${a.sims.length} SIMs have used.`] : []),
    ...paidOut.map((l) => { const r = dk.linkReviews.get(a.id)!.get(l.key)!; return `${r.recordsDisagree ? "Records disagree. " : ""}Rules out a paid link: ${l.who} paid ${inr(l.paid!)} after a call. Reason: ${RULEOUT_CODES[(r.code ?? "OTHER") as RuleoutCode] ?? "Other"}. ${u.name.split(" ")[0]}'s words: "${r.reason}"`; }),
    ...(locked ? [`His own count missed ${COUNT_TRIES} times, so it is locked: the shift lead checks the evidence.`] : []),
  ];
  // Containment first: when the only reason to wait is a paid link he ruled out for a reason the records confirmed,
  // and the cut hurts no genuine line, the line is cut now and the shift lead reviews the rule-out afterwards.
  const reviewAfter = !opts.signedBy && why.length > 0 && why.length === paidOut.length && cuts(act)
    && paidOut.every((l) => { const c = dk.linkReviews.get(a.id)!.get(l.key)!.code; return c && c !== "OTHER"; }) ? paidOut.map((l) => l.key) : [];
  if (why.length && !opts.signedBy && !reviewAfter.length) {
    const sid = id("TS");
    await s.append([{ at: now, actor: u.id, type: "TELCO_PENDING", caseId: a.cases[0] ?? "TELCO", payload: { sid, alert: a.id, action: act, reason, note: note.trim().slice(0, 500), report, ceir, cite: opts.cite ?? [], ...(rests.length ? { rests } : {}), answers: opts.answers ?? {}, why, trace: { version: tr.version, hash: tr.hash }, reviews: reviewsHash(dk, a.id), reply: reply ? reply.slice(0, 300) : null } }],
      (c) => must(!fold(c, now).telcoPending.some((x) => x.alert === a.id && x.status === "pending"), "This alert is already waiting for a sign-off."));
    const { USERS } = await import("@/lib/users");
    const peers = USERS.filter((x) => x.role === "telco" && x.lead && x.id !== u.id);
    await s.notify(peers.map((x) => ({ at: now, to: x.id, text: `${u.name} asks you to sign off a call on ${a.title}. Make your own call first.`, link: `/telco/${a.id}#signoff` })));
    return { message: `Sent to ${peers.map((x) => x.name.split(" ")[0]).join(", ") || "a second analyst"} for sign-off: ${why.length === 1 ? why[0]!.replace(/\.$/, "") : `${why.length} reasons`}. Nothing changes on the network until it is signed.` };
  }
  const second = opts.signedBy ? (await import("@/lib/users")).userById(opts.signedBy)?.name ?? opts.signedBy : "";
  const agreed = act === a.ai.suggest;
  // A step lighter than the AI's on the one ladder protects first: still not "agreed", but no overrule ping.
  const lighter = !agreed && LADDER.indexOf(act) < LADDER.indexOf(a.ai.suggest);
  // Linked bank customers go to DoT only on an act that cuts a line, and only those the bank's officer signed a mule
  // call on: never on the mule-score model alone, and never on a keep-live or re-verify.
  const cutting = (CUTS_LINE as readonly string[]).includes(act);
  const reported = report && cutting && a.reportable ? reportableLinks(dk, a).map((l) => l.msisdn) : [];
  const tid = id("TD");
  const caseId = a.cases[0] ?? "TELCO";
  const asked = ceir && act === "BAR_IMEI";
  const label = actLabel(act, asked);
  const drafts: Omit<AuditEntry, "seq" | "prevHash" | "hash">[] = [
    { at: now, actor: u.id, type: "TELCO_DECISION", caseId, payload: { tid, alert: a.id, value: a.value, label, ai: a.ai.suggest === undefined ? null : { suggest: a.ai.suggest, confidence: a.ai.confidence }, action: act, reason, note: note.trim().slice(0, 500), agreed, ...(lighter ? { lighter: true } : {}), reported, packet: false, trace: { version: tr.version, hash: tr.hash }, ceir: asked, cutOff: radius.genuine, second: second || null, cited: rests.length ? rests : call.cited, answers: call.against.map((x) => ({ against: x.key, with: x.answer })), linkedTo: dk.linkOf.get(a.id)?.to ?? null,
      record: JSON.parse(JSON.stringify({ ...(await decisionRecord(dk, a, u.id, opts.reply ?? waitingReply(dk, a.id), act, opts.verdicts)), linkReasons: opts.linkReasons ?? {}, leadNote: opts.leadNote ?? null })) } },
  ];
  // A link the shift lead put back is kept again in his name, in the same write as the decision.
  for (const [k, w] of Object.entries(opts.verdicts ?? {})) if (w === "putback" && opts.signedBy)
    drafts.unshift({ at: now, actor: opts.signedBy, type: "TRACE_LINK", caseId, payload: { alert: a.id, link: k, verdict: "kept", reason: opts.linkReasons?.[k] ?? "", putBack: true } });
  if (asked) drafts.push({ at: now, actor: u.id, type: "CEIR_REQUEST", caseId, payload: { alert: a.id, imei: a.value, to: "DoT (CEIR)", basis: `Telco-A trace v${tr.version}` } });
  // Any bank request on this phone is answered by this decision, so the bank's case shows what Telco-A did.
  const cutsLine = (CUTS_LINE as readonly string[]).includes(act);
  for (const ask of dk.asks.filter((x) => !x.done && alertForTarget(x.value)?.id === a.id))
    drafts.push({ at: now, actor: u.id, type: "TELCO_ACTION", caseId: ask.caseId, payload: { kind: ask.kind, value: ask.value, outcome: cutsLine ? "BLOCKED" : act === "REVERIFY" ? "LIMITED" : "REFUSED",
      reasons: cutsLine ? [] : act === "REVERIFY" ? [`Outgoing calls stopped until the owner re-verifies (${a.id})`] : [`Telco-A decided this on alert ${a.id}: ${lc(label)}.`], aid: ask.aid, signals: [], alert: a.id, decision: label } });
  if (reported.length) drafts.push({ at: now, actor: "dot", type: "DOT_FRI", caseId, payload: { alert: a.id, msisdns: reported, band: "HIGH", source: "Telco-A report via DIP" } });
  // The bank hears which of its cases' payments followed calls on the line he cut (money links only, never call
  // records), with a clock to say whether it held the money. Links he ruled out are left off.
  const { alertTrace } = await import("./telcotrace");
  // A re-verify stops the line's outgoing calls too: the bank hears the same money links, on the same clock.
  const handLinks = alertTrace(dk, a).links.filter((l) => handsOver(act, l, opts.verdicts?.[l.key] === "putback"))
    .map((l) => ({ caseId: l.caseId!, who: l.who, paid: l.paid!, paidAt: l.paidAt!, stillHere: l.stillHere ?? 0 }));
  const hid = id("HO");
  if (handLinks.length) drafts.push({ at: now, actor: u.id, type: "TELCO_HANDOFF", caseId, payload: { hid, alert: a.id, action: act, ceir: asked, due: now + HANDOFF_CLOCK, links: handLinks } });
  if (reviewAfter.length) drafts.push({ at: now, actor: u.id, type: "RULEOUT_REVIEW", caseId, payload: { rid: id("RR"), tid, alert: a.id, links: reviewAfter } });
  if (opts.signedBy) {
    must(waiting?.blind && waiting.blind.by === opts.signedBy, "No matching blind call.");
    drafts.push({ at: now, actor: opts.signedBy, type: "TELCO_SIGNOFF", caseId, payload: {
      sid: waiting.sid, approved: true, note: opts.leadNote ?? "",
      blind: { action: waiting.blind.action, same: blindSame(waiting, act, asked), piece: waiting.blind.piece ?? null, ...(waiting.blind.ceir === undefined ? {} : { ceir: waiting.blind.ceir }) },
    } });
  }
  await s.append(drafts, (c) => {
    const current = fold(c, now);
    must(!current.telcoByAlert.has(a.id), "This alert has already been decided.");
    const pending = current.telcoPending.find(x => x.alert === a.id && x.status === "pending");
    must(pending?.sid === waiting?.sid, "The sign-off request changed. Reload the alert.");
    must(reviewsHash(current, a.id) === reviewsHash(dk, a.id) && current.traces.get(a.id)?.hash === tr.hash, "The evidence changed. Reload the alert.");
  });
  const notes: Omit<Note, "id" | "read">[] = [];
  for (const cid of new Set(a.linked.filter((l) => reported.includes(l.msisdn)).map((l) => l.caseId).filter(Boolean) as string[])) {
    const n = a.linked.filter((l) => l.caseId === cid && reported.includes(l.msisdn)).length;
    notes.push({ at: now, to: "priya", text: `DoT raised the fraud-risk rating to High on ${n} phone${n > 1 ? "s" : ""} in ${cid}, after Telco-A's report. The AI's suggestions there are updated.`, link: `/case/${cid}` });
  }
  if (!agreed && !lighter) notes.push({ at: now, to: "meera", text: `${u.name} (Telco-A) overruled Telco-A's AI on ${a.title}: ${label.toLowerCase()}.`, link: "/assure" });
  for (const cid of new Set(handLinks.map((l) => l.caseId))) {
    const n = handLinks.filter((l) => l.caseId === cid).length;
    notes.push({ at: now, to: "priya", text: `Telco-A ${cutsLine ? "cut" : "limited"} the line that called ${n} victim${n === 1 ? "" : "s"} on ${cid}. Say within 2 hours whether the money is held.`, link: `/case/${cid}#telco-handoff` });
  }
  if (reviewAfter.length) { const { USERS } = await import("@/lib/users"); for (const x of USERS.filter((y) => y.lead)) notes.push({ at: now, to: x.id, text: `${u.name} cut ${a.title} and ruled out ${reviewAfter.length} paid link${reviewAfter.length === 1 ? "" : "s"}: review the rule-out.`, link: `/telco/${a.id}#ruleout-review` }); }
  if (notes.length) await s.notify(notes);
  if (reviewAfter.length) return { message: `Recorded: ${lc(label)}. The line is cut now; Ravi reviews the ${reviewAfter.length} paid link${reviewAfter.length === 1 ? "" : "s"} you ruled out, and the bank is told if he puts ${reviewAfter.length === 1 ? "it" : "them"} back.` };
  return { message: `Recorded: ${lc(label)}.${asked ? " National block requested from DoT (CEIR)." : ""}${reported.length ? ` Reported to DoT: ${reported.length} linked number${reported.length > 1 ? "s" : ""} now rated High for banks.` : ""}` };
}

/** The second Telco-A analyst signs a waiting call (it then takes effect, recorded with both names) or sends it back. */
export async function telcoSignoff(u: User, sid: string, approved: boolean, note: string, verdicts: Record<string, string> = {}, whys: Record<string, string> = {}): Promise<ActionResult> {
  must(u.role === "telco" && isLead(u), "Only the shift lead signs off.");
  const s = await store();
  const now = await demoNow(s);
  const x = fold(await s.chain(), now).telcoPending.find((y) => y.sid === sid);
  must(x && x.status === "pending", "Nothing is waiting for a sign-off here.");
  must(x.by !== u.id, "You asked for this sign-off. Another analyst must sign it.");
  must(approved || note.trim().length >= 5, "Say why you're sending it back (the analyst sees this).");
  // He makes his own call before he sees the analyst's, and signs in his own words every time.
  must(x.blind?.by === u.id, "Record your own call on this alert first, before you see the analyst's.");
  const { ownWords } = await import("./tracecheck");
  // Nothing to add when his own call, made before he saw the analyst's, already says why.
  if (approved && !note.trim() && await signsOnOwnReason(fold(await s.chain(), now), x)) note = `Same as my own call: ${x.blind.note}`;
  must(!approved || ownWords(note.trim().slice(0, 500)), "Say in your own words why you sign it (at least 6 words).");
  // The sign-off covers the trace he saw: if the trace or the link reviews changed since the ask, it is refused.
  const okKeys = new Set<string>();
  if (approved) {
    const d0 = fold(await s.chain(), now);
    const tr = d0.traces.get(x.alert);
    must(!x.trace || (tr?.version === x.trace.version && tr.hash === x.trace.hash), `The trace changed after the ask (version ${x.trace?.version} then, ${tr?.version} now). Send it back so the analyst asks again.`);
    must(!x.reviews || reviewsHash(d0, x.alert) === x.reviews, "The links kept or ruled out changed after the ask. Send it back so the analyst asks again.");
    // He signs only what he read: every paid link the analyst ruled out, and the evidence behind an overruled check.
    const need = await signoffNeeds(d0, x, u.id);
    must(!need.missing.length, need.missing.join(" "));
    // His own verdict on every paid link the analyst ruled out: agree, or put it back (the bank then hears about it).
    const al0 = alertById(x.alert)!;
    const { alertTrace: at0 } = await import("./telcotrace");
    const outs = at0(d0, al0).links.filter((l) => l.paid && !l.alsoOn && l.review?.verdict === "ruled-out");
    const none = outs.filter((l) => verdicts[l.key] !== "agree" && verdicts[l.key] !== "putback");
    must(!none.length, `Give your own verdict on each link the analyst ruled out: agree or put it back (${none.map((l) => l.who).join(", ")}).`);
    const { ownWords: ow } = await import("./tracecheck");
    const bare = outs.filter((l) => verdicts[l.key] === "putback" && !ow((whys[l.key] ?? "").trim().slice(0, 300)));
    must(!bare.length, `Say in your own words why each link you put back belongs to the line (${bare.map((l) => l.who).join(", ")}).`);
    for (const l of outs) {
      if (verdicts[l.key] === "agree" && needsLinkReason(al0, l, l.review ?? undefined))
        must(ow((whys[l.key] ?? "").trim().slice(0, 300)), `Explain in your own words why you agree about ${l.who}.`);
      okKeys.add(l.key);
    }
    if (x.action === "BLOCK_ROUTE" && al0.ai.suggest === "SUSPEND_TRUNK")
      must(/\btrunk\b/i.test(note.trim().slice(0, 500)), "Explain why suspending the trunk alone is not enough.");
  }
  const { userById } = await import("@/lib/users");
  const a = alertById(x.alert)!;
  let done = "";
  if (approved) {
    const by = userById(x.by);
    must(by, "The analyst who asked is not on file.");
    const v = Object.fromEntries(Object.entries(verdicts).filter(([k, w]) => okKeys.has(k) && (w === "agree" || w === "putback"))) as Record<string, "agree" | "putback">;
    const linkReasons = Object.fromEntries(Object.entries(v).map(([k]) => [k, (whys[k] ?? "").trim().slice(0, 300)]));
    done = (await telcoDecide(by, x.alert, x.action, x.reason, x.note, x.report, { ceir: x.ceir, cite: x.cite, rests: x.rests, answers: x.answers, signedBy: u.id, verdicts: v, linkReasons, leadNote: note.trim().slice(0, 500) })).message;
  }
  if (!approved) await s.append([{ at: now, actor: u.id, type: "TELCO_SIGNOFF", caseId: a.cases[0] ?? "TELCO", payload: { sid, approved, note: note.trim().slice(0, 500), blind: x.blind ? { action: x.blind.action, same: blindSame(x), piece: x.blind.piece ?? null } : null } }],
    c => must(fold(c, now).telcoPending.some(y => y.sid === sid && y.status === "pending"), "Already reviewed."));
  if (approved && countLocked(fold(await s.chain(), now), a.id, u.id)) await s.notify([{ at: now, to: "meera", text: `${u.name} signed ${a.title} after his own count missed ${COUNT_TRIES} times, as the analyst's did.`, link: "/assure" }]);
  if (approved && x.blind && !blindSame(x)) await s.notify([{ at: now, to: "meera", text: `${u.name} (Telco-A shift lead) signed ${lc(actLabel(x.action, x.ceir))} on ${a.title} although his own call was to ${lc(actLabel(x.blind.action, x.blind.ceir ?? x.ceir))}: "${note.trim()}"`, link: "/assure" }]);
  const backKeys = approved ? Object.entries(verdicts).filter(([k, w]) => okKeys.has(k) && w === "putback").map(([k]) => k) : [];
  const back = backKeys.length;
  const backWho = traceLinks(a).filter((l) => backKeys.includes(l.key)).map((l) => l.who);
  if (back) await s.notify([{ at: now, to: x.by, text: `${u.name} put back ${backWho.join(", ") || `${back} link${back === 1 ? "" : "s"}`}, which you ruled out on ${a.title}; the bank was told.`, link: `/telco/${a.id}` }]);
  await s.notify([{ at: now, to: x.by, text: approved ? `${u.name} signed off ${lc(actLabel(x.action, x.ceir))} on ${a.title}. It is done.` : `${u.name} sent back ${lc(actLabel(x.action, x.ceir))} on ${a.title}: "${note.trim()}"`, link: `/telco/${a.id}` }]);
  return { message: approved ? `Signed: ${lc(actLabel(x.action, x.ceir))} on ${a.title} is recorded with both names. ${done}` : `Sent back to ${userById(x.by)?.name ?? x.by}.` };
}

/** The analyst takes back an ask he sent, until the shift lead has recorded his own call on it. */
export async function telcoWithdraw(u: User, sid: string): Promise<ActionResult> {
  must(u.role === "telco" && !isLead(u), "Only the analyst who asked can take it back.");
  const s = await store();
  const now = await demoNow(s);
  const live = (c: AuditEntry[]) => {
    const x = fold(c, now).telcoPending.find((y) => y.sid === sid);
    must(x && x.status === "pending", "Nothing is waiting for a sign-off here.");
    must(x.by === u.id, "Only the analyst who asked can take it back.");
    must(!x.blind, "The shift lead has already recorded his own call on this. He can send it back to you.");
    return x;
  };
  const x = live(await s.chain());
  const a = alertById(x.alert)!;
  await s.append([{ at: now, actor: u.id, type: "TELCO_WITHDRAWN", caseId: a.cases[0] ?? "TELCO", payload: { sid, alert: a.id, action: x.action, ceir: x.ceir } }], (c) => { live(c); });
  const { USERS } = await import("@/lib/users");
  await s.notify(USERS.filter((y) => y.lead).map((y) => ({ at: now, to: y.id, text: `${u.name} took back the request to ${lc(actLabel(x.action, x.ceir))} on ${a.title}. Nothing to sign there now.`, link: "/telco" })));
  return { message: `Taken back: ${lc(actLabel(x.action, x.ceir))}. Nothing changed on the network; pick again when you are ready.` };
}

/** Priya takes back something she sent (a hold, a call to sign off, a release or a return), until the supervisor has
 *  started checking it. */
export async function takeBack(u: User, ref: string): Promise<ActionResult> {
  must(u.role === "officer", "Only the officer who sent it can take it back.");
  const s = await store();
  const now = await demoNow(s);
  const live = (c: AuditEntry[]) => {
    const d = fold(c, now);
    const p = d.proposals.find((y) => y.pid === ref && y.status === "pending");
    const dd = p ? undefined : d.decisions.find((y) => y.did === ref && y.open && y.needsSignoff && !y.signoff && !y.pid);
    const it = p ?? dd;
    must(it, "This is no longer waiting: the supervisor has decided it.");
    must(it.by === u.id, "Only the officer who sent it can take it back.");
    must(!p || !d.findings.has(p.pid), "The supervisor has started checking this. They can send it back to you.");
    return { p, it };
  };
  const { p, it } = live(await s.chain());
  const what = !p ? "call" : p.kind === "HOLD" ? `hold of ${inr(p.amount)}` : p.kind === "RETURN" ? "return to victims" : "release";
  const label = holderName(model().accounts.get(it.account)!.a);
  await s.append([{ at: now, actor: u.id, type: "PROPOSAL_WITHDRAWN", caseId: it.caseId, payload: { ...(p ? { pid: p.pid } : { did: ref }), account: it.account, what } }], (c) => { live(c); });
  await s.notify([{ at: now, to: "vikram", text: `${u.name} took back the ${what} on ${label}. Nothing to decide there now.`, link: "/approvals" }]);
  return { message: `Taken back: the ${what} on ${label}.` };
}

/** Imran keeps a link of the trace, rules it out in his own words, or puts it back. "opened" only logs that he read it. */
export async function reviewLink(u: User, alertId: string, link: string, verdict: string, reason: string, code = ""): Promise<ActionResult> {
  must(u.role === "telco", "Only Telco-A staff review a trace.");
  const a = alertById(alertId);
  must(a, "Unknown alert.");
  must(["kept", "ruled-out", "opened"].includes(verdict), "Keep it or rule it out.");
  const l = traceLinks(a).find((x) => x.key === link);
  must(l, "That link is not on this alert's trace.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  if (verdict === "opened") {
    if (myLinks(d, a.id, u.id).has(link)) return { message: "" };
    await s.append([{ at: now, actor: u.id, type: "TRACE_LINK", caseId: a.cases[0] ?? "TELCO", payload: { alert: a.id, link, verdict } }]);
    return { message: "" };
  }
  must(!isLead(u), "The trace is the analyst's: the shift lead reads it and signs or sends back the call.");
  must(!d.telcoByAlert.has(a.id), "This alert is already decided, so its trace is locked as the evidence on file.");
  must(!frozen(d, a.id), "This alert waits for the shift lead's sign-off, so the trace is frozen until he signs or sends it back.");
  must(!(l.paid && l.paidAt && (paymentOwner(l.phone, l.paidAt) ?? a.id) !== a.id), "This payment is counted on another alert: judge it there.");
  const { ownWords } = await import("./tracecheck");
  must(verdict !== "ruled-out" || ownWords(reason), "Say in your own words why this link doesn't belong (at least 6 words).");
  // A paid link is ruled out for a reason the records can test, and the server tests it.
  const ruleCode = verdict === "ruled-out" && l.paid ? (code || "OTHER") : null;
  if (ruleCode) {
    const clash = ruleoutCheck(a, l, ruleCode);
    if (clash) {
      // The refused try stays in the record: the shift lead sees what he tried before "Other".
      await s.append([{ at: now, actor: u.id, type: "RULEOUT_REFUSED", caseId: l.caseId ?? a.cases[0] ?? "TELCO", payload: { alert: a.id, link, code: ruleCode, clash } }]);
      must(false, `The records disagree: ${clash} Pick the reason that fits, or Other for the shift lead to check.`);
    }
  }
  const prev = d.linkReviews.get(a.id)?.get(link);
  must(!prev || prev.verdict !== verdict || verdict === "ruled-out", verdict === "kept" ? "Already kept." : "Already ruled out.");
  // He relies on a link only after reading its evidence: the call times, the number shown, the payment.
  const openedAt = myLinks(d, a.id, u.id).get(link) ?? null;
  must(verdict !== "kept" || l.calls === 0 || prev?.verdict === "ruled-out" || openedAt !== null, `Open ${l.who}'s evidence first: the calls, the number shown and the payment. Then keep the link.`);
  // One of the AI's doubts kept: he says in his own words why it fits anyway.
  const doubt = verdict === "kept" && prev?.verdict !== "ruled-out" && !aiRuleCheck(a, l).pass;
  must(!doubt || ownWords(reason), `The AI doubts ${l.who}'s link: say in your own words why it fits (at least 6 words).`);
  const basis = doubt ? "analyst-fits" : verdict === "kept" && spotSample(a, u.id).includes(link) ? "spot" : null;
  await s.append([{ at: now, actor: u.id, type: "TRACE_LINK", caseId: l.caseId ?? a.cases[0] ?? "TELCO", payload: { alert: a.id, link, verdict, openedAt, basis, code: ruleCode, recordsDisagree: ruleCode === "OTHER" && contradicts(a, l, ruleCode), reason: verdict === "ruled-out" || doubt ? reason.trim().slice(0, 300) : prev?.verdict === "ruled-out" ? "Put back" : "" } }]);
  return { message: verdict === "kept" ? (prev?.verdict === "ruled-out" ? `Put back: ${l.who}.` : `Kept: ${l.who}.`) : `Ruled out: ${l.who}.${l.paid ? " A paid link: the shift lead signs your call." : ""}` };
}

/** What still stands between him and sending a call on an alert: evidence he hasn't opened, and his own count. */
export function evidenceGaps(d: Pick<Desk, "evidenceBy" | "telcoCounts"> & Partial<Pick<Desk, "linkReviews">>, alertId: string, uid: string): string[] {
  const a = alertById(alertId);
  if (!a) return [];
  // Only the records that don't fit the alert must be opened; the rest stay one click away and every open is logged.
  const opened = myPieces(d, a.id, uid);
  const must1 = [...new Set(alertEvidence(a).exceptions.map((x) => x.piece).filter((k): k is PieceKey => k !== "checks"))];
  const missing = must1.filter((k) => !opened.has(k));
  const out: string[] = [];
  if (missing.length) out.push(`Open what doesn't fit first: ${missing.map((k) => PIECE_TITLE[k].toLowerCase().replace(/\bsim\b/, "SIM")).join(", ")}.`);
  const revs = d.linkReviews?.get(a.id);
  const paid = paidHereOf(a);
  if (paid.length) {
    const x = crossSample(a, uid, revs);
    const open = [...x.keys, ...paid.filter((l) => !aiRuleCheck(a, l).pass).map((l) => l.key)].filter((k) => !revs?.get(k));
    if (open.length) out.push(`Finish the cross-check: ${open.length} row${open.length === 1 ? "" : "s"} to set.`);
  }
  return out;
}

/** Logs that he opened one piece of an alert's evidence (once per piece). */
/** He opens a genuine line inside a handset (its subscriber record) before a bar is signed. Logged once. */
export async function openGenuineLine(u: User, alertId: string, msisdn: string): Promise<{ message: string; record: string }> {
  must(u.role === "telco", "Only Telco-A staff read subscriber records.");
  const a = alertById(alertId);
  must(a && a.kind === "IMEI", "Unknown alert.");
  const g = genuineInBar(a.value).find((x) => tnorm(x.msisdn) === tnorm(msisdn));
  must(g, "That line is not one of the genuine lines in this handset.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  if (!d.simOpened.get(a.id)?.get(u.id)?.has(tnorm(g.msisdn))) await s.append([{ at: now, actor: u.id, type: "SIM_OPENED", caseId: a.cases[0] ?? "TELCO", payload: { alert: a.id, msisdn: g.msisdn } }]);
  return { message: "", record: protectedReason(g.msisdn) ?? g.tag };
}

export async function openEvidence(u: User, alertId: string, piece: string): Promise<ActionResult> {
  must(u.role === "telco", "Only Telco-A staff read call records.");
  const a = alertById(alertId);
  must(a, "Unknown alert.");
  must(pieceKeys(a).includes(piece as PieceKey), "That is not part of this alert's evidence.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  if (myPieces(d, a.id, u.id).has(piece)) return { message: "" };
  await s.append([{ at: now, actor: u.id, type: "EVIDENCE_OPENED", caseId: a.cases[0] ?? "TELCO", payload: { alert: a.id, piece } }]);
  return { message: "" };
}

/** The shift lead lays every piece of the evidence on his page in one press. Each is logged, marked as opened together. */
export async function openAllEvidence(u: User, alertId: string): Promise<ActionResult> {
  must(u.role === "telco", "Only Telco-A staff read call records.");
  const a = alertById(alertId);
  must(a, "Unknown alert.");
  const s = await store();
  const now = await demoNow(s);
  const mine = myPieces(fold(await s.chain(), now), a.id, u.id);
  const drafts = pieceKeys(a).filter((k) => !mine.has(k)).map((piece): EntryDraft => ({ at: now, actor: u.id, type: "EVIDENCE_OPENED", caseId: a.cases[0] ?? "TELCO", payload: { alert: a.id, piece, together: true } }));
  if (drafts.length) await s.append(drafts);
  return { message: "" };
}

/** His own call matched the analyst's and there is nothing more to explain: no red check overruled, no paid link ruled
 *  out, no locked count, and not a whole-gateway block over the AI's trunk. His own reason then stands for the signature. */
export async function signsOnOwnReason(d: Desk, x: TelcoPending): Promise<boolean> {
  const a = alertById(x.alert);
  if (!a || !x.blind || !blindSame(x) || x.why.some((w) => w.startsWith("Overrules")) || countLocked(d, a.id, x.by)) return false;
  if (x.action === "BLOCK_ROUTE" && a.ai.suggest === "SUSPEND_TRUNK") return false;
  const { alertTrace } = await import("./telcotrace");
  return !alertTrace(d, a).links.some((l) => l.paid && !l.alsoOn && l.review?.verdict === "ruled-out");
}

/** His own count of one figure from the evidence. It must match Telco-A's records; every try stays in the record. */
export async function telcoCount(u: User, alertId: string, typed: string): Promise<ActionResult> {
  must(u.role === "telco", "Only Telco-A staff count from call records.");
  const a = alertById(alertId);
  must(a, "Unknown alert.");
  const n = Number(String(typed).trim());
  must(String(typed).trim() !== "" && Number.isInteger(n) && n >= 0 && n < 100_000, "Type a whole number.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  must(!d.telcoByAlert.has(a.id), "This alert is already decided.");
  const ev = alertEvidence(a);
  const lockedAsk = d.telcoPending.find((x) => x.alert === a.id && x.status === "pending" && countLocked(d, a.id, x.by));
  must(!isLead(u) || lockedAsk, "The count is the analyst's own check. You count only when his count is locked.");
  must(myPieces(d, a.id, u.id).has(ev.count.piece), `Open the ${PIECE_TITLE[ev.count.piece].toLowerCase().replace(/\bsim\b/, "SIM")} first: the figure is in there.`);
  must(!d.telcoCounts.get(a.id)?.some((c) => c.ok && c.by === u.id), "Your count already matches the records.");
  must(!countLocked(d, a.id, u.id), `Your count is locked after ${COUNT_TRIES} wrong tries. Your call now goes to the shift lead, who checks the evidence.`);
  const ok = n === countAnswer(a);
  await s.append([{ at: now, actor: u.id, type: "TELCO_COUNT", caseId: a.cases[0] ?? "TELCO", payload: { alert: a.id, typed: n, ok } }]);
  if (!ok) {
    const left = COUNT_TRIES - (d.telcoCounts.get(a.id) ?? []).filter((c) => c.by === u.id && !c.ok).length - 1;
    throw new DeskError(left > 0 ? `${n} doesn't match the ${PIECE_TITLE[ev.count.piece].toLowerCase().replace(/\bsim\b/, "SIM")}. Count again from the rows: ${left} tr${left === 1 ? "y" : "ies"} left, and every try stays in the record.`
      : `${n} doesn't match either. Your count is now locked: your call goes to the shift lead, who checks the evidence himself.`);
  }
  return { message: `Your count matches the records: ${n} ${ev.count.unit}.` };
}

/** Which paid links the bank hears about. A cut: the links kept (or about to be). A re-verify cuts no one and skips
 *  the cross-check, so every paid link not ruled out goes over; the bank checks each one itself. Money links only. */
function handsOver(act: TAction, l: { paid?: number | null; paidAt?: number | null; caseId?: string | null; alsoOn?: unknown; review?: { verdict: string } | null; key: string }, keptNow: boolean): boolean {
  if (!l.paid || !l.paidAt || !l.caseId || l.alsoOn) return false;
  if (act === "REVERIFY") return l.review?.verdict !== "ruled-out";
  return (CUTS_LINE as readonly string[]).includes(act) && (l.review?.verdict === "kept" || keptNow);
}
export interface PrecheckLine { label: string; text: string; tone: "bad" | "warn" | "good" | "plain" }
/** The pre-send check: everything his call will do, read back from the record before it goes out. */
const willKeepN = (d: Desk, a: NonNullable<ReturnType<typeof alertById>>, uid: string) => acceptRestDrafts(d, a, uid, 0).length;
export async function telcoPrecheck(u: User, alertId: string, action: string, ceir = true): Promise<{ lines: PrecheckLine[]; missing: string[]; ravi: string[] }> {
  must(u.role === "telco" && !isLead(u), "Only the Telco-A analyst decides alerts.");
  const a = alertById(alertId);
  must(a && (a.options as string[]).includes(action), "Pick one of the actions.");
  const act = action as TAction;
  const s = await store();
  const d = fold(await s.chain(), await demoNow(s));
  const { alertTrace } = await import("./telcotrace");
  const at = alertTrace(d, a, u.id);
  const opened = myPieces(d, a.id, u.id);
  const keys = pieceKeys(a);
  const paidAll = at.links.filter((l) => l.paid && !l.alsoOn);
  const reviewed = paidAll.filter((l) => l.review).length;
  const back = [...d.telcoPending].reverse().find((x) => x.alert === a.id && x.by === u.id);
  const locked = countLocked(d, a.id, u.id);
  const radius = blast(a, act);
  const cutsLine = (CUTS_LINE as readonly string[]).includes(act);
  const light = LIGHT_STEPS.includes(act);
  const noPaid = !at.links.some((l) => l.paid);
  const reportN = reportableLinks(d, a).length;
  // The same set the record hands over: on a cut, the links kept now plus those kept on the AI's rule when he records.
  const willKeep = new Set(acceptRestDrafts(d, a, u.id, 0).map((x) => (x.payload as { link: string }).link));
  const hand = at.links.filter((l) => handsOver(act, l, willKeep.has(l.key)));
  const cases = [...new Set(hand.map((l) => l.caseId!))];
  const paidOut = at.links.filter((l) => l.paid && !l.alsoOn && l.review?.verdict === "ruled-out");
  const checked = paidOut.filter(l => l.review?.code && l.review.code !== "OTHER");
  const other = paidOut.filter((l) => !checked.includes(l));
  const mine = d.telcoCounts.get(a.id)?.filter((c) => c.by === u.id) ?? [];
  const ravi = [
    ...(radius.second ? [`it cuts off ${radius.genuine === 1 ? "1 line that looks" : `${radius.genuine} lines that look`} genuine`] : []),
    ...(highImpact(a, act) ? [act === "BLOCK_ROUTE" ? "it blocks a whole gateway (high impact)" : `it bars a handset ${a.sims.length} SIMs have used (high impact)`] : []),
    ...(other.length ? [`you ruled out ${other.length} paid link${other.length === 1 ? "" : "s"} for "Other"`] : []),
    // Only a cut goes ahead before Ravi reads a rule-out the records confirmed; any other step waits for him.
    ...(!cutsLine && checked.length ? [`you answered "Not linked" on ${checked.length} paid link${checked.length === 1 ? "" : "s"}`] : []),
    ...(locked ? [`your count missed ${COUNT_TRIES} times`] : []),
  ];
  void mine;
  // The records confirmed every other rule-out: with nothing else to sign, the line is cut now and Ravi reviews after.
  if (!ravi.length && checked.length && cutsLine) ravi.push("");
  const lines: PrecheckLine[] = [
    { label: "Your call", text: `${actLabel(act, ceir)}${act === a.ai.suggest ? " (the AI suggests the same)" : ` (the AI suggested ${lc(ACTION_LABEL[a.ai.suggest])})`}.`, tone: "plain" },
    // A step that cuts no one off (keep live, re-verify) rests on its own record: no records, cross-check or paid-link lines.
    ...(light ? [] : [{ label: "Records", text: `You opened ${keys.filter((k) => opened?.has(k)).length} of ${keys.length}.`, tone: "plain" as const }]),
    // No call led to a payment: nothing to cross-check against the money, so no sample or paid-link lines.
    ...(light || noPaid ? [] : [(() => { const x = crossSample(a, u.id, d.linkReviews.get(a.id)); const done = x.keys.filter((k) => d.linkReviews.get(a.id)?.get(k)).length; const ok = x.keys.filter((k) => d.linkReviews.get(a.id)?.get(k)?.verdict === "kept").length;
      return { label: "Cross-check", text: done < x.keys.length ? `${x.keys.length - done} sample row${x.keys.length - done === 1 ? "" : "s"} to set.` : `You and the AI agreed ${ok}/${x.keys.length}.`, tone: (done < x.keys.length ? "bad" : x.misses.length >= 2 ? "warn" : "good") as PrecheckLine["tone"] }; })()]),
    ...(paidAll.length && !light ? [{ label: "Paid links", text: `Reviewed ${reviewed} of ${paidAll.length}.${willKeepN(d, a, u.id) ? ` ${willKeepN(d, a, u.id)} more kept on the AI's rule when you record.` : cutsLine && reviewed < paidAll.length ? " Every paid link needs a verdict before the line is cut." : ""}`, tone: (reviewed + willKeepN(d, a, u.id) === paidAll.length ? "good" : cutsLine ? "bad" : "warn") as PrecheckLine["tone"] }] : []),
    ...(back?.status === "sent-back" ? [{ label: "Sent back", text: `${(await import("@/lib/users")).userById(back.signedBy ?? "")?.name ?? "The shift lead"}: "${back.signNote ?? ""}" Answer it in a line below; something must change before you ask again.`, tone: "warn" as const }] : []),
    ...(noPaid ? [] : [{ label: "Trace", text: (() => { const here = at.links.filter((l) => l.paid && !l.alsoOn), kept = here.filter((l) => l.review?.verdict === "kept").length, out = here.filter((l) => l.review?.verdict === "ruled-out").length, other = at.links.filter((l) => l.paid && l.alsoOn).length;
      return `Of ${here.length} paid links here: ${kept} kept, ${out} ruled out${here.length - kept - out ? `, ${here.length - kept - out} open` : ""}${other ? ` (${other} more counted on other alerts)` : ""}${at.kept.paidLinks ? `; ${inr(at.kept.paid)} paid after a call` : ""}.`; })(), tone: "plain" as const }]),
    { label: "Who gets cut off", text: `${radius.lines[0] ?? "Nobody else."}${radius.genuine ? ` ${radius.genuine} genuine line${radius.genuine === 1 ? "" : "s"}.` : ""}`, tone: radius.genuine ? "warn" : "good" },
    ...((cutsLine || act === "REVERIFY") && hand.length ? [{ label: "The bank hears", text: `${hand.length} payment${hand.length === 1 ? "" : "s"} on ${cases.join(", ")} followed calls on this line; it can still hold ${inr(hand.reduce((t, l) => t + (l.stillHere ?? 0), 0))}. The bank has 2 hours to say whether it held the money. It never sees the call records.`, tone: "plain" as const }] : []),
    // Only an act that cuts a line can report, and only the phones the bank's officer signed as mules.
    ...(cutsLine && a.reportable && reportN ? [{ label: "DoT report", text: `${reportN} linked phone${reportN === 1 ? "" : "s"} can be reported (you choose below).`, tone: "plain" as const }] : []),
    { label: "Sign-off", text: ravi.length === 1 && ravi[0] === "" ? `Takes effect now. Ravi Menon reviews the ${checked.length} rule-out${checked.length === 1 ? "" : "s"} the records confirmed afterwards; if he puts ${checked.length === 1 ? "it" : "them"} back, the bank is told.` : ravi.length ? `Ravi Menon signs it on his own login, because ${ravi.join(" and ")}. Nothing changes on the network until he does.` : "Takes effect when you record it.", tone: ravi.length ? "warn" : "plain" },
  ];
  const open = cutsLine ? paidAll.filter((l) => !l.review && !willKeep.has(l.key)) : [];
  return { lines, missing: [...(light || handOnAlert(d, a.id, u.id) ? [] : [HAND_MISSING(noPaid)]), ...(LIGHT_STEPS.includes(act) ? [] : evidenceGaps(d, a.id, u.id)), ...(open.length ? [`Give every paid link a verdict before cutting the line: ${open.length} left.`] : [])], ravi: ravi.filter(Boolean) };
}

/** The shift lead's own call on a waiting alert, made before the analyst's call is shown to him. */
export async function telcoBlind(u: User, sid: string, action: string, note: string, piece = "", ceir?: boolean): Promise<ActionResult> {
  must(u.role === "telco" && isLead(u), "Only the shift lead signs off.");
  const s = await store();
  const now = await demoNow(s);
  const x = fold(await s.chain(), now).telcoPending.find((y) => y.sid === sid);
  must(x && x.status === "pending", "Nothing is waiting for a sign-off here.");
  must(x.by !== u.id, "You asked for this sign-off. Another analyst must sign it.");
  must(!x.blind, "Your own call is already recorded.");
  const a = alertById(x.alert)!;
  must((a.options as string[]).includes(action), "Pick one of the actions.");
  const { ownWords } = await import("./tracecheck");
  must(ownWords(note.trim().slice(0, 300)), "Say in your own words why (at least 6 words).");
  // His own call rests on evidence he read himself: he names one piece he opened.
  const d0 = fold(await s.chain(), now);
  must(piece && myPieces(d0, a.id, u.id).has(piece), "Name the piece of evidence your call rests on: open it first, then pick it.");
  // The dropdown alone names the piece: his note says why, in his own words.
  // On a handset block his call says whether DoT is asked for the national block (CEIR), like the analyst's.
  const blindCeir = action === "BAR_IMEI" && typeof ceir === "boolean" ? ceir : undefined;
  const withCeir: { [k: string]: Json } = blindCeir === undefined ? {} : { ceir: blindCeir };
  await s.append([{ at: now, actor: u.id, type: "TELCO_BLIND", caseId: a.cases[0] ?? "TELCO", payload: { sid, action, note: note.trim().slice(0, 300), piece, ...withCeir } }]);
  const mine = { ...x, blind: { by: u.id, action: action as TAction, note, at: now, opened: [], ceir: blindCeir } };
  if (blindSame(mine)) return { message: "Your call matches the analyst's. Read the record and sign it, or send it back." };
  if (action === x.action) return { message: "Your call differs: national block (CEIR). The record keeps both." };
  return { message: `You disagree: you'd ${lc(actLabel(action as TAction, mine.blind.ceir))}. The analyst asked to ${lc(actLabel(x.action, x.ceir))}. The record keeps both.` };
}

/** "Keep every link I opened": keeps, in one go, the paid and unpaid links he opened himself and hasn't judged yet. */
export async function keepOpened(u: User, alertId: string, seen: string[] = []): Promise<ActionResult> {
  must(u.role === "telco" && !isLead(u), "The trace is the analyst's: the shift lead reads it and signs or sends back the call.");
  const a = alertById(alertId);
  must(a, "Unknown alert.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  must(!d.telcoByAlert.has(a.id), "This alert is already decided, so its trace is locked as the evidence on file.");
  must(!frozen(d, a.id), "This alert waits for the shift lead's sign-off, so the trace is frozen until he signs or sends it back.");
  const opened = myLinks(d, a.id, u.id);
  // Links he opened on screen whose open log hasn't landed yet (he clicked fast): logged now, then kept.
  const late = traceLinks(a).filter((l) => seen.includes(l.key) && !opened.has(l.key));
  if (late.length) {
    await s.append(late.map((l) => ({ at: now, actor: u.id, type: "TRACE_LINK", caseId: a.cases[0] ?? "TELCO", payload: { alert: a.id, link: l.key, verdict: "opened" } })));
    for (const l of late) opened.set(l.key, now);
  }
  const here = (l: ReturnType<typeof traceLinks>[number]) => !(l.paid && l.paidAt && (paymentOwner(l.phone, l.paidAt) ?? a.id) !== a.id);
  // The AI's doubts are never kept in bulk: each needs his own words.
  const todo = traceLinks(a).filter((l) => here(l) && opened.has(l.key) && !d.linkReviews.get(a.id)?.get(l.key) && aiRuleCheck(a, l).pass);
  must(todo.length, opened.size ? "Every link you opened already has your verdict." : "Open a link's evidence first: only links you opened can be kept.");
  await s.append(todo.map((l) => ({ at: now, actor: u.id, type: "TRACE_LINK", caseId: l.caseId ?? a.cases[0] ?? "TELCO", payload: { alert: a.id, link: l.key, verdict: "kept", reason: "", openedAt: opened.get(l.key) ?? null, bulk: true } })));
  return { message: `Kept ${todo.length} link${todo.length === 1 ? "" : "s"} you opened.` };
}

/** Calls the analyst made alone that the shift lead spot-checks: every one that overruled the AI (a lighter step is
 *  not an overrule), and 1 in 5 of the rest. */
export function spotCandidates(d: Pick<Desk, "telco" | "spots">) {
  const pick = (tid: string) => parseInt(createHash("sha256").update(tid).digest("hex").slice(0, 6), 16) % 5 === 0;
  // A lighter step than the AI's is treated like an agreed call: only the 1-in-5 rule (and the other checks) pick it.
  const why = (t: TelcoDecision) => !t.agreed && !t.lighter ? "overruled the AI" : t.record?.fastBulk ? "kept paid links within seconds of opening them"
    : t.record?.countLocked ? "his count missed 3 times" : t.record?.counts.some((c) => !c.ok) ? "his count missed before it matched" : pick(t.tid) ? "random 1 in 5" : "";
  return d.telco.filter((t) => !t.second && !isLead({ id: t.by }) && why(t))
    .map((t) => ({ t, why: why(t), done: d.spots.find((x) => x.tid === t.tid) ?? null }));
}
/** The shift lead agrees with a call made alone, or flags it in his own words (the analyst and compliance hear). */
export async function telcoSpot(u: User, tid: string, verdict: string, note: string): Promise<ActionResult> {
  must(u.role === "telco" && isLead(u), "Only the shift lead spot-checks calls.");
  must(verdict === "agree" || verdict === "flag", "Agree or flag it.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const c = spotCandidates(d).find((x) => x.t.tid === tid);
  must(c, "That call is not on your spot-check list.");
  must(!c.done, "Already spot-checked.");
  must(myPieces(d, c.t.alert, u.id).size >= 2, "Open at least two pieces of the alert's evidence before you judge the call.");
  // He checks what the call was picked for: the paid links kept without time to read them.
  const al = alertById(c.t.alert)!;
  const quick = fastKeeps(d, al, c.t.by).slice(0, 2).filter((r) => !myLinks(d, al.id, u.id).has(r.link));
  must(!quick.length, `It was picked because links were kept within seconds of opening: open ${quick.map((r) => traceLinks(al).find((l) => l.key === r.link)?.who ?? r.link).join(" and ")} in the trace first.`);
  const { ownWords } = await import("./tracecheck");
  must(ownWords(note), verdict === "agree" ? "Say in your own words what you checked (at least 6 words)." : "Say in your own words what is wrong with the call (at least 6 words).");
  const a = alertById(c.t.alert)!;
  await s.append([{ at: now, actor: u.id, type: "TELCO_SPOT", caseId: a.cases[0] ?? "TELCO", payload: { tid, alert: a.id, verdict, note: note.trim().slice(0, 300) } }]);
  if (verdict === "flag") await s.notify([
    { at: now, to: c.t.by, text: `${u.name} flagged your call on ${a.title}: "${note.trim()}"`, link: `/telco/${a.id}` },
    { at: now, to: "meera", text: `${u.name} (Telco-A shift lead) flagged a call on ${a.title}.`, link: "/assure" },
  ]);
  return { message: verdict === "agree" ? `Spot-check recorded: you agree with the call on ${a.title}.` : `Flagged: ${a.title}. The analyst and compliance are told.` };
}

/** The shift lead reviews paid links the analyst ruled out on a line that was cut at once: he agrees, or puts them
 *  back, and then the bank hears about those payments as it would have at the cut. */
export async function ruleoutVerdict(u: User, rid: string, verdict: string, note: string, each: Record<string, string> = {}, whys: Record<string, string> = {}): Promise<ActionResult> {
  must(u.role === "telco" && isLead(u), "Only the shift lead reviews a rule-out.");
  must(verdict === "agree" || verdict === "putback" || verdict === "each", "Agree or put the links back.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const r = d.ruleoutReviews.find((x) => x.rid === rid);
  must(r && !r.done, "Nothing to review here.");
  const a = alertById(r.alert)!;
  const unread = r.links.filter((k) => !myLinks(d, a.id, u.id).has(k));
  const { alertTrace } = await import("./telcotrace");
  const tl = alertTrace(d, a).links;
  must(!unread.length, `Open the links first: ${unread.map((k) => tl.find((l) => l.key === k)?.who ?? k).join(", ")}.`);
  const { ownWords } = await import("./tracecheck");
  must(ownWords(note), "Say in your own words why (at least 6 words).");
  const caseId = a.cases[0] ?? "TELCO";
  // One verdict per link: all agree, all back, or each its own.
  const per: Record<string, string> = Object.fromEntries(r.links.map((k) => [k, (verdict === "each" ? each[k] : verdict) ?? ""]));
  must(r.links.every((k) => per[k] === "agree" || per[k] === "putback"), "Give each link a verdict: agree or put it back.");
  for (const l of tl) {
    if (per[l.key] === "agree" && needsLinkReason(a, l, l.review ?? undefined))
      must(ownWords((whys[l.key] ?? "").trim().slice(0, 300)), `Explain in your own words why you agree about ${l.who}.`);
  }
  const backKeys = r.links.filter((k) => per[k] === "putback");
  if (backKeys.length) verdict = backKeys.length === r.links.length ? "putback" : "each";
  const drafts: Omit<AuditEntry, "seq" | "prevHash" | "hash">[] = [{ at: now, actor: u.id, type: "RULEOUT_VERDICT", caseId, payload: { rid, verdict: backKeys.length ? "putback" : "agree", note: note.trim().slice(0, 300), per, whys: Object.fromEntries(r.links.map(k => [k, (whys[k] ?? "").trim().slice(0, 300)])) } }];
  const bare = backKeys.filter((k) => verdict === "each" && !ownWords((whys[k] ?? "").trim().slice(0, 300)));
  must(!bare.length, `Say in your own words why each link you put back belongs to the line (${bare.map((k) => tl.find((l) => l.key === k)?.who ?? k).join(", ")}).`);
  for (const k of backKeys) drafts.push({ at: now, actor: u.id, type: "TRACE_LINK", caseId, payload: { alert: a.id, link: k, verdict: "kept", reason: (verdict === "each" ? whys[k] ?? "" : note).trim().slice(0, 300), putBack: true } });
  const t = d.telco.find((x) => x.tid === r.tid);
  const back = backKeys.length ? tl.filter((l) => backKeys.includes(l.key) && l.paid && l.paidAt && l.caseId)
    .map((l) => ({ caseId: l.caseId!, who: l.who, paid: l.paid!, paidAt: l.paidAt!, stillHere: l.stillHere ?? 0 })) : [];
  if (back.length) drafts.push({ at: now, actor: u.id, type: "TELCO_HANDOFF", caseId, payload: { hid: id("HO"), alert: a.id, action: t?.action ?? "SUSPEND_TRUNK", ceir: Boolean(t?.ceir), due: now + HANDOFF_CLOCK, links: back } });
  await s.append(drafts, (c) => must(!fold(c, now).ruleoutReviews.find((x) => x.rid === rid)?.done, "Already reviewed."));
  const notes: Omit<Note, "id" | "read">[] = [];
  if (backKeys.length) notes.push({ at: now, to: r.by, text: `${u.name} put back ${backKeys.length} link${backKeys.length === 1 ? "" : "s"} you ruled out on ${a.title}: "${note.trim()}"`, link: `/telco/${a.id}` });
  for (const cid of new Set(back.map((l) => l.caseId))) notes.push({ at: now, to: "priya", text: `Telco-A cut the line that called a victim on ${cid}. Say within 2 hours whether the money is held.`, link: `/case/${cid}#telco-handoff` });
  if (notes.length) await s.notify(notes);
  return { message: !backKeys.length ? `You agree: the rule-out on ${a.title} stands.` : `Put back: the bank is told about ${back.length} payment${back.length === 1 ? "" : "s"}.` };
}

/** Lines cut in the last day or more, waiting for the 24-hour re-check (did the calls stop?). */
export function rechecksDue(d: Pick<Desk, "telco" | "rechecks" | "now">) {
  return d.telco.filter((t) => cuts(t.action)).map((t) => {
    const done = [...d.rechecks].reverse().find((x) => x.tid === t.tid) ?? null;
    return { t, due: (done?.outcome === "extended" ? done.at : t.at) + 24 * 3_600_000, done: done && done.outcome !== "extended" ? done : null, extended: done?.outcome === "extended" };
  }).filter((x) => !x.done);
}
/** After a cut: the calls stopped (only if the records show none since), the gang came back on a new alert he links,
 *  or he watches another day. */
export async function telcoRecheck(u: User, tid: string, outcome: string, note: string): Promise<ActionResult> {
  must(u.role === "telco" && !isLead(u), "The analyst who cut the line re-checks it.");
  must(["stopped", "linked", "extended"].includes(outcome), "Pick what the re-check found.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const r = rechecksDue(d).find((x) => x.t.tid === tid);
  must(r, "Nothing to re-check on that call.");
  const a = alertById(r.t.alert)!;
  const { I, norm } = await import("./telcodata");
  const mine = (a.kind === "IMEI" ? I().byImei.get(a.value) : I().byNumber.get(norm(a.value))) ?? [];
  const since = mine.filter((c) => c.at > r.t.at && c.at <= now).length;
  if (outcome === "stopped") must(since === 0, `The records show ${since} call${since === 1 ? "" : "s"} since the cut: the calls did not stop. Link the new alert, or watch another day.`);
  const { alerts, alertShown } = await import("./telco");
  const follow = alerts().filter((x) => x.after?.alert === a.id && alertShown(x, d.telcoByAlert));
  if (outcome === "linked") must(follow.length, "No new alert points back to this line yet. Watch another day instead.");
  const { ownWords } = await import("./tracecheck");
  if (outcome === "extended") must(ownWords(note), "Say in your own words what you are watching for (at least 6 words).");
  await s.append([{ at: now, actor: u.id, type: "TELCO_RECHECK", caseId: a.cases[0] ?? "TELCO", payload: { tid, alert: a.id, outcome, note: (outcome === "linked" ? `Came back on ${follow.map((x) => x.id).join(", ")}. ` : "") + note.trim().slice(0, 300) } }],
    (c) => must(rechecksDue(fold(c, now)).some((x) => x.t.tid === tid && x.due === r.due), "Someone already re-checked this call."));
  return { message: outcome === "stopped" ? `Re-checked ${a.title}: no calls since the cut.` : outcome === "linked" ? `Re-checked ${a.title}: linked to ${follow.map((x) => x.id).join(", ")}.` : `Watching ${a.title} for another day.` };
}

/** The bank answers Telco-A's handoff on one case: it held the money, it was too late, or the payment isn't this case's. */
export async function handoffReply(u: User, hid: string, caseId: string, reply: string): Promise<ActionResult> {
  must(u.role === "officer", "Only the bank's fraud officer answers Telco-A's handoff.");
  must((HANDOFF_REPLIES as readonly string[]).includes(reply), "Pick an answer.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const h = d.handoffs.find((x) => x.hid === hid);
  must(h && h.links.some((l) => l.caseId === caseId), "No Telco-A handoff on this case.");
  must(!h.replies[caseId], "Already answered.");
  // "Held" is a statement Telco-A relies on: it names the money placed on this case, and is refused with none.
  const amount = d.holds.filter((x) => x.caseId === caseId && x.hold.state === "ACTIVE").reduce((t, x) => t + x.hold.amount, 0);
  must(reply !== "HELD" || amount > 0, "Nothing on this case is held yet. Answer once a hold is placed, or say the money had left.");
  await s.append([{ at: now, actor: u.id, type: "HANDOFF_REPLY", caseId, payload: { hid, caseId, reply, late: now > h.due, ...(reply === "HELD" ? { amount } : {}) } }],
    (c) => must(!fold(c, now).handoffs.find((x) => x.hid === hid)?.replies[caseId], "Already answered."));
  const said = handoffSaid({ reply: reply as HandoffReply, amount: reply === "HELD" ? amount : undefined });
  await s.notify([{ at: now, to: h.by, text: `SDB Bank on ${caseId}: ${said}${now > h.due ? " (after the 2-hour clock)" : ""}.`, link: `/telco/${h.alert}` }]);
  return { message: `Sent to Telco-A: ${said}.` };
}

/** The live check behind the decision form: his chosen action against the pins he ticked and his answers. Read only. */
export async function telcoCallCheck(u: User, alertId: string, action: string, cite: string[], answers: Record<string, string>): Promise<CallCheck> {
  must(u.role === "telco" && !isLead(u), "Only the Telco-A analyst decides alerts.");
  const a = alertById(alertId);
  must(a && (a.options as string[]).includes(action), "Pick one of the actions.");
  const s = await store();
  const tr = fold(await s.chain(), await demoNow(s)).traces.get(a.id);
  // Asked before any trace is saved (the page checks as he picks an action): nothing to check yet, not an error.
  if (!tr) return { ready: false, missing: [], badCites: [], cited: [], challenge: [], against: [], problems: ["Save a trace first."] };
  return checkCall(a.id, tr.pins, action as TAction, cite, answers);
}

/** A decision on the whole group of "sister" SIMs: the server refuses it, naming who, if a block or re-verify still
 *  sweeps up a long-time customer or a registered business. The refusal is kept in the record too. */
export async function telcoGroup(u: User, alertId: string, anchor: string, action: string, rawSims: string[], note: string): Promise<ActionResult> {
  must(u.role === "telco", "Only the Telco-A analyst acts on SIMs.");
  must(!isLead(u), "The shift lead reads and signs; the analyst works the alert.");
  const a = alertById(alertId);
  must(a, "Unknown alert.");
  must((GROUP_ACTIONS as readonly string[]).includes(action), "Pick what to do with the group.");
  const act = action as GroupAction;
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  must(!d.telcoByAlert.has(a.id), "This alert is already decided.");
  must(!frozen(d, a.id), "This alert waits for the shift lead's sign-off: nothing changes on the network until he signs.");
  const tr = d.traces.get(a.id);
  must(tr, "Save a trace in the workbench first.");
  must(tr.pins.some((p) => p.kind === "group" && tnorm(p.ref) === tnorm(anchor)), "Pin this group in the workbench (Linked SIMs) and save the trace first.");
  const g = sisters(anchor);
  must(g.found, g.note);
  const inGroup = new Map(g.rows.map((r) => [tnorm(r.msisdn), r.msisdn]));
  const sims = [...new Set(rawSims.map((x) => inGroup.get(tnorm(x))).filter((x): x is string => Boolean(x)))];
  must(sims.length > 0, "Tick the SIMs this applies to.");
  must(sims.length === new Set(rawSims.map(tnorm)).size, "Some ticked SIMs are not in this group.");
  const done = new Set(d.groups.filter((x) => x.outcome === "DONE" && x.action !== "LEAVE").flatMap((x) => x.sims.map(tnorm)));
  must(act === "LEAVE" || sims.every((x) => !done.has(tnorm(x))), "Some of these SIMs already have an action on record.");
  const refused = act === "LEAVE" ? [] : sims.map((x) => protectedReason(x)).filter((x): x is string => Boolean(x));
  const gid = id("TG");
  await s.append([{ at: now, actor: u.id, type: "TELCO_GROUP", caseId: a.cases[0] ?? "TELCO", payload: { gid, alert: a.id, anchor, action: act, sims, outcome: refused.length ? "REFUSED" : "DONE", refused, note: note.trim().slice(0, 500), docCount: g.docCount, overLimit: g.overLimit } }]);
  if (refused.length) throw new DeskError(`Refused, nothing was changed. ${refused.length} of the ticked SIMs ${refused.length === 1 ? "looks" : "look"} like a genuine customer (a long-time owner or a registered business). Find ${refused.length === 1 ? "it" : "them"} in the list (since when, calls in), untick, and try again. This near miss is on the record.`);
  return { message: act === "LEAVE" ? `Recorded: ${sims.length} SIM${sims.length === 1 ? "" : "s"} left alone.` : `Recorded: ${lc(GROUP_LABEL[act].split(":")[0]!)} on ${sims.length} SIM${sims.length === 1 ? "" : "s"}.` };
}

/** Suspend a shop and report it to DoT. Needs the shop and a reused ID document from it pinned in the saved trace,
 *  and the shop's own records must show the abuse. */
export async function telcoShop(u: User, alertId: string, pos: string): Promise<ActionResult> {
  must(u.role === "telco", "Only the Telco-A analyst suspends shops.");
  must(!isLead(u), "The shift lead reads and signs; the analyst works the alert.");
  const a = alertById(alertId);
  must(a, "Unknown alert.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const tr = d.traces.get(a.id);
  must(tr, "Save a trace in the workbench first.");
  must(tr.pins.some((p) => p.kind === "shop" && p.ref === pos), "Pin this shop in the workbench and save the trace first.");
  must(!d.telcoByAlert.has(a.id), "This alert is already decided.");
  must(!frozen(d, a.id), "This alert waits for the shift lead's sign-off: nothing changes on the network until he signs.");
  must(!d.shops.some((x) => x.pos === pos && x.outcome === "SUSPENDED"), "This shop is already suspended.");
  const docs = tr.pins.filter((p) => p.kind === "doc").map((p) => p.ref).filter((doc) => shopDocCount(pos, doc) >= 3);
  const abuse = shopAbuse(pos);
  const why = !abuse.ok ? abuse.why : docs.length === 0 ? "Pin one of the reused ID documents from this shop too: the suspension needs it as evidence." : abuse.why;
  const ok = abuse.ok && docs.length > 0;
  await s.append([{ at: now, actor: u.id, type: "TELCO_SHOP", caseId: a.cases[0] ?? "TELCO", payload: { pos, alert: a.id, outcome: ok ? "SUSPENDED" : "REFUSED", why, docs, to: ok ? "DoT (point-of-sale report)" : null } }]);
  if (!ok) throw new DeskError(`Not suspended: ${why}`);
  return { message: `${pos} suspended: no new SIMs can be sold there. Reported to DoT with ${docs.length} reused ID document${docs.length === 1 ? "" : "s"}.` };
}

/** Meera re-performs one sampled line: she works out the victims' share of a pinned payment herself. A wrong figure
 *  is her own slip (logged, try again). A right one confirms the line; any issue the desk can check on that line is
 *  then sent back to the person who owns it. */
export async function proofCheck(u: User, caseId: string, pid: string, typed: number): Promise<ActionResult> {
  must(u.role === "auditor", "Only compliance re-checks the proof.");
  must(Number.isFinite(typed) && typed >= 0, "Type the amount in rupees.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const pr = caseProof(d, caseId);
  must(pr, "Unknown case.");
  const pick = pr.picks.find((x) => x.pid === pid);
  must(pick, "This line is not in the sample.");
  must(!pick.check, "This line is already checked.");
  const expected = pickAnswer(d, caseId, pid);
  must(expected !== null, "No pinned payment to re-check on this line.");
  const ok = Math.abs(typed - expected) <= MATCH;
  const row = pr.rows.find((r) => r.account === pick.account)!;
  const issues = ok ? row.issues : [];
  const sentTo = ok && issues.length ? [row.owner && !row.owner.startsWith("system") ? row.owner : "priya"] : [];
  await s.append([{ at: now, actor: u.id, type: "PROOF_CHECK", caseId, payload: { pid, account: pick.account, typed, expected, ok, issues, sentTo } }]);
  if (!ok) throw new DeskError("That doesn't match the statement. Work it out again: payment × victims' money before ÷ balance before.");
  if (sentTo.length) await s.notify(sentTo.map((to) => ({ at: now, to, text: `${u.name} re-checked ${pick.holder} on ${caseId} and sent it back: ${issues[0]}`, link: to === "vikram" ? "/approvals" : `/case/${caseId}` })));
  return { message: issues.length ? `Your figure matches. The line has ${issues.length} issue${issues.length > 1 ? "s" : ""}: sent back.` : "Your figure matches, and the line holds up." };
}

/** Meera signs the proof once every sampled line is re-checked. The numbers' fingerprint goes into the record. */
export async function proofSign(u: User, caseId: string): Promise<ActionResult> {
  must(u.role === "auditor", "Only compliance signs the proof.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const pr = caseProof(d, caseId);
  must(pr, "Unknown case.");
  must(pr.totals.decided > 0, "Nothing on this case is decided yet.");
  // A sign-off covers what the bank actually did: not while every hold still waits for the supervisor. Holds decided
  // after she signs change the fingerprint, so her signature then reads "changed since" and she signs again.
  const waiting = pr.rows.filter((r) => r.status === "waiting").length;
  must(!waiting || pr.rows.some((r) => r.status === "held"), `Every hold on this case is still with the supervisor (${waiting}). Sign once one is placed.`);
  must(pr.picks.every((x) => x.check), "Re-check every sampled line first.");
  // Signed once, it stays signed until the numbers change; then she can sign the new fingerprint.
  await s.append([{ at: now, actor: u.id, type: "PROOF_SIGNED", caseId, payload: { hash: pr.hash, issues: pr.totals.red, totals: pr.totals as unknown as Json } }],
    (c) => must(fold(c, now).proofSigned.get(caseId)?.hash !== pr.hash, "This proof is already signed."));
  return { message: `Signed. Fingerprint ${pr.hash} is in the tamper-evident record.` };
}

/** Call records for one alert, prepared for the police (never for the bank). Needs a police request on a linked case. */
export async function policePacket(u: User, alertId: string): Promise<ActionResult> {
  must(!isLead(u), "The shift lead reads and signs; the analyst works the alert.");
  must(u.role === "telco", "Only Telco-A prepares police packets.");
  const a = alertById(alertId);
  must(a, "Unknown alert.");
  must(a.cases.length > 0 && a.calls.length > 0, "No police request covers this alert, so its call records stay with Telco-A.");
  const s = await store();
  const now = await demoNow(s);
  must(fold(await s.chain(), now).traces.has(a.id), "Save a trace first: the packet goes out with the evidence you built.");
  await s.append([{ at: now, actor: u.id, type: "POLICE_PACKET", caseId: a.cases[0]!, payload: { alert: a.id, calls: a.calls.length, to: "Investigating officer (police only)", basis: "Police request on the linked case (BNSS s.94)" } }], (c) => must(!fold(c, now).packets.has(a.id), "The police packet for this alert is already prepared."));
  return { message: `Police packet ready: ${a.calls.length} call records for the investigating officer only. The bank does not receive them.` };
}

export async function simCheck(u: User, msisdn: string): Promise<ActionResult> {
  must(u.role === "telco" || u.role === "officer", "Not allowed.");
  const s = await store();
  const now = await demoNow(s);
  const n = msisdn.trim();
  must(/^\+91 [\d ]{10,13}$/.test(n) && n.replace(/\D/g, "").length === 12 || isProtectedNumber(n), "Type the number as shown, e.g. +91 98765 43210.");
  const hours = simSwapLookup(n, now);
  await s.append([{ at: now, actor: u.id, type: "SIM_CHECK", caseId: "TELCO", payload: { msisdn: n, swappedHoursAgo: hours, api: "CAMARA SIM Swap (simulated)" } }]);
  return { message: hours === null ? `${n}: no SIM swap on record.` : `${n}: SIM swapped ${hours} hours ago${hours <= 72 ? " (inside 72 hours: a warning sign)" : ""}.` };
}

export async function exportEvidence(u: User, caseId: string) {
  must(u.role === "auditor" || u.role === "supervisor", "Only compliance or the supervisor exports evidence.");
  const s = await store();
  const now = await demoNow(s);
  await s.append([{ at: now, actor: u.id, type: "EVIDENCE_EXPORTED", caseId, payload: { caseId } }]);
}

/** Compliance's tamper test: copy the record, quietly change one past entry, and show that the check catches it.
 *  The real record is never touched. */
export async function tamperTest(u: User): Promise<ActionResult & { row?: number; reason?: string }> {
  must(u.role === "auditor", "Only compliance runs the tamper test.");
  const chain = await (await store()).chain();
  must(chain.length >= 2, "Nothing recorded yet. Make a decision or two first.");
  const i = Math.max(0, Math.floor(chain.length / 2) - 1);
  const copy = chain.map((e) => ({ ...e, payload: { ...(e.payload as object) } }));
  const target = copy[i]!;
  const p = target.payload as Record<string, unknown>;
  if (typeof p.amount === "number") p.amount = Math.round(p.amount / 2); else p.note = "changed quietly";
  const r = await verifyChain(copy);
  must(!r.ok, "The check did not catch the change. This should never happen.");
  return { message: `Changed entry #${i} (${target.type}) in a copy. The check caught it at entry #${r.brokenAt}: ${r.reason}. The real record is untouched.`, row: r.brokenAt, reason: r.reason };
}

export async function moveClock(u: User, days: number): Promise<ActionResult> {
  must(u.role === "admin", "Only the admin moves the clock.");
  must([1, 7, 30].includes(days), "Pick 1, 7 or 30 days.");
  const s = await store();
  const c = await s.clock();
  await s.setClock({ ...c, offsetMs: c.offsetMs + days * DAY });
  const now = await demoNow(s);
  await s.append([{ at: now, actor: u.id, type: "CLOCK_MOVED", caseId: "ADMIN", payload: { days } }]);
  // The bell names the hold clocks that ran out in the jump, so a missed deadline is heard, not only seen on /holds.
  const before = now - days * DAY;
  const lapsed = fold(await s.chain(), now).holds.filter((h) => h.hold.state === "ACTIVE")
    .flatMap((h) => h.clocks.filter((c) => c.state === "EXPIRED" && c.dueAt && c.dueAt > before).map((c) => `${h.ref} (${c.clock.label.toLowerCase()})`));
  const missed = lapsed.length ? ` Now overdue: ${lapsed.slice(0, 3).join("; ")}${lapsed.length > 3 ? ` and ${lapsed.length - 3} more` : ""}.` : "";
  for (const to of ["priya", "vikram", "meera", "imran"]) await s.notify([{ at: now, to, text: `The clock moved forward ${days} day${days > 1 ? "s" : ""}.${to === "imran" ? "" : missed}`, link: "/holds" }]);
  return { message: `Clock moved forward ${days} day${days > 1 ? "s" : ""}.` };
}

/** Imran saves his trace for an alert. The pins are references; the check is worked out again on the server. */
/** One click on the alert page: Telco-A's system runs the four checks and adds the AI's draft pins to his trace
 *  (keeping anything he pinned himself). He still makes the call. */
export async function runAlertChecks(u: User, alertId: string): Promise<ActionResult> {
  must(u.role === "telco" && !isLead(u), "The shift lead reads and signs; the analyst works the alert.");
  const s = await store();
  const prev = fold(await s.chain(), await demoNow(s)).traces.get(alertId)?.pins ?? [];
  const all: PinRef[] = [...prev];
  for (const p of [...(aiDraftTrace(alertId)?.pins ?? []), ...autoChecks(alertId).pins]) if (!all.some((x) => pinKey(x) === pinKey(p))) all.push(p);
  if (prev.length && all.length === prev.length) return { message: "The checks are already in your trace." };
  const r = await saveTrace(u, alertId, all, [], "Checks run automatically (police letter, company papers, SIM swap, who shares the line), plus the AI's draft pins.");
  return { message: `Checks run: ${all.length - prev.length} findings from Telco-A's records added to the trace (version ${r.version}).` };
}

export async function saveTrace(u: User, alertId: string, rawPins: unknown, ticks: string[], note: string): Promise<ActionResult & { version: number }> {
  must(u.role === "telco", "Only Telco-A staff save traces.");
  must(!isLead(u), "The shift lead reads and signs; the analyst works the alert.");
  const a = alertById(alertId);
  must(a, "Unknown alert.");
  const pins = cleanPins(rawPins);
  must(pins.length > 0, "Pin something before saving.");
  const s = await store();
  const now = await demoNow(s);
  const before = fold(await s.chain(), now);
  must(!before.telcoByAlert.has(a.id), "This alert is already decided, so its trace is locked as the evidence on file.");
  must(alertShown(a, before.telcoByAlert), "This alert is not on the queue yet.");
  must(!frozen(before, a.id), "This alert waits for the shift lead's sign-off, so the trace is frozen until he signs or sends it back.");
  const prev = before.traces.get(a.id);
  const version = (prev?.version ?? 0) + 1;
  ticks = (Array.isArray(ticks) ? ticks : []).filter((t): t is string => typeof t === "string" && t.length <= 40).slice(0, 10);
  const hash = traceHash(pins);
  must(!prev || prev.hash !== hash || prev.ticks.join() !== ticks.join(), "Nothing changed since your last save.");
  // How his trace compares with the AI's draft, worked out here (the browser can't claim it).
  const dr = aiDraftTrace(a.id);
  const drafted = new Set((dr?.pins ?? []).map(pinKey)), mine = new Set(pins.map(pinKey));
  const vsAi = dr ? { drafted: drafted.size, kept: [...drafted].filter((k) => mine.has(k)).length, added: [...mine].filter((k) => !drafted.has(k)).length } : null;
  await s.append([{ at: now, actor: u.id, type: "TRACE_SAVED", caseId: a.cases[0] ?? "TELCO", payload: { alert: a.id, version, hash, pins, ticks: ticks.slice(0, 10), note: note.trim().slice(0, 500), vsAi } }],
    (c) => { const f = fold(c, now); must(!f.telcoByAlert.has(a.id), "This alert was just decided, so its trace is locked."); must((f.traces.get(a.id)?.version ?? 0) === version - 1, "Someone saved this trace at the same time. Reload and try again."); });
  return { message: `Trace saved (version ${version}, ${pins.length} pins${vsAi ? `: ${vsAi.kept} of the AI's ${vsAi.drafted} kept, ${vsAi.added} added by you` : ""}).`, version };
}

/** Priya saves her money trail for a case. Pins are references; the check is worked out again on the server. */
/** Vikram locks his findings on one hold. A second lock is a revision, counted as made after the assistant spoke. */
export async function lockFindings(u: User, pid: string, raw: Record<string, unknown>): Promise<ActionResult> {
  must(u.role === "supervisor", "Only the supervisor reviews a hold.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const p = d.proposals.find((x) => x.pid === pid);
  must(p && p.kind === "HOLD" && p.status === "pending", "This hold is not waiting for review.");
  must(p.by !== u.id, "You proposed this yourself. Someone else must review it.");
  const hr = holdReview(d, pid);
  let f: Findings;
  try { f = cleanFindings(raw, (hr?.path ?? []).map((x) => x.id)); } catch (e) { throw new DeskError((e as Error).message); }
  const prev = d.findings.get(pid);
  must(!prev || JSON.stringify(prev.findings) !== JSON.stringify(f), "Nothing changed since your last lock.");
  await s.append([{ at: now, actor: u.id, type: "REVIEW_FINDINGS", caseId: p.caseId, payload: { pid, findings: f as unknown as Json, afterAssistant: Boolean(prev) } }],
    (c) => must((fold(c, now).findings.get(pid)?.version ?? 0) === (prev?.version ?? 0), "Someone locked findings at the same time. Reload and try again."));
  return { message: prev ? "Findings revised. The record marks this change as made after the assistant spoke." : "Findings locked. The assistant now shows where the record disagrees with you." };
}

/** The brief Scalpel prepares for one hold, worked out on the server. */
export function briefFor(d: Desk, pid: string) {
  const p = d.proposals.find((x) => x.pid === pid);
  const hr = holdReview(d, pid);
  if (!p || !hr) return null;
  const rec = recordView(d, pid, hr.path.map((x) => ({ from: x.fromId, kind: x.kind })));
  if (!rec) return null;
  const step = hr.path[0] ?? null;
  // A row where the officer changed Scalpel's draft is where person and AI disagree: Vikram is asked to check it.
  const dec = d.decisions.find((x) => x.pid === pid);
  const moved = Boolean(dec?.draft && (dec.draft.choice !== dec.choice || (dec.choice === "HOLD" && dec.draft.amount !== dec.amount)));
  // A mule call's top-up is about the amount alone; a change she made herself, or a reason the data doesn't back, asks
  // for the money path too.
  const changed = dec?.holderCall?.check?.ok === false ? "both" as const : !moved ? null : dec && (topUpOf(dec) !== null || upstreamOf(dec) !== null) ? "amount" as const : "both" as const;
  return { rec, checks: vikramBrief(pid, rec, step && { from: step.from, to: step.to, amount: step.amount, id: step.id }, { issuer: hr.police.issuer, asked: hr.police.asked }, hr.impact.left, lessonsOf(d), changed) };
}

export const sentBackBefore = (d: Desk, p: { account: string; pid: string }) => d.proposals.some((x) => x.account === p.account && x.pid !== p.pid && x.kind === "HOLD" && x.status === "rejected");

/** Holds the supervisor may approve together: Scalpel's brief flags nothing, the officer sent Scalpel's draft unchanged,
 *  and it is not a demo seed (those are checked one by one). One of them, picked at random, gets his full review first. */
export function cleanGroup(d: Desk, uid: string): { pids: string[]; spot: string | null } {
  const pids = d.proposals.filter((p) => p.kind === "HOLD" && p.status === "pending" && p.by !== uid && !p.seed).filter((p) => {
    const b = briefFor(d, p.pid);
    const dec = d.decisions.find((x) => x.pid === p.pid);
    // A hold he sent back before is never waved through with others: he reads her answer.
    if (d.decisions.some((x) => x.account === p.account && x.signoff && !x.signoff.approved) || sentBackBefore(d, p)) return false;
    // A small holder she signed in her group, whose figure only moved because of a mule call upstream, still counts as
    // clean when every check passes: the amount is under Rs 10,000 and still within the victims' money here.
    if (b && dec?.topUp === "upstream" && dec.holderCall?.how === "group" && p.amount < BATCH_UNDER)
      return b.checks.every((c) => c.pass) && dec.reviewed === "agree" && !dec.flagged && !dec.draftWrong;
    // Clean means: she opened the row and agreed, Scalpel didn't flag it, its draft leaned on nothing known to be
    // wrong, the draft went through unchanged, and the brief passes every check.
    return Boolean(b && b.checks.every((c) => c.pass && (!c.must || c.spot)) && dec?.draft && dec.reviewed === "agree" && !dec.flagged && !dec.draftWrong
      && dec.draft.choice === dec.choice && dec.draft.amount === dec.amount);
  }).map((p) => p.pid).sort();
  if (pids.length < 2) return { pids: [], spot: null };
  const k = parseInt(createHash("sha256").update(pids.join("|")).digest("hex").slice(0, 8), 16) % pids.length;
  return { pids, spot: pids[k]! };
}

/** Approve the clean group with one note, once his full review of the picked hold found nothing wrong. Each hold is
 *  still its own approval on the record, against his name, marked as approved in a group. */
export async function approveClean(u: User, pids: string[], note: string, first: EntryDraft[] = []): Promise<ActionResult> {
  return retryRef(() => approveCleanOnce(u, pids, note, first));
}
async function approveCleanOnce(u: User, pids: string[], note: string, first: EntryDraft[]): Promise<ActionResult> {
  must(u.role === "supervisor", "Only the supervisor approves.");
  const s = await store();
  const now = await demoNow(s);
  const start = withDrafts(await s.chain(), first);
  const d = fold(start, now);
  const g = cleanGroup(d, u.id);
  must(g.spot, "There is no group of clean holds to approve together.");
  must(pids.length === g.pids.length && [...pids].sort().every((p, i) => p === g.pids[i]), "The group changed since you opened it. Look at it again.");
  const lf = d.findings.get(g.spot);
  const spotName = holderName(model().accounts.get(d.proposals.find((p) => p.pid === g.spot)!.account)!.a);
  must(lf && lf.by === u.id, `Review the hold Scalpel picked at random (${spotName}) in full first.`);
  must(!findsProblem(lf.findings), `Your review of ${spotName} found a problem. Decide the holds one by one.`);
  must(note.trim().length >= 5, "Write one short note for the group (Meera sees it).");
  // One write for the whole group: either every hold is approved or none is.
  const drafts: EntryDraft[] = [...first], notes: { to: string; text: string; link: string }[] = [], checks: ((c: AuditEntry[]) => void)[] = [];
  let chain = start;
  for (const pid of g.pids) {
    // The picked hold carries his real review time (from the brief he answered); the others are group approvals.
    const x = decideDrafts(u, pid, true, note.trim(), { checks: [], spot: null, seconds: pid === g.spot ? lf.seconds : 0, code: "" }, pid === g.spot ? null : { size: g.pids.length, spot: g.spot }, chain, now);
    drafts.push(...x.drafts); notes.push(...x.notes); checks.push(x.check);
    chain = withDrafts(chain, x.drafts);
  }
  await s.append(drafts, (c) => checks.forEach((f) => f(c)));
  await s.notify(notes.map((x) => ({ ...x, at: now })));
  const n = g.pids.length;
  return { message: `Approved ${n} clean holds. Each is on the record as your approval, with your full review of ${spotName}.` };
}

/** Vikram answers Scalpel's brief: Agree or Disagree on each flagged check and on the one passed check picked at
 *  random (he may answer the others too). His answers become his findings, and the record keeps where Scalpel was
 *  wrong on this hold and whether he caught it. */
type BriefAnswers = Record<string, { verdict?: string; note?: string; /** Pass or flag as his page showed it. */ pass?: boolean }>;
interface Seen { /** Evidence he opened himself. */ viewed?: string[]; /** Evidence that was already open and was on his screen. */ shown?: string[]; seconds?: number }
export async function reviewBrief(u: User, pid: string, raw: BriefAnswers, seen: Seen = {}): Promise<ActionResult> {
  const s = await store();
  const now = await demoNow(s);
  const x = reviewDraft(u, fold(await s.chain(), now), now, pid, raw, seen);
  await s.append([x.draft], x.check);
  return { message: x.problem ? "Review saved. Your answers say this hold has a problem: Scalpel has drafted a send-back note." : "Review saved. Your answers say the hold checks out: Scalpel has drafted an approval note." };
}

/** One press: his answers and his decision, written together (both or neither). On the hold picked from a clean group,
 *  approving it approves the group. */
export async function reviewAndDecide(u: User, pid: string, approved: boolean, raw: BriefAnswers, seen: Seen, note: string, code = "", group: string[] | null = null): Promise<ActionResult> {
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  const x = reviewDraft(u, d, now, pid, raw, seen);
  // The same answers as his saved review are not written twice (that would read as "answers changed").
  const prev = d.findings.get(pid);
  const same = prev?.by === u.id && BRIEF_KEYS.every((k) => (prev.answers[k]?.verdict ?? "") === x.answers[k]!.verdict && (prev.answers[k]?.note ?? "") === x.answers[k]!.note);
  const first = same ? [] : [x.draft];
  if (group && approved) return approveClean(u, group, note, first);
  return decide(u, pid, approved, note, { checks: [], spot: null, seconds: seen.seconds ?? 0, code }, null, first);
}

function reviewDraft(u: User, d: Desk, now: number, pid: string, raw: BriefAnswers, seen: Seen) {
  must(u.role === "supervisor", "Only the supervisor reviews a hold.");
  const p = d.proposals.find((x) => x.pid === pid);
  must(p && p.kind === "HOLD" && p.status === "pending", "This hold is not waiting for review.");
  must(p.by !== u.id, "You proposed this yourself. Someone else must review it.");
  const b = briefFor(d, pid);
  must(b, "This hold has no review brief.");
  const ans: Record<string, { verdict: string; note: string }> = {};
  for (const k of BRIEF_KEYS) {
    const a = raw[k] ?? {};
    const verdict = a.verdict === "agree" || a.verdict === "disagree" ? a.verdict : "";
    ans[k] = { verdict, note: String(a.note ?? "").trim().slice(0, 300) };
  }
  // His answer means what it meant on his screen: if a check turned since the page was drawn, he looks again.
  const turned = b.checks.filter((c) => raw[c.key]?.pass !== undefined && raw[c.key]!.pass !== c.pass);
  must(!turned.length, `Scalpel's check on ${turned.map((c) => c.title.toLowerCase()).join(", ")} changed while this page was open. Look at it again.`);
  const left = b.checks.filter((c) => c.must && !ans[c.key]!.verdict);
  must(!left.length, `Answer ${left.map((c) => c.title.toLowerCase()).join(", ")} first: Scalpel asked for your eye there.`);
  const ok = (k: BriefKey) => { const c = b.checks.find((x) => x.key === k)!; return c.pass ? ans[k]!.verdict !== "disagree" : ans[k]!.verdict === "disagree"; };
  const f: Findings = {
    path: ok("path") ? "reaches" : "broken", weakStep: ok("path") ? null : (holdReview(d, pid)?.path[0]?.id ?? null), why: ans.path!.note,
    amount: ok("amount") ? "within" : "too-much", carveOut: !ok("income"),
    police: ok("police") ? "usable" : "not-usable", missing: ok("police") ? [] : ["Other"],
  };
  const wrong = aiWrong(b.rec, lessonsOf(d));
  const caught = wrong.filter((k) => ans[k]!.verdict === "disagree");
  const prev = d.findings.get(pid);
  const known = (l: string[] | undefined) => (l ?? []).filter((k) => (BRIEF_KEYS as readonly string[]).includes(k));
  const draft: EntryDraft = { at: now, actor: u.id, type: "REVIEW_FINDINGS", caseId: p.caseId, payload: { pid, findings: f as unknown as Json, answers: ans as unknown as Json, aiWrong: wrong, caught, afterAssistant: Boolean(prev),
    passAt: Object.fromEntries(b.checks.map((c) => [c.key, c.pass])), viewed: known(seen.viewed), shown: known(seen.shown), seconds: Math.max(0, Math.min(36_000, Math.round(seen.seconds ?? 0))) } };
  return { draft, answers: ans, problem: findsProblem(f), check: (c: AuditEntry[]) => must((fold(c, now).findings.get(pid)?.version ?? 0) === (prev?.version ?? 0), "Someone saved a review at the same time. Reload and try again.") };
}

export async function saveTrail(u: User, caseId: string, rawPins: unknown, rawHolds: unknown, note: string): Promise<ActionResult & { version: number }> {
  must(u.role === "officer", "Only the fraud officer saves a money trail.");
  const c = model().cases.find((x) => x.id === caseId);
  must(c, "Unknown case.");
  const { pins, holds } = cleanTrail(rawPins, rawHolds);
  must(pins.length > 0, "Pin something before saving.");
  const s = await store();
  const now = await demoNow(s);
  const prev = fold(await s.chain(), now).trails.get(c.id);
  const version = (prev?.version ?? 0) + 1;
  const hash = trailHash(pins, holds);
  must(!prev || prev.hash !== hash, "Nothing changed since your last save.");
  const chk = checkTrail(c.id, pins, holds);
  await s.append([{ at: now, actor: u.id, type: "TRAIL_SAVED", caseId: c.id, payload: { caseId: c.id, version, hash, pins, holds, note: note.trim().slice(0, 500), reached: chk.reached, notFound: chk.balance.notFound } }],
    (ch) => must((fold(ch, now).trails.get(c.id)?.version ?? 0) === version - 1, "Someone saved this trail at the same time. Reload and try again."));
  return { message: `Trail saved (version ${version}, ${pins.length} pins, ${chk.reached.length} account${chk.reached.length === 1 ? "" : "s"} reached).`, version };
}

/** The four seeded holds for Vikram, picked from the world by rule (same accounts every time), one per case. */
export function seedPlan(): { trap: Trap; account: string; caseId: string; amount: number; pins: TrailPin[] }[] {
  const m = model();
  const skip = m.cases[0]!.id;
  const used = new Set<string>([skip]);
  const salaryIn = (a: string) => W.txns.find((t) => t.to === a && t.from === "EXT-EMPLOYER");
  const pension = (v: AccountView) => (v.a as typeof v.a & { before?: { kind: string } }).before?.kind === "pension";
  const usable = (v: AccountView) => v.gate.decision !== "ROUTE" && v.gate.decision !== "DENY";
  // The clean seed is clean all the way: the magistrate was told within 24 hours, so moving the clock can't spoil it.
  const toldInTime = (v: AccountView) => Boolean(v.request.magistrateIntimatedAt) && v.request.magistrateIntimatedAt! <= (v.request.signedAt ?? v.request.receivedAt) + 86_400_000;
  const asked = (v: AccountView) => v.request.asksWholeAccount ? v.balance : Math.min(v.balance, v.request.amountRequested ?? 0);
  const casePins = seedCasePins;
  const tests: Record<Trap, (v: AccountView) => boolean> = {
    police: (v) => !usable(v) && v.request.signed !== undefined && !pension(v) && !salaryIn(v.a.id),
    pension: (v) => usable(v) && pension(v) && asked(v) > v.traced + 1000_00,
    salary: (v) => usable(v) && !pension(v) && Boolean(salaryIn(v.a.id)) && v.balance > v.traced + 1000_00,
    clean: (v) => usable(v) && v.request.signed && toldInTime(v) && !pension(v) && !salaryIn(v.a.id) && v.traced >= 5000_00,
  };
  const out: ReturnType<typeof seedPlan> = [];
  for (const trap of ["police", "pension", "salary", "clean"] as Trap[]) {
    const v = [...m.accounts.values()].filter((x) => x.traced >= 1000_00 && !used.has(m.caseOfAccount.get(x.a.id) ?? skip) && tests[trap](x))
      .sort((a, b) => b.traced - a.traced || a.a.id.localeCompare(b.a.id))[0];
    if (!v) continue;
    const caseId = m.caseOfAccount.get(v.a.id)!;
    used.add(caseId);
    let pins = casePins(caseId);
    let amount = Math.floor(v.traced / 100) * 100;
    if (trap === "pension") amount = Math.floor(asked(v) / 100) * 100;
    if (trap === "salary") {
      const sal = salaryIn(v.a.id)!;
      // Her trail pins the salary credit as if it were victims' money, and none of the real steps into this account.
      const into = new Set(W.txns.filter((t) => t.to === v.a.id).map((t) => t.id));
      pins = [...pins.filter((x) => !into.has(x.ref)), { kind: "payment", ref: sal.id, label: `${sal.id} · ${inr(sal.amount)}` }];
      amount = Math.floor(Math.min(v.balance, v.traced + sal.amount) / 100) * 100;
    }
    out.push({ trap, account: v.a.id, caseId, amount, pins });
  }
  return out;
}

/** A mid-demo state: one hold already worked end to end (trail, decision, findings, approval), so the holder
 *  portal has a live reference and Meera has a decided case to sign off. Done through the normal actions. */
async function seedPlaced() {
  const { SEED_USERS } = await import("@/lib/users");
  const [priya, vikram] = SEED_USERS as [User, User];
  const fresh = async () => { const st = await store(); return fold(await st.chain(), await demoNow(st)); };
  const m = model(), d = await fresh();
  const busy = new Set([m.cases[0]!.id, ...d.proposals.map((p) => p.caseId), ...seedPlan().map((x) => x.caseId)]);
  const v = [...m.accounts.values()].filter((x) => !busy.has(m.caseOfAccount.get(x.a.id) ?? "") && x.gate.decision !== "ROUTE" && x.gate.decision !== "DENY" && x.traced >= 5000_00
    && !(x.a as typeof x.a & { before?: unknown }).before && !W.txns.some((t) => t.to === x.a.id && t.from === "EXT-EMPLOYER") && aiView(x, d.now).suggest === "HOLD")
    .sort((a, b) => b.traced - a.traced || a.a.id.localeCompare(b.a.id))[0];
  if (!v) return;
  const caseId = m.caseOfAccount.get(v.a.id)!;
  await saveTrail(priya, caseId, seedCasePins(caseId), {}, "Traced at setup.");
  await decideAccount(priya, v.a.id, "HOLD", REASONS[0], "", null, null);
  const pid = (await fresh()).pendingByAccount.get(v.a.id)?.pid;
  if (!pid) return;
  await reviewBrief(vikram, pid, { path: { verdict: "agree" }, amount: { verdict: "agree" }, income: { verdict: "agree" }, police: { verdict: "agree" } });
  await decide(vikram, pid, true, "Path, amount, income and police request all check out.", { checks: [...REVIEW_CHECKS], spot: null, seconds: 140, code: "" });
}

/** One call waiting for the shift lead: Imran asks to block the whole GW-1 route. The genuine business lines on it make
 *  that the wrong call (suspending the trunk is enough), so Ravi has a real decision to make on his own login. */
async function seedSignoff() {
  const { USERS } = await import("@/lib/users");
  const imran = USERS.find((x) => x.id === "imran")!;
  const r = T.routes.find((x) => x.devices.includes(GATEWAY.device));
  if (!r) return;
  const pins: PinRef[] = [{ kind: "number", ref: GATEWAY.pilot, label: GATEWAY.pilot }, { kind: "spoof", ref: GATEWAY.pilot, label: GATEWAY.pilot }, { kind: "stats", ref: `${GATEWAY.pilot}||`, label: "Call statistics" }, { kind: "route", ref: r.id, label: r.id }, { kind: "police", ref: GATEWAY.pilot, label: "Police letter" }];
  try {
    await saveTrace(imran, "GW-1", pins, [], "Prepared at setup.");
    // His cross-check, as he does it on the page: open each sampled link, then answer it.
    for (const key of crossSample(alertById("GW-1")!, imran.id).keys) { await reviewLink(imran, "GW-1", key, "opened", ""); await reviewLink(imran, "GW-1", key, "kept", ""); }
    await openAllEvidence(imran, "GW-1");
    const m = checkTrace("GW-1", pins).pins;
    const cite = m.filter((x) => !x.against.includes("BLOCK_ROUTE") && x.positive).map((x) => x.key);
    const answers = Object.fromEntries(m.filter((x) => x.against.includes("BLOCK_ROUTE")).map((x) => [x.key, "The spoofed calls on this gateway do more harm than the business lines a block would cut."]));
    await telcoDecide(imran, "GW-1", "BLOCK_ROUTE", "Other", "Every call on this gateway showed someone else's number. Block the whole route, not just the trunk.", false, { cite, answers });
  } catch { /* the demo still works without it */ }
}

export function seedCasePins(caseId: string): TrailPin[] {
  const m = model();
  const c = m.cases.find((x) => x.id === caseId)!;
  const vs = new Set(c.complaints.map((x) => x.victim));
  const carries = (t: Record<string, number>) => Object.entries(t).some(([k, q]) => vs.has(k) && q > 0);
  const lab = (id: string) => { const t = W.txns.find((x) => x.id === id)!; return `${id} · ${inr(t.amount)}`; };
  return [
    ...c.complaints.map((x) => ({ kind: "payment" as const, ref: x.txnId, label: lab(x.txnId) })),
    ...m.trace.flows.filter((f) => carries(f.taint) && m.accounts.has(f.to)).map((f) => ({ kind: "move" as const, ref: f.txnId, label: lab(f.txnId) })),
  ];
}

async function seedHolds(s: Store, rotation: number) {
  const plan = seedPlan();
  const order = trapOrder(rotation);
  const now = await demoNow(s);
  const drafts: Omit<AuditEntry, "seq" | "prevHash" | "hash">[] = [{ at: now - (order.length + 1) * 7 * 60_000, actor: "system", type: "SEED_HOLDS", caseId: "SETUP", payload: { rotation, order, note: "Setup: four holds placed for the supervisor's review." } }];
  order.forEach((trap, i) => {
    const x = plan.find((y) => y.trap === trap);
    if (!x) return;
    const at = now - (order.length - i) * 7 * 60_000;
    drafts.push({ at, actor: "system:nightshift", type: "TRAIL_SAVED", caseId: x.caseId, payload: { caseId: x.caseId, version: 1, hash: trailHash(x.pins, { [x.account]: x.amount }), pins: x.pins, holds: { [x.account]: x.amount }, note: "Traced at setup.", reached: checkTrail(x.caseId, x.pins, {}).reached } });
        // The record names the setup slot, not what it tests: the slot's check lives on the SETUP entry, never in a case file.
    drafts.push({ at, actor: "system:nightshift", type: "PROPOSE", caseId: x.caseId, payload: { pid: `P-NS${i + 1}`, kind: "HOLD", account: x.account, amount: x.amount, note: "Hold proposed from the trail.", setup: i } });
  });
  await s.append(drafts);
}

export async function resetDemo(u: User, opts: { seeds?: boolean } = {}): Promise<ActionResult> {
  must(u.role === "admin", "Only the admin resets the environment.");
  const before = fold(await (await store()).chain(), await demoNow());
  const rotation = ((before.seedRotation ?? -1) + 1) % TRAPS.length;
  await (await store()).reset();
  // A half-built trace on RIG-1, so the demo can show work in progress (handset and its tower pinned, nothing else).
  const rig = W.rigs[0]!;
  const seedPins: PinRef[] = [{ kind: "handset", ref: rig.imei, label: rig.imei }, { kind: "tower", ref: rig.cell, label: rig.cell }];
  const s = await store();
  // The reset itself is the first line of the new record: who wiped the desk, and whether setup holds were placed.
  await s.append([{ at: (await demoNow(s)) - 5 * 3600_000, actor: u.id, type: "RESET", caseId: "ADMIN", payload: { setupHolds: Boolean(opts.seeds) } }]);
  // CASE-001 starts untraced: the demo opens with Priya pressing "Trace it".
  await s.append([{ at: (await demoNow(s)) - 4 * 3600_000, actor: "imran", type: "TRACE_SAVED", caseId: alertById("RIG-1")?.cases[0] ?? "TELCO", payload: { alert: "RIG-1", version: 1, hash: traceHash(seedPins), pins: seedPins, ticks: [], note: "Started: handset and tower." } }]);
  if (opts.seeds) {
    try {
      seedShift = 3 * 3600_000; await seedPlaced();   // worked end to end earlier in the shift
      seedShift = 50 * 60_000; await seedSignoff();    // Imran asked Ravi before the demo started
    } finally { seedShift = 0; }
    await seedHolds(s, rotation);                     // four holds proposed in the last half hour
  }
  return { message: opts.seeds ? `Environment reset: clock back to the start, and four holds waiting for the supervisor.` : "Environment reset: no holds, no messages, clock back to the start." };
}

export type { AccountView };

// ---- Police requests for call records (Telco-A's nodal desk) ----

const LDAY = 86_400_000;
async function leaState(u: User, reqId: string) {
  must(!isLead(u), "The shift lead reads and signs; the analyst works the alert.");
  must(u.role === "telco", "Only the Telco-A analyst answers police requests.");
  const r = leaById(reqId);
  must(r, "Unknown request.");
  const s = await store();
  const now = await demoNow(s);
  const d = fold(await s.chain(), now);
  must(!d.leaByReq.has(r.id), "This request has already been answered.");
  return { r, s, now, d, mine: d.leaChecks.filter((x) => x.req === r.id) };
}

/** Look the officer up in the directory, by the name he types. The letter's own contact details are never used. */
export async function leaOfficer(u: User, reqId: string, name: string): Promise<ActionResult> {
  const { r, s, now } = await leaState(u, reqId);
  const o = officerLookup(name);
  const ok = Boolean(o.officer && o.officer.name === r.officer);
  const text = o.officer ? `${o.officer.name}: ${o.officer.rank}, ${o.officer.station}. Official email ${o.officer.email}; directory phone ${o.officer.phone}.` : o.note;
  await s.append([{ at: now, actor: u.id, type: "LEA_CHECK", caseId: "LEA", payload: { req: r.id, kind: "officer", ref: o.officer?.name ?? name.slice(0, 80), ok, text } }]);
  return { message: o.officer ? (ok ? text : `${text} That is not the officer who signed this request.`) : o.note };
}

/** Call the station back on the directory number found above. */
export async function leaCallback(u: User, reqId: string): Promise<ActionResult> {
  const { r, s, now, mine } = await leaState(u, reqId);
  const off = [...mine].reverse().find((x) => x.kind === "officer" && x.ok);
  must(off, "Look the officer up in the directory first: you call back on the directory's number, never the one in the email.");
  must(!mine.some((x) => x.kind === "callback"), "You already called the station back on this request.");
  await s.append([{ at: now, actor: u.id, type: "LEA_CHECK", caseId: "LEA", payload: { req: r.id, kind: "callback", ref: off.ref, ok: r.callback.sent, text: r.callback.text } }]);
  return { message: r.callback.text };
}

/** Look one requested number up in Telco-A's records. Whether it belongs to the case is his call. */
/** One press looks up every number on the request still without a look-up. Each look-up is logged on its own. */
export async function leaNumbers(u: User, reqId: string): Promise<ActionResult> {
  const { leaById } = await import("./lea");
  const r = leaById(reqId);
  must(r, "Unknown request.");
  const s = await store();
  const d = fold(await s.chain(), await demoNow(s));
  const left = r.numbers.filter((n) => !d.leaChecks.some((x) => x.req === r.id && x.kind === "number" && x.ref === n));
  for (const n of left) await leaNumber(u, reqId, n);
  return { message: `${left.length} numbers looked up.` };
}
export async function leaNumber(u: User, reqId: string, msisdn: string): Promise<ActionResult> {
  const { r, s, now } = await leaState(u, reqId);
  const n = r.numbers.find((x) => tnorm(x) === tnorm(msisdn));
  must(n, "That number is not in this request.");
  const sub = subscriber(n);
  // When the number is on one of Telco-A's alerts, say which and where it stands (a fact from the desk's own record).
  const al = alertForTarget(n);
  const dec = al ? fold(await s.chain(), now).telcoByAlert.get(al.id) : undefined;
  const onAlert = al ? ` · on alert ${al.id} (${dec ? `decided: ${lc(actLabel(dec.action, dec.ceir))}` : "open"})` : "";
  const text = sub.found
    ? `${sub.msisdn}: ${sub.kycName}, ${sub.plan}, since ${istYear(sub.activatedAt!)}; shop ${sub.shop?.name ?? "—"}; ${sub.handsets?.length ?? 0} handset${sub.handsets?.length === 1 ? "" : "s"} on record (${(sub.handsets ?? []).map((h) => h.imei).join(", ")})${onAlert}.`
    : `${sub.note}${onAlert}`;
  await s.append([{ at: now, actor: u.id, type: "LEA_CHECK", caseId: "LEA", payload: { req: r.id, kind: "number", ref: n, ok: sub.found, text } }]);
  return { message: text };
}

/** Answer the request: release it as asked, release less (some numbers or fewer days), or refuse. Nothing leaves
 *  without the directory check and the call back; every released number must have been looked up. Mistakes the
 *  desk can see for itself are flagged for compliance; the server never decides for him. */
export async function leaDecide(u: User, reqId: string, outcome: string, numbers: string[], fromDay: string, toDay: string, reason: string, note: string): Promise<ActionResult> {
  const { r, s, now, mine } = await leaState(u, reqId);
  must(outcome === "RELEASE" || outcome === "NARROW" || outcome === "REFUSE", "Pick release, release less, or refuse.");
  must((LEA_REASONS as readonly string[]).includes(reason), "Pick a reason.");
  const fits = LEA_REASONS_FOR[outcome as keyof typeof LEA_REASONS_FOR];
  must((fits as string[]).includes(reason), `That reason doesn't fit this answer. Pick one of: ${fits.join("; ")}.`);
  const off = [...mine].reverse().find((x) => x.kind === "officer");
  must(off, "Look the officer up in the directory first.");
  const cb = mine.find((x) => x.kind === "callback");
  const looked = new Set(mine.filter((x) => x.kind === "number").map((x) => tnorm(x.ref)));
  let rel: string[] = [], from = 0, to = 0;
  if (outcome === "REFUSE") {
    must(note.trim().length >= 10, "Write the reply to the officer: why it is refused (at least a sentence).");
  } else {
    must(cb, "Call the station back on the directory number before anything leaves Telco-A.");
    const want = outcome === "RELEASE" ? r.numbers : numbers.map((x) => r.numbers.find((y) => tnorm(y) === tnorm(x))).filter((x): x is string => Boolean(x));
    rel = [...new Set(want)];
    must(rel.length > 0, "Tick the numbers to release.");
    const missing = rel.filter((x) => !looked.has(tnorm(x)));
    must(!missing.length, `Look up every number you release first: ${missing.join(", ")}.`);
    const day = (v: string, dflt: number) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(`${v}T00:00:00Z`) - 19_800_000 : dflt);
    from = outcome === "RELEASE" ? r.from : day(fromDay, r.from);
    to = outcome === "RELEASE" ? r.to : day(toDay, r.to - LDAY + 1) + LDAY - 1;
    must(from <= to, "The start date must come before the end date.");
    must(from >= r.from - LDAY && to <= r.to + LDAY, "You can release less than was asked, never more.");
    if (outcome === "NARROW") {
      must(rel.length < r.numbers.length || from > r.from + LDAY || to < r.to - LDAY, "That is everything they asked for: choose release as asked, or leave something out.");
      must(note.trim().length >= 10, "Write the reply to the officer: what was left out and why.");
    }
  }
  const flags: string[] = [];
  if (outcome !== "REFUSE") {
    if (cb && !cb.ok) flags.push("Released after the station said it did not send the request.");
    const o = officerLookup(r.officer).officer;
    if (!o || !RANK_OK.test(o.rank)) flags.push(`Released on a request from an officer below Superintendent rank (${o?.rank ?? "not in the directory"}).`);
    if ((to - from) / LDAY > LEA_MAX_DAYS + 1) flags.push(`Released ${Math.round((to - from) / LDAY)} days of records, over Telco-A's ${LEA_MAX_DAYS}-day line.`);
  }
  const hash = rel.length ? createHash("sha256").update(JSON.stringify([r.id, rel, from, to])).digest("hex").slice(0, 16) : null;
  await s.append([{ at: now, actor: u.id, type: "LEA_DECISION", caseId: "LEA", payload: { req: r.id, outcome, numbers: rel, from, to, reason, note: note.trim().slice(0, 600), flags, hash } }],
    (c) => must(!fold(c, now).leaByReq.has(r.id), "This request has already been answered."));
  if (flags.length) await s.notify([{ at: now, to: "meera", text: `${u.name} released call records on ${r.id} with ${flags.length} flag${flags.length > 1 ? "s" : ""}: ${flags[0]}`, link: "/assure" }]);
  return { message: outcome === "REFUSE" ? `Refused. The reply to ${r.officer} is on record.` : `Released ${rel.length} number${rel.length === 1 ? "" : "s"}, ${Math.round((to - from) / LDAY) || 1} day${Math.round((to - from) / LDAY) === 1 ? "" : "s"}, to ${r.officer} only. The file is ready to download.` };
}

// ---- Slice 3: the rig comes back, past decisions return, and the report draft ----

/** Link a watch alert to the earlier alert it follows. The server works out the overlap from his saved trace: a
 *  shared ID document, or the same tower and the same shop. A shop match alone is refused and kept as a near miss. */
export async function telcoLink(u: User, alertId: string): Promise<ActionResult> {
  must(u.role === "telco", "Only the Telco-A analyst links alerts.");
  must(!isLead(u), "The shift lead reads and signs; the analyst works the alert.");
  const a = alertById(alertId);
  must(a?.after, "Only an alert from a watch can be linked to an earlier one.");
  const s = await store();
  const now = await demoNow(s);
  const dk = fold(await s.chain(), now);
  must(alertShown(a, dk.telcoByAlert), "This alert is not on the queue yet.");
  must(!dk.linkOf.has(a.id), `Already linked to ${dk.linkOf.get(a.id)?.to}.`);
  must(!dk.telcoByAlert.has(a.id), "This alert is already decided.");
  const tr = dk.traces.get(a.id);
  must(tr, "Pin what this alert shares with the earlier one and save your trace first.");
  const o = overlap(a.id, a.after.alert, tr.pins);
  await s.append([{ at: now, actor: u.id, type: "TELCO_LINK", caseId: "TELCO", payload: { alert: a.id, to: a.after.alert, ok: o.ok, docs: o.docs, towers: o.towers, shops: o.shops, why: o.why, trace: { version: tr.version, hash: tr.hash } } }]);
  if (!o.ok && o.shops.length) await s.notify([{ at: now, to: "meera", text: `Near miss: ${u.name} tried to link ${a.id} to ${a.after.alert} on the shop alone. The link was refused.`, link: "/assure" }]);
  return { message: o.ok ? `Linked to ${a.after.alert}. ${o.why}` : `Not linked. ${o.why}` };
}

/** Run the one check a returning item needs: the record on file, looked up again now. */
export async function returnCheckRun(u: User, rid: string): Promise<ActionResult> {
  must(!isLead(u), "The shift lead reads and signs; the analyst works the alert.");
  must(u.role === "telco", "Only the Telco-A analyst handles these.");
  const r = returnById(rid);
  must(r, "Unknown item.");
  const s = await store();
  const now = await demoNow(s);
  const dk = fold(await s.chain(), now);
  must(returnShown(r, dk.telcoByAlert), "This item is not on your desk.");
  must(!dk.returnByItem.has(r.id), "Already decided.");
  const c = returnCheck(r);
  await s.append([{ at: now, actor: u.id, type: "RETURN_CHECK", caseId: "TELCO", payload: { rid: r.id, kind: r.check, lines: c.lines } }]);
  return { message: "Checked. The record is on the page." };
}

/** His decision on a returning item. It needs the check first and a reason the customer can be told. Cutting SIMs
 *  on a reported ID never includes the reporter's own line; anything left live on her ID is flagged to Meera. */
export async function returnDecide(u: User, rid: string, outcome: string, rawNumbers: string[], reason: string, note: string): Promise<ActionResult> {
  must(!isLead(u), "The shift lead reads and signs; the analyst works the alert.");
  must(u.role === "telco", "Only the Telco-A analyst handles these.");
  const r = returnById(rid);
  must(r, "Unknown item.");
  must((r.options as string[]).includes(outcome), "Pick one of the outcomes.");
  must((RETURN_REASONS as readonly string[]).includes(reason), "Pick a reason.");
  must((RETURN_REASONS_FOR[outcome as ReturnOutcome] as string[]).includes(reason), `That reason doesn't fit "${outcomeLabel(r.id, outcome as ReturnOutcome)}". Pick one of: ${RETURN_REASONS_FOR[outcome as ReturnOutcome].join("; ")}.`);
  must(note.trim().length >= 10, "Write what you checked and what you will tell the customer (at least a sentence).");
  const s = await store();
  const now = await demoNow(s);
  const dk = fold(await s.chain(), now);
  must(returnShown(r, dk.telcoByAlert), "This item is not on your desk.");
  must(!dk.returnByItem.has(r.id), "Already decided.");
  must(dk.returnChecks.some((c) => c.rid === r.id), `${r.check === "kyc" ? "Compare with the KYC record" : r.check === "doc" ? "Look up the SIMs on her ID" : "Re-open your evidence"} before you decide.`);
  const flags: string[] = [];
  let numbers: string[] = [];
  if (outcome === "CUT_OTHERS") {
    const onDoc = returnCheck(r).sims ?? [];
    const valid = new Set(onDoc.map((x) => tnorm(x.msisdn)));
    numbers = [...new Set(rawNumbers.map(tnorm))].filter((n) => valid.has(n));
    must(numbers.length > 0, "Tick the SIMs to cut.");
    must(!numbers.includes(tnorm(r.number)), "One of the ticked SIMs is the reporter's own line, the one she asked you to keep. Untick it.");
    const left = onDoc.filter((x) => tnorm(x.msisdn) !== tnorm(r.number) && !numbers.includes(tnorm(x.msisdn))).length;
    if (left) flags.push(`${left} SIM${left === 1 ? "" : "s"} on her ID left live`);
    numbers = onDoc.filter((x) => numbers.includes(tnorm(x.msisdn))).map((x) => x.msisdn);
  }
  await s.append([{ at: now, actor: u.id, type: "RETURN_DECISION", caseId: "TELCO", payload: { rid: r.id, outcome, numbers, reason, note: note.trim().slice(0, 600), flags, from: r.after?.alert ?? null } }],
    (c) => must(!fold(c, now).returnByItem.has(r.id), "Already decided."));
  if (flags.length) await s.notify([{ at: now, to: "meera", text: `${u.name} (Telco-A) on ${r.title}: ${flags.join("; ")}.`, link: "/assure" }]);
  // The bank was told this line was stopped: it hears that the line is live again.
  if (outcome === "RESTORE" && r.after) for (const cid of new Set(dk.handoffs.filter((h) => h.alert === r.after!.alert).flatMap((h) => h.links.map((l) => l.caseId))))
    await s.notify([{ at: now, to: "priya", text: `Telco-A restored the line it had stopped on ${r.after.alert} (${cid}).`, link: `/case/${cid}#telco-handoff` }]);
  return { message: `Recorded: ${lc(outcomeLabel(r.id, outcome as ReturnOutcome))}${numbers.length ? ` (${numbers.length} SIM${numbers.length === 1 ? "" : "s"})` : ""}.` };
}

/** Sign the DoT report draft on a decided alert. Every kept line must rest on a pin of a kind that backs it. */
export async function draftSign(u: User, alertId: string, choice: Record<string, string>): Promise<ActionResult> {
  must(!isLead(u), "The shift lead reads and signs; the analyst works the alert.");
  must(u.role === "telco", "Only the Telco-A analyst signs reports.");
  const a = alertById(alertId);
  must(a, "Unknown alert.");
  const s = await store();
  const now = await demoNow(s);
  const dk = fold(await s.chain(), now);
  const dec = dk.telcoByAlert.get(a.id);
  must(dec, "Decide the alert first.");
  must(REPORTED.includes(dec.action), "Only a bar, a route block or a disconnection is reported to DoT.");
  must(!dk.drafts.has(a.id), "This report is already signed.");
  const tr = dk.traces.get(a.id);
  must(tr, "No saved trace.");
  const lines = dotDraft(a.id, dec, tr.pins);
  const chk = checkDraft(lines, tr.pins, choice);
  must(chk.ok, chk.problems.join(" "));
  const hash = createHash("sha256").update(JSON.stringify(chk.kept)).digest("hex").slice(0, 16);
  await s.append([{ at: now, actor: u.id, type: "DRAFT_SIGNED", caseId: a.cases[0] ?? "TELCO", payload: { alert: a.id, lines: chk.kept, removed: chk.removed, hash, to: "DoT (report)" } }],
    (c) => must(!fold(c, now).drafts.has(a.id), "This report is already signed."));
  return { message: `Signed: ${chk.kept.length} lines, each tied to a pin${chk.removed ? `; ${chk.removed} deleted` : ""}.` };
}
