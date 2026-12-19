/**
 * Priya's case work before and during the trace.
 *  - Intake: every complaint next to the bank's own record of the payment. Scalpel runs the routine checks; only the
 *    exceptions need her. Two are planted in CASE-001 the way they happen for real: a victim who typed the wrong
 *    amount, and a victim who reported the same payment twice (1930 helpline and the cyber portal).
 *  - The live trace: the engine runs on the payments she confirmed, minus any money move she ruled "not scam money".
 *    A ruled-out move becomes an innocent exit (the engine's `cleared`), so balances stay true.
 */
import { trace, type TraceResult } from "@scalpel/engine";
import { model, W, holderName, exitLabel, type AccountView, type CaseView, type Edge, type WComplaint } from "./world";
import { inr, when, day } from "@/lib/format";

// ---- planted, realistic mistakes in the complaints (CASE-001 only, so the rest of the demo is unchanged) ----

export interface Complaint extends WComplaint { reportedAmount: number; channel: string; repeatOf?: string }

const PLANT_CASE = "CASE-001";
let planted: { reported: Map<string, number>; repeats: Map<string, Complaint[]> } | null = null;

function plants() {
  if (planted) return planted;
  const reported = new Map<string, number>();
  const repeats = new Map<string, Complaint[]>();
  const c = model().cases.find((x) => x.id === PLANT_CASE);
  if (c) {
    const byId = [...c.complaints].sort((a, b) => a.id.localeCompare(b.id));
    const txAmt = (k: WComplaint) => W.txns.find((t) => t.id === k.txnId)!.amount;
    // A typing slip: one digit dropped (₹3,28,590 written as ₹32,859).
    const slip = byId.find((k) => txAmt(k) >= 1_00_000_00) ?? byId[0];
    if (slip) reported.set(slip.id, Math.floor(txAmt(slip) / 1000) * 100);
    // The same payment reported twice, the second time on the cyber portal a day later.
    const twice = byId.find((k) => k.id !== slip?.id);
    if (twice) repeats.set(c.id, [{ ...twice, id: `${twice.id}-P`, ack: `${twice.ack.slice(0, -2)}97`, reportedAt: twice.reportedAt + 86_400_000, reportedAmount: txAmt(twice), channel: "Cyber crime portal", repeatOf: twice.id }]);
  }
  planted = { reported, repeats };
  return planted;
}

/** Every complaint on a case as the bank received it, with what the victim said they paid. */
export function caseComplaints(c: CaseView): Complaint[] {
  const p = plants();
  const base = c.complaints.map((k) => ({ ...k, reportedAmount: p.reported.get(k.id) ?? W.txns.find((t) => t.id === k.txnId)!.amount, channel: "1930 helpline" }));
  return [...base, ...(p.repeats.get(c.id) ?? [])];
}

// ---- intake checks ----

export type CheckChoice = "bank" | "leave" | "keep";
export interface IntakeCheck {
  id: string; kind: "amount" | "repeat" | "found" | "police"; ok: boolean; complaint?: string; victim?: string;
  title: string; said?: string; bank?: string; detail: string; choices: CheckChoice[]; txn?: string; amount?: number;
}
export const CHOICE_LABEL: Record<CheckChoice, string> = { bank: "Use the bank's figure", leave: "Leave it out", keep: "Keep both" };

export function intakeChecks(caseId: string): IntakeCheck[] {
  const m = model();
  const c = m.cases.find((x) => x.id === caseId);
  if (!c) return [];
  const out: IntakeCheck[] = [];
  const ks = caseComplaints(c);
  for (const k of ks) {
    const v = m.victimById.get(k.victim)!;
    const t = W.txns.find((x) => x.id === k.txnId)!;
    const to = m.accounts.get(t.to);
    if (k.repeatOf) {
      const first = ks.find((x) => x.id === k.repeatOf)!;
      out.push({ id: `repeat:${k.id}`, kind: "repeat", ok: false, complaint: k.id, victim: v.name, txn: t.id, amount: t.amount,
        title: `${v.name} reported the same payment twice`,
        said: `${k.channel}, ${day(k.reportedAt)}: ${inr(k.reportedAmount)} (${t.id})`, bank: `${first.channel}, ${day(first.reportedAt)}: the same payment ${t.id}`,
        detail: "Counting it twice would overstate what was lost. The money trace is the same either way.", choices: ["leave", "keep"] });
      continue;
    }
    const bankSays = `${inr(t.amount)} on ${when(t.at)} to ${to ? holderName(to.a) : "an account"} (${t.id})`;
    out.push({ id: `found:${k.id}`, kind: "found", ok: Boolean(to), complaint: k.id, victim: v.name, txn: t.id,
      title: `${v.name}: payment found in our records`, said: `"${k.story}"`, bank: bankSays, detail: `Reported ${day(k.reportedAt)} on the ${k.channel}.`, choices: [] });
    const same = k.reportedAmount === t.amount;
    out.push({ id: `amount:${k.id}`, kind: "amount", ok: same, complaint: k.id, victim: v.name, txn: t.id, amount: t.amount,
      title: same ? `${v.name}: amount matches` : `${v.name}: the amount doesn't match`,
      said: `Victim says ${inr(k.reportedAmount)}`, bank: `Bank shows ${inr(t.amount)}`,
      detail: same ? "Same figure in the complaint and in the bank's record." : "The trace follows the bank's record. Leaving the complaint out drops this victim's money from the trace.",
      choices: same ? [] : ["bank", "leave"] });
  }
  for (const a of c.accounts) {
    const v = m.accounts.get(a)!;
    if (!c.complaints.some((k) => W.txns.find((t) => t.id === k.txnId)?.to === a)) continue;
    // One verdict on the request, the same one the draft and Vikram's brief use: the gate's.
    const gateOk = v.gate.decision !== "ROUTE" && v.gate.decision !== "DENY";
    const defect = v.req.findings.find((f) => !f.ok)?.message ?? null;
    out.push({ id: `police:${a}`, kind: "police", ok: v.req.status === "VALID", title: `Police request for ${holderName(v.a)}`,
      bank: `${v.request.issuer.rank} ${v.request.issuer.name}, ${v.request.issuer.station}`,
      detail: v.req.status === "VALID" ? `In order. Asks for ${"amount" in v.asked ? inr(v.asked.amount) : "the whole account"}.`
        : gateOk ? `Has a defect${defect ? ` (${defect})` : ""}. The account's own signs let the bank hold on its own grounds; the police are told what to fix.`
        : `Not usable as it stands${defect ? ` (${defect})` : ""}. Scalpel drafts a send-back with what to fix.`,
      choices: [] });
  }
  return out;
}

export interface Intake { caseId: string; by: string; at: number; answers: Record<string, { choice: CheckChoice; note: string }>; leftOut: string[] }

/** The payments (txn ids) her answers leave out of the trace. */
export function leftOutOf(caseId: string, answers: Intake["answers"]): string[] {
  return intakeChecks(caseId).filter((k) => k.kind === "amount" && !k.ok && answers[k.id]?.choice === "leave").map((k) => k.txn!);
}

// ---- the live trace ----

export interface Cut { from: string; to: string; reason: string }
export interface LiveCase {
  view: CaseView; views: Map<string, AccountView>; tr: TraceResult;
  /** Victims' money still at the bank in accounts too small to draw (under Rs 500 along any arrow): not on the graph,
   *  but counted so the header adds up to the rupee. */
  scattered: number;
  stats: { ms: number; txnsRead: number; payments: number; moves: number; hops: number; exits: number; reached: number; cleared: number };
}

const cache = new Map<string, LiveCase>();
const cutKey = (x: { from: string; to: string }) => `${x.from}>${x.to}`;
/** The payments behind one arrow on the map (every move from one account to another). */
export const txnsOfArrow = (from: string, to: string) => W.txns.filter((t) => t.from === from && t.to === to).map((t) => t.id);

/** `mules`: accounts the officer called "acting as a mule". The trace then counts their own money as spent first
 *  (the engine's by_role rule), so more victims' money stays with them. Nobody else changes rule; the model never sets it. */
export function liveCase(caseId: string, leftOut: string[] = [], cuts: Cut[] = [], mules: string[] = []): LiveCase | null {
  const m = model();
  const c = m.cases.find((x) => x.id === caseId);
  if (!c) return null;
  const key = `${caseId}|${[...leftOut].sort().join(",")}|${cuts.map(cutKey).sort().join(",")}|${[...mules].sort().join(",")}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const out = new Set(leftOut);
  const confirmed = c.complaints.filter((k) => !out.has(k.txnId));
  const victimTxns = Object.fromEntries(confirmed.map((k) => [k.txnId, k.victim]));
  const cleared = cuts.flatMap((x) => txnsOfArrow(x.from, x.to));
  const t0 = performance.now();
  const tr = trace({ opening: Object.fromEntries(W.accounts.map((a) => [a.id, a.opening])), txns: W.txns as never, victimTxns, asOf: W.now, cleared,
    ...(mules.length ? { method: "by_role" as const, roles: Object.fromEntries(mules.map((a) => [a, "wrongdoer" as const])) } : {}) });
  const ms = Math.round((performance.now() - t0) * 10) / 10;

  // This case's edges, built the way the model builds them.
  const vset = new Set(confirmed.map((k) => k.victim));
  const share = (taint: Record<string, number>) => Object.entries(taint).reduce((s, [v, p]) => s + (vset.has(v) ? p : 0), 0);
  const agg = new Map<string, Edge>();
  for (const k of confirmed) {
    const t = W.txns.find((x) => x.id === k.txnId)!;
    const kk = `${k.victim}>${t.to}`;
    agg.set(kk, { from: `V:${k.victim}`, to: t.to, amount: (agg.get(kk)?.amount ?? 0) + t.amount, exit: false });
  }
  for (const f of tr.flows) {
    if (victimTxns[f.txnId] !== undefined) continue;
    const amt = share(f.taint);
    if (amt < 500_00) continue;
    const kk = `${f.from}>${f.to}`;
    agg.set(kk, { from: f.from, to: f.to, amount: (agg.get(kk)?.amount ?? 0) + amt, exit: false });
  }
  let movedOut = 0, exits = 0;
  for (const x of tr.exits) {
    if (x.cleared) continue;
    const amt = share(x.taint);
    if (amt <= 0) continue;
    movedOut += amt; exits++;
    if (amt < 500_00) continue;
    const kk = `${x.from}>${x.to}`;
    agg.set(kk, { from: x.from, to: x.to, amount: (agg.get(kk)?.amount ?? 0) + amt, exit: true });
  }
  const edges = [...agg.values()];
  const accts = [...new Set(edges.flatMap((e) => [e.from, e.to]).filter((n) => m.accounts.has(n)))];

  // Each account's figures: this case's victims' money as the live trace sees it, plus other cases' money unchanged.
  const caseVictims = new Set(c.complaints.map((k) => k.victim));
  const mset = new Set(mules);
  const views = new Map<string, AccountView>();
  for (const id of new Set([...c.accounts, ...accts])) {
    const v = m.accounts.get(id)!;
    const t = tr.accounts[id];
    const before = Object.entries(v.victimShares).reduce((s, [k, p]) => s + (caseVictims.has(k) ? p : 0), 0);
    const now = t ? share(t.taint) : 0;
    const traced = Math.max(0, v.traced - before + now);
    const shares = { ...Object.fromEntries(Object.entries(v.victimShares).filter(([k]) => !caseVictims.has(k))), ...Object.fromEntries(Object.entries(t?.taint ?? {}).filter(([k]) => vset.has(k))) };
    // A called mule may hold more than the fair-share figure: up to what the police asked, the trace and the balance.
    const askedCap = v.asked.kind === "EXACT_HOLD" ? v.asked.amount : Infinity;
    // Every holder: the victims' money here as this trace counts it, within what the police asked and the balance.
    // (The rule checks still decide whether a hold is allowed at all: v.suggested 0 stays 0.)
    const cap = Math.min(askedCap, traced, Math.max(0, t?.balance ?? v.balance));
    views.set(id, { ...v, traced, hop: now > 0 ? t!.hop : v.hop, victimShares: shares, suggested: v.suggested > 0 ? Math.floor(cap / 100) * 100 : 0 });
  }
  const shareOf = Object.fromEntries(accts.map((a) => [a, share(tr.accounts[a]?.taint ?? {})]));
  const view: CaseView = { ...c, accounts: accts, edges, shareOf, catchable: accts.reduce((s, a) => s + (shareOf[a] ?? 0), 0), movedOut };
  const everywhere = Object.values(tr.accounts).reduce((t, a) => t + share(a?.taint ?? {}), 0);
  const live: LiveCase = {
    view, views, tr, scattered: Math.max(0, everywhere - view.catchable),
    stats: {
      ms, txnsRead: W.txns.length, payments: confirmed.length, moves: edges.filter((e) => !e.exit && !e.from.startsWith("V:")).length,
      hops: Math.max(1, ...accts.map((a) => Math.min(4, views.get(a)?.hop ?? 1))), exits, reached: accts.filter((a) => (shareOf[a] ?? 0) > 0).length,
      cleared: cleared.length,
    },
  };
  if (cache.size > 200) cache.clear();
  cache.set(key, live);
  return live;
}

/** Name an arrow's ends in plain words. */
export const endName = (id: string) => { const v = model().accounts.get(id); return v ? holderName(v.a) : id.startsWith("V:") ? model().victimById.get(id.slice(2))?.name ?? "Victim" : exitLabel(id); };

/** The live trace for a case as its saved trail stands (null when the case was traced by hand or not at all). */
export interface TrailLike { source: string; leftOut?: string[]; cuts?: Cut[]; calls?: Record<string, { role: string }> }
/** The accounts the officer called "acting as a mule" on a trail. */
export const mulesOf = (t: TrailLike) => Object.entries(t.calls ?? {}).filter(([, c]) => c.role === "mule").map(([a]) => a);
export function liveOfTrails(trails: Map<string, TrailLike>, caseId: string): LiveCase | null {
  const t = trails.get(caseId);
  if (!t || t.source !== "scalpel") return null;
  return liveCase(caseId, t.leftOut ?? [], t.cuts ?? [], mulesOf(t));
}
/** One account's figures as the officer's live trace sees them, so every screen shows the same "victims' money here". */
export function liveAccount(trails: Map<string, TrailLike>, caseId: string, account: string): AccountView {
  return liveOfTrails(trails, caseId)?.views.get(account) ?? model().accounts.get(account)!;
}
/** Victims' money that went along an arrow the officer ruled "not scam money" (it reached an innocent person). */
export function ruledOutMoney(lv: LiveCase): number {
  const vs = new Set(Object.values(lv.view.complaints.map((k) => k.victim)));
  return lv.tr.exits.filter((x) => x.cleared).reduce((s, x) => s + Object.entries(x.taint).reduce((t, [v, p]) => t + (vs.has(v) ? p : 0), 0), 0);
}

// ---- the evidence as it arrives, before she takes it in ----

export interface PacketRow { victim: string; channel: string; ack: string; at: number; said: number; ref: string }
export interface PacketRequest { holder: string; issuer: string; station: string; ref: string; at: number }
export interface Packet { rows: PacketRow[]; requests: PacketRequest[] }

/** What landed on the desk for a case: each complaint (where it was reported, its acknowledgement number, what the
 *  victim says they paid and the payment reference they gave) and each police hold request. */
export function evidencePacket(caseId: string): Packet {
  const m = model();
  const c = m.cases.find((x) => x.id === caseId);
  if (!c) return { rows: [], requests: [] };
  const rows = caseComplaints(c).map((k) => ({ victim: m.victimById.get(k.victim)?.name ?? k.victim, channel: k.channel, ack: k.ack, at: k.reportedAt, said: k.reportedAmount, ref: k.txnId }))
    .sort((a, b) => a.at - b.at);
  const requests: PacketRequest[] = [];
  // Every account the case's money reached has its own police request: list them all, first-hop accounts first, so
  // the officer sees which station she answers on each one (the holder's notice names the same station).
  const direct = (a: string) => c.complaints.some((k) => W.txns.find((t) => t.id === k.txnId)?.to === a);
  for (const a of [...c.accounts].sort((x, y) => Number(direct(y)) - Number(direct(x)))) {
    const v = m.accounts.get(a)!;
    if (!v?.request) continue;
    requests.push({ holder: holderName(v.a), issuer: `${v.request.issuer.rank ?? ""} ${v.request.issuer.name}`.trim(), station: v.request.issuer.station, ref: v.request.id, at: v.request.receivedAt });
  }
  return { rows, requests };
}
