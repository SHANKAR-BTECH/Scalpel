/**
 * The police desk's co-worker. Scalpel does the detailed work for the investigating officer and the SP, and they
 * decide: what came back from the bank and how to fix it, what to do with each hold (refund or keep, with the split),
 * whether the holder's explanation fits the payments, and the SP's brief on each refund order. Rule-based: every
 * finding is worked out from the record and names the payments it used. It never orders anything itself.
 */
import { createHash } from "node:crypto";
import { model, W, holderName, originalView, type CaseView } from "./world";
import { party } from "./bank";
import { blocking } from "./judge";
import { returnSplit, lossOf, POLICE_RESTORE_BELOW, type PoliceOrder, type SplitLine } from "./closing";
import type { Desk, HoldRow } from "./desk";
import { inr, when } from "@/lib/format";

const DAY = 86_400_000;
const all = (t: Record<string, number>) => Object.values(t).reduce((s, x) => s + x, 0);

// ---- 1. What came back from the bank ----

export type FixKind = "SIGN" | "ORDER";
export interface SentBack {
  account: string; name: string; caseId: string; traced: number; by: string; at: number;
  /** The bank's reasons, from the rule checks. */
  reasons: string[];
  /** What Scalpel drafts as the fix. */
  fix: FixKind; fixText: string; court: string | null;
  revised: { at: number; by: string } | null;
}

/** Accounts where the bank sent the police request back, with what to fix. Includes ones already corrected. */
export function sentBack(d: Desk): SentBack[] {
  const m = model();
  const out: SentBack[] = [];
  const seen = new Set<string>();
  for (const dd of [...d.decisions].reverse()) {
    if (dd.choice !== "SEND_BACK" || seen.has(dd.account)) continue;
    seen.add(dd.account);
    const v = originalView(dd.account) ?? m.accounts.get(dd.account)!;
    const rev = d.revisions.get(dd.account);
    const reasons = blocking(v.gate.checks).map((r) => r.replace(/\s*Send the memo to the officer now\.?/i, "").trim()).filter(Boolean);
    const court = v.req.route ? v.req.jurisdiction.strictest.highCourt : null;
    const fix: FixKind = court ? "ORDER" : "SIGN";
    const fixText = court
      ? `${court} High Court's area: police alone cannot freeze here. Get the Magistrate's order and send the request again with its number, for exactly the victims' money traced (${inr(Math.floor(v.traced / 100) * 100)}).`
      : `Sign and date the request, tell the Magistrate, and ask for exactly the victims' money traced (${inr(Math.floor(v.traced / 100) * 100)}) instead of ${v.asked.kind === "WHOLE_FREEZE" ? "the whole account" : "the amount first asked"}.`;
    out.push({ account: dd.account, name: holderName(v.a), caseId: dd.caseId, traced: v.traced, by: dd.by, at: dd.at, reasons: reasons.length ? reasons : [dd.note || "The request can't be used as it is."], fix, fixText, court, revised: rev && rev.at >= dd.at ? { at: rev.at, by: rev.by } : null });
  }
  return out;
}

// ---- 2. The holder's explanation against the payments ----

export type StoryVerdict = "fits" | "does-not-fit" | "unclear" | "none" | "not-yet";
export interface StoryCheck { verdict: StoryVerdict; says: string | null; findings: string[]; ask: string[] }

const CLAIMS: [string, RegExp][] = [
  ["goods", /\b(order|orders|sold|sale|sales|goods|customer|shop|product|business|invoice|delivery|blouse|saree|item|items|paid me for)\b/i],
  ["job", /\b(job|work|commission|part[- ]?time|task|tasks|salary|earning|earned|agent)\b/i],
  ["loan", /\b(loan|lent|borrow|borrowed|repay|repaid|udhar|owed)\b/i],
  ["family", /\b(family|brother|sister|friend|relative|father|mother|cousin|uncle|aunt)\b/i],
  ["unknown", /\b(mistake|wrong|don'?t know|do not know|no idea|unknown|never)\b/i],
];

/** Does the holder's explanation fit the payments? Worked out from the record; the officer decides. */
export function storyCheck(row: HoldRow): StoryCheck {
  if (!row.reply) return { verdict: "none", says: null, findings: [], ask: ["Ask the bank whether the holder was told, and when."] };
  if (!row.grmUploaded) return { verdict: "not-yet", says: null, findings: ["The holder replied to the bank; the bank hasn't sent it to you yet."], ask: [] };
  const m = model();
  const v = m.accounts.get(row.hold.account)!;
  const text = row.reply.text;
  const claims = CLAIMS.filter(([, re]) => re.test(text)).map(([k]) => k);
  const ins = m.trace.flows.filter((f) => f.to === v.a.id && all(f.taint) > 0).sort((a, b) => a.at - b.at);
  const outs = [...m.trace.flows, ...m.trace.exits].filter((f) => f.from === v.a.id && all(f.taint) > 0).sort((a, b) => a.at - b.at);
  const senders = [...new Set(ins.map((f) => f.from))];
  const fromVictims = ins.filter((f) => W.complaints.some((c) => c.txnId === f.txnId));
  const first = ins[0];
  const firstOut = first ? outs.find((f) => f.at >= first.at) : undefined;
  const mins = first && firstOut ? Math.round((firstOut.at - first.at) / 60_000) : null;
  const outAmt = outs.reduce((s, f) => s + all(f.taint), 0);
  const fastExit = outs.filter((f) => party(f.to).exit).reduce((s, f) => s + all(f.taint), 0);
  const business = v.a.type === "CURRENT" || Boolean(v.a.holder.business);
  const ageDays = Math.round((W.now - v.a.openedAt) / DAY);

  const findings: string[] = [];
  const against: string[] = [], forIt: string[] = [];
  if (fromVictims.length) findings.push(`${fromVictims.length} of the payments in came straight from people who reported fraud (${fromVictims.slice(0, 3).map((f) => f.txnId).join(", ")}).`);
  else if (first) findings.push(`The victims' money came in from ${party(first.from).name} (${first.txnId}), an account it had reached minutes earlier.`);
  if (mins !== null) findings.push(`Money first went out ${mins < 120 ? `${mins} minutes` : mins < 2880 ? `${Math.round(mins / 60)} hours` : `${Math.round(mins / 1440)} days`} after the victims' money arrived.`);
  if (outAmt > 0 && fastExit / outAmt >= 0.5) findings.push(`${Math.round((fastExit / outAmt) * 100)}% of what went on left as cash, crypto or gold.`);
  findings.push(`${business ? "A business account" : "A personal account"}, opened ${ageDays > 365 ? `${Math.floor(ageDays / 365)} years` : `${ageDays} days`} ago.`);
  // An amount the holder names that matches a payment in.
  const named = [...text.matchAll(/(?:₹|rs\.?|inr)?\s*([\d][\d,]{2,})/gi)].map((x) => Number(x[1]!.replace(/,/g, "")) * 100).filter((x) => x >= 100_00);
  for (const amt of named) {
    const hit = ins.find((f) => { const t = W.txns.find((x) => x.id === f.txnId); return t && Math.abs(t.amount - amt) <= t.amount * 0.01; });
    if (hit) findings.push(`The ${inr(amt)} the holder names matches payment ${hit.txnId} from ${party(hit.from).name}.`);
  }

  const quick = mins !== null && mins < 24 * 60;
  const ask: string[] = [];
  if (claims.includes("goods")) {
    if (business && !quick) forIt.push("a business account that kept the money, as a shop would");
    else against.push(quick ? `a shop's takings don't usually go straight out within ${mins! < 120 ? `${mins} minutes` : `${Math.round(mins! / 60)} hours`}` : "it is not a business account");
    ask.push(`An invoice or delivery record for the order paid by ${first ? party(first.from).name : "the first sender"}${first ? ` on ${when(first.at)}` : ""}.`);
  }
  if (claims.includes("job")) {
    if (quick) against.push("being paid to receive money and pass it on quickly is how mule accounts are recruited");
    ask.push("Who hired them, how they were contacted, and where they sent the money on.");
  }
  if (claims.includes("loan") || claims.includes("family")) {
    if (fromVictims.length) against.push(`the money came from ${senders.length} different ${senders.length === 1 ? "person" : "people"} who reported fraud, not from someone they know`);
    ask.push("The name and phone number of the person they say sent it.");
  }
  if (claims.includes("unknown")) ask.push("Why the money was sent on, and to whom, if they didn't know where it came from.");
  if (!claims.length) ask.push("What each of the payments in was for, with any proof.");
  if (v.role === "shield") forIt.push("the account's history looks like an ordinary customer's (mule score low)");
  else if (v.role === "mule") against.push("the account's history looks like a mule account's (mule score high)");

  const verdict: StoryVerdict = against.length && !forIt.length ? "does-not-fit" : forIt.length && !against.length ? "fits" : "unclear";
  if (forIt.length) findings.push(`For the holder: ${forIt.join("; ")}.`);
  if (against.length) findings.push(`Against: ${against.join("; ")}.`);
  return { verdict, says: text, findings, ask };
}

// ---- 3. Scalpel's draft for each hold ----

export interface PoliceDraft { kind: "REFUND" | "KEEP"; reason: string; why: string[]; split: SplitLine[]; fir: string; court: boolean }

export function policeDraft(row: HoldRow, story: StoryCheck = storyCheck(row)): PoliceDraft {
  const v = model().accounts.get(row.hold.account)!;
  const split = returnSplit(row.hold.account, row.caseId, row.hold.amount);
  const fir = v.request.ncrpAck ?? "";
  const court = row.hold.amount >= POLICE_RESTORE_BELOW;
  const base = { split, fir, court };
  if (!split.length) return { ...base, kind: "KEEP", reason: "Investigation still open", why: ["No victim's money is traced in this account, so there is nobody to refund."] };
  if (story.verdict === "fits") return { ...base, kind: "KEEP", reason: "Investigation still open", why: ["The holder's explanation fits the payments. Question the holder before refunding.", ...story.ask.slice(0, 1)] };
  if (story.verdict === "not-yet") return { ...base, kind: "KEEP", reason: "Waiting for the holder's explanation", why: ["The holder has explained to the bank; read it before you decide."] };
  const why = [`${inr(row.hold.amount)} back to ${split.length} ${split.length === 1 ? "victim" : "victims"}, split by how much of each one's money is in the account.`];
  if (story.verdict === "does-not-fit") why.push("The holder's explanation doesn't fit the payments (below).");
  else if (story.verdict === "unclear") why.push("The holder's explanation neither fits nor clearly fails: read it before you agree.");
  else why.push("The holder hasn't explained. If you want to hear them first, keep the hold.");
  if (court) why.push("From ₹50,000 up, type the court's order number.");
  return { ...base, kind: "REFUND", reason: "Refund to the victims", why };
}

// ---- 4. Per complaint: where each victim's money is ----

export interface ComplaintLine { complaint: string; ack: string; victim: string; name: string; city: string; lost: number; here: number; held: number; gone: number; returned: number; goneTo: { label: string; amount: number }[] }

export function complaintLines(c: CaseView, d: Desk): ComplaintLine[] {
  const m = model();
  return c.complaints.map((cp) => {
    const vic = m.victimById.get(cp.victim)!;
    let here = 0;
    for (const v of m.accounts.values()) here += v.victimShares[cp.victim] ?? 0;
    let held = 0, returned = 0;
    for (const h of d.holds) {
      const line = (h.returned?.split ?? []).find((l) => l.victim === cp.victim);
      if (line) returned += line.amount;
      else if (h.hold.state === "ACTIVE") held += returnSplit(h.hold.account, h.caseId, h.hold.amount).find((l) => l.victim === cp.victim)?.amount ?? 0;
    }
    const by = new Map<string, number>();
    for (const x of m.trace.exits) { const p = x.taint[cp.victim] ?? 0; if (p > 0) by.set(party(x.to).name, (by.get(party(x.to).name) ?? 0) + p); }
    const goneTo = [...by.entries()].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount);
    return { complaint: cp.id, ack: cp.ack, victim: cp.victim, name: vic.name, city: vic.city, lost: lossOf(cp.id), here, held, gone: goneTo.reduce((s, x) => s + x.amount, 0), returned, goneTo };
  }).sort((a, b) => b.lost - a.lost);
}

// ---- 5. The SP's brief on a refund order ----

export type SpKey = "split" | "twice" | "reference" | "story";
export interface SpCheck { key: SpKey; title: string; pass: boolean; says: string; fact: string; must: boolean; spot: boolean }
const SP_TITLE: Record<SpKey, string> = { split: "The split", twice: "Paid once", reference: "Case reference", story: "Holder's explanation" };

export function spBrief(d: Desk, o: PoliceOrder): SpCheck[] {
  const row = d.holds.find((h) => h.hold.id === o.holdId)!;
  const split = returnSplit(row.hold.account, row.caseId, row.hold.amount);
  const sum = split.reduce((s, l) => s + l.amount, 0);
  // Every refund order on the record, approved or waiting, for each victim in this split: never more than they lost.
  const over: string[] = [];
  for (const l of split) {
    let total = 0;
    for (const x of d.police) if (x.kind === "REFUND" && ["pending", "approved", "done"].includes(x.status)) {
      const r = d.holds.find((h) => h.hold.id === x.holdId);
      if (r) total += (r.returned?.split ?? returnSplit(r.hold.account, r.caseId, r.hold.amount)).find((y) => y.victim === l.victim)?.amount ?? 0;
    }
    if (total > lossOf(l.complaint)) over.push(`${l.name}: ${inr(total)} ordered against ${inr(lossOf(l.complaint))} lost`);
  }
  const acks = new Set([...(model().cases.find((c) => c.id === row.caseId)?.complaints ?? []).map((c) => c.ack), model().accounts.get(row.hold.account)!.request.ncrpAck ?? ""]);
  const refOk = acks.has(o.fir.trim()) || /\d{1,6}\s*\/\s*(19|20)\d{2}/.test(o.fir);
  const story = storyCheck(row);
  const raw: Omit<SpCheck, "must" | "spot">[] = [
    { key: "split", title: SP_TITLE.split, pass: sum === row.hold.amount && split.length > 0, says: sum === row.hold.amount ? "The split adds up to the amount held." : "The split doesn't add up to the amount held.", fact: `${split.map((l) => `${l.name} ${inr(l.amount)}`).join(" · ")} = ${inr(sum)}; held ${inr(row.hold.amount)}` },
    { key: "twice", title: SP_TITLE.twice, pass: over.length === 0, says: over.length ? "A victim would get back more than they lost." : "No victim gets back more than they lost, across every refund order.", fact: over.length ? over.join("; ") : split.map((l) => `${l.name} lost ${inr(lossOf(l.complaint))}`).join(" · ") },
    { key: "reference", title: SP_TITLE.reference, pass: refOk, says: refOk ? "The order quotes this case's NCRP number or an FIR number." : "The order's reference isn't this case's NCRP number or an FIR number.", fact: `Quoted: ${o.fir || "nothing"}` },
    { key: "story", title: SP_TITLE.story, pass: story.verdict !== "fits", says: story.verdict === "fits" ? "The holder's explanation fits the payments, and the officer is refunding anyway." : story.verdict === "none" ? "The holder hasn't explained." : "The holder's explanation doesn't settle it for the holder.", fact: story.says ? `“${story.says.slice(0, 140)}${story.says.length > 140 ? "…" : ""}”` : "No explanation on file" },
  ];
  const checks: SpCheck[] = raw.map((c) => ({ ...c, must: !c.pass, spot: false }));
  const passed = checks.filter((c) => c.pass);
  if (passed.length) {
    const k = parseInt(createHash("sha256").update(`sp:${o.oid}`).digest("hex").slice(0, 8), 16) % passed.length;
    passed[k]!.must = true; passed[k]!.spot = true;
  }
  return checks;
}

// ---- 6. The SP's overview ----

export function spOverview(d: Desk) {
  const active = d.holds.filter((h) => h.hold.state === "ACTIVE");
  const undecided = active.filter((h) => { const o = d.policeByHold.get(h.hold.id); return !o || o.status === "rejected"; })
    .map((h) => ({ row: h, days: Math.floor((d.now - h.hold.events[0]!.at) / DAY) })).sort((a, b) => b.days - a.days);
  const waiting = d.police.filter((o) => o.status === "pending");
  const waitingAmt = waiting.reduce((s, o) => s + (d.holds.find((h) => h.hold.id === o.holdId)?.hold.amount ?? 0), 0);
  const returned = d.holds.reduce((s, h) => s + (h.returned?.split ?? []).reduce((t, l) => t + l.amount, 0), 0);
  const people = new Map<string, { decided: number; refunds: number; keeps: number; against: number; sentBack: number }>();
  for (const o of d.police) {
    const x = people.get(o.by) ?? { decided: 0, refunds: 0, keeps: 0, against: 0, sentBack: 0 };
    x.decided++; if (o.kind === "REFUND") x.refunds++; else x.keeps++;
    if (o.draft && o.draft !== o.kind) x.against++;
    if (o.status === "rejected") x.sentBack++;
    people.set(o.by, x);
  }
  return { undecided, waiting: waiting.length, waitingAmt, returned, people: [...people.entries()] };
}
