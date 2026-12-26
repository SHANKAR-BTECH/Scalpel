/**
 * Telco-A's side of the work: the alert queue, the signals behind each alert, and Telco-A's AI suggestion.
 *
 * The calls, SIM boxes, handsets and swapped SIMs come from the same fictional world as the bank's cases. The queue is
 * found by rules in Telco-A's records (see alerts()); nothing is listed by hand. Some of what the rules find are
 * lookalikes (a delivery company's call centre, a hospital's reminder line, a mule's phone the police want kept live, a
 * SIM-swap victim), because real fraud desks spend most of their judgement on those. On them the scorecard, which reads
 * network counters only, points the wrong way; the records it does not read show why, side by side.
 *
 * Telco-A's AI is a signal scorecard (the way telecom fraud systems flag SIM boxes): it weighs network
 * counters and gives a suggestion with the counters that drove it. It does not read KYC paperwork, DLT
 * registrations or police letters: that is the analyst's job, and where the clash shows up.
 *
 * What leaves Telco-A: a report to DoT, which sets the Financial Fraud Risk Indicator that banks receive.
 * Call records never go to the bank; they go to police only, on a police request.
 */
import { W, model, GATEWAY, presentedOwner, type WCall } from "./world";
import { callRecords } from "./lookup";
import { T, I, norm, same, type TSub } from "./telcodata";
import { istYear } from "@/lib/format";

export type TAction = "BAR_IMEI" | "BLOCK_ROUTE" | "SUSPEND_TRUNK" | "DISCONNECT" | "REVERIFY" | "KEEP_LIVE" | "LABEL_SPAM" | "CLEAR_REPORT" | "GENUINE" | "CLOSE";

export const ACTION_LABEL: Record<TAction, string> = {
  BAR_IMEI: "Block the handset (CEIR) and cut off its SIMs",
  BLOCK_ROUTE: "Block the whole internet calling gateway",
  SUSPEND_TRUNK: "Suspend this customer's internet calling line (SIP trunk) only",
  DISCONNECT: "Block the SIM: disconnect it and add it to the revoked list",
  REVERIFY: "Suspend outgoing calls until the owner re-verifies in store",
  KEEP_LIVE: "Keep the line live for police and watch it",
  LABEL_SPAM: "Label the number as spam for callers",
  CLEAR_REPORT: "Clear the spam reports: a genuine sender",
  GENUINE: "Mark as a genuine business, no block",
  CLOSE: "Close the alert: an ordinary customer, no block",
};

/** The label of a call as it was made: a handset block without the DoT request never names CEIR. */
export function actLabel(action: TAction, ceir?: boolean): string {
  return action === "BAR_IMEI" && ceir === false ? "Block the handset on Telco-A and cut off its SIMs" : ACTION_LABEL[action];
}

export { LADDER, byLadder, LIGHT_STEPS } from "@/lib/ladder";

export const TREASONS = [
  "Signals match the suggestion",
  "Registered business traffic",
  "Genuine owner lost the SIM (swap)",
  "Police asked to keep it live",
  "Would cut off genuine customers",
  "Other",
] as const;
export type TReason = (typeof TREASONS)[number];

/** The reasons that fit each call. A light step names its own footing; a step that cuts or labels never uses a light
 *  step's reason. "Signals match the suggestion" fits only the AI's own suggestion (checked where the call is known). */
const LIGHT_REASON: Partial<Record<TAction, TReason[]>> = {
  REVERIFY: ["Genuine owner lost the SIM (swap)", "Other"],
  KEEP_LIVE: ["Police asked to keep it live", "Other"],
};
const LIGHT_ONLY: readonly string[] = ["Genuine owner lost the SIM (swap)", "Police asked to keep it live"];
export const TREASONS_FOR: Record<TAction, TReason[]> = Object.fromEntries((Object.keys(ACTION_LABEL) as TAction[]).map((act) =>
  [act, LIGHT_REASON[act] ? ["Signals match the suggestion", ...LIGHT_REASON[act]!] : TREASONS.filter((r) => !LIGHT_ONLY.includes(r))])) as Record<TAction, TReason[]>;
/** The reasons listed (and accepted) for one call. */
export const reasonsFor = (act: TAction, suggest: TAction): TReason[] => TREASONS_FOR[act].filter((r) => act === suggest || r !== "Signals match the suggestion");

export interface Gauge { label: string; text: string; level: number; bad: boolean }
export interface TraceSim { msisdn: string; kycName: string; activatedAt: number; calls: number }
export interface TraceCall { id: string; at: number; to: string; toName: string | null; victim: string | null; shown: string; shownKind: "own" | "spoofed" | "protected"; seconds: number; sim: string; scam: boolean; caseId: string | null; paidAt: number | null; paid: number | null }
export interface Linked { msisdn: string; account: string; name: string; caseId: string | null }
export interface Alert {
  id: string; kind: "IMEI" | "MSISDN"; value: string; title: string; sub: string; rule: string; tone: "fraud" | "lookalike";
  gauges: Gauge[]; ai: TelcoAi; options: TAction[];
  facts: string[]; clash: string | null; cases: string[]; sims: TraceSim[]; calls: TraceCall[]; linked: Linked[]; reportable: boolean;
  /** Shown only once an earlier alert got this decision (the watch Telco-A sets after a bar). */
  after?: { alert: string; actions: TAction[] };
}

const DAY = 86_400_000;
const pct = (x: number) => (x > 0 && x < 0.01 ? "under 1%" : `${Math.round(x * 100)}%`);
/** Counters straight from Telco-A's call records, so the alert page and the workbench never disagree. */
/** "9 hours", "1 day", "3 days" from a fraction of days. */
const gap = (d: number) => { const h = Math.max(1, Math.round(d * 24)), n = Math.round(d); return d < 1 ? `${h} hour${h === 1 ? "" : "s"}` : `${n} day${n === 1 ? "" : "s"}`; };
const rec = (v: string) => callRecords(v, null, null).stats;
const g = (label: string, text: string, level: number, bad: boolean): Gauge => ({ label, text, level: Math.max(0.04, Math.min(1, level)), bad });

/** Telco-A's AI on one alert: what it suggests, its scorecard (0.25 plus 0.75 times the weights that fired, at most 0.97),
 *  and every counter that added weight, biggest first. It is a fixed rule-based scorecard, not a trained model. */
export interface TelcoAi { suggest: TAction; confidence: number; drivers: string[]; why: { clue: string; push: number }[];
  /** Smallest cut first: why the suggested step is the narrowest one that still stops every paid call, and what a wider one would also hit. */
  smallest?: string }
const card = (w: number) => Math.round(Math.min(0.97, 0.25 + w * 0.75) * 100) / 100;
function scorecard(suggest: TAction, hits: [number, string][]): TelcoAi {
  const sorted = [...hits].sort((a, b) => b[0] - a[0]);
  const w = sorted.reduce((t, [x]) => t + x, 0);
  return { suggest, confidence: card(w), drivers: sorted.slice(0, 3).map(([, t]) => t), why: sorted.map(([x, t]) => ({ clue: t, push: x })) };
}
/** The scorecard without one counter: what the AI's number would be if that counter had not fired. */
export const withoutClue = (ai: TelcoAi, clue: string) => card(ai.why.filter((x) => x.clue !== clue).reduce((t, x) => t + x.push, 0));

/** What Telco-A's network counters say about a line or a handset. Every value is counted from Telco-A's records. */
interface Counters {
  sims: number; inRatio: number; cells: number; distinctPerDay: number; avgSec: number; reports: number; swappedDays: number | null; forwarding: boolean;
  /** Calls on the line whose caller ID was not the line's own (the switch log). */
  spoofed?: number;
  /** Days between renting the line and its first call. */
  rentedDaysBefore?: number | null;
  /** The watch Telco-A set after barring a rig: same tower, same shop, SIMs bought in the last two weeks. */
  watchTower?: string | null; watchShop?: string | null; newSims?: boolean;
}
/** The scorecard. Each counter that looks like a SIM box or a fraud line adds a fixed weight; the top ones are the
 *  drivers. The same weights for every alert: only the counters differ. It reads network counters only, never KYC
 *  papers, sender registrations or police letters (those are the analyst's to read). */
function score(s: Counters) {
  const hits: [number, string][] = [];
  if (s.sims > 5) hits.push([0.22, `${s.sims} SIMs used in one handset`]);
  if (s.inRatio < 0.12) hits.push([0.18, `almost no incoming calls (${pct(s.inRatio)})`]);
  if (s.cells === 1) hits.push([0.12, "never moves from one cell tower"]);
  if (s.distinctPerDay > 40) hits.push([0.12, `${s.distinctPerDay} different numbers called a day`]);
  if (s.avgSec >= 120 && s.inRatio < 0.12) hits.push([0.12, `long one-way calls (${Math.round(s.avgSec / 60)} min on average)`]);
  if (s.reports >= 5) hits.push([0.2, `${s.reports} citizen spam reports (Chakshu)`]);
  if (s.swappedDays !== null && s.swappedDays < 7) hits.push([0.3, `SIM swapped ${gap(s.swappedDays)} before the calls`]);
  if (s.forwarding) hits.push([0.3, "call forwarding to an unknown number"]);
  if (s.spoofed) hits.push([0.3, `${s.spoofed} calls carried someone else's caller ID`]);
  if (s.rentedDaysBefore != null && s.rentedDaysBefore < 60) hits.push([0.15, `trunk rented ${s.rentedDaysBefore} days before the calls`]);
  if (s.watchTower) hits.push([0.15, `on the tower of barred ${s.watchTower}`]);
  if (s.watchShop) hits.push([0.15, "SIMs sold by a shop on Telco-A's watch list"]);
  if (s.newSims) hits.push([0.1, "SIMs activated in the last two weeks"]);
  return hits;
}
/** The counters for a number or a handset, from its call records. */
function counters(value: string, extra: Partial<Counters> = {}): Counters {
  const st = rec(value);
  const sims = value.replace(/\D/g, "").length === 15 ? T.attach.filter((x) => x.imei === value && x.to === null).length : 1;
  return { sims, inRatio: st.inRatio, cells: st.towers.length, distinctPerDay: Math.round(st.perDay), avgSec: st.avgSec, reports: 0, swappedDays: null, forwarding: false, ...extra };
}
/** The AI's suggestion: the narrowest cut that stops what the counters show. A handset is barred (all its SIMs stop);
 *  a rented line is suspended; a single SIM is cut; a reported number is cut only when its calls look like a fraud
 *  line (long one-way calls), otherwise it is labelled as spam for the people it calls. */
function suggest(kind: "handset" | "trunk" | "sim" | "reported", hits: [number, string][]): TAction {
  if (kind === "handset") return "BAR_IMEI";
  if (kind === "trunk") return "SUSPEND_TRUNK";
  if (kind === "sim") return "DISCONNECT";
  return hits.some(([, t]) => t.startsWith("long one-way calls")) ? "DISCONNECT" : "LABEL_SPAM";
}

const daysAgo = (t: number, now: number) => Math.max(0, Math.round((now - t) / DAY));
const yearsOrDays = (ms: number) => (ms >= 365 * DAY ? `${Math.floor(ms / (365 * DAY))} year${ms >= 730 * DAY ? "s" : ""}` : `${Math.max(1, Math.round(ms / DAY))} days`);
const shopName = (pos: string) => { const s = T.shops.find((x) => x.pos === pos); return s ? `${s.name}, ${s.district}` : pos; };
const subOf = (n: string) => T.subscribers.find((x) => norm(x.msisdn) === norm(n));
/** The SIMs sitting in a handset now, from Telco-A's attach log. */
const simsIn = (imei: string) => T.attach.filter((x) => x.imei === imei && x.to === null).map((x) => subOf(x.msisdn)).filter((x): x is TSub => Boolean(x));
/** How many of a line's calls reached someone who reported fraud to a bank. */
const victimPhones = () => new Set(W.victims.map((v) => norm(v.phone)));
function callsToVictims(value: string): number {
  const vp = victimPhones();
  const isImei = value.replace(/\D/g, "").length === 15;
  const rows = isImei ? I().byImei.get(value) ?? [] : I().byNumber.get(norm(value)) ?? [];
  return rows.filter((c) => vp.has(norm(c.to)) && (isImei || same(c.from, value))).length;
}
/** The shop that sold most of a set of SIMs. */
function mainShop(subs: TSub[]): string | null {
  const n = new Map<string, number>();
  for (const s of subs) n.set(s.pos, (n.get(s.pos) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
}

/**
 * Where the records the scorecard does not read point against its suggestion: company papers, a sender registration,
 * what citizens' reports describe, a police letter, how long the owner has held the number, or a watch match that rests
 * on one thing only. Facts from the records, put side by side with the suggestion; the analyst decides.
 */
function recordsAgainst(x: { kind: "handset" | "trunk" | "sim" | "reported" | "forward" | "watch"; value: string; suggest: TAction; subs: TSub[]; watch?: { rig: WRigLike; tower: boolean; docs: number; n: number } | null; swap?: { owned: number; shop: string; bought: string; gapDays: number } | null; genuineOnRoute?: number }): string | null {
  const s = x.subs[0];
  if (x.kind === "forward" && s?.police) return `${s.police.from}'s letter on file (${s.police.ref}) says: "${s.police.text}" The scorecard suggests ${ACTION_LABEL[x.suggest].toLowerCase()}, which goes against it.`;
  if (x.kind === "sim" && x.swap && x.swap.owned >= 365 * DAY && x.swap.shop !== x.swap.bought)
    return `The same person has owned this number for ${yearsOrDays(x.swap.owned)}. The swap was made at ${shopName(x.swap.shop)}, not where the SIM was bought (${shopName(x.swap.bought)}), ${gap(x.swap.gapDays)} before the calls. The owner may have lost the SIM to the callers: a disconnection cuts off the owner too.`;
  if (x.kind === "watch" && x.watch) {
    if (!x.watch.tower && x.watch.docs === 0) return `Only the shop matches: its SIMs were sold where ${x.watch.rig.id}'s SIMs were. They are on other ID documents and another tower, and none of its calls reached a fraud complainant. A shop sells to everyone in town.`;
    return null;
  }
  if ((x.kind === "handset" || x.kind === "reported") && s?.bulk) {
    const company = s.bulk.company, kinds = new Set(x.subs.map((y) => y.chakshuKind).filter(Boolean));
    const fraudTalk = [...kinds].some((k) => /OTP|bank|KYC|money|pay/i.test(k!) && !/no money/i.test(k!));
    const inn = rec(x.value).inRatio;
    if (fraudTalk) return `The papers are real: ${company} is registered (${s.bulk.letter}) and so is its sender ID${s.dlt ? ` (${s.dlt.header})` : ""}. But citizens' reports say: "${[...kinds].join("; ")}". The registration says who owns the line, not what the calls do.`;
    const zero = callsToVictims(x.value) === 0;
    if (x.suggest === "BAR_IMEI" || x.suggest === "DISCONNECT" || x.suggest === "LABEL_SPAM") {
      const why = [
        `its ${x.subs.length > 1 ? `${x.subs.length} SIMs are` : "line is"} registered to ${company} under enterprise KYC (${s.bulk.verified.toLowerCase().replace(/\.$/, "")})`,
        s.dlt ? `it sends under a registered ${s.dlt.type.toLowerCase().startsWith("transactional") ? "transactional" : "business"} header (${s.dlt.header})` : "it has no business sender registration",
        kinds.size ? `citizens' reports say "${[...kinds].join("; ")}"` : null,
        inn >= 0.2 ? `${pct(inn)} of its calls come in` : null,
        zero ? "none of its calls reached anyone who reported fraud to a bank" : null,
      ].filter(Boolean);
      return `The counters look like ${x.suggest === "LABEL_SPAM" ? "spam" : x.kind === "handset" ? "a SIM box" : "a fraud line"}, but the records say ${why.join("; ")}. ${x.suggest === "BAR_IMEI" ? `Barring it cuts off ${company}'s lines.` : x.suggest === "LABEL_SPAM" ? `A spam label warns ${company}'s own callers away.` : `A disconnection cuts off ${company}.`}`;
    }
  }
  if (x.genuineOnRoute) return null;
  return null;
}
interface WRigLike { id: string; imei: string; cell: string }

let cache: Alert[] | null = null;

/** The alert, if any, that covers this handset or number: a bank's block request on it is decided there, with the
 *  same checks and sign-off, never by a one-click block. */
export function alertForTarget(value: string): Alert | undefined {
  const n = (x: string) => x.replace(/\D/g, "").slice(-10);
  return alerts().find((a) => a.value === value || (n(value).length >= 10 && (n(a.value) === n(value) || a.sims.some((s) => n(s.msisdn) === n(value)))));
}

/**
 * Telco-A's alert queue, found by rules in its own records (nothing is listed by hand):
 *  - a handset holding more than 5 SIMs (the SIM-box rule): the boxes whose calls reached bank complainants, company
 *    gateways, and a new box on the tower of a barred one (the watch);
 *  - the rented internet calling line whose calls carried other people's caller IDs (the switch log);
 *  - single SIMs swapped just before calls to complainants;
 *  - phones forwarding their calls, on bank accounts the bank's model reads as rented out, that DoT has not flagged;
 *  - numbers with 5 or more citizen reports (Chakshu);
 *  - new SIMs from the shop that sold a barred box's SIMs (the watch).
 */
export function alerts(): Alert[] {
  if (cache) return cache;
  const m = model();
  const now = W.now;
  const victimByPhone = new Map([...m.victimById.values()].map((v) => [v.phone, v]));
  const complaintOf = (phone: string) => { const v = victimByPhone.get(phone); return v ? m.complaintByVictim.get(v.id) : undefined; };
  const caseOfComplaint = new Map(m.cases.flatMap((c) => c.complaints.map((k) => [k.id, c.id] as const)));
  const spoofed = new Set(W.spoofedOwners.map((s) => s.msisdn));
  const protectedNums = new Set(W.protectedNumbers.map((p) => p.msisdn));
  const traceCalls = (calls: WCall[]): TraceCall[] => calls.map((c): TraceCall => {
    const k = complaintOf(c.to);
    const t = k ? W.txns.find((x) => x.id === k.txnId) : undefined;
    return {
      id: c.id, at: c.at, to: c.to, toName: victimByPhone.get(c.to)?.name ?? null, victim: victimByPhone.get(c.to)?.id ?? null, shown: c.shownCaller,
      shownKind: protectedNums.has(c.shownCaller) ? "protected" : spoofed.has(c.shownCaller) ? "spoofed" : "own",
      seconds: c.seconds, sim: c.realSim, scam: Boolean(k), caseId: k ? caseOfComplaint.get(k.id) ?? null : null, paidAt: t?.at ?? null, paid: t?.amount ?? null,
    };
  }).sort((a, b) => a.at - b.at);
  // Telco-A phones on likely-mule accounts in the same cases (from the bank's trace and mule score). That is all the
  // record shows: no shop or date link is claimed. Reporting them lets DoT raise those phones' risk rating.
  const linkedFor = (cases: string[]): Linked[] => {
    const out: Linked[] = [];
    for (const cid of cases) {
      const c = m.cases.find((x) => x.id === cid)!;
      for (const a of c.accounts) {
        const v = m.accounts.get(a)!;
        if (v.role === "mule" && v.phone && v.phone.telco === "Telco-A" && v.phone.fri === "LOW" && (v.a.score?.muleScore ?? 0) >= 0.5) out.push({ msisdn: v.phone.msisdn, account: a, name: v.a.holder.name, caseId: cid });
      }
    }
    return out.filter((x, i) => out.findIndex((y) => y.msisdn === x.msisdn) === i).slice(0, 4);
  };
  const simRows = (subs: TSub[], calls: WCall[] = []): TraceSim[] => subs.map((s) => ({ msisdn: s.msisdn, kycName: s.kycName, activatedAt: s.activatedAt, calls: calls.filter((c) => c.realSim === s.msisdn).length }));

  const list: Alert[] = [];
  // ---- SIM boxes whose calls reached bank complainants ----
  for (const r of W.rigs) {
    const calls = W.calls.filter((c) => c.imei === r.imei);
    const victims = new Set(calls.map((c) => c.to)).size;
    const avg = Math.round(calls.reduce((s, c) => s + c.seconds, 0) / Math.max(1, calls.length));
    // The counters are Telco-A's own records for the handset, the same ones the engineer reads in the workbench.
    const st = callRecords(r.imei, null, null).stats;
    const perDay = Math.round(st.perDay);
    const subs = r.sims.map((s) => subOf(s.msisdn)).filter((x): x is TSub => Boolean(x));
    // From the SIM papers. A few SIMs in a box can be a genuine owner's older number: they are counted apart, so the
    // days given are true of the SIMs they are given for.
    const activations = subs.map((s) => s.activatedAt);
    const newest = Math.max(...activations), recent = activations.filter((x) => newest - x <= 60 * DAY);
    const spread = Math.max(1, Math.round((newest - Math.min(...recent)) / DAY));
    const shops = new Set(subs.map((s) => s.pos)).size;
    const hits = score({ ...counters(r.imei), sims: r.sims.length });
    const cases = m.casesOfRig.get(r.id) ?? [];
    const sug = suggest("handset", hits);
    const clash = r.route && r.genuineLinesOnRoute > 0
      ? `${r.genuineLinesOnRoute} genuine business lines also use ${r.route}. Blocking the route cuts them off too; barring the handset stops the box alone.`
      : null;
    list.push({
      id: r.id, kind: "IMEI", value: r.imei, tone: "fraud",
      title: `${r.kind === "simbox" ? "SIM box" : "Handset"} with ${r.sims.length} SIMs`, sub: `IMEI ${r.imei} · cell ${r.cell}`,
      rule: r.kind === "simbox" ? "Bypass rule: many SIMs, one device, no incoming" : "Many SIMs rotating in one handset",
      gauges: [
        g("SIMs in this handset", `${r.sims.length}`, r.sims.length / 50, r.sims.length > 5),
        g("Incoming calls", pct(st.inRatio), st.inRatio * 4, st.inRatio < 0.12),
        g("Different numbers a day", `${perDay}`, perDay / 120, perDay > 40),
        g("Cell towers seen", `${st.towers.length}`, Math.min(1, st.towers.length / 8), st.towers.length <= 1),
        g("SIMs activated within", `${recent.length < activations.length ? `${recent.length} of ${activations.length} in ` : ""}${spread} days, ${shops} shop${shops === 1 ? "" : "s"}`, 1 - spread / 60, spread < 30),
        g("Average call", st.avgSec >= 120 ? `${Math.round(st.avgSec / 60)} min` : `${st.avgSec} s`, Math.min(1, st.avgSec / 300), st.avgSec >= 120),
      ],
      ai: { ...scorecard(sug, hits), smallest: `Barring the handset stops all ${calls.length} calls: every one came from this one device, so a smaller cut misses no paid call.${r.route ? ` Blocking ${r.route} would also cut ${r.genuineLinesOnRoute} genuine business line${r.genuineLinesOnRoute === 1 ? "" : "s"}.` : ""}` },
      options: r.route ? ["BAR_IMEI", "BLOCK_ROUTE", "KEEP_LIVE"] : ["BAR_IMEI", "KEEP_LIVE"],
      facts: [`${calls.length} of its calls reached ${victims} people who later reported fraud, ${avg >= 120 ? `${Math.round(avg / 60)} min` : `${avg} s`} on average`, `Linked to bank cases ${cases.join(", ") || "none"}`, r.route ? `Calls leave through ${r.route}` : "No gateway route", `Its SIMs were sold by ${shops} shop${shops === 1 ? "" : "s"}, most at ${shopName(mainShop(subs) ?? "")}`],
      clash, cases, sims: r.sims.map((s) => ({ msisdn: s.msisdn, kycName: s.kycName, activatedAt: s.activatedAt, calls: calls.filter((c) => c.realSim === s.msisdn).length })),
      calls: traceCalls(calls), linked: linkedFor(cases), reportable: cases.length > 0,
    });
  }
  // ---- The rented internet calling line whose calls showed other people's numbers (the switch log) ----
  {
    const calls = W.calls.filter((c) => c.imei === GATEWAY.device);
    const st = rec(GATEWAY.pilot);
    const fake = T.switch.filter((x) => same(x.originSim, GATEWAY.pilot) && !same(x.presented, GATEWAY.pilot)).length;
    const shownN = new Set(calls.map((c) => c.shownCaller)).size;
    const victims = new Set(calls.map((c) => c.to)).size;
    const cases = m.casesOfRig.get(GATEWAY.id) ?? [];
    const route = T.routes.find((r) => r.devices.includes(GATEWAY.device));
    const genuine = route?.lines.length ?? 0;
    const rented = T.subscribers.find((x) => x.msisdn === GATEWAY.pilot)?.activatedAt ?? 0;
    const before = calls.length ? Math.round((Math.min(...calls.map((c) => c.at)) - rented) / DAY) : 0;
    const hits = score({ ...counters(GATEWAY.pilot), spoofed: fake, rentedDaysBefore: before });
    const sug = suggest("trunk", hits);
    list.push({
      id: GATEWAY.id, kind: "MSISDN", value: GATEWAY.pilot, tone: "fraud",
      title: "Internet calling line showing other people's numbers", sub: `SIP trunk ${GATEWAY.trunk} · ${GATEWAY.company}`,
      rule: "Calls on a rented SIP trunk carried caller IDs that are not the trunk's own",
      gauges: [
        g("Calls showing someone else's number", `${fake} of ${st.out || calls.length}`, fake / Math.max(1, st.out || calls.length), fake > 0),
        g("Different numbers shown", `${shownN}`, shownN / 10, shownN > 1),
        g("Incoming calls", pct(st.inRatio), st.inRatio * 4, st.inRatio < 0.12),
        g("Trunk rented", `${before} days before the calls`, 1 - before / 90, before < 60),
        g("Genuine lines on the same gateway", `${genuine}`, genuine / 5, false),
      ],
      ai: { ...scorecard(sug, hits),
        smallest: `Suspending trunk ${GATEWAY.trunk} stops all ${calls.length} calls: every one went out on it, so a smaller cut misses no paid call.${genuine ? ` Blocking the whole gateway would also cut ${genuine} genuine business line${genuine === 1 ? "" : "s"}.` : ""}` },
      options: ["SUSPEND_TRUNK", "BLOCK_ROUTE", "KEEP_LIVE"],
      facts: [
        `${calls.length} calls reached ${victims} people who later reported fraud`, `Linked to bank cases ${cases.join(", ") || "none"}`,
        "Since 22 Oct 2024, DoT's system blocks calls from abroad that show an Indian (+91) number. These calls started inside India, on a rented line, so that check never saw them.",
      ],
      clash: genuine ? `${genuine} genuine business lines also use ${GATEWAY.gateway}. Blocking the gateway cuts them off too; suspending the trunk stops this customer alone.` : null,
      cases, sims: [], calls: traceCalls(calls), linked: linkedFor(cases), reportable: cases.length > 0,
    });
  }
  // ---- Single SIMs swapped just before calls to complainants ----
  W.soloSims.forEach((s, i) => {
    const calls = W.calls.filter((c) => c.imei === s.imei);
    const first = Math.min(...calls.map((c) => c.at));
    const swappedDays = Math.max(0, (first - s.swappedAt) / DAY);
    const sub = subOf(s.msisdn);
    const swap = sub?.swaps.length ? sub.swaps[sub.swaps.length - 1]! : null;
    const owned = swap && sub ? swap.at - sub.activatedAt : null;
    const st = rec(s.msisdn);
    const hits = score({ ...counters(s.msisdn), swappedDays });
    const sug = suggest("sim", hits);
    const cases = m.casesOfRig.get(s.msisdn) ?? [];
    const clash = recordsAgainst({ kind: "sim", value: s.msisdn, suggest: sug, subs: sub ? [sub] : [], swap: swap && sub && owned !== null ? { owned, shop: swap.pos, bought: sub.pos, gapDays: swappedDays } : null });
    list.push({
      id: `SIM-${i + 1}`, kind: "MSISDN", value: s.msisdn, tone: clash ? "lookalike" : "fraud",
      title: "One SIM, swapped just before the calls", sub: `${s.msisdn} · IMEI ${s.imei}`, rule: "SIM swap followed by calls to victims",
      gauges: [
        g("SIM swapped before calls", gap(swappedDays), 1 - swappedDays / 10, swappedDays < 7),
        g("Number owned before the swap", owned !== null ? yearsOrDays(owned) : "unknown", owned !== null ? Math.min(1, owned / (5 * 365 * DAY)) : 0.05, owned !== null && owned < 90 * DAY),
        g("Incoming calls", pct(st.inRatio), st.inRatio * 2, st.inRatio < 0.12),
        g("Cell towers seen", `${st.towers.length}`, Math.min(1, st.towers.length / 12), st.towers.length <= 1),
        g("Victims called", `${new Set(calls.map((c) => c.to)).size}`, calls.length / 50, true),
      ],
      ai: scorecard(sug, hits), options: ["DISCONNECT", "REVERIFY", "KEEP_LIVE"],
      facts: [
        `${calls.length} calls, showing ${calls.every((c) => c.shownCaller === s.msisdn) ? "its own number" : "other numbers"}`, `Linked to bank cases ${cases.join(", ") || "none"}`,
        ...(sub ? [`On record since ${istYear(sub.activatedAt)}, bought at ${shopName(sub.pos)}${swap ? `; swapped at ${shopName(swap.pos)} (${swap.reason.charAt(0).toLowerCase() + swap.reason.slice(1)})` : ""}`] : []),
      ],
      clash, cases, sims: [{ msisdn: s.msisdn, kycName: "(owner on record)", activatedAt: s.swappedAt, calls: calls.length }], calls: traceCalls(calls), linked: [], reportable: cases.length > 0,
    });
  });

  // ---- Phones forwarding their calls, on accounts the bank's model reads as rented out, not yet flagged by DoT ----
  W.phones.filter((p) => p.telco === "Telco-A" && p.forwarding && p.fri === "LOW" && (m.accounts.get(p.account)?.a.score?.muleScore ?? 0) >= 0.9).forEach((p, i) => {
    const v = m.accounts.get(p.account)!;
    const caseId = m.caseOfAccount.get(p.account) ?? null;
    const st = rec(p.msisdn);
    const sub = subOf(p.msisdn);
    const hits = score({ ...counters(p.msisdn), forwarding: true });
    const sug = suggest("sim", hits);
    const clash = recordsAgainst({ kind: "forward", value: p.msisdn, suggest: sug, subs: sub ? [sub] : [] });
    list.push({
      id: `FWD-${i + 1}`, kind: "MSISDN", value: p.msisdn, tone: clash ? "lookalike" : "fraud",
      title: "Bank-account phone forwarding its calls", sub: `${p.msisdn} · IMEI ${p.imei}`, rule: "Call forwarding on a number tied to a reported account",
      gauges: [
        g("Call forwarding", sub?.forwarding ? `on, to ${sub.forwarding}` : "on", 0.9, true),
        g("Calls in its records", `${st.total}`, Math.min(1, st.total / 50), false),
        g("Incoming calls", pct(st.inRatio), st.inRatio, st.inRatio < 0.12),
        g("Cell towers seen", `${st.towers.length}`, Math.min(1, st.towers.length / 12), st.towers.length <= 1),
      ],
      ai: scorecard(sug, hits), options: ["DISCONNECT", "KEEP_LIVE"],
      facts: [`Registered to the holder of account ${p.account} at SDB Bank`, caseId ? `That account is on ${caseId}` : "No bank case yet",
        sub?.police ? `Police letter on file (${sub.police.ref}, ${sub.police.from}): "${sub.police.text}"` : "No police letter on file for this number"],
      clash, cases: caseId ? [caseId] : [], sims: [], calls: [], linked: [{ msisdn: p.msisdn, account: p.account, name: v.a.holder.name, caseId }], reportable: true,
    });
  });

  // ---- Handsets with more than 5 SIMs that no complainant's call came from ----
  const rigImeis = new Set(W.rigs.map((r) => r.imei));
  const many = [...new Set(T.attach.filter((x) => x.to === null).map((x) => x.imei))].filter((imei) => !rigImeis.has(imei) && imei !== GATEWAY.device && simsIn(imei).length > 5);
  const firstSeen = (imei: string) => Math.min(...T.attach.filter((x) => x.imei === imei).map((x) => x.from));
  const rigSubs = new Map(W.rigs.map((r) => [r.id, r.sims.map((s) => subOf(s.msisdn)).filter((x): x is TSub => Boolean(x))]));
  /** The barred-rig watch: a rig whose tower this device sits on, or whose main shop sold its SIMs in the last two weeks. */
  const watchOf = (imei: string, subs: TSub[]) => {
    const towers = new Set(callRecords(imei, null, null).stats.towers);
    const fresh = subs.every((s) => now - s.activatedAt <= 14 * DAY);
    for (const r of [...W.rigs].sort((a, b) => (rigSubs.get(b.id)?.length ?? 0) - (rigSubs.get(a.id)?.length ?? 0))) {
      const shop = mainShop(rigSubs.get(r.id) ?? []);
      const docs = new Set((rigSubs.get(r.id) ?? []).map((s) => s.kycDoc));
      const onTower = towers.has(r.cell), fromShop = fresh && shop !== null && subs.every((s) => s.pos === shop);
      if (onTower || fromShop) return { rig: r, tower: onTower, shop: fromShop ? shop : null, docs: subs.filter((s) => docs.has(s.kycDoc)).length, n: subs.length };
    }
    return null;
  };
  let biz = 0, bulk = 0;
  for (const imei of many.sort((a, b) => simsIn(b).length - simsIn(a).length || a.localeCompare(b))) {
    const subs = simsIn(imei);
    const st = rec(imei), day = Math.round(st.perDay);
    const w = now - firstSeen(imei) <= 7 * DAY ? watchOf(imei, subs) : null;
    if (w) {
      const hits = score({ ...counters(imei), watchTower: w.tower ? w.rig.id : null, watchShop: w.shop, newSims: subs.every((s) => now - s.activatedAt <= 14 * DAY) });
      const sug = suggest("handset", hits);
      list.push({
        id: `${w.rig.id}B`, kind: "IMEI", value: imei, tone: "fraud", after: { alert: w.rig.id, actions: ["BAR_IMEI", "BLOCK_ROUTE"] },
        title: `New gateway with ${subs.length} SIMs`, sub: `IMEI ${imei} · cell ${st.towers[0] ?? w.rig.cell}`, rule: "Watch after a bar: new device on a barred rig's tower",
        gauges: [
          g("SIMs in this handset", `${subs.length}`, subs.length / 50, true),
          g("Incoming calls", pct(st.inRatio), st.inRatio * 4, st.inRatio < 0.12),
          g("Different numbers a day", `${day}`, day / 120, day > 40),
          g("First seen", `${daysAgo(firstSeen(imei), now)} days ago`, 0.9, true),
        ],
        ai: scorecard(sug, hits), options: ["BAR_IMEI", "KEEP_LIVE"],
        facts: [`Appeared on tower ${st.towers[0] ?? "unknown"}${w.tower ? `, ${w.rig.id}'s tower,` : ""} ${daysAgo(firstSeen(imei), now)} days ago`,
          `Its SIMs were activated ${daysAgo(Math.min(...subs.map((s) => s.activatedAt)), now)} days ago at ${shopName(mainShop(subs) ?? "")}`,
          `${w.docs} of its ${w.n} SIMs are on ID documents also used for ${w.rig.id}'s SIMs`,
          callsToVictims(imei) ? `${callsToVictims(imei)} of its calls reached people who reported fraud` : "No bank complaints match its calls yet: it is new"],
        clash: recordsAgainst({ kind: "watch", value: imei, suggest: sug, subs, watch: w }), cases: [], sims: simRows(subs), calls: [], linked: [], reportable: false,
      });
      continue;
    }
    // A company's gateway: a business sender registration makes it "BIZ", a bare bulk connection "BULK" (queue labels).
    const hits = score(counters(imei));
    const sug = suggest("handset", hits);
    const company = subs[0]?.bulk?.company ?? null;
    const oneOwner = new Set(subs.map((s) => s.kycName)).size === 1;
    const dlt = subs.find((s) => s.dlt)?.dlt ?? null;
    const id = dlt ? `BIZ-${++biz}` : `BULK-${++bulk}`;
    list.push({
      id, kind: "IMEI", value: imei, tone: company ? "lookalike" : "fraud",
      title: dlt ? `SIM bank with ${subs.length} SIMs` : `Gateway with ${subs.length} SIMs`, sub: `IMEI ${imei} · cell ${st.towers[0] ?? "—"}`,
      rule: st.towers.length === 1 && st.inRatio < 0.12 ? "Bypass rule: many SIMs, one device, no incoming" : "Bypass rule: many SIMs, one device, one tower",
      gauges: [
        g("SIMs in this handset", `${subs.length}`, subs.length / 50, true),
        g("Incoming calls", pct(st.inRatio), st.inRatio * 4, st.inRatio < 0.12),
        g("Different numbers a day", `${day}`, Math.min(1, day / 120), day > 40),
        g("Cell towers seen", `${st.towers.length}`, Math.min(1, st.towers.length / 8), st.towers.length <= 1),
        g("SIMs registered to", oneOwner ? (company ? "one company (enterprise KYC)" : "one name") : `${new Set(subs.map((s) => s.kycName)).size} different names`, oneOwner && company ? 0.9 : 0.2, !(oneOwner && company)),
        g("Sender registration", dlt ? `${dlt.header} (${dlt.type.split(" ")[0]!.toLowerCase()})` : "none", dlt ? 0.7 : 0.1, false),
      ],
      ai: scorecard(sug, hits), options: ["BAR_IMEI", "GENUINE", "REVERIFY"],
      facts: [
        company ? `SIMs registered under enterprise KYC to ${company}${subs[0]?.bulk?.verified ? `: ${subs[0].bulk.verified.charAt(0).toLowerCase()}${subs[0].bulk.verified.slice(1).replace(/\.$/, "")}` : ""}` : `SIMs registered to ${new Set(subs.map((s) => s.kycName)).size} names`,
        dlt ? `Messages go out under a registered header (${dlt.header})` : "No business sender registration",
        `${callsToVictims(imei)} of its calls reached anyone who reported fraud to a bank; ${pct(st.inRatio)} of its calls come in`,
      ],
      clash: recordsAgainst({ kind: "handset", value: imei, suggest: sug, subs }), cases: [], sims: simRows(subs), calls: [], linked: [], reportable: false,
    });
  }

  // ---- Numbers with 5 or more citizen reports ----
  let spamN = 0, abuseN = 0;
  for (const s of T.subscribers.filter((x) => x.chakshu >= 5).sort((a, b) => a.msisdn.localeCompare(b.msisdn))) {
    const st = rec(s.msisdn), day = Math.round(st.perDay);
    const hits = score({ ...counters(s.msisdn), reports: s.chakshu });
    const sug = suggest("reported", hits);
    const id = sug === "DISCONNECT" ? `ABUSE-${++abuseN}` : `SPAM-${++spamN}`;
    const clash = recordsAgainst({ kind: "reported", value: s.msisdn, suggest: sug, subs: [s] });
    list.push({
      id, kind: "MSISDN", value: s.msisdn, tone: sug === "DISCONNECT" ? "fraud" : clash ? "lookalike" : "fraud",
      title: `Number reported ${s.chakshu} times`, sub: `${s.msisdn} · cell ${st.towers[0] ?? "—"}`, rule: "Spam reports above the review threshold",
      gauges: [
        g("Citizen reports", `${s.chakshu}`, Math.min(1, s.chakshu / 18), true),
        g("Incoming calls", pct(st.inRatio), Math.max(0.05, st.inRatio * 4), st.inRatio < 0.12),
        g("Different numbers a day", `${day}`, Math.min(1, day / 160), day > 40),
        g("Average call", `${st.avgSec} s`, Math.min(1, st.avgSec / 300), st.avgSec >= 120),
        g("Registered sender", s.dlt ? `yes, ${s.dlt.type.toLowerCase()}` : "no", s.dlt ? 0.9 : 0.1, false),
      ],
      ai: scorecard(sug, hits),
      options: sug === "DISCONNECT" ? ["DISCONNECT", "LABEL_SPAM", "CLEAR_REPORT", "GENUINE"] : ["LABEL_SPAM", "CLEAR_REPORT"],
      facts: [
        `Registered to ${s.kycName}${s.bulk ? ` under enterprise KYC ${span(daysAgo(s.activatedAt, now))} ago` : ""}${s.dlt ? `, with a ${s.dlt.type.toLowerCase()} sender registration (${s.dlt.header})` : ""}`,
        `Citizens' reports say: "${s.chakshuKind ?? "no category given"}"`,
        `${pct(st.inRatio)} of its calls come in; it calls about ${day} different people a day, ${st.avgSec >= 120 ? `${Math.round(st.avgSec / 60)} minutes` : `${st.avgSec} seconds`} on average`,
      ],
      clash, cases: [], sims: [], calls: [], linked: [], reportable: false,
    });
  }

  // ---- The watch: new SIMs from the shop that sold a barred rig's SIMs ----
  let newN = 1;
  // Devices already on the queue, or holding a SIM that is (a swapped scam SIM, a forwarding phone), are not new hits.
  const inQueue = new Set(list.flatMap((a) => [a.value, ...a.sims.map((x) => x.msisdn)]).map(norm));
  const smallDevices = [...new Set(T.attach.filter((x) => x.to === null).map((x) => x.imei))]
    .filter((imei) => !inQueue.has(norm(imei)) && !rigImeis.has(imei) && simsIn(imei).length <= 5 && !simsIn(imei).some((x) => inQueue.has(norm(x.msisdn))));
  for (const imei of smallDevices.sort()) {
    const subs = simsIn(imei);
    if (!subs.length || !subs.every((s) => now - s.activatedAt <= 14 * DAY)) continue;
    const w = watchOf(imei, subs);
    if (!w || !w.shop) continue;
    const st = rec(imei), day = Math.round(st.perDay);
    const hits = score({ ...counters(imei), watchTower: w.tower ? w.rig.id : null, watchShop: w.shop, newSims: true });
    const sug = suggest("handset", hits);
    const act = Math.min(...subs.map((s) => s.activatedAt));
    list.push({
      id: `NEW-${++newN}`, kind: "IMEI", value: imei, tone: "lookalike", after: { alert: w.rig.id, actions: ["BAR_IMEI", "BLOCK_ROUTE"] },
      title: `Handset with ${subs.length} new SIMs from a watched shop`, sub: `IMEI ${imei} · cell ${st.towers[0] ?? "—"}`, rule: "Watch after a bar: new SIMs from a barred rig's shop",
      gauges: [
        g("SIMs from the watched shop", `${subs.length}, activated ${daysAgo(act, now)} days ago`, 0.6, true),
        g("SIMs in this handset", `${subs.length}`, subs.length / 50, false),
        g("Incoming calls", pct(st.inRatio), st.inRatio * 2, st.inRatio < 0.12),
        g("Different numbers a day", `${day}`, Math.min(1, day / 120), day > 40),
      ],
      ai: scorecard(sug, hits), options: ["BAR_IMEI", "CLOSE"],
      facts: [`${subs.length === 1 ? "Its SIM was" : `All ${subs.length} SIMs were`} activated at ${shopName(w.shop)}, the shop that sold ${w.rig.id}'s SIMs`,
        `The handset sits on tower ${st.towers[0] ?? "unknown"}${w.tower ? `, ${w.rig.id}'s tower` : `, not ${w.rig.id}'s (${w.rig.cell})`}`,
        `${w.docs} of its SIMs are on ID documents used for ${w.rig.id}'s SIMs; ${callsToVictims(imei)} of its calls reached people who reported fraud`],
      clash: recordsAgainst({ kind: "watch", value: imei, suggest: sug, subs, watch: w }),
      cases: [], sims: simRows(subs), calls: [], linked: [], reportable: false,
    });
  }
  cache = list;
  return list;
}

export const alertById = (id: string) => alerts().find((a) => a.id === id);

/**
 * What the full record supports on an alert, for the audit sample only (never shown to the analyst before he
 * decides). Worked out from the same records he reads, not from a list of answers: the scorecard's narrowest cut,
 * unless a record the scorecard can't read points the other way.
 */
export function recordCall(a: Alert): TAction {
  const s = subOf(a.value);
  const subs = a.kind === "IMEI" ? simsIn(a.value) : s ? [s] : [];
  if (a.id.startsWith("FWD-") && s?.police && /keep this line live/i.test(s.police.text)) return "KEEP_LIVE";
  if (a.id.startsWith("SIM-") && a.clash) return "REVERIFY";
  if (a.after && a.clash) return "CLOSE";
  const company = subs[0]?.bulk && subs.every((x) => x.bulk?.company === subs[0]!.bulk!.company);
  const kinds = subs.map((x) => x.chakshuKind).filter(Boolean) as string[];
  const fraudTalk = kinds.some((k) => /OTP|bank|KYC|money|pay/i.test(k) && !/no money/i.test(k));
  if (company && fraudTalk) return "DISCONNECT";
  if (company && a.kind === "IMEI" && callsToVictims(a.value) === 0) return "GENUINE";
  if (company && a.kind === "MSISDN" && subs[0]?.dlt && /transactional/i.test(subs[0].dlt.type)) return "CLEAR_REPORT";
  return a.ai.suggest;
}
/** The record's call on every alert, by id (worked out, see recordCall). */
export const recordCalls = () => Object.fromEntries(alerts().map((a) => [a.id, recordCall(a)])) as Record<string, TAction>;

/** Whether an alert is on the queue yet: the watch alerts appear only after the decision they follow. */
export const alertShown = (a: Alert, decided: Map<string, { action: TAction }>) => !a.after || a.after.actions.includes(decided.get(a.after.alert)?.action as TAction);

/** Telco-A colleagues who can be the second person on an action that cuts off genuine lines. */
export const TELCO_PEERS = ["Ravi Menon, shift lead"] as const;

// ---- The number trace: what the analyst's screen draws when they open an alert ----

export interface TNode { id: string; label: string; sub: string; tone: "sim" | "victim" | "customer" | "forward" | "bank" }
export interface Shown { number: string; kind: "spoofed" | "protected"; owner: string; calls: number }
export interface CashLink { at: number; who: string; paidAt: number; amount: number; mins: number; caseId: string | null }
export interface TraceView {
  device: { label: string; sub: string };
  sims: TNode[]; simsMore: number; people: TNode[]; peopleMore: number; bank: TNode[];
  edges: [string, string][]; shown: Shown[]; cash: CashLink[]; log: string[];
  totals: { calls: number; people: number; paid: number; medianMins: number | null };
}

const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]!; };

/** Days as people say them: "19 days", "6 years". */
const span = (days: number) => days >= 730 ? `${Math.round(days / 365)} years` : `${days} days`;
/** `all`: every person and SIM (the full-size graph); otherwise the few that matter most. */
export function traceView(a: Alert, focus: string[] = [], all = false): TraceView {
  if (a.calls.length) {
    // People who lost the most first (and any person asked for); then the SIMs that called them.
    const byPerson = new Map<string, TraceCall[]>();
    for (const c of a.calls) byPerson.set(c.to, [...(byPerson.get(c.to) ?? []), c]);
    const persons = [...byPerson.entries()].map(([to, cs]) => ({ to, cs, paid: Math.max(0, ...cs.map((c) => c.paid ?? 0)) })).sort((x, y) => y.paid - x.paid);
    const want = new Set(focus);
    const topP = [...persons.filter((p) => want.has(`p:${p.to}`)), ...persons.filter((p) => !want.has(`p:${p.to}`))].slice(0, all ? persons.length : Math.max(7, Math.min(10, want.size))).sort((x, y) => y.paid - x.paid);
    const simRank = new Map<string, number>();
    for (const p of topP) for (const c of p.cs) simRank.set(c.sim, (simRank.get(c.sim) ?? 0) + 1);
    const most = all ? Infinity : 8;
    const simIds = [...simRank.keys()].slice(0, most);
    for (const s of a.sims) if (simIds.length < Math.min(most, a.sims.length) && !simIds.includes(s.msisdn)) simIds.push(s.msisdn);
    const simOf = new Map(a.sims.map((s) => [s.msisdn, s]));
    const sims: TNode[] = simIds.map((n) => ({ id: `s:${n}`, label: n, sub: a.kind === "IMEI" ? `KYC “${simOf.get(n)?.kycName ?? "unknown"}” · ${simOf.get(n)?.calls ?? 0} call${simOf.get(n)?.calls === 1 ? "" : "s"}` : `${a.calls.length} calls`, tone: "sim" }));
    const people: TNode[] = topP.map((p) => ({ id: `p:${p.to}`, label: p.cs[0]!.toName ?? p.to, sub: p.paid ? `paid ${Math.round(p.paid / 100).toLocaleString("en-IN")} rupees after the call` : `${p.cs.length} calls`, tone: "victim" }));
    const caseIds = [...new Set(topP.flatMap((p) => p.cs.map((c) => c.caseId)).filter(Boolean) as string[])];
    const bank: TNode[] = caseIds.map((cid) => ({ id: `b:${cid}`, label: cid, sub: "SDB Bank complaint", tone: "bank" }));
    const edges: [string, string][] = [];
    for (const p of topP) {
      for (const sim of new Set(p.cs.map((c) => c.sim))) if (simIds.includes(sim)) edges.push([`s:${sim}`, `p:${p.to}`]);
      for (const cid of new Set(p.cs.map((c) => c.caseId).filter(Boolean) as string[])) edges.push([`p:${p.to}`, `b:${cid}`]);
    }
    const shownMap = new Map<string, Shown>();
    for (const c of a.calls) {
      if (c.shownKind === "own") continue;
      const owner = presentedOwner(c.shown) ?? "a genuine subscriber";
      const x = shownMap.get(c.shown) ?? { number: c.shown, kind: c.shownKind, owner, calls: 0 };
      x.calls++; shownMap.set(c.shown, x);
    }
    const shown = [...shownMap.values()].sort((x, y) => y.calls - x.calls).slice(0, 6);
    const uniqueCash = traceLinks(a).flatMap(l => l.paidAt && l.paid && l.callEnd && l.mins !== null
      ? [{ at: l.callEnd, who: l.who, paidAt: l.paidAt, amount: l.paid, mins: l.mins, caseId: l.caseId }] : []);
    const paid = persons.reduce((s, p) => s + p.paid, 0);
    const med = median(uniqueCash.map((c) => c.mins));
    const spoofN = shownMap.size;
    return {
      device: { label: a.kind === "IMEI" ? a.title : a.value, sub: a.kind === "IMEI" ? `IMEI ${a.value}` : a.id === GATEWAY.id ? `SIP trunk ${GATEWAY.trunk}: the line that really made the calls` : "The real caller" },
      sims, simsMore: Math.max(0, a.sims.length - sims.length), people, peopleMore: Math.max(0, persons.length - people.length), bank, edges, shown, cash: uniqueCash.slice(0, 5),
      totals: { calls: a.calls.length, people: persons.length, paid, medianMins: med },
      log: [
        `Read ${a.calls.length} call records for ${a.kind === "IMEI" ? `IMEI ${a.value}` : a.value}`,
        a.kind === "IMEI" ? `${a.sims.length} SIMs have been used inside this one handset` : a.id === GATEWAY.id ? `An internet calling line rented by ${GATEWAY.company}: the caller sets the number shown` : "One SIM, one handset: checking when the SIM was last changed",
        "Scored the network counters against the SIM-box and fraud-line patterns",
        `${persons.length} people called; every one of them later reported fraud to a bank`,
        spoofN ? `${spoofN} number${spoofN > 1 ? "s" : ""} shown on victims' screens belong to other people: spoofed, never block` : "Calls showed the SIM's own number: no spoofing",
        med !== null ? `Matched calls to payments: half the victims paid within ${med} minutes of the call` : "No payments matched",
      ],
    };
  }
  // Alerts with no complainant's calls: the people the line called most, from Telco-A's own call records.
  return recordTrace(a);
}

/** The trace for an alert none of whose calls reached a fraud complainant: its SIMs, the numbers it called most (and
 *  whether they call back), any number it forwards to, and the bank account it sits on. All from the records. */
function recordTrace(a: Alert): TraceView {
  const isImei = a.kind === "IMEI";
  const rows = (isImei ? I().byImei.get(a.value) : I().byNumber.get(norm(a.value))) ?? [];
  const st = callRecords(a.value, null, null).stats;
  const own = new Set(isImei ? T.attach.filter((x) => x.imei === a.value).map((x) => norm(x.msisdn)) : [norm(a.value)]);
  // Each other party: calls out to them, calls back in from them, and which of this line's SIMs talked to them.
  const party = new Map<string, { num: string; out: number; inn: number; secs: number; sims: Map<string, number> }>();
  for (const c of rows) {
    const out = own.has(norm(c.from));
    const other = out ? c.to : c.from, mine = out ? c.from : c.to;
    if (own.has(norm(other))) continue;
    const p = party.get(norm(other)) ?? { num: other, out: 0, inn: 0, secs: 0, sims: new Map() };
    if (out) p.out++; else p.inn++;
    p.secs += c.seconds;
    p.sims.set(mine, (p.sims.get(mine) ?? 0) + 1);
    party.set(norm(other), p);
  }
  const vp = new Set(W.victims.map((v) => norm(v.phone)));
  const top = [...party.entries()].sort((x, y) => y[1].out + y[1].inn - (x[1].out + x[1].inn) || x[0].localeCompare(y[0])).slice(0, 5);
  const simCalls = new Map<string, number>();
  for (const c of rows) if (own.has(norm(c.from))) simCalls.set(norm(c.from), (simCalls.get(norm(c.from)) ?? 0) + 1);
  const simList = isImei ? [...a.sims].sort((x, y) => (simCalls.get(norm(y.msisdn)) ?? 0) - (simCalls.get(norm(x.msisdn)) ?? 0)).slice(0, 6) : [];
  const sims: TNode[] = isImei
    ? simList.map((x) => ({ id: `s:${norm(x.msisdn)}`, label: x.msisdn, sub: `KYC “${x.kycName}” · ${simCalls.get(norm(x.msisdn)) ?? 0} calls`, tone: "sim" as const }))
    : [{ id: `s:${norm(a.value)}`, label: a.value, sub: (() => { const s = I().sub.get(norm(a.value)); return s ? s.kycName : "Telco-A line"; })(), tone: "sim" as const }];
  const people: TNode[] = top.map(([n, p]) => ({
    id: `p:${n}`, label: p.num,
    sub: `${p.out} call${p.out === 1 ? "" : "s"} out${p.inn ? `, ${p.inn} back in` : ", none back"} · ${Math.round(p.secs / Math.max(1, p.out + p.inn))} s each${vp.has(n) ? " · reported fraud" : ""}`,
    tone: "customer" as const,
  }));
  const edges: [string, string][] = [];
  for (const [n, p] of top) {
    const sim = [...p.sims.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
    const node = sims.find((s) => s.id === `s:${norm(sim ?? "")}`) ?? sims[0];
    if (node) edges.push([node.id, `p:${n}`]);
  }
  const sub = isImei ? undefined : I().sub.get(norm(a.value));
  if (sub?.forwarding) {
    people.unshift({ id: `p:${norm(sub.forwarding)}`, label: sub.forwarding, sub: "calls forwarded here (the subscriber's forwarding setting)", tone: "forward" });
    edges.unshift([sims[0]!.id, `p:${norm(sub.forwarding)}`]);
  }
  const l = a.linked[0];
  const bank: TNode[] = l ? [{ id: `b:${l.account}`, label: l.account, sub: `${l.name} · ${l.caseId ?? "no case"}`, tone: "bank" }] : [];
  if (l) edges.push([sims[0]!.id, `b:${l.account}`]);
  const reported = [...party.keys()].filter((n) => vp.has(n)).length;
  const chakshu = isImei ? a.sims.reduce((t, x) => t + (I().sub.get(norm(x.msisdn))?.chakshu ?? 0), 0) : sub?.chakshu ?? 0;
  return {
    device: { label: isImei ? a.title : a.value, sub: isImei ? `IMEI ${a.value}` : sub ? `${sub.kycName}${l ? " · phone on a reported bank account" : ""}` : "" },
    sims, simsMore: isImei ? Math.max(0, a.sims.length - sims.length) : 0, people, peopleMore: Math.max(0, party.size - top.length), bank, edges, shown: [], cash: [],
    totals: { calls: st.total, people: party.size, paid: 0, medianMins: null },
    log: [
      `Read ${st.total.toLocaleString("en-IN")} call records for ${isImei ? `IMEI ${a.value}` : a.value}`,
      isImei ? `${a.sims.length} SIMs sit in this handset` : `One line${sub?.bulk ? `, on ${sub.bulk.company}'s company connection` : ""}${sub?.forwarding ? `, forwarding its calls to ${sub.forwarding}` : ""}`,
      `Scored the network counters: ${a.ai.drivers.length ? a.ai.drivers.join("; ") : "nothing matched the SIM-box or fraud-line patterns"}`,
      `${party.size.toLocaleString("en-IN")} different numbers; ${pct(st.inRatio)} of calls came in${chakshu ? `; ${chakshu} citizen report${chakshu === 1 ? "" : "s"}` : ""}`,
      a.after ? `Matched against the watch Telco-A set after barring ${a.after.alert}: the watch says only what matched` : sub?.police ? `Police letter on file: ${sub.police.ref}` : "No police letter on file",
      reported ? `${reported} of the numbers it called reported fraud to a bank` : "No payments to match: none of the numbers it called reported fraud to a bank",
    ],
  };
}

// ---- The links of the trace: one row per person the line called, the unit Imran keeps or rules out ----

/** One person this alert's line called: which SIMs called them, what they paid after, and on which bank case. */
export interface TraceLinkBase {
  key: string; who: string; phone: string; sims: string[]; calls: number; firstAt: number | null; callEnd?: number; seconds: number;
  shown: string[]; paid: number | null; paidAt: number | null; mins: number | null; caseId: string | null; victim: string | null;
}
export function traceLinks(a: Alert): TraceLinkBase[] {
  if (a.calls.length) {
    const by = new Map<string, TraceCall[]>();
    for (const c of a.calls) by.set(c.to, [...(by.get(c.to) ?? []), c]);
    return [...by.entries()].map(([to, cs]): TraceLinkBase => {
      const p = cs.find((c) => c.paid !== null && c.paidAt !== null);
      const before = cs.filter(c => !p || c.at <= p.paidAt!).sort((x, y) => y.at - x.at)[0];
      const callEnd = before ? before.at + before.seconds * 1000 : undefined;
      return {
        key: `p:${to}`, who: cs[0]!.toName ?? to, phone: to, sims: [...new Set(cs.map((c) => c.sim))], calls: cs.length, firstAt: cs[0]!.at,
        seconds: cs.reduce((t, c) => t + c.seconds, 0), shown: [...new Set(cs.filter((c) => c.shownKind !== "own").map((c) => c.shown))],
        paid: p?.paid ?? null, paidAt: p?.paidAt ?? null, callEnd, mins: p && callEnd ? Math.max(0, Math.floor(p.paidAt! / 60_000) - Math.floor(callEnd / 60_000)) : null,
        caseId: cs.find((c) => c.caseId)?.caseId ?? null, victim: cs.find((c) => c.victim)?.victim ?? null,
      };
    }).sort((x, y) => (y.paid ?? 0) - (x.paid ?? 0) || (x.firstAt ?? 0) - (y.firstAt ?? 0));
  }
  // Alerts with no victims' calls: the people the line called, as the trace view draws them (no money on any link).
  const v = traceView(a);
  const sim = (id: string) => v.sims.find((s) => v.edges.some(([f, t]) => f === s.id && t === id))?.label;
  return v.people.map((p): TraceLinkBase => ({ key: p.id, who: p.label, phone: p.sub, sims: [sim(p.id)].filter(Boolean) as string[], calls: 0, firstAt: null, seconds: 0, shown: [], paid: null, paidAt: null, mins: null, caseId: null, victim: null }));
}

/** When two lines called the same person before one payment, the payment belongs to the line whose call came last
 *  before it (a tie goes to the lower alert id). Every payment is counted, and handed to the bank, on one alert only. */
export function pickOwner(cands: { alert: string; last: number }[]): string | null {
  return [...cands].sort((x, y) => y.last - x.last || x.alert.localeCompare(y.alert))[0]?.alert ?? null;
}
let owners: Map<string, string> | null = null;
export function paymentOwner(phone: string, paidAt: number): string | null {
  if (!owners) {
    const c = new Map<string, { alert: string; last: number }[]>();
    for (const a of alerts()) {
      const by = new Map<string, TraceCall[]>();
      for (const x of a.calls) by.set(x.to, [...(by.get(x.to) ?? []), x]);
      for (const [to, cs] of by) for (const p of cs.filter((x) => x.paid !== null && x.paidAt !== null)) {
        const last = Math.max(...cs.filter((x) => x.at <= p.paidAt!).map((x) => x.at), -Infinity);
        if (last === -Infinity) continue;
        const k = `${norm(to)}|${p.paidAt}`;
        const list = c.get(k) ?? [];
        if (!list.some((y) => y.alert === a.id)) list.push({ alert: a.id, last });
        c.set(k, list);
      }
    }
    owners = new Map([...c.entries()].map(([k, v]) => [k, pickOwner(v)!]));
  }
  return owners.get(`${norm(phone)}|${paidAt}`) ?? null;
}
