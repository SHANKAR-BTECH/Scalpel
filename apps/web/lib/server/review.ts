/**
 * What the supervisor checks before approving a hold, shown neutrally: the steps the officer's trail claims lead
 * here (named as the statement names them), the full statement window with her pins marked as pins, the police
 * request as received, and what the hold leaves the holder. No "victim" marks, no worked totals, no warnings:
 * he writes his own findings, and the assistant compares them with the record only after he locks them.
 */
import { createHash } from "node:crypto";
import { model, holderName, W } from "./world";
import { statement, party } from "./bank";
import { liveOfTrails, type LiveCase } from "./live";
import type { Desk } from "./desk";
import { inr } from "@/lib/format";

export const REVIEW_CHECKS = ["path", "amount", "police", "impact"] as const;
export type ReviewCheck = (typeof REVIEW_CHECKS)[number];
export const SEND_BACK_CODES = [
  "Trail doesn't reach this account", "Amount doesn't match the trail", "Police request not usable yet",
  "Holder needs a carve-out (pension or salary)", "The holder doesn't look like a mule", "Looks innocent: don't hold", "Other",
] as const;

export interface ReviewStep { id: string; at: number; from: string; fromId: string; to: string; amount: number; kind: "payment" | "move" }
export interface ReviewRow { id: string; at: number; dir: "in" | "out"; amount: number; balance: number; other: string; narration: string; pinned: boolean }
export interface HoldReview {
  trailVersion: number | null; path: ReviewStep[]; rows: ReviewRow[]; opening: number;
  police: { id: string; issuer: string; signed: boolean; magistrate: number | null; asked: string; receivedAt: number };
  impact: { balance: number; hold: number; left: number; before: string | null; monthly: number | null };
  sum: { hold: number; asked: number | null; officer: number | null };
  /** Victims' money into this account, minus what moved on, equals what is still here. Whole rupees, so it adds up on screen. */
  money: { ins: { id: string; at: number; from: string; amount: number; victims: number; running: number }[]; inTotal: number; outTotal: number; outCount: number; still: number; other: number };
  seed: string | null;
}

/** Round each figure to whole rupees so the shown parts add up to the shown total (largest remainder). */
function rupees(parts: number[], total: number): number[] {
  const want = Math.round(total / 100);
  const base = parts.map((p) => Math.floor(p / 100));
  let left = want - base.reduce((s, x) => s + x, 0);
  const order = parts.map((p, i) => [p / 100 - Math.floor(p / 100), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (left <= 0) break; base[i]! += 1; left -= 1; }
  return base.map((x) => x * 100);
}

/** The arithmetic behind "victims' money here": every credit that carried it, and what left again. */
export function moneyIn(account: string, lv: LiveCase | null = null) {
  const m = model();
  const all = (t: Record<string, number>) => Object.values(t).reduce((s, x) => s + x, 0);
  // On a case the officer traced live, this is her trace: her confirmed payments, minus the moves she ruled out.
  const tr = lv?.tr ?? m.trace;
  const ins = tr.flows.filter((f) => f.to === account && all(f.taint) > 0).sort((a, b) => a.at - b.at);
  const outs = [...tr.flows, ...tr.exits].filter((f) => f.from === account && all(f.taint) > 0 && !("cleared" in f && f.cleared));
  const inP = ins.reduce((s, f) => s + all(f.taint), 0);
  const total = lv?.views.get(account)?.traced ?? m.accounts.get(account)!.traced;
  const caseHere = lv ? all(lv.tr.accounts[account]?.taint ?? {}) : total;
  const other = Math.max(0, Math.round((total - caseHere) / 100) * 100);
  const still = caseHere;
  const shown = rupees(ins.map((f) => all(f.taint)), inP);
  const inTotal = shown.reduce((s, x) => s + x, 0);
  const stillR = Math.round(still / 100) * 100;
  let run = 0;
  return {
    ins: ins.map((f, i) => { run += shown[i]!; const t = txById.get(f.txnId); return { id: f.txnId, at: f.at, from: party(f.from).name, amount: t?.amount ?? 0, victims: shown[i]!, running: run }; }),
    inTotal, outTotal: Math.max(0, inTotal - stillR), outCount: outs.length, still: stillR + other, other,
  };
}

const txById = new Map(W.txns.map((t) => [t.id, t]));
const caseShare = (caseId: string) => {
  const c = model().cases.find((x) => x.id === caseId);
  const vs = new Set(c?.complaints.map((x) => x.victim) ?? []);
  return (taint: Record<string, number>) => Object.entries(taint).reduce((s, [k, p]) => s + (vs.has(k) ? p : 0), 0);
};

/** One pinned payment out of the account, chosen by the proposal's id (same every time, unknown in advance). */
export function spotOf(pid: string, account: string, caseId: string, pinned: Set<string>, salt = "") {
  const m = model();
  const share = caseShare(caseId);
  const cands = [...m.trace.flows, ...m.trace.exits].filter((f) => f.from === account && pinned.has(f.txnId) && share(f.taint) >= 100_00);
  if (!cands.length) return null;
  const k = parseInt(createHash("sha256").update(pid + salt).digest("hex").slice(0, 8), 16) % cands.length;
  const f = cands.sort((a, b) => a.txnId.localeCompare(b.txnId))[k]!;
  return { f, expected: Math.round(share(f.taint)) };
}

export function holdReview(d: Desk, pid: string): HoldReview | null {
  const p = d.proposals.find((x) => x.pid === pid);
  if (!p || p.kind !== "HOLD") return null;
  const m = model();
  const v = m.accounts.get(p.account)!;
  const dec = d.decisions.find((x) => x.pid === pid);
  const tr = d.trails.get(p.caseId);
  const pins = new Set((tr?.pins ?? []).map((x) => x.ref));

  // The money path: walk back from this account over her pinned payments, biggest first, to a victim's payment.
  // Each step back must have happened before the step after it (money can't pass on before it arrives); only if no
  // pinned payment fits in time does it fall back to the biggest.
  const path: ReviewStep[] = [];
  let cur = p.account;
  let notAfter = Infinity;
  const seen = new Set<string>();
  for (let i = 0; i < 8 && !seen.has(cur); i++) {
    seen.add(cur);
    const ins = (tr?.pins ?? []).filter((x) => x.kind === "payment" || x.kind === "move").map((x) => txById.get(x.ref)).filter((t) => t && t.to === cur).sort((a, b) => b!.amount - a!.amount);
    const t = ins.find((x) => x!.at <= notAfter) ?? ins[0];
    if (!t) break;
    notAfter = t.at;
    const isPay = !m.accounts.has(t.from);
    path.unshift({ id: t.id, at: t.at, from: party(t.from).name, fromId: t.from, to: holderName(m.accounts.get(t.to)!.a), amount: t.amount, kind: isPay ? "payment" : "move" });
    if (isPay) break;
    cur = t.from;
  }
  // The whole statement window the trail covers (a day either side), every row, her pins marked as pins.
  const st = statement(p.account, null, null);
  const pathIds = new Set(path.map((x) => x.id));
  // A row counts as pinned only when it is on the path or is a pinned payment that carries this case's victims'
  // money (at least ₹100), so the shop and salary rows around them stay plain.
  const share = caseShare(p.caseId);
  const carries = new Set([...m.trace.flows, ...m.trace.exits].filter((f) => (f.from === p.account || f.to === p.account) && share(f.taint) >= 100_00).map((f) => f.txnId));
  const isPin = (id: string) => pathIds.has(id) || (pins.has(id) && (carries.has(id) || txById.get(id)?.from === "EXT-EMPLOYER"));
  const mine = st.found ? st.rows.filter((r) => isPin(r.id)) : [];
  const lo = mine.length ? Math.min(...mine.map((r) => r.at)) - 86_400_000 : -Infinity;
  const hi = mine.length ? Math.max(...mine.map((r) => r.at)) + 86_400_000 : Infinity;
  const rows: ReviewRow[] = st.found ? st.rows.filter((r) => r.at >= lo && r.at <= hi).slice(0, 80).map((r) => ({
    id: r.id, at: r.at, dir: r.dir, amount: r.amount, balance: r.balance, other: r.otherName, narration: r.narration, pinned: isPin(r.id),
  })) : [];
  const r = v.request;
  const before = (v.a as typeof v.a & { before?: { text: string; monthly?: number } }).before ?? null;
  const officer = tr?.holds?.[p.account] ?? dec?.amount ?? null;
  return {
    trailVersion: dec?.trail?.version ?? tr?.version ?? null, path, rows, opening: st.found ? st.opening : 0,
    police: { id: r.id, issuer: `${r.issuer.rank} ${r.issuer.name}, ${r.issuer.station} (${r.issuer.state})`, signed: r.signed, magistrate: r.magistrateIntimatedAt ?? null,
      asked: r.asksWholeAccount ? "the whole account" : fmt(r.amountRequested ?? 0), receivedAt: r.receivedAt },
    impact: { balance: v.balance, hold: p.amount, left: Math.max(0, v.balance - p.amount), before: before?.text ?? null, monthly: before?.monthly ?? null },
    sum: { hold: p.amount, asked: r.asksWholeAccount ? null : r.amountRequested ?? null, officer },
    money: moneyIn(p.account, liveOfTrails(d.trails, p.caseId)),
    seed: p.seed ?? null,
  };
}

/** The spot-check's answer, kept on the server. */
export function spotAnswer(d: Desk, pid: string): number | null {
  const p = d.proposals.find((x) => x.pid === pid);
  if (!p) return null;
  const pins = new Set((d.trails.get(p.caseId)?.pins ?? []).map((x) => x.ref));
  return spotOf(pid, p.account, p.caseId, pins)?.expected ?? null;
}

/** One rounding everywhere: the same as every other figure on the site. */
const fmt = (p: number) => inr(p);
