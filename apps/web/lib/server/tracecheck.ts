/**
 * The AI check on an engineer's trace. It runs on the server and reads only the pins: each pin is a reference
 * (a number, a handset, a shop…) and the facts are looked up again here, so nothing typed in the browser counts.
 * It says what the pins show, which pins don't belong to this alert, and for each possible action what evidence
 * is still missing. It never looks anything up that he didn't pin, and it never says which action is right.
 */
import { createHash } from "node:crypto";
import { alertById, ACTION_LABEL, type TAction } from "./telco";
import { T, norm, I } from "./telcodata";
import { GATEWAY } from "./world";
import { istYear } from "@/lib/format";
import { sisters, DOT_SIM_LIMIT } from "./telcogroup";
import { callRecords, subscriber, handset, shopLookup, kycDoc, switchLog, route, tower } from "./lookup";

import { PIN_KINDS, PIN_TITLE, type PinKind, type PinRef } from "@/lib/pins";
export type { PinRef };
export type Tool = "sub" | "cdr" | "imei" | "shop" | "tower" | "switch" | "route" | "doc" | "group";

/** Everything that belongs to an alert: its handset or number, the SIMs, towers, shops, ID documents and route. */
function scope(alertId: string) {
  const a = alertById(alertId);
  if (!a) return null;
  const numbers = new Set<string>(), imeis = new Set<string>(), towers = new Set<string>(), shops = new Set<string>(), docs = new Set<string>(), routes = new Set<string>();
  if (a.kind === "IMEI") imeis.add(a.value); else numbers.add(norm(a.value));
  for (const at of T.attach) {
    if (imeis.has(at.imei)) numbers.add(norm(at.msisdn));
  }
  for (const at of T.attach) if (numbers.has(norm(at.msisdn))) imeis.add(at.imei);
  if (numbers.has(norm(GATEWAY.pilot))) imeis.add(GATEWAY.device);
  for (const imei of imeis) for (const c of I().byImei.get(imei) ?? []) towers.add(c.cell);
  for (const n of numbers) for (const c of I().byNumber.get(n) ?? []) towers.add(c.cell);
  for (const n of numbers) { const s = I().sub.get(n); if (s) { shops.add(s.pos); docs.add(s.kycDoc); for (const w of s.swaps) shops.add(w.pos); } }
  for (const r of T.routes) if (r.devices.some((d) => imeis.has(d))) routes.add(r.id);
  return { a, numbers, imeis, towers, shops, docs, routes };
}

type Scope = NonNullable<ReturnType<typeof scope>>;
const CHECKS: readonly PinKind[] = ["police", "dlt", "chakshu", "swap", "forwarding", "bulk"];
export const pinKey = (p: Pick<PinRef, "kind" | "ref">) => `${p.kind}::${p.ref}`;

function belongs(p: PinRef, s: Scope): boolean {
  const key = p.ref.split("|")[0]!;
  switch (p.kind) {
    case "handset": case "sims": return s.imeis.has(key);
    case "group": case "number": case "sim": case "spoof": case "police": case "dlt": case "chakshu": case "swap": case "forwarding": case "bulk": return s.numbers.has(norm(key));
    case "stats": return s.imeis.has(key) || s.numbers.has(norm(key));
    case "tower": return s.towers.has(key);
    case "shop": return s.shops.has(key);
    case "doc": return s.docs.has(key);
    case "route": return s.routes.has(key);
    case "call": { const c = I().calls.find((x) => x.id === key); return Boolean(c && (s.imeis.has(c.imei) || s.numbers.has(norm(c.from)) || s.numbers.has(norm(c.to)))); }
  }
}

/** Whether the record a pin points to holds that fact. For the six checks on a number (police letter, sender
 *  registration, citizen reports, swaps, forwarding, company papers) a "no" is a finding too: he can pin that the
 *  record holds nothing, and it counts as evidence (against some actions). For the rest, a "no" pin is empty. */
function holds(p: PinRef): boolean {
  const key = p.ref.split("|")[0]!;
  switch (p.kind) {
    case "handset": return handset(key).found;
    case "sims": return T.attach.some((x) => x.imei === key);
    case "number": case "sim": return subscriber(key).found;
    case "police": return Boolean(subscriber(key).police);
    case "dlt": return Boolean(subscriber(key).dlt);
    case "chakshu": return (subscriber(key).chakshu ?? 0) > 0;
    case "swap": return (subscriber(key).swaps?.length ?? 0) > 0;
    case "forwarding": return Boolean(subscriber(key).forwarding);
    case "spoof": return switchLog(key).rows.some((r) => !r.matches);
    case "stats": { const [k, f, t] = p.ref.split("|"); return callRecords(k!, f || null, t || null).stats.total > 0; }
    case "tower": return tower(key).found;
    case "shop": return shopLookup(key).found;
    case "doc": return kycDoc(key).found;
    case "route": return route(key).found;
    case "call": return I().calls.some((x) => x.id === key);
    case "group": return sisters(key).rows.length > 1;
    case "bulk": return Boolean(subscriber(key).bulk);
  }
}

/** A sign of fraud (or of innocence), worked out from his pins with the data that shows it. */
export interface TraceSignal { key: string; label: string; seen: boolean; why: string }

export interface TraceCheck {
  shows: string[]; offAlert: string[]; empty: string[]; signals: TraceSignal[]; pins: PinMeaning[];
  actions: { action: TAction; label: string; ready: boolean; missing: string[]; steps: { text: string; tool: Tool; q: string }[] }[];
}

/** What one pin says about each action: evidence for it, against it, or neither. Worked out from the record. */
export interface PinMeaning { key: string; kind: PinKind; label: string; positive: boolean; says: string; for: TAction[]; against: TAction[] }

const BLOCKS: TAction[] = ["BAR_IMEI", "BLOCK_ROUTE", "SUSPEND_TRUNK", "DISCONNECT", "LABEL_SPAM"];
const YEAR = 365 * 86_400_000;

function meaning(p: PinRef, positive: boolean): PinMeaning {
  const key = p.ref.split("|")[0]!;
  const m = (says: string, f: TAction[] = [], ag: TAction[] = []): PinMeaning => ({ key: pinKey(p), kind: p.kind, label: `${PIN_TITLE[p.kind]}: ${p.label}`, positive, says, for: f, against: ag });
  switch (p.kind) {
    case "dlt": return positive ? m("a registered business sender", ["GENUINE", "CLEAR_REPORT"], BLOCKS) : m(`no sender registration on ${key}`, [], ["GENUINE", "CLEAR_REPORT"]);
    case "bulk": return positive ? m("company papers checked at the enterprise desk", ["GENUINE"], ["BAR_IMEI", "BLOCK_ROUTE", "DISCONNECT"]) : m(`no company papers on ${key}`, [], ["GENUINE"]);
    case "police": return positive ? m("a police letter asking to keep the line live", ["KEEP_LIVE"], ["DISCONNECT", "BAR_IMEI", "REVERIFY", "BLOCK_ROUTE", "SUSPEND_TRUNK"]) : m(`no police letter on ${key}`, [], ["KEEP_LIVE"]);
    case "chakshu": {
      if (!positive) return m(`no citizen reports on ${key}`, [], ["LABEL_SPAM"]);
      const kind = subscriber(key).chakshuKind ?? "";
      return /pretend|otp|impersonat/i.test(kind) ? m(`citizen reports of a caller who ${kind.charAt(0).toLowerCase()}${kind.slice(1)}`, ["DISCONNECT", "LABEL_SPAM"], ["GENUINE", "CLEAR_REPORT"]) : m(`citizen reports (${kind.toLowerCase() || "no category"})`, ["LABEL_SPAM"]);
    }
    case "swap": {
      if (!positive) return m(`no SIM swap on ${key}`, [], ["REVERIFY"]);
      const r = subscriber(key);
      const last = r.swaps?.at(-1)?.at ?? 0;
      return r.activatedAt && last - r.activatedAt >= YEAR ? m("a long-time owner's SIM was swapped", ["REVERIFY"], ["DISCONNECT"]) : m("a SIM swap on a new connection", ["DISCONNECT", "REVERIFY"]);
    }
    case "forwarding": return positive ? m("calls forwarded to an unknown number", ["DISCONNECT", "KEEP_LIVE"]) : m(`no call forwarding on ${key}`);
    case "stats": {
      const [k, f, t] = p.ref.split("|");
      const r = callRecords(k!, f || null, t || null).stats;
      if (r.total >= 20 && r.inRatio >= 0.2) return m(`${Math.round(r.inRatio * 100)}% of calls come in: two-way traffic`, ["GENUINE", "CLOSE"], ["BAR_IMEI", "BLOCK_ROUTE", "LABEL_SPAM", "DISCONNECT"]);
      if (r.total >= 20 && r.inRatio < 0.05) return m("almost no calls come in", ["BAR_IMEI", "BLOCK_ROUTE", "SUSPEND_TRUNK", "DISCONNECT"], ["GENUINE", "CLEAR_REPORT", "CLOSE"]);
      return m("call statistics");
    }
    case "handset": {
      const h = handset(key);
      if (h.kind === "gateway" && h.sims.length > 5) return m(`a multi-SIM gateway with ${h.sims.length} SIMs`, ["BAR_IMEI", "BLOCK_ROUTE"], ["GENUINE", "CLOSE"]);
      return h.found && h.kind === "phone" && h.sims.length <= 2 ? m(`an ordinary phone with ${h.sims.length} SIM${h.sims.length === 1 ? "" : "s"}`, ["CLOSE"], ["BAR_IMEI"]) : m("the handset");
    }
    case "doc": {
      const r = kycDoc(key);
      if (r.sims.length > DOT_SIM_LIMIT) return m(`${r.sims.length} SIMs on one person's ID`, ["BAR_IMEI", "BLOCK_ROUTE"], ["GENUINE", "CLOSE"]);
      if (r.sims.length > 2) return m(`${r.sims.length} SIMs on one person's ID`, ["BAR_IMEI"], ["CLOSE"]);
      return r.found ? m(`an ID with only ${r.sims.length} SIM${r.sims.length === 1 ? "" : "s"} on it`, ["CLOSE"]) : m("the ID document");
    }
    case "route": { const r = route(key); return r.lines.length ? m(`${r.lines.length} registered business line${r.lines.length === 1 ? "" : "s"} share this gateway route`, ["SUSPEND_TRUNK"], ["BLOCK_ROUTE"]) : m("the gateway route"); }
    case "group": { const r = sisters(key); return r.overLimit ? m(`${r.docCount} SIMs on one person's ID`, ["BAR_IMEI", "BLOCK_ROUTE"], ["GENUINE", "CLOSE"]) : m("the linked SIMs"); }
    case "shop": { const r = shopLookup(key); return r.found && (!r.verified || r.docsReused.length > 0) ? m("a shop that reused ID documents or is not verified", ["BAR_IMEI", "BLOCK_ROUTE"]) : m("the shop"); }
    case "spoof": return m("calls that carried someone else's caller ID", ["SUSPEND_TRUNK", "BLOCK_ROUTE"], ["BAR_IMEI"]);
    default: return m(PIN_TITLE[p.kind].toLowerCase());
  }
}

/** The pins of a trace sorted out: what belongs to the alert, what holds, and what each one means. */
function sortPins(s: Scope, pins: PinRef[]) {
  const inScope = pins.filter((p) => belongs(p, s));
  const pos = inScope.filter((p) => holds(p));
  const neg = inScope.filter((p) => !holds(p) && CHECKS.includes(p.kind));
  const empty = inScope.filter((p) => !holds(p) && !CHECKS.includes(p.kind));
  const meanings = [...pos.map((p) => meaning(p, true)), ...neg.map((p) => meaning(p, false))];
  return { inScope, pos, neg, empty, meanings, offAlert: pins.filter((p) => !belongs(p, s)) };
}

type Need = [boolean, string, Tool, string];
/** For each action, the evidence it needs and whether these (holding, in-scope) pins provide it. */
function needs(s: Scope, inPins: PinRef[]): Record<TAction, Need[]> {
  const has = (k: PinKind) => inPins.some((p) => p.kind === k);
  const hs = inPins.filter((p) => p.kind === "handset");
  const attached = new Set(T.attach.filter((x) => s.imeis.has(x.imei)).map((x) => norm(x.msisdn)));
  const pinnedSims = new Set<string>();
  for (const p of inPins) if (p.kind === "sims") for (const x of T.attach) if (x.imei === p.ref) pinnedSims.add(norm(x.msisdn));
  for (const p of inPins) if (p.kind === "sim") pinnedSims.add(norm(p.ref));
  const st = inPins.filter((p) => p.kind === "stats").map((p) => { const [k, f, t] = p.ref.split("|"); return callRecords(k!, f || null, t || null); });
  const statsHandset = st.some((r) => r.by === "handset");
  const statsAny = st.length > 0;
  const enoughSims = attached.size <= 1 || pinnedSims.size >= Math.ceil(attached.size / 2);
  const impersonation = inPins.some((p) => p.kind === "chakshu" && /pretend|otp|impersonat/i.test(subscriber(p.ref).chakshuKind ?? ""));
  // Where each missing clue is found: the tool and what to type. The AI points the way; he still looks it up and pins it.
  const imei = s.a.kind === "IMEI" ? s.a.value : [...s.imeis][0] ?? "";
  const num = s.a.kind === "MSISDN" ? s.a.value : T.attach.find((x) => x.imei === imei)?.msisdn ?? "";
  const policeSim = (s.a.kind === "MSISDN" ? [s.a.value] : T.attach.filter((x) => x.imei === imei).map((x) => x.msisdn)).find((n) => I().sub.get(norm(n))?.police) ?? num;
  return {
    BAR_IMEI: [[hs.length > 0, "the handset (look it up and pin it)", "imei", imei], [enoughSims && pinnedSims.size > 0, "the SIMs in the handset (pin them all)", "imei", imei], [statsHandset, "call statistics for the handset", "cdr", imei], [has("tower"), "the tower it uses (click one of the handset's towers, then pin it)", "imei", imei]],
    BLOCK_ROUTE: [[has("route"), "the gateway lookup (who else uses it)", "route", GATEWAY.trunk], [has("spoof"), "the switch log (whose numbers the calls carried)", "switch", num], [statsAny, "call statistics", "cdr", imei || num]],
    SUSPEND_TRUNK: [[has("number"), "the trunk's subscriber record (who rents it)", "sub", num], [has("spoof"), "the switch log (whose numbers the calls carried)", "switch", num], [statsAny, "call statistics", "cdr", num]],
    KEEP_LIVE: [[has("police"), "a police letter asking to keep the line live", "sub", policeSim], [has("number") || hs.length > 0, "the number or handset", "sub", num]],
    DISCONNECT: [[has("number"), "the number's subscriber record", "sub", num], [statsAny, "call statistics", "cdr", num], [has("swap") || has("forwarding") || has("spoof") || impersonation, "what makes the line bad (a swap, forwarding, the switch log, or reports of what the calls were)", "sub", num]],
    REVERIFY: [[has("number"), "the number's subscriber record", "sub", num], [has("swap"), "the SIM swap history", "sub", num]],
    LABEL_SPAM: [[has("number"), "the number", "sub", num], [has("chakshu"), "the citizen reports", "sub", num], [statsAny, "call statistics", "cdr", num]],
    CLEAR_REPORT: [[has("number"), "the number", "sub", num], [has("chakshu"), "the citizen reports", "sub", num], [has("dlt"), "the business sender registration", "sub", num]],
    GENUINE: [[hs.length > 0 || has("number"), "the handset or number", "imei", imei || num], [has("dlt") || has("bulk"), "proof it is a business: the sender registration or the company papers", "sub", num], [statsAny, "call statistics (both directions)", "cdr", imei || num]],
    CLOSE: [[hs.length > 0 || has("number"), "the handset or number", "imei", imei || num], [statsAny, "call statistics (both directions)", "cdr", imei || num], [has("doc"), "the ID document on a SIM (whose ID it is, and how many SIMs it holds)", "sub", num]],
  };
}

/** Telco-A's AI drafts a trace for an alert: it pins the records its own suggestion rests on, and nothing else.
 *  It never pins who else shares a gateway, and it never runs the "before you record" checks (police letter,
 *  company papers): those stay with the engineer, who edits the draft and makes the call. */
export interface AiTraceDraft { action: TAction; label: string; pins: PinRef[]; why: string }
export function aiDraftTrace(alertId: string): AiTraceDraft | null {
  const s = scope(alertId);
  if (!s) return null;
  const action = s.a.ai.suggest;
  const imei = s.a.kind === "IMEI" ? s.a.value : [...s.imeis][0] ?? "";
  const num = s.a.kind === "MSISDN" ? s.a.value : T.attach.find((x) => x.imei === imei)?.msisdn ?? "";
  const pins: PinRef[] = [];
  const pin = (p: PinRef) => { if (belongs(p, s) && holds(p) && !pins.some((x) => pinKey(x) === pinKey(p))) pins.push(p); };
  const stats = (key: string) => {
    if (!key) return;
    const r = callRecords(key, null, null);
    pin({ kind: "stats", ref: `${key}||`, label: `${r.by} ${r.key}, all days: ${Math.round(r.stats.inRatio * 100)}% incoming, ${r.stats.perDay}/day, ${r.stats.towers.length} ${r.stats.towers.length === 1 ? "tower" : "towers"}` });
    return r;
  };
  const sub = num ? subscriber(num) : null;
  const number = () => { if (sub?.found) pin({ kind: "number", ref: sub.msisdn, label: `${sub.msisdn} · ${sub.kycName ?? ""}` }); };
  const hs = () => {
    const h = imei ? handset(imei) : null;
    if (!h?.found) return;
    pin({ kind: "handset", ref: h.imei, label: `${h.imei} · ${h.model ?? ""}` });
    if (h.sims.length > 1) pin({ kind: "sims", ref: h.imei, label: `${h.sims.length} SIMs in ${h.imei}` });
  };
  const spoof = () => { if (num) pin({ kind: "spoof", ref: num, label: `${num}: ${switchLog(num).rows.filter((x) => !x.matches).length} calls showed another number` }); };
  switch (action) {
    case "BAR_IMEI": {
      hs();
      const r = stats(imei);
      const t = r?.stats.towers[0];
      if (t) pin({ kind: "tower", ref: t, label: `${t} · ${tower(t).district ?? ""}` });
      break;
    }
    case "BLOCK_ROUTE": case "SUSPEND_TRUNK":
      if (action === "SUSPEND_TRUNK") number();
      spoof(); stats(s.a.kind === "IMEI" ? imei : num);
      break;
    default:
      number(); stats(num || imei);
      if (sub?.found) {
        if (sub.swaps?.length) pin({ kind: "swap", ref: sub.msisdn, label: `${sub.msisdn} swapped` });
        if (sub.forwarding) pin({ kind: "forwarding", ref: sub.msisdn, label: `forwards to ${sub.forwarding}` });
        if ((sub.chakshu ?? 0) > 0) pin({ kind: "chakshu", ref: sub.msisdn, label: `${sub.chakshu} reports: ${sub.chakshuKind ?? ""}` });
      }
      spoof();
  }
  return { action, label: ACTION_LABEL[action], pins,
    why: `Drafted from ${pins.length} record${pins.length === 1 ? "" : "s"} the suggestion rests on. It has not looked at who else uses a gateway or route, and it has not checked for a police letter or company papers.` };
}

export function checkTrace(alertId: string, pins: PinRef[]): TraceCheck {
  const s = scope(alertId);
  if (!s) return { shows: [], offAlert: [], empty: [], signals: [], actions: [], pins: [] };
  const sorted = sortPins(s, pins);
  const name = (p: PinRef) => `${PIN_TITLE[p.kind]} ${p.label}`;
  const offAlert = sorted.offAlert.map(name);
  const empty = sorted.empty.map(name);
  const inPins = sorted.pos;
  const shows: string[] = [];

  // Facts, recomputed from the references.
  const hs = inPins.filter((p) => p.kind === "handset").map((p) => handset(p.ref));
  for (const h of hs) if (h.found) shows.push(`Handset ${h.imei} is a ${h.model?.toLowerCase()}; ${h.sims.length} SIM${h.sims.length === 1 ? "" : "s"} have sat in it.`);
  const attached = new Set(T.attach.filter((x) => s.imeis.has(x.imei)).map((x) => norm(x.msisdn)));
  const pinnedSims = new Set<string>();
  for (const p of inPins) if (p.kind === "sims") for (const x of T.attach) if (x.imei === p.ref) pinnedSims.add(norm(x.msisdn));
  for (const p of inPins) if (p.kind === "sim") pinnedSims.add(norm(p.ref));
  const simGroups = inPins.filter((p) => p.kind === "sims").length;
  if (pinnedSims.size) shows.push(simGroups && pinnedSims.size >= attached.size ? `All ${attached.size} SIMs seen in the handset are pinned, as one clue.` : `${pinnedSims.size} SIM${pinnedSims.size === 1 ? "" : "s"} pinned${attached.size > 1 ? ` of ${attached.size} seen in the handset` : ""}.`);
  const st = inPins.filter((p) => p.kind === "stats").map((p) => { const [k, f, t] = p.ref.split("|"); return callRecords(k!, f || null, t || null); });
  for (const r of st) shows.push(`${r.stats.total} calls (${r.by} ${r.key}): ${r.stats.inRatio > 0 && r.stats.inRatio < 0.01 ? "under 1%" : `${Math.round(r.stats.inRatio * 100)}%`} incoming, ${r.stats.perDay} different numbers a day, ${r.stats.avgSec} s on average, ${r.stats.towers.length} tower${r.stats.towers.length === 1 ? "" : "s"}.`);
  for (const p of inPins.filter((x) => x.kind === "tower")) { const t = tower(p.ref); if (t.found) shows.push(`Tower ${t.id} (${t.district}).`); }
  for (const p of inPins.filter((x) => x.kind === "shop")) { const r = shopLookup(p.ref); if (r.found) shows.push(`Shop ${r.name} (${r.pos}) is ${r.verified ? "verified" : "NOT verified"}; ${r.sims.length} SIMs activated there${r.docsReused.length ? `, ${r.docsReused.length} ID document${r.docsReused.length > 1 ? "s" : ""} used more than once` : ""}.`); }
  for (const p of inPins.filter((x) => x.kind === "doc")) { const r = kycDoc(p.ref); if (r.found) shows.push(`ID document ${r.doc}: ${r.note}`); }
  for (const p of inPins.filter((x) => x.kind === "spoof")) { const r = switchLog(p.ref); if (r.found) shows.push(`Switch log for ${p.ref}: ${r.note}`); }
  for (const p of inPins.filter((x) => x.kind === "route")) { const r = route(p.ref); if (r.found) shows.push(`${r.id}: ${r.note}`); }
  const groupsF = inPins.filter((x) => x.kind === "group").map((p) => sisters(p.ref)).filter((r) => r.found);
  for (const r of groupsF) shows.push(`Linked SIMs of ${r.anchor}: ${r.note}`);
  const sub = (p: PinRef) => subscriber(p.ref);
  for (const p of inPins.filter((x) => x.kind === "police")) { const r = sub(p); if (r.police) shows.push(`Police letter ${r.police.ref} on ${r.msisdn}: ${r.police.text}`); }
  for (const p of inPins.filter((x) => x.kind === "dlt")) { const r = sub(p); if (r.dlt) shows.push(`${r.msisdn} is a registered sender (${r.dlt.header}, ${r.dlt.entity}).`); }
  for (const p of inPins.filter((x) => x.kind === "chakshu")) { const r = sub(p); shows.push(`${r.chakshu ?? 0} citizen reports on ${r.msisdn}.`); }
  for (const p of inPins.filter((x) => x.kind === "swap")) { const r = sub(p); if (r.swaps?.length) shows.push(`${r.msisdn} owned since ${istYear(r.activatedAt!)}, swapped at ${r.swaps.at(-1)!.shop}.`); }
  for (const p of inPins.filter((x) => x.kind === "forwarding")) { const r = sub(p); if (r.forwarding) shows.push(`${r.msisdn} forwards its calls to ${r.forwarding}.`); }

  for (const p of sorted.neg) shows.push(`${PIN_TITLE[p.kind]} on ${p.ref}: none on record.`);
  const need = needs(s, inPins);
  const actions = s.a.options.map((o) => {
    const left = need[o].filter(([ok]) => !ok);
    return { action: o, label: ACTION_LABEL[o], ready: left.length === 0, missing: left.map(([, t]) => t), steps: left.map(([, text, tool, q]) => ({ text, tool, q })) };
  });
  // Signs, each worked out from what he pinned. "Not pinned yet" names the lookup that would show it, never the answer.
  const hsF = hs.filter((h) => h.found);
  const shopsF = inPins.filter((p) => p.kind === "shop").map((p) => shopLookup(p.ref)).filter((r) => r.found);
  const docsF = inPins.filter((p) => p.kind === "doc").map((p) => kycDoc(p.ref)).filter((r) => r.found);
  const sig = (key: string, label: string, seen: boolean, yes: string, no: string, can: boolean): TraceSignal =>
    ({ key, label, seen, why: seen ? yes : can ? no : `Not pinned yet: ${no}` });
  const maxSims = Math.max(0, ...hsF.map((h) => h.sims.length));
  const minIn = st.length ? Math.min(...st.map((r) => r.stats.inRatio)) : 1;
  // Ten calls from one tower already say "never moves" (GW-1 has 18); twenty was too strict.
  const oneTower = st.some((r) => r.stats.total >= 10 && r.stats.towers.length === 1);
  const reused = shopsF.some((r) => r.docsReused.length > 0) || docsF.some((r) => r.sims.length > 1) || groupsF.some((r) => r.docCount > 1);
  const maxDoc = Math.max(0, ...docsF.map((r) => r.sims.length), ...groupsF.map((r) => (r.overLimit || r.docCount <= DOT_SIM_LIMIT ? r.docCount : 0)));
  const swapNo = inPins.find((p) => p.kind === "swap"), spoofNo = inPins.find((p) => p.kind === "spoof"), dltNo = inPins.find((p) => p.kind === "dlt");
  const signals: TraceSignal[] = [
    sig("many", "Many SIMs used in one device", maxSims > 5, `${maxSims} SIMs have sat in the pinned handset.`, hsF.length ? `The pinned handset holds ${maxSims} SIM${maxSims === 1 ? "" : "s"} (a phone holds 1 or 2).` : "look up the handset and pin it.", hsF.length > 0),
    sig("gateway", "The device is a multi-SIM gateway, not a phone", hsF.some((h) => h.kind === "gateway"), `The handset's first 8 digits say: ${hsF.find((h) => h.kind === "gateway")?.model ?? ""}.`, hsF.length ? `The handset is a ${hsF[0]!.model?.toLowerCase()}.` : "the handset (its first 8 digits tell the device type).", hsF.length > 0),
    sig("noin", "Almost no incoming calls", st.length > 0 && minIn < 0.05, minIn === 0 ? "None of the calls in your statistics came in; they all went out." : `Only ${minIn < 0.01 ? "under 1%" : `${Math.round(minIn * 100)}%`} of the calls in your statistics came in.`, st.length ? `${Math.round(minIn * 100)}% of calls came in, a normal share.` : "call statistics (look up call records and pin the statistics).", st.length > 0),
    sig("tower", "Never moves from one tower", oneTower, "All calls in your statistics used one tower.", st.length ? "Calls used more than one tower." : "call statistics.", st.length > 0),
    sig("batch", "SIMs bought in a batch at one shop, on reused IDs", reused, "A pinned shop or ID document shows one ID used for several SIMs.", shopsF.length + docsF.length ? "The pinned shop or document shows no reused ID." : "the shop that sold the SIMs, or the ID document on a SIM.", shopsF.length + docsF.length > 0),
    sig("limit", `One person's ID holds more than ${DOT_SIM_LIMIT} SIMs (DoT's limit)`, maxDoc > DOT_SIM_LIMIT, `A pinned ID document or linked-SIM group shows ${maxDoc} SIMs on one person's ID.`, docsF.length + groupsF.length ? `The most SIMs on one pinned ID is ${maxDoc}.` : "the ID document on a SIM, or its linked SIMs.", docsF.length + groupsF.length > 0),
    sig("spoof", "Calls carried someone else's caller ID", Boolean(spoofNo), `The switch log for ${spoofNo?.ref ?? ""} shows calls that carried another number.`, "the switch log for the number victims saw.", false),
    sig("business", "Registered business traffic", Boolean(dltNo), `${dltNo?.ref ?? ""} is a registered business sender.`, "the number's business sender registration (on the subscriber record).", false),
    sig("owner", "Long-time owner lost the SIM (swap)", Boolean(swapNo), `${swapNo?.ref ?? ""} was swapped; the owner had it for years.`, "the SIM swap history (on the subscriber record).", false),
  ];
  return { shows, offAlert, empty, signals, actions, pins: sorted.meanings };
}

/** His call, checked against his own pins: the pins he cites must give the action what it needs and must not argue
 *  against it, and every pin of his that argues against it needs an answer: another of his pins that supports it. */
export interface Challenge { kind: PinKind; text: string; done: boolean; tool: Tool; q: string }
export interface CallCheck {
  ready: boolean; missing: string[]; badCites: string[]; cited: string[]; challenge: Challenge[];
  against: { key: string; label: string; says: string; answer: string | null; options: { key: string; label: string; says: string }[] }[];
  problems: string[];
}
/** His own words: at least 6 words, at least 4 different real words, never a pin key. "ok ok ok ok" doesn't count. */
export function ownWords(t: string): boolean {
  const w = t.toLowerCase().split(/\s+/).filter(Boolean);
  const real = new Set(w.filter((x) => /^[a-z\u0900-\u097f]{3,}/.test(x)));
  return w.length >= 6 && real.size >= 4 && !t.includes("::");
}
export function checkCall(alertId: string, pins: PinRef[], action: TAction, cited: string[], answers: Record<string, string>): CallCheck {
  const s = scope(alertId);
  if (!s) return { ready: false, missing: [], badCites: [], cited: [], challenge: [], against: [], problems: ["Unknown alert."] };
  const sorted = sortPins(s, pins);
  const byKey = new Map(sorted.meanings.map((m) => [m.key, m]));
  const citedSet = new Set(cited.filter((k) => byKey.has(k)));
  // What the thing is (the handset, the number, its SIMs, tower, route) counts as it is; the evidence must be cited.
  const IDENTITY: readonly PinKind[] = ["handset", "number", "sim", "sims", "tower", "route", "call"];
  const citedPins = sorted.pos.filter((p) => citedSet.has(pinKey(p)) || IDENTITY.includes(p.kind));
  const missing = needs(s, citedPins)[action].filter(([ok]) => !ok).map(([, t]) => t);
  const badCites = [...citedSet].map((k) => byKey.get(k)!).filter((m) => m.against.includes(action)).map((m) => m.label);
  const supporters = sorted.meanings.filter((m) => m.for.includes(action));
  const verb = ACTION_LABEL[action].toLowerCase();
  // A need that only a record arguing AGAINST this call would meet (a long-time owner's SIM swap, for a disconnection)
  // is not a tick he forgot: say the record points elsewhere, and where, so the call isn't a dead end.
  const bad = (p: PinRef) => byKey.get(pinKey(p))?.against.includes(action) ?? false;
  const stillOpen = (ps: PinRef[]) => new Set(needs(s, ps)[action].filter(([ok]) => !ok).map(([, t]) => t));
  const withGood = stillOpen(sorted.pos.filter((p) => !bad(p))), withAll = stillOpen(sorted.pos);
  const contradicted = [...stillOpen(citedPins.filter((p) => !bad(p) || IDENTITY.includes(p.kind)))].filter((t) => withGood.has(t) && !withAll.has(t));
  const turning = contradicted.length ? sorted.meanings.filter((m) => m.positive && m.against.includes(action) && m.for.length > 0) : [];
  const instead = [...new Set(turning.flatMap((m) => m.for))].filter((x) => (s.a.options as TAction[]).includes(x)).map((x) => ACTION_LABEL[x].toLowerCase());
  const open = turning.length ? missing.filter((t) => !contradicted.includes(t)) : missing;
  // Own words can't lift such a record: it isn't offered as a red check to overrule.
  const against = sorted.meanings.filter((m) => m.against.includes(action) && !turning.includes(m)).map((m) => {
    const a = answers[m.key];
    // A red check is overruled only in his own words (ownWords), never by pointing at some other pin; the
    // call then goes to a second analyst. A pin key or a few letters don't count.
    const words = (a ?? "").trim();
    return { key: m.key, label: m.label, says: m.says, answer: ownWords(words) ? words.slice(0, 300) : null, options: supporters.map((x) => ({ key: x.key, label: x.label, says: x.says })) };
  });
  const challenge = challengeFor(s, sorted.inScope, action);
  const problems = [
    ...(citedSet.size === 0 ? ["Tick the pins your call rests on."] : open.length ? [`The pins you ticked don't yet give it: ${open.join("; ")}.`] : []),
    ...turning.map((m) => `The records don't support "${verb}": ${m.label} says ${m.says}. ${instead.length ? `They support: ${instead.join(", ")}.` : "Pick another step."}`),
    ...badCites.filter((l) => !turning.some((m) => m.label === l)).map((l) => `${l} argues against "${verb}", so it can't support it. Untick it.`),
    ...against.filter((x) => !x.answer).map((x) => `${x.label} says ${x.says}. To go ahead anyway, say in your own words why it doesn't change the call; a second analyst then signs it.`),
    ...challenge.filter((c) => !c.done).map((c) => `Before you record: ${c.text}`),
  ];
  return { ready: problems.length === 0, missing, badCites, cited: [...citedSet], challenge, against, problems };
}

/** The assistant's "before you record" challenge. Only on steps with real impact (anything that cuts lines, or
 *  overruling the scorecard), it names the checks he has not run that could change the call. A check counts as run
 *  once he has pinned its result, "found" or "none on record": it never says what the result will be. */
function challengeFor(s: Scope, inScope: PinRef[], action: TAction): Challenge[] {
  const high = BLOCKS.includes(action) || action === "REVERIFY" || action !== s.a.ai.suggest;
  if (!high) return [];
  const ran = (k: PinKind) => inScope.some((p) => p.kind === k);
  const nums = s.a.kind === "MSISDN" ? [s.a.value] : T.attach.filter((x) => x.imei === s.a.value).map((x) => x.msisdn);
  const q = nums[0] ?? s.a.value;
  const ask: Record<TAction, [PinKind, string][]> = {
    BAR_IMEI: [["police", "is any of its SIMs on a police letter asking to keep it live? Check one SIM's police letter and pin what you find."], ["bulk", "are its SIMs on company papers (a business's bulk connection)? Check and pin what you find."]],
    BLOCK_ROUTE: [["police", "is there a police letter on this line? Check and pin what you find."]],
    SUSPEND_TRUNK: [["police", "is there a police letter asking to keep this line live? Check and pin what you find."]],
    DISCONNECT: [["police", "is there a police letter asking to keep this line live? Check and pin what you find."], ["swap", "was the SIM swapped from a long-time owner? Check the swap history and pin what you find."]],
    REVERIFY: [["police", "is there a police letter on this line? Check and pin what you find."]],
    LABEL_SPAM: [["dlt", "is it a registered business sender? Check and pin what you find."]],
    GENUINE: [["chakshu", "what did people who reported it say the calls were? Check the citizen reports and pin what you find."]],
    CLEAR_REPORT: [["chakshu", "what did the reports say the calls were? Pin the citizen reports."]],
    CLOSE: [["chakshu", "has anyone reported these numbers? Check the citizen reports on a SIM and pin what you find."], ["police", "is either SIM on a police letter? Check and pin what you find."]],
    KEEP_LIVE: [],
  };
  return ask[action].map(([kind, text]) => ({ kind, text, done: ran(kind), tool: "sub" as Tool, q }));
}

export const traceHash = (pins: PinRef[]) => createHash("sha256").update(JSON.stringify(pins.map((p) => [p.kind, p.ref]))).digest("hex").slice(0, 16);

export function cleanPins(raw: unknown): PinRef[] {
  if (!Array.isArray(raw)) return [];
  const out: PinRef[] = [];
  for (const p of raw.slice(0, 400)) {
    if (!p || typeof p !== "object") continue;
    const { kind, ref, label } = p as Record<string, unknown>;
    if (typeof kind !== "string" || !(PIN_KINDS as readonly string[]).includes(kind) || typeof ref !== "string" || ref.length > 120) continue;
    if (out.some((x) => x.kind === kind && x.ref === ref)) continue;
    out.push({ kind: kind as PinKind, ref, label: typeof label === "string" ? label.slice(0, 160) : ref });
  }
  return out;
}

/** What his pins on a watch alert share with an earlier alert: the same ID documents, the same tower, the same
 *  shop. A link needs a shared ID document, or the tower and the shop together. A shop alone links nothing: it
 *  sells to everyone in town. Worked out only from what he pinned. */
export interface Overlap { ok: boolean; docs: string[]; towers: string[]; shops: string[]; why: string }
export function overlap(alertId: string, toId: string, pins: PinRef[]): Overlap {
  const s = scope(alertId), t = scope(toId);
  if (!s || !t) return { ok: false, docs: [], towers: [], shops: [], why: "Unknown alert." };
  const mine = pins.filter((p) => belongs(p, s) && holds(p));
  const docs = mine.filter((p) => p.kind === "doc" && t.docs.has(p.ref)).map((p) => p.ref);
  const towers = mine.filter((p) => p.kind === "tower" && t.towers.has(p.ref)).map((p) => p.ref);
  const shops = mine.filter((p) => p.kind === "shop" && t.shops.has(p.ref)).map((p) => p.ref);
  const ok = docs.length > 0 || (towers.length > 0 && shops.length > 0);
  const why = docs.length ? `${docs.length} of your pinned ID document${docs.length === 1 ? "" : "s"} ${docs.length === 1 ? "was" : "were"} also used for ${toId}'s SIMs.`
    : ok ? `Your pins put it on ${toId}'s tower and its SIMs at ${toId}'s shop.`
    : shops.length ? `Only the shop matches. A shop sells to everyone in town, so that links nothing. Pin a shared ID document, or the same tower as well.`
    : towers.length ? "Only the tower matches. Many people use one tower. Pin a shared ID document, or the same shop as well."
    : `None of your pins on this alert matches ${toId}'s ID documents, tower or shop.`;
  return { ok, docs, towers, shops, why };
}

// ---- Imran's one alert page: the checks run by themselves ----

/** One automatic check on an alert, in plain words: it stops the block (something on record argues against cutting
 *  the line), it found nothing, or it points to fraud. `red` stays true only for "stops". */
export type CheckVerdict = "stops" | "nothing" | "fraud";
export const VERDICT_LABEL: Record<CheckVerdict, string> = { stops: "Stops the block", nothing: "Nothing found", fraud: "Points to fraud" };
export interface AutoCheck { key: "police" | "papers" | "swap" | "shares"; title: string; red: boolean; verdict: CheckVerdict; says: string }

/** The four checks Telco-A runs on every alert before a person decides: a police letter, company papers (or a
 *  registered business sender), a SIM swap, and who else shares the line. Each result, found or "none on record",
 *  becomes a pin in his trace, so the decision and the DoT report rest on the same record. */
export function autoChecks(alertId: string): { pins: PinRef[]; checks: AutoCheck[] } {
  const s = scope(alertId);
  if (!s) return { pins: [], checks: [] };
  const nums = (s.a.kind === "MSISDN" ? [s.a.value] : T.attach.filter((x) => s.imeis.has(x.imei)).map((x) => x.msisdn))
    .filter((n, i, xs) => xs.findIndex((y) => norm(y) === norm(n)) === i).slice(0, 8);
  const pins: PinRef[] = [];
  const pin = (p: PinRef) => { if (belongs(p, s) && !pins.some((x) => pinKey(x) === pinKey(p))) pins.push(p); };
  for (const n of nums) {
    const r = subscriber(n);
    if (!r.found) continue;
    // Every check below reads the subscriber record, so the record itself is pinned too.
    pin({ kind: "number", ref: r.msisdn, label: `${r.msisdn} · ${r.kycName ?? ""}` });
    pin({ kind: "police", ref: r.msisdn, label: r.police ? `${r.msisdn}: police letter on file` : `${r.msisdn}: no police letter` });
    pin({ kind: "bulk", ref: r.msisdn, label: r.bulk ? `${r.msisdn}: company papers on file` : `${r.msisdn}: no company papers` });
    pin({ kind: "swap", ref: r.msisdn, label: r.swaps?.length ? `${r.msisdn} swapped` : `${r.msisdn}: no SIM swap` });
    // What people who reported it said the calls were: the assistant's "before you record" asks for it on some calls.
    pin({ kind: "chakshu", ref: r.msisdn, label: r.chakshu ? `${r.msisdn}: ${r.chakshu} citizen reports` : `${r.msisdn}: no citizen reports` });
    if (s.a.kind === "MSISDN") pin({ kind: "dlt", ref: r.msisdn, label: r.dlt ? `${r.msisdn}: registered business sender` : `${r.msisdn}: no sender registration` });
  }
  for (const id of s.routes) pin({ kind: "route", ref: id, label: `${id} · ${route(id).lines.length} other lines` });
  if (s.a.kind === "MSISDN" && sisters(s.a.value).rows.length > 1) pin({ kind: "group", ref: s.a.value, label: `linked SIMs of ${s.a.value}` });
  if (s.a.kind === "IMEI") { const h = handset(s.a.value); if (h.found) { pin({ kind: "handset", ref: h.imei, label: `${h.imei} · ${h.model ?? ""}` }); if (h.sims.length > 1) pin({ kind: "sims", ref: h.imei, label: `${h.sims.length} SIMs in ${h.imei}` }); } }

  const got = (k: PinKind) => pins.filter((p) => p.kind === k && holds(p));
  const police = got("police"), papers = [...got("bulk"), ...got("dlt")];
  const swaps = got("swap").map((p) => ({ p, m: meaning(p, true) }));
  const longOwner = swaps.filter((x) => x.m.says.startsWith("a long-time owner"));
  const routeLines = [...s.routes].reduce((t, id) => t + route(id).lines.length, 0);
  const shared = s.a.kind === "MSISDN" ? sisters(s.a.value).rows.filter((r) => r.why.includes("same ID")).length : 0;
  const v = (stops: boolean, fraud = false): Pick<AutoCheck, "red" | "verdict"> => ({ red: stops, verdict: stops ? "stops" : fraud ? "fraud" : "nothing" });
  const checks: AutoCheck[] = [
    { key: "police", title: "Police letter", ...v(police.length > 0), says: police.length ? `A police letter asks to keep ${police.map((p) => p.ref).join(", ")} live.` : `No police letter on ${nums.length} number${nums.length === 1 ? "" : "s"} checked.` },
    { key: "papers", title: "Company papers", ...v(papers.length > 0), says: papers.length ? ((refs) => `${refs.length > 3 ? `${refs.slice(0, 2).join(", ")} and ${refs.length - 2} more` : refs.join(", ")} ${refs.length === 1 ? "is" : "are"} on a registered business's papers or sender registration.`)([...new Set(papers.map((p) => p.ref))]) : "No company papers or business sender registration on file." },
    { key: "swap", title: "SIM swap", ...v(longOwner.length > 0, swaps.length > 0), says: longOwner.length ? `A long-time owner's SIM was swapped (${longOwner.map((x) => x.p.ref).join(", ")}): the owner may be a victim.` : swaps.length ? `Swapped on a new connection (${swaps.map((x) => x.p.ref).join(", ")}): nobody long-standing loses the line.` : "No SIM swap on record." },
    { key: "shares", title: "Who shares the line", ...v(routeLines > 0, shared > 0), says: routeLines ? `${routeLines} registered business line${routeLines === 1 ? "" : "s"} share the same gateway route: a route block cuts them too.` : shared ? `${shared} other SIM${shared === 1 ? " sits" : "s sit"} on the same person's ID: the hunt for linked SIMs covers ${shared === 1 ? "it" : "them"}.` : "Nobody else shares this line or handset." },
  ];
  return { pins, checks };
}
