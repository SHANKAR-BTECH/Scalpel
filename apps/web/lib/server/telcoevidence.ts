/**
 * Imran's evidence on one alert, the way Priya has her tickets: what the alert claims next to what Telco-A's own
 * records show, the things that don't fit the alert first, and the records themselves in pieces he opens one by one
 * (call records, switch log, handset, SIM papers, towers, the victims' side). Every piece is read from the same
 * records the workbench uses (lookup.ts), so the alert page and the workbench never disagree.
 *
 * Before he can agree with the AI he counts one figure himself from a piece he opened. The right figure stays on the
 * server: the page never sends it.
 */
import type { Alert } from "./telco";
import { traceLinks } from "./telco";
import { autoChecks } from "./tracecheck";
import { callRecords, handset, subscriber, switchLog, tower } from "./lookup";
import { norm, T } from "./telcodata";
import { inr, when } from "@/lib/format";

export type PieceKey = "calls" | "switch" | "handset" | "papers" | "towers" | "victims" | "reports";
export const PIECE_TITLE: Record<PieceKey, string> = {
  calls: "Call records", switch: "Switch log", handset: "Handset", papers: "SIM papers", towers: "Towers", victims: "Victims' side", reports: "Citizen reports",
};
export interface EvidencePiece {
  key: PieceKey; title: string;
  /** Which Telco-A system the piece comes from. */
  source: string;
  /** One line: what this piece shows. */
  summary: string;
  cols: string[]; rows: string[][];
  /** Lines in the piece that matter, marked: bad (points to fraud), warn (doesn't fit the alert), good (clean). */
  flags: { text: string; tone: "bad" | "warn" | "good" }[];
}
export interface ClaimRow { label: string; claim: string; shows: string; piece: PieceKey;
  /** The alert's own counter says this does not look like fraud: an exception, shown first. */
  exception: boolean }
export interface Exception { text: string; piece: PieceKey | "checks" }
/** What each Telco-A system holds for this line (its own count) and how much of it the AI read. */
export interface SourceRead { piece: PieceKey; title: string; total: number; read: number; unit: string }
export interface Evidence { pieces: EvidencePiece[]; claims: ClaimRow[]; exceptions: Exception[]; count: { q: string; piece: PieceKey; unit: string }; sources: SourceRead[]; window: string | null }

const pct = (x: number) => (x > 0 && x < 0.01 ? "under 1%" : `${Math.round(x * 100)}%`);
const DAY = 86_400_000;
const gapText = (ms: number) => { const h = Math.max(1, Math.round(Math.abs(ms) / 3_600_000)); const t = h < 48 ? `${h} hour${h === 1 ? "" : "s"}` : `${Math.round(h / 24)} days`; return ms < 0 ? `${t} before the swap` : `${t} later`; };
const day = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/** The SIMs of an alert's line: every SIM that sat in the handset, or the one number. */
function numbersOf(a: Alert): string[] {
  if (a.kind === "IMEI") {
    const h = handset(a.value);
    return h.found ? h.sims.map((s) => s.msisdn) : a.sims.map((s) => s.msisdn);
  }
  return [a.value];
}

/** Why a counter that looks clean doesn't fit a fraud alert, in one plain sentence. */
export function misfit(label: string, claim: string): string {
  const l = label.toLowerCase();
  if (l.startsWith("sims activated")) {
    const m = claim.match(/^(?:(\d+ of \d+) in )?(\d+ days?), (\d+ shops?)$/);
    return m ? `The SIMs were not bought together: ${m[1] ?? "they"} were activated over ${m[2]}, and they came from ${m[3]}.` : `The SIMs were not bought together: ${claim}.`;
  }
  if (l.startsWith("different numbers")) return `It calls few strangers: ${claim} new numbers a day.`;
  if (l.startsWith("genuine lines")) return `Real businesses use the same gateway (${claim}), so a route block would cut them too.`;
  if (l.startsWith("cell towers")) return `It moves between ${claim} cell towers, like a phone someone carries.`;
  if (l.startsWith("incoming calls")) return `People call this line back: ${claim} of its calls come in.`;
  if (l.startsWith("calls in its records")) return `It made few calls: ${claim} in all.`;
  if (l.startsWith("number owned")) return `One owner had this number for ${claim} before the SIM was swapped, so the owner may be a victim.`;
  if (l.startsWith("sims registered")) return `The SIMs are on company papers: ${claim}.`;
  if (l.includes("sender")) return `It is on the register of approved senders: ${claim}.`;
  if (l.startsWith("average call")) return `People stay on the line: ${claim} on average.`;
  if (l.startsWith("sims in this handset")) return `${claim} SIMs in one handset is normal for a phone.`;
  return `${label}: ${claim}. This counter looks normal.`;
}

const cache = new Map<string, { pieces: EvidencePiece[]; claims: ClaimRow[]; exceptions: Exception[]; count: Evidence["count"]; answer: number; sources: SourceRead[]; window: string | null }>();

function build(a: Alert) {
  const hit = cache.get(a.id);
  if (hit) return hit;
  const nums = numbersOf(a);
  const cr = callRecords(a.value, null, null);
  const st = cr.stats;
  const pieces: EvidencePiece[] = [];

  // 1 · Call records: the raw counters the alert was raised on.
  pieces.push({
    key: "calls", title: PIECE_TITLE.calls, source: "Telco-A call detail records (CDR)",
    summary: `${st.total.toLocaleString("en-IN")} calls over ${st.days} day${st.days === 1 ? "" : "s"}: ${pct(st.inRatio)} came in, ${st.others.toLocaleString("en-IN")} different numbers, ${st.avgSec} s on average.`,
    cols: ["When", "Direction", "Other number", "Length", "Tower"],
    rows: cr.rows.slice(0, 12).map((r) => [when(r.at), r.dir === "out" ? "out" : "in", r.other, `${r.seconds} s`, r.cell]),
    flags: [
      ...(st.inRatio < 0.12 && st.total ? [{ text: `Almost nothing comes in (${pct(st.inRatio)}): people don't call this line back.`, tone: "bad" as const }] : st.total ? [{ text: `${pct(st.inRatio)} of calls come in: people call back, as with a real business or person.`, tone: "warn" as const }] : []),
      ...(st.perDay > 40 ? [{ text: `${st.perDay} new numbers a day.`, tone: "bad" as const }] : []),
    ],
  });

  // 2 · Switch log: the caller ID each call carried against the SIM or trunk that really made it.
  const sw = nums.flatMap((n) => switchLog(n).rows);
  const off = sw.filter((r) => !r.matches);
  if (sw.length) {
    pieces.push({
      key: "switch", title: PIECE_TITLE.switch, source: "Telco-A switch (caller ID log)",
      summary: off.length ? `${off.length} of ${sw.length} calls carried a caller ID that is not the line's own number.` : `All ${sw.length} calls showed the line's own number: no spoofing.`,
      cols: ["When", "Really made by", "Number shown", "Shown number belongs to", "Came in through"],
      rows: [...off, ...sw.filter((r) => r.matches)].slice(0, 18).map((r) => [when(r.at), r.originSim, r.presented, r.presentedBelongsTo, r.entry]),
      flags: off.length ? [{ text: "The numbers shown belong to other people. Never block them: block the line that made the calls.", tone: "warn" }] : [],
    });
  }

  // 3 · Handset: what the device is and every SIM that sat in it.
  const imeis = a.kind === "IMEI" ? [a.value] : [...new Set((subscriber(a.value).handsets ?? []).map((h) => h.imei))];
  const hs = imeis.map((i) => handset(i)).filter((h) => h.found);
  if (hs.length || a.kind === "IMEI") {
    const h = hs[0];
    pieces.push({
      key: "handset", title: PIECE_TITLE.handset, source: "Telco-A device register (IMEI)",
      summary: h ? `${h.model ?? "Unknown model"} (IMEI ${h.imei}): ${h.sims.length} SIM${h.sims.length === 1 ? "" : "s"} have sat in it.` : "This device has not been seen on Telco-A's network.",
      cols: ["SIM", "In the device from", "Until", "Calls made"],
      rows: hs.flatMap((x) => x.sims.slice(0, 20).map((s) => [s.msisdn, when(s.from), s.to ? when(s.to) : "still in it", String(s.calls)])),
      flags: h ? [
        ...(h.kind === "gateway" || h.sims.length > 5 ? [{ text: `${h.sims.length} SIMs in one device: a SIM box or gateway, not a phone.`, tone: "bad" as const }] : [{ text: `An ordinary ${h.kind ?? "phone"} with ${h.sims.length} SIM${h.sims.length === 1 ? "" : "s"}.`, tone: "good" as const }]),
      ] : [],
    });
  }

  // 4 · SIM papers: whose ID, which shop, verified or not, swaps, police letters, company papers.
  const subs = nums.map((n) => subscriber(n)).filter((s) => s.found);
  const shops = new Map<string, { name: string; verified: boolean; n: number }>();
  for (const s of subs) if (s.shop) { const x = shops.get(s.shop.pos) ?? { name: s.shop.name, verified: s.shop.verified, n: 0 }; x.n++; shops.set(s.shop.pos, x); }
  const docs = new Map<string, number>();
  for (const s of subs) if (s.kycDoc) docs.set(s.kycDoc, (docs.get(s.kycDoc) ?? 0) + 1);
  const reused = [...docs.values()].filter((n) => n > 1).length;
  const swapped = subs.filter((s) => s.swaps?.length);
  const police = subs.filter((s) => s.police);
  const papers = subs.filter((s) => s.bulk || s.dlt);
  pieces.push({
    key: "papers", title: PIECE_TITLE.papers, source: "Telco-A KYC records and point-of-sale register",
    summary: subs.length ? `${subs.length} SIM${subs.length === 1 ? "" : "s"} on file, sold by ${shops.size} shop${shops.size === 1 ? "" : "s"}${reused ? `; ${reused} ID document${reused === 1 ? " is" : "s are"} used on more than one SIM` : ""}.` : "No Telco-A SIM papers for this line.",
    cols: ["SIM", "Name on the ID", "Shop", "Activated", "Notes"],
    rows: subs.map((s) => [s.msisdn, s.kycName ?? "–", s.shop ? `${s.shop.name}${s.shop.verified ? "" : " (not verified)"}` : s.bulk || s.dlt ? "Enterprise desk" : "–", s.activatedAt ? day(s.activatedAt) : "–",
      [s.swaps?.length ? `SIM swapped ${when(s.swaps.at(-1)!.at)}` : "", s.police ? `police letter ${s.police.ref}` : "", s.bulk ? `company papers: ${s.bulk.company}` : "", s.dlt ? `registered sender ${s.dlt.header}` : "", s.forwarding ? `forwards calls to ${s.forwarding}` : ""].filter(Boolean).join("; ") || "–"]),
    flags: [
      ...[...shops.values()].filter((x) => !x.verified).map((x) => ({ text: `${x.n} SIM${x.n === 1 ? "" : "s"} from ${x.name}, a shop that is not verified.`, tone: "bad" as const })),
      ...swapped.map((s) => {
        const years = s.activatedAt ? (s.swaps!.at(-1)!.at - s.activatedAt) / (365 * DAY) : 0;
        return years >= 1 ? { text: `${s.msisdn} was swapped after ${Math.floor(years)} years with the same owner: the owner may be a victim.`, tone: "warn" as const } : { text: `${s.msisdn} was swapped on a new connection.`, tone: "bad" as const };
      }),
      ...police.map((s) => ({ text: `Police letter ${s.police!.ref} on ${s.msisdn}: ${s.police!.text}`, tone: "warn" as const })),
      ...(papers.length ? [{ text: `${papers.length} SIM${papers.length === 1 ? " is" : "s are"} on a registered business's papers.`, tone: "warn" as const }] : []),
    ],
  });

  // 5 · Towers: where the calls came from.
  const tw = st.towers.slice(0, 6).map((t) => ({ id: t, r: tower(t) }));
  pieces.push({
    key: "towers", title: PIECE_TITLE.towers, source: "Telco-A cell sites",
    summary: st.towers.length ? `Calls came through ${st.towers.length} tower${st.towers.length === 1 ? "" : "s"}${tw[0]?.r.district ? `, mostly ${tw[0].r.district}` : ""}.` : "No tower records.",
    cols: ["Tower", "Where", "Handsets seen there", "This line's calls there"],
    rows: tw.map((t) => [t.id, t.r.district ?? (t.id.startsWith("internet") ? "internet calling, no tower" : "–"), String(t.r.handsets.length), String(cr.rows.filter((r) => r.cell === t.id).length)]),
    flags: st.towers.length === 1 && !st.towers[0]!.startsWith("internet") ? [{ text: "Never moves from one tower: a fixed device, not a phone in someone's pocket.", tone: "bad" }]
      : st.towers[0]?.startsWith("internet") ? [{ text: "No tower at all: the calls came in over the internet.", tone: "bad" }]
      : st.towers.length > 3 ? [{ text: `Moves across ${st.towers.length} towers, like a phone carried around.`, tone: "warn" }] : [],
  });

  // 6 · The victims' side (alerts whose calls reached people who reported fraud), or citizen reports otherwise.
  const links = traceLinks(a);
  const paid = links.filter((l) => l.paid);
  if (a.calls.length) {
    pieces.push({
      key: "victims", title: PIECE_TITLE.victims, source: "Bank complaints matched to Telco-A call times",
      summary: `${links.length} people called; the bank's complaints show a payment after the call for some of them.`,
      cols: ["Person called", "Calls", "Call ended", "Payment", "Minutes after", "Bank case"],
      rows: links.map((l) => [l.who, String(l.calls), l.callEnd ? when(l.callEnd) : "–", l.paid ? inr(l.paid) : "no payment", l.mins !== null ? String(l.mins) : "–", l.caseId ?? "–"]),
      flags: [],
    });
  } else {
    const rep = subs.filter((s) => s.chakshu);
    pieces.push({
      key: "reports", title: PIECE_TITLE.reports, source: "Citizen reports (Chakshu, DoT)",
      summary: rep.length ? `${rep.reduce((t, s) => t + (s.chakshu ?? 0), 0)} citizen reports on ${rep.length} number${rep.length === 1 ? "" : "s"}.` : "No citizen reports on this line.",
      cols: ["Number", "Reports", "What people said"],
      rows: rep.map((s) => [s.msisdn, String(s.chakshu), s.chakshuKind ?? "–"]),
      flags: rep.some((s) => /pretend|otp|impersonat/i.test(s.chakshuKind ?? "")) ? [{ text: "People describe someone pretending to be a bank and asking for an OTP.", tone: "bad" }] : [],
    });
  }

  // The alert's counters next to the same counter worked out again from the records.
  const recompute = (label: string): { shows: string; piece: PieceKey } => {
    const l = label.toLowerCase();
    if (l.includes("sims in this handset")) return { shows: hs[0] ? `${hs[0].sims.length} SIMs in the device register` : "not in the device register", piece: "handset" };
    if (l.includes("incoming")) return { shows: `${pct(st.inRatio)} of ${st.total.toLocaleString("en-IN")} calls came in`, piece: "calls" };
    if (l.includes("different numbers a day")) return { shows: `${st.perDay} a day in the call records`, piece: "calls" };
    if (l.includes("tower")) return { shows: `${st.towers.length} tower${st.towers.length === 1 ? "" : "s"} in the call records`, piece: "towers" };
    if (l.includes("someone else's number")) return { shows: `${off.length} of ${sw.length} in the switch log`, piece: "switch" };
    if (l.includes("numbers shown")) return { shows: `${new Set(off.map((r) => norm(r.presented))).size} in the switch log`, piece: "switch" };
    if (l.includes("genuine lines")) { const r = T.routes.find((x) => x.devices.some((dv) => sw.some((w) => w.entry.includes(dv))) || x.lines.length); return { shows: r ? `${r.lines.length} registered business line${r.lines.length === 1 ? "" : "s"} share ${r.id}` : "no shared route on record", piece: "switch" }; }
    if (l.startsWith("sims activated") && subs.length > 1) {
      const at = subs.map((s) => s.activatedAt).filter((x): x is number => Boolean(x)).sort((x, y) => x - y);
      return { shows: `${at.length} SIM papers, activated ${day(at[0]!)} to ${day(at.at(-1)!)}`, piece: "papers" };
    }
    if (l.includes("swapped") || l.includes("owned for") || l.includes("owned before") || l.includes("rented") || l.includes("activated") || l.includes("registered") || l.includes("forwarding") || l.includes("first seen") || l.includes("watched shop")) {
      const me = subs.find((x) => norm(x.msisdn) === norm(a.value)) ?? subs[0];
      if (!me) return { shows: "no SIM papers on file", piece: "papers" };
      const sw0 = me.swaps?.at(-1);
      const firstCall = a.calls.length ? Math.min(...a.calls.map((c) => c.at)) : null;
      const shows = l.includes("swapped") && sw0 ? `swapped ${day(sw0.at)} at ${sw0.shop}${firstCall ? `; first call to a victim ${gapText(firstCall - sw0.at)}` : ""}`
        : (l.includes("owned for") || l.includes("owned before")) && me.activatedAt ? `on file since ${day(me.activatedAt)}${me.kycName ? ` (${me.kycName})` : ""}`
        : l.includes("forwarding") ? (me.forwarding ? `forwards calls to ${me.forwarding}` : "no forwarding on file")
        : l.includes("registered") ? (me.dlt ? `registered sender ${me.dlt.header} (${me.dlt.entity})` : me.bulk ? `company papers: ${me.bulk.company}` : "no business registration on file")
        : l.includes("watched shop") && me.shop ? `${me.shop.name}${me.shop.verified ? ", verified" : ", not verified"}`
        : me.activatedAt ? `activated ${day(me.activatedAt)}${me.shop ? ` at ${me.shop.name}` : ""}` : "no date on file";
      return { shows, piece: "papers" };
    }
    if (l.includes("report")) { const n = subs.reduce((t, s) => t + (s.chakshu ?? 0), 0); return { shows: `${n} citizen report${n === 1 ? "" : "s"} on file`, piece: "reports" }; }
    if (l.includes("victims called")) { const nums2 = new Set(a.calls.map((c) => norm(c.to))); const out2 = cr.rows.filter((r) => r.dir === "out").length; return { shows: `${nums2.size} different people in the call records${out2 ? ` (${out2} outgoing calls listed)` : ""}`, piece: "calls" }; }
    if (l.includes("average call")) return { shows: `${st.avgSec} s on average`, piece: "calls" };
    return { shows: "in the call records", piece: "calls" };
  };
  const have = new Set(pieces.map((p) => p.key));
  const claims: ClaimRow[] = a.gauges.map((g) => {
    const r = recompute(g.label);
    return { label: g.label, claim: g.text, shows: r.shows, piece: have.has(r.piece) ? r.piece : "calls", exception: !g.bad };
  }).sort((x, y) => Number(y.exception) - Number(x.exception));

  // What doesn't fit the alert, first: checks that stop a block, then the alert's own counters that look clean.
  const exceptions: Exception[] = [
    ...autoChecks(a.id).checks.filter((c) => c.verdict === "stops").map((c) => ({ text: `${c.title}: ${c.says}`, piece: "checks" as const })),
    ...claims.filter((c) => c.exception && c.claim !== "none").map((c) => ({ text: misfit(c.label, c.claim), piece: c.piece })),
  ];
  // A piece's own warning joins the list only when nothing above already sends him to that piece.
  for (const p of pieces) for (const f of p.flags.filter((x) => x.tone === "warn"))
    if (!exceptions.some((x) => x.piece === p.key)) exceptions.push({ text: f.text, piece: p.key });

  // His own count: one figure he reads off a piece himself. Never one the alert's counters already show.
  // The figure is read inside one piece only (never shown on the trace or the alert), and changes from alert to alert.
  let count: Evidence["count"], answer: number;
  const simRows = hs.flatMap((x) => x.sims.slice(0, 20));
  const owners = new Map<string, number>();
  for (const r of off.slice(0, 18)) owners.set(r.presentedBelongsTo, (owners.get(r.presentedBelongsTo) ?? 0) + 1);
  const topOwner = [...owners.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
  const shownRows = cr.rows.slice(0, 12);
  const cells = new Map<string, number>();
  for (const r of shownRows) cells.set(r.cell, (cells.get(r.cell) ?? 0) + 1);
  const topCell = [...cells.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
  if (a.kind === "IMEI" && simRows.length > 2) {
    const calls = simRows.map((x) => x.calls).sort((x, y) => y - x);
    const t = calls[Math.min(calls.length - 1, Math.floor(calls.length / 3))]!;
    count = { q: `In the handset's SIM list, how many SIMs made more than ${t} calls?`, piece: "handset", unit: "SIMs" }; answer = simRows.filter((x) => x.calls > t).length;
  } else if (topOwner && owners.size > 1) {
    count = { q: `In the switch log, how many calls showed a number that belongs to ${topOwner[0]}?`, piece: "switch", unit: "calls" }; answer = topOwner[1];
  } else if (topCell && cells.size > 1) {
    count = { q: `Of the ${shownRows.length} calls listed in the call records, how many went through tower ${topCell[0]}?`, piece: "calls", unit: "calls" }; answer = topCell[1];
  } else if (shownRows.length) {
    count = { q: `Of the ${shownRows.length} calls listed in the call records, how many lasted longer than a minute?`, piece: "calls", unit: "calls" }; answer = shownRows.filter((r) => r.seconds > 60).length;
  } else { count = { q: "How many different towers did this number's calls go through?", piece: "towers", unit: "towers" }; answer = st.towers.length; }

  // Each system's own count next to what the AI read.
  const totals: Record<PieceKey, [number, number, string]> = {
    calls: [st.total, st.total, "calls"], switch: [sw.length, sw.length, "entries"], handset: [hs.reduce((t, x) => t + x.sims.length, 0), hs.reduce((t, x) => t + x.sims.length, 0), "SIMs"],
    papers: [nums.length, subs.length, "SIM papers"], towers: [st.towers.length, st.towers.length, "towers"], victims: [links.length, links.length, "people called"], reports: [nums.length, nums.length, "numbers"],
  };
  const sources: SourceRead[] = pieces.map((p) => ({ piece: p.key, title: p.title, total: totals[p.key][0], read: totals[p.key][1], unit: totals[p.key][2] }));
  for (const x of sources) if (x.read < x.total && !exceptions.some((e) => e.piece === x.piece)) exceptions.push({ text: `${x.title}: the AI read ${x.read} of ${x.total} ${x.unit}.`, piece: x.piece });
  // The whole read window (the listed rows stop at 300; the counts above read every call).
  const window = cr.total ? `${day(Math.min(cr.from, cr.to))} – ${day(Math.max(cr.from, cr.to))}` : null;
  const out = { pieces, claims, exceptions, count, answer, sources, window };
  cache.set(a.id, out);
  return out;
}

export function alertEvidence(a: Alert): Evidence {
  const { pieces, claims, exceptions, count, sources, window } = build(a);
  return { pieces, claims, exceptions, count, sources, window };
}
/** The figure his count must match. Server only. */
export const countAnswer = (a: Alert) => build(a).answer;
export const pieceKeys = (a: Alert) => build(a).pieces.map((p) => p.key);

