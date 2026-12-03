/**
 * Ask Scalpel: a rule-based assistant for one account on a case. Every answer is worked out here from the case
 * record (payments, the mule-score model's clues, the police request, the rule checks), and names the payment ids it
 * used. The page matches a typed question to one of these answers by its key words; nothing is generated.
 * It explains; it never decides or acts.
 */
import { model, W, type AccountView } from "./world";
import { party } from "./bank";
import { moneyIn } from "./review";
import { blocking, type Choice } from "./judge";
import { inr, when } from "@/lib/format";
import { magistrateState } from "./findings";

import type { AskAnswer, Intent } from "@/lib/askmatch";
export type Answer = AskAnswer;
/** What people have taught Scalpel so far, and whether this answer speaks for Vikram's brief (which shares the
 *  police blind spot until it is learned). */
export interface AskContext { now?: number; lessons?: { salary: number; police: number; after: number }; brief?: boolean; carve?: { id: string; amount: number };
  /** The payment ids in the evidence table beside the answers, so the answers cite the same ones. */
  ids?: string[];
  /** Named rules and clues from the one verdict, so Ask and the draft tell one story. */
  network?: string[]; clues?: string[]; clash?: string | null;
  /** How sure the draft is (from the trace) and what it is less sure about: the same figures as "Scalpel's view". */
  sure?: number; unsure?: string[]; deadline?: number | null }
export interface WhatIf { clue: string; push: number; without: number; flips: boolean }

const DAY = 86_400_000, YEAR = 365 * DAY;
const sig = (z: number) => 1 / (1 + Math.exp(-z));
const logit = (p: number) => Math.log(Math.min(0.999999, Math.max(0.000001, p)) / (1 - Math.min(0.999999, Math.max(0.000001, p))));

/** For each clue the model leaned on: roughly what the score would be with that clue at its usual (average) value,
 *  and whether that crosses the 50/100 line. A clue's push is its linear share of the model's "mule" score against
 *  the average account; taking it off the calibrated score's log-odds is an approximation, so the page says "about". */
export function whatIf(v: AccountView): WhatIf[] {
  const s = v.a.score;
  if (!s) return [];
  const z = logit(s.muleScore);
  return s.why.map((w) => { const without = sig(z - w.push); return { clue: w.clue, push: w.push, without, flips: (s.muleScore >= 0.5) !== (without >= 0.5) }; })
    .sort((a, b) => Math.abs(b.push) - Math.abs(a.push));
}

function changeMind(v: AccountView, choice: Choice, carve?: { id: string; amount: number }): string {
  const s = v.a.score;
  const parts: string[] = [];
  if (choice === "SEND_BACK") {
    const failed = blocking(v.gate.checks);
    return `A corrected police request. It fails on: ${failed.join(" ")} Once those are fixed, I would draft a hold of the victims' money traced here (${inr(v.traced)}).`;
  }
  if (s) {
    const w = whatIf(v);
    const flip = w.find((x) => x.flips);
    if (flip) parts.push(`The score leans on "${flip.clue}". With that clue at its usual value it would be about ${Math.round(flip.without * 100)}/100, the other side of the line.`);
    else if (w[0]) parts.push(`No single clue tips the score: with the biggest, "${w[0].clue}", at its usual value it is still about ${Math.round(w[0].without * 100)}/100.`);
  }
  const own = W.txns.filter((t) => t.to === v.a.id && (t.from === "EXT-EMPLOYER" || t.from === "EXT-PENSION"));
  if (carve) parts.push(`On the amount: I kept the latest salary (${inr(carve.amount)}, ${carve.id}) out of the hold. If the trace already keeps the holder's own money out (it shares every payment that left between the victims and the holder), that counts the salary twice, and the hold should be the trace's figure, ${inr(v.suggested)}.`);
  else if (choice === "HOLD") parts.push(`The hold itself rests on the trace, not the score: it would change only if the payments that brought victims' money here (${inr(v.traced)} still here) turned out to be something else, for example a refund or the holder's own money.`);
  else if (own.length && v.traced > 0) parts.push(`I drafted no hold because of the salary or pension credits (${own.slice(0, 3).map((t) => t.id).join(", ")}). That is only right if they are the money here, but the trace puts ${inr(v.traced)} of victims' money here too. If you read the payments that way, hold ${inr(v.traced)}: I may be wrong on this one.`);
  else parts.push(`If the trace showed victims' money still here (it shows ${inr(v.traced)}), I would draft a hold of that amount.`);
  return parts.join(" ");
}

/** All the answers for one account, worked out from the record. */
export function answersFor(v: AccountView, caseId: string, d: { choice: Choice; amount: number }, ctx: AskContext = {}): Answer[] {
  const now = ctx.now ?? W.now;
  const m = model();
  const c = m.cases.find((x) => x.id === caseId)!;
  const vs = new Set(c.complaints.map((x) => x.victim));
  const mi = moneyIn(v.a.id);
  const ins = mi.ins.slice().sort((a, b) => b.victims - a.victims);
  const ids = (ctx.ids?.length ? ctx.ids.slice(0, 4) : ins.slice(0, 4).map((x) => x.id)).join(", ") || "none";
  const own = W.txns.filter((t) => t.to === v.a.id && (t.from === "EXT-EMPLOYER" || t.from === "EXT-PENSION"));
  const outs = W.txns.filter((t) => t.from === v.a.id).sort((a, b) => b.amount - a.amount);
  const mag = magistrateState(v, now);
  // Vikram's brief passes a signed request whatever the state rule says, until people have caught it enough. Ask
  // speaks with the same voice there, but says what it doesn't check.
  const policeBlind = Boolean(ctx.brief && ctx.lessons && ctx.lessons.police < ctx.lessons.after) && v.request.signed && !mag.late
    && blocking(v.gate.checks).length > 0;
  const failed = blocking(v.gate.checks);
  if (mag.late) failed.unshift(mag.told ? "The magistrate was told more than 24 hours after the seizure (s.106(3) BNSS)." : `No proof the magistrate was told within 24 hours (due by ${when(mag.due)}, s.106(3) BNSS). Ask the police for it before the hold is approved.`);
  const r = v.request;
  const asked = "amount" in v.asked ? inr(v.asked.amount) : "the whole account";
  const s = v.a.score;
  const age = W.now - v.a.openedAt;
  const victims = Object.entries(v.victimShares).filter(([k, p]) => vs.has(k) && p > 0).sort((a, b) => b[1] - a[1]);
  const first = W.txns.filter((t) => t.to === v.a.id).sort((a, b) => a.at - b.at)[0];
  // How fast money moved on: from the first victim money in to the first payment out after it (never negative).
  const firstVictim = mi.ins[0];
  const laterOut = firstVictim ? outs.filter((t) => t.at >= firstVictim.at).sort((a, b) => a.at - b.at)[0] : undefined;
  const fast = firstVictim && laterOut ? Math.round((laterOut.at - firstVictim.at) / 60_000) : null;
  void first;

  const list: Answer[] = [
    { id: "why", q: "Why this draft?", keys: ["why", "draft", "suggest", "decision", "reason", "recommend"], a: ctx.carve
      ? `The trace puts ${inr(v.traced)} of victims' money here, arriving in ${ids}. Salary comes in too, so I kept the latest salary (${inr(ctx.carve.amount)}, ${ctx.carve.id}) out of it for the holder to live on: ${d.choice === "HOLD" ? `hold ${inr(d.amount)}` : "what is left is too small to hold"}.`
      : d.choice === "HOLD"
      ? `The trace puts ${inr(v.traced)} of victims' money here, arriving in ${ids}. The draft holds the smaller of that and what the police asked (${asked}), so ${inr(d.amount)}.`
      : d.choice === "SEND_BACK"
        ? `The police request fails the rule checks: ${failed.join(" ") || "see the request"}. Nothing can be held on it as it stands.`
        : `I drafted no hold because of ${own.length ? `the regular salary or pension credits (${own.slice(0, 3).map((t) => t.id).join(", ")})` : "the account's history"}. The trace still shows ${inr(v.traced)} of victims' money arriving in ${ids}.` },
    { id: "amount", q: "How is the amount worked out?", keys: ["amount", "much", "how", "rupees", "₹", "figure", "number", "total", "only"], a:
      `${inr(mi.inTotal)} of victims' money came in over ${mi.ins.length} payment${mi.ins.length === 1 ? "" : "s"}; about ${inr(mi.outTotal)} went out again in ${mi.outCount} payment${mi.outCount === 1 ? "" : "s"}, shared pro rata between the victims and the holder's own money. That leaves ${inr(v.traced)} of victims' money here, and the balance is ${inr(v.balance)}. A hold can't be more than the victims' money still here (rule R1), so the most a hold could be is ${inr(Math.min(v.traced, "amount" in v.asked ? v.asked.amount : v.traced))}${d.choice === "HOLD" ? "" : ", though my draft holds nothing"}.` },
    { id: "whole", q: "Why not freeze the whole account?", keys: ["whole", "entire", "full", "freeze", "everything", "all"], a:
      `A whole-account hold is the last resort: it needs a mule score of 85/100 or more, two warning signs and the officer's own confirmation (rule R2), and the High Courts have said a lien must stay within the disputed amount (Ritesh Yadav, Allahabad, Aug 2026). Here the score is ${s ? `${Math.round(s.muleScore * 100)}/100` : "not available"} and, with ${d.choice === "HOLD" ? `this hold of ${inr(d.amount)}` : "no hold"}, the holder keeps ${inr(Math.max(0, v.balance - (d.choice === "HOLD" ? d.amount : 0)))} of the balance.` },
    { id: "salary", q: "Could this be salary or pension?", keys: ["salary", "pension", "income", "wage", "own", "employer", "job"], a: own.length
      ? `Yes, some of it: ${own.slice(0, 3).map((t) => `${t.from === "EXT-EMPLOYER" ? "Salary" : "Pension"} ${inr(t.amount)} on ${when(t.at)} (${t.id})`).join(", ")}. That money is the holder's own. The victims' money is the payments in ${ids}.${ctx.carve ? ` I kept the latest salary (${inr(ctx.carve.amount)}) out of the hold as well.` : ""}`
      : "No salary or pension credits come into this account in the statement." },
    { id: "police", q: "Is the police request usable?", keys: ["police", "request", "magistrate", "signed", "notice", "requisition", "bnss", "legal", "valid"], a: policeBlind
      ? `By my check it is usable: it is signed by ${r.issuer.name} (${r.issuer.rank}, ${r.issuer.station}, ${r.issuer.state}) and the magistrate's time is in order. I check the signature and the magistrate, not each state's court rule (a known blind spot), so check the state's rule yourself.`
      : failed.length
      ? `Not as it stands: ${failed.join(" ")}`
      : `It is usable. It comes from ${r.issuer.name} (${r.issuer.rank}, ${r.issuer.station}). Signed: ${r.signed ? "yes" : "no"}. Magistrate told: ${mag.told ? "yes" : `not yet (it must be within 24 hours, by ${when(mag.due)})`}. It asks for ${asked}.` },
    { id: "score", q: "What does the mule score say?", keys: ["score", "model", "mule", "clue", "clues", "probability"], a: s
      ? `${Math.round(s.muleScore * 100)}/100. The clues that moved it most: ${s.why.slice(0, 4).map((w) => `${w.clue} (${w.push >= 0 ? "towards" : "away from"} mule, ${Math.abs(w.push).toFixed(1)})`).join("; ")}. The score only says how this account looks; who did wrong comes from the case, never from the score.`
      : "This account has no mule score: the model only scores accounts on a money trail." },
    { id: "mind", q: "What would change your mind?", keys: ["change", "mind", "flip", "if", "unsure", "doubt", "wrong"], a: changeMind(v, d.choice, ctx.carve) },
    { id: "track", q: "Where have you been wrong before?", keys: ["wrong", "mistake", "mistakes", "learn", "learned", "learnt", "caught", "last", "before", "blind", "trust", "reliable"], a:
      `I have two known blind spots, listed on the admin page. I let salary credits decide (I draft no hold on a salaried account, and I pass a money trail that starts with an employer credit), and on a police request I check the signature and the magistrate, not each state's court rule.${ctx.lessons ? ` People have caught the first ${ctx.lessons.salary} time${ctx.lessons.salary === 1 ? "" : "s"} and the second ${ctx.lessons.police} time${ctx.lessons.police === 1 ? "" : "s"}; after ${ctx.lessons.after} catches I stop making that mistake.` : ""} Anything else I get wrong only people can catch, so open the payments before you agree.` },
    { id: "path", q: "Where did the money come from?", keys: ["where", "from", "came", "path", "trail", "trace", "source", "hop", "victim", "victims"], a: victims.length
      ? `${victims.length} victim${victims.length === 1 ? "" : "s"} of this case have money here: ${victims.slice(0, 4).map(([k, p]) => `${m.victimById.get(k)?.name ?? k} ${inr(p)}`).join(", ")}${victims.length > 4 ? ", and others" : ""}. ${v.hop === 1 ? "They paid this account directly." : `It is ${v.hop} steps from the victims' own payments.`} The biggest payments in: ${ins.slice(0, 3).map((x) => `${x.id} from ${x.from} (${inr(x.victims)} of it victims' money)`).join(", ") || "none"}.`
      : "No victim of this case has money traced here." },
    { id: "out", q: "Where did the money go next?", keys: ["went", "go", "next", "out", "left", "spent", "moved", "withdrawn", "cash", "after", "onward"], a: outs.length
      ? `${outs.length} payment${outs.length === 1 ? "" : "s"} out. The largest: ${outs.slice(0, 3).map((t) => `${inr(t.amount)} to ${party(t.to).name}${party(t.to).exit ? " (left the bank)" : ""} (${t.id})`).join(", ")}.${fast !== null && fast < 120 ? ` The first went out ${fast} minutes after money first arrived.` : ""}`
      : "Nothing has gone out of this account since the money arrived." },
    { id: "holder", q: "Who holds this account?", keys: ["who", "holder", "owner", "person", "opened", "old", "age", "kyc", "customer"], a:
      `${party(v.a.id).name}, ${v.a.holder.city}. Opened ${age > YEAR ? `${Math.floor(age / YEAR)} years ago` : `${Math.max(1, Math.round(age / DAY))} days ago`}${v.a.kycChangedAt ? `; KYC details changed on ${when(v.a.kycChangedAt)}` : ""}. ${v.role === "shield" ? "It looks like an innocent receiver: the hold is only the victims' money and the holder is told." : v.role === "mule" ? "It looks like a mule account." : "It is not clear yet whether the holder knew."}` },
    { id: "phone", q: "What about the phone?", keys: ["phone", "sim", "mobile", "number", "fri", "telco", "swap", "risk", "forwarding"], a: v.phone
      ? `The account's phone ${v.phone.msisdn} (${v.phone.telco}): DoT fraud-risk rating ${v.phone.fri.replace("_", " ").toLowerCase()}${v.phone.swappedAt ? `, SIM swapped on ${when(v.phone.swappedAt)}` : ""}${v.phone.forwarding ? ", call forwarding on" : ""}${v.phone.mnrl ? ", on DoT's revoked list" : ""}. Banks see only this rating, never call records.`
      : "No phone on file for this account." },
  ];
  const INTENT: Record<string, Intent[]> = { why: ["why"], amount: ["much"], whole: ["why", "whatif"], score: ["what"], mind: ["whatif"], path: ["where"], out: ["where"], holder: ["who"] };
  for (const x of list) x.intent = INTENT[x.id] ?? [];

  // ---- Answers to the questions people actually type ----
  const hold = d.choice === "HOLD" ? d.amount : 0;
  const keep = Math.max(0, v.balance - hold);
  const senders = ins.filter((x) => x.victims > 0).slice(0, 4);
  const lastIn = mi.ins.length ? mi.ins[mi.ins.length - 1] : undefined;
  const victimNames = victims.map(([k]) => m.victimById.get(k)?.name ?? k);
  list.push(
    { id: "who", q: "Who sent the money?", intent: ["who"], keys: ["sent", "sender", "senders", "paid", "payer", "pay", "transferred", "victim", "victims", "money"], a: senders.length
      ? `The victims' money came in from ${senders.map((x) => `${x.from} (${x.id}, ${inr(x.victims)} of it victims' money)`).join(", ")}. ${victims.length ? `It traces back to ${victimNames.slice(0, 4).join(", ")}${victims.length > 4 ? " and others" : ""}.` : ""}`
      : "No victims' money came into this account." },
    { id: "when", q: "When did the money come in?", intent: ["when"], keys: ["when", "date", "time", "arrive", "arrived", "came", "first", "last", "day"], a: firstVictim
      ? `The first victims' money arrived on ${when(firstVictim.at)} (${firstVictim.id}); the last on ${when(lastIn!.at)} (${lastIn!.id}), ${mi.ins.length} payment${mi.ins.length === 1 ? "" : "s"} in all.${laterOut ? ` The first payment out after it left on ${when(laterOut.at)} (${laterOut.id})${fast !== null ? `, ${fast < 120 ? `${fast} minutes` : `${Math.round(fast / 60)} hours`} later` : ""}.` : " Nothing has gone out since."}`
      : "No victims' money came into this account." },
    { id: "living", q: "Can the holder still pay rent and bills?", intent: ["should", "whatif"], keys: ["rent", "bills", "bill", "live", "living", "food", "family", "afford", "left", "keep", "expenses", "hardship", "survive", "pay"], a:
      `${d.choice === "HOLD" ? `With a hold of ${inr(hold)}` : "With no hold"}, the holder keeps ${inr(keep)} of the ${inr(v.balance)} balance.${own.length ? ` Their own income still comes in (latest ${own.slice().sort((a, b) => b.at - a.at)[0]!.from === "EXT-EMPLOYER" ? "salary" : "pension"} ${inr(own.slice().sort((a, b) => b.at - a.at)[0]!.amount)}).` : ""} A hold covers only the victims' money; the holder can ask the bank in writing to release money for living costs.` },
    { id: "victims", q: "Which victim lost the most?", intent: ["who"], keys: ["victim", "victims", "lost", "most", "biggest", "largest", "loss", "complainant", "geeta"], a: victims.length
      ? `Of this case's victims with money here: ${victims.slice(0, 5).map(([k, p]) => `${m.victimById.get(k)?.name ?? k} ${inr(p)}`).join(", ")}. The most is ${m.victimById.get(victims[0]![0])?.name ?? victims[0]![0]} (${inr(victims[0]![1])}).`
      : "No victim of this case has money traced here." },
    { id: "sendback", q: "What happens if I send it back?", intent: ["whatif"], keys: ["send", "back", "return", "sendback", "reject", "refuse"], a:
      `Sending back holds nothing: the police get the request back${failed.length ? ` with what to fix (${failed[0]})` : ", with your note on what to fix"}. Meanwhile the ${inr(v.traced)} of victims' money here can move${fast !== null && fast < 24 * 60 ? `: money here moved on within ${fast < 120 ? `${fast} minutes` : `${Math.round(fast / 60)} hours`} before` : ""}. ${failed.length ? "With these failures, sending back is what the rules ask." : "The request passes the checks, so you would be sending back a usable request."}` },
    { id: "nohold", q: "What happens if I don't hold?", intent: ["whatif"], keys: ["dont", "not", "release", "skip", "ignore", "nothing", "unfreeze"], a:
      `The ${inr(v.traced)} of victims' money here stays free to move${outs.length ? `; this account has already sent ${outs.length} payment${outs.length === 1 ? "" : "s"} out` : ""}. Money that leaves the bank (cash, crypto, other banks) can't be held here later. You can still watch it and hold on a new request.` },
  );

  // How sure: the draft's own figure (the same as "Scalpel's view"), which comes from the trace, never the mule score.
  const net = ctx.network ?? [];
  const early = net.find((n) => /^Early warning/.test(n));
  list.push(
    { id: "sure", q: "How sure are you?", intent: ["much", "what"], keys: ["sure", "confident", "confidence", "certain", "certainty", "doubt", "unsure"], a:
      `${ctx.sure !== undefined ? `About ${Math.round(ctx.sure * 100)}/100 sure of the draft.` : "How sure I am of the draft comes from the trace."} That comes from the money trace: ${net.filter((n) => n !== early).map((n) => n.charAt(0).toLowerCase() + n.slice(1)).join("; ") || `${inr(v.traced)} of victims' money traced here`}.${ctx.unsure?.length ? ` I am less sure about ${ctx.unsure.join("; and ")}.` : " Nothing in the record pulls against it."}${s ? ` The mule score (${Math.round(s.muleScore * 100)}/100) is a different thing: it says how the account looks, not how sure the draft is.` : ""}` },
    { id: "hops", q: "What does \"2 hops\" mean?", intent: ["what", "why"], keys: ["hop", "hops", "step", "steps", "direct", "directly", "near", "network"], a:
      v.hop === 1 ? "A hop is one payment between accounts. This account is 1 hop away: a victim paid it directly."
      : v.hop ? `A hop is one payment between accounts. This account is ${v.hop} hops away: a victim paid another account, and that account paid this one${v.hop > 2 ? ` (and so on, ${v.hop} payments in all)` : ""}. Only the victims' share of each payment is followed, so the money here can be less than what the victims lost.`
      : "A hop is one payment between accounts. The trace does not reach this account from a victim's payment." },
    { id: "early", q: "What is \"Early warning\"?", intent: ["what", "why"], keys: ["early", "warning", "new", "watch", "young"], a:
      early ? `${early.replace(/\. Watch this one\.$/, "")}. It is a reason to watch the account, not to hold more: the hold is still only the victims' money traced here (${inr(v.traced)}).`
      : "Early warning fires when an account opened in the last 90 days, with 5 or fewer payments in, already matches a victim's money trail. It doesn't fire on this account." },
    { id: "refund", q: "When do the victims get their money back?", intent: ["when"], keys: ["back", "refund", "refunded", "return", "returned", "recover", "get", "victims", "milega"], a:
      `A hold keeps the money here; it doesn't send it back. ${inr(v.traced)} of victims' money is traced here. It goes back once a court (or, for small amounts, the police) orders its return; the bank then splits it between the victims by the trace and sends it. Until then it stays on hold.` },
    { id: "expire", q: "When does the hold end?", intent: ["when"], keys: ["expire", "expires", "expiry", "end", "ends", "deadline", "long", "until", "lift", "lifted"], a:
      "A hold doesn't end by itself on a day I pick. Once it is placed, the Holds page shows its review dates and what happens on each. It ends when the money is returned to the victims on an order, or when someone releases it, and both are written to the record." },
  );

  // "Should I hold / approve?": the case for and against, from the record. The call stays with the person.
  const forIt: string[] = [], against: string[] = [];
  if (v.traced >= 1000_00) forIt.push(`the trace puts ${inr(v.traced)} of victims' money here (${ids})`);
  for (const n of ctx.network ?? []) forIt.push(n.charAt(0).toLowerCase() + n.slice(1).replace(/\. Watch this one\.$/, ""));
  if (v.role === "mule" && s) forIt.push(`the mule-score model reads it as a likely mule (${Math.round(s.muleScore * 100)}/100)`);
  if (!failed.length) forIt.push("the police request passes the rule checks");
  for (const f of failed) against.push(f.replace(/\.$/, ""));
  if (own.length) against.push(`the holder's own ${own.some((t) => t.from === "EXT-PENSION") ? "pension" : "salary"} comes in here (${own.slice(0, 2).map((t) => t.id).join(", ")})`);
  if (v.role === "shield") against.push("the holder looks like an innocent receiver: hold only the victims' money and tell them");
  if (ctx.clash) against.push(ctx.clash.replace(/\.$/, ""));
  if (ctx.carve) against.push(`my draft keeps the latest salary (${inr(ctx.carve.amount)}) out, which may count it twice`);
  list.push({ id: "judge", q: ctx.brief ? "Should I approve this hold?" : "Should I hold this account?", intent: ["should"], keys: ["should", "approve", "agree", "right", "correct", "ok", "okay", "safe", "decide", "hold", "freeze", "sign"], a:
    `For: ${forIt.length ? forIt.join("; ") : "nothing strong in the record"}. Against: ${against.length ? against.join("; ") : "nothing in the record"}. The call is yours: open the payments before you decide.` });

  // One answer per payment in the record, so "what is TP0005245" works. Hidden from the chips.
  const pays = new Map<string, Answer>();
  for (const x of mi.ins.slice().sort((a, b) => b.victims - a.victims).slice(0, 12)) {
    pays.set(x.id, { id: `tx:${x.id}`, q: `What is ${x.id}?`, hidden: true, intent: ["what"], keys: [x.id.toLowerCase()], a: `${x.id}: ${inr(x.amount)} in from ${x.from} on ${when(x.at)}. ${inr(x.victims)} of it is victims' money by the trace.` });
  }
  for (const t of outs.slice(0, 8)) {
    pays.set(t.id, { id: `tx:${t.id}`, q: `What is ${t.id}?`, hidden: true, intent: ["what"], keys: [t.id.toLowerCase()], a: `${t.id}: ${inr(t.amount)} out to ${party(t.to).name}${party(t.to).exit ? " (it left the bank)" : ""} on ${when(t.at)}.` });
  }
  for (const t of own.slice(0, 6)) {
    pays.set(t.id, { id: `tx:${t.id}`, q: `What is ${t.id}?`, hidden: true, intent: ["what"], keys: [t.id.toLowerCase()], a: `${t.id}: ${t.from === "EXT-EMPLOYER" ? "salary" : "pension"} of ${inr(t.amount)} on ${when(t.at)}. That is the holder's own money.` });
  }
  for (const id of ctx.ids ?? []) if (!pays.has(id)) {
    const t = W.txns.find((x) => x.id === id);
    if (t) pays.set(id, { id: `tx:${id}`, q: `What is ${id}?`, hidden: true, intent: ["what"], keys: [id.toLowerCase()], a: `${id}: ${inr(t.amount)} from ${party(t.from).name} to ${party(t.to).name} on ${when(t.at)}.` });
  }
  list.push(...pays.values());
  return list;
}

/** The questions offered as buttons before anyone types. */
export const STARTERS = ["why", "judge", "amount", "mind", "salary", "police"];
