/**
 * The mule-score model, run live on the website. Nothing about an account's score is stored: every clue is counted
 * here from the bank's own statement (the last 30 days, the window the model reads) and Telco-A's flags on the phone,
 * then weighed by the trained logistic regression (data/mule-model.json: scaler, weights and calibration, exported by
 * pipeline/scalpel_sim/product.py after training on simulated v1 worlds). Change a payment and the score changes.
 *
 * The warning signs the Gate rules read (new account, money leaves within 15 minutes, SIM swap...) are worked out here
 * too, the same way pipeline/scalpel_sim/signals.py does. A test checks this file's arithmetic against the Python
 * pipeline's own scores on the same world (test/mulemodel.test.ts).
 */
import { trace, type Signal, type TraceResult } from "@scalpel/engine";
import M from "@/data/mule-model.json";

const DAY = 86_400_000, HOUR = 3_600_000, MIN = 60_000;

/** The rows the model reads: a structural subset of the world file. */
export interface ModelWorld {
  now: number;
  accounts: { id: string; type: string; openedAt: number; kycChangedAt: number | null; opening: number }[];
  txns: { id: string; at: number; from: string; to: string; amount: number }[];
  complaints: { victim: string; txnId: string; reportedAt: number }[];
  phones: { msisdn: string; imei: string; account: string; swappedAt: number | null; forwarding: boolean; mnrl: boolean; fri: string; simboxRoute: boolean }[];
}
export interface MuleScore { muleScore: number; reasons: string[]; why: { clue: string; push: number }[] }
export type Features = Record<string, number>;

export const MODEL = M as unknown as {
  model: string; trainedOn: string; holdoutWorld: string; holdoutAuc: number; windowDays: number;
  features: string[]; classes: string[]; mean: number[]; scale: number[]; coef: number[][]; intercept: number[];
  calibration: { a: number; b: number }; means: number[];
  check: Record<string, MuleScore & { signals: string[] }>;
};

const BANK = ["ACCOUNT_AGE_LT_30D", "DWELL_LT_15M", "GE3_CASE_LINKED_SENDERS", "KYC_CHANGED_LT_30D"] as const;
const TELECOM = ["SIM_SWAP_LT_72H", "HANDSET_GT5_SIMS", "CALL_FORWARDING_ACTIVE", "MNRL_LISTED", "FRI_VERY_HIGH", "SIMBOX_ROUTE"] as const;
const SIGNAL_ORDER: readonly Signal[] = [...BANK, ...TELECOM];
const EXITS = new Set(["EXT-ATM", "EXT-CRYPTO", "EXT-GOLD"]);
const PHONE: Record<string, string> = { SIM_SWAP_LT_72H: "sim_swap", HANDSET_GT5_SIMS: "handset_farm", CALL_FORWARDING_ACTIVE: "call_forwarding", MNRL_LISTED: "mnrl", FRI_VERY_HIGH: "fri_very_high", SIMBOX_ROUTE: "simbox" };

/** The warning signs on every account at `now`, from the statements and the phone rows. */
export function computeSignals(w: ModelWorld): Map<string, Signal[]> {
  const c = w.now;
  const out = new Map<string, Set<Signal>>(w.accounts.map((a) => [a.id, new Set<Signal>()]));
  for (const a of w.accounts) {
    if (c - a.openedAt < 30 * DAY) out.get(a.id)!.add("ACCOUNT_AGE_LT_30D");
    if (a.kycChangedAt !== null && c - a.kycChangedAt >= 0 && c - a.kycChangedAt < 30 * DAY) out.get(a.id)!.add("KYC_CHANGED_LT_30D");
  }
  // Money arriving and at least half of it leaving within 15 minutes (last 30 days).
  const evs = new Map<string, [number, number, number][]>();
  const push = (k: string, e: [number, number, number]) => { const l = evs.get(k); if (l) l.push(e); else evs.set(k, [e]); };
  for (const t of w.txns) {
    if (t.at > c || t.at < c - 30 * DAY) continue;
    if (out.has(t.to)) push(t.to, [t.at, 1, t.amount]);
    if (out.has(t.from)) push(t.from, [t.at, -1, t.amount]);
  }
  for (const [a, e] of evs) {
    e.sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]);
    const fast = e.some(([at, sign, amt], i) => {
      if (sign !== 1) return false;
      let outSum = 0;
      for (const [at2, s2, amt2] of e.slice(i + 1)) { if (at2 - at > 15 * MIN) break; if (s2 === -1) outSum += amt2; }
      return outSum * 2 >= amt;
    });
    if (fast) out.get(a)!.add("DWELL_LT_15M");
  }
  // Three or more reported victims paid the account directly.
  const tx = new Map(w.txns.map((t) => [t.id, t]));
  const victims = new Map<string, Set<string>>();
  for (const k of w.complaints) {
    const t = tx.get(k.txnId);
    if (k.reportedAt <= c && t) victims.set(t.to, (victims.get(t.to) ?? new Set()).add(k.victim));
  }
  for (const [a, vs] of victims) if (out.has(a) && vs.size >= 3) out.get(a)!.add("GE3_CASE_LINKED_SENDERS");
  // Telco-A's flags on the phone registered to the account.
  const perImei = new Map<string, Set<string>>();
  for (const p of w.phones) perImei.set(p.imei, (perImei.get(p.imei) ?? new Set()).add(p.msisdn));
  for (const p of w.phones) {
    const s = out.get(p.account);
    if (!s) continue;
    if (p.swappedAt !== null && c - p.swappedAt >= 0 && c - p.swappedAt <= 72 * HOUR) s.add("SIM_SWAP_LT_72H");
    if (perImei.get(p.imei)!.size > 5) s.add("HANDSET_GT5_SIMS");
    if (p.forwarding) s.add("CALL_FORWARDING_ACTIVE");
    if (p.mnrl) s.add("MNRL_LISTED");
    if (p.fri === "VERY_HIGH") s.add("FRI_VERY_HIGH");
    if (p.simboxRoute) s.add("SIMBOX_ROUTE");
  }
  return new Map([...out].map(([a, s]) => [a, SIGNAL_ORDER.filter((x) => s.has(x))]));
}

/** The middle value (the mean of the two middle values for an even count), as Python's statistics.median. */
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k]! : (s[k - 1]! + s[k]!) / 2; };

/** The 17 clues for every account holding traced victim money, counted from the last 30 days of its statement. */
export function computeFeatures(w: ModelWorld, signals: Map<string, Signal[]>, tr: TraceResult): Map<string, Features> {
  const c = w.now;
  const traced = new Set(Object.entries(tr.accounts).filter(([, a]) => a.tainted > 0).map(([id]) => id));
  const reported = new Set(w.complaints.filter((k) => k.reportedAt <= c).map((k) => k.txnId));
  // (time, +1 credit / -1 debit, amount, other side) for each traced account, as the pipeline orders them.
  const ev = new Map<string, [number, number, number, string][]>();
  const add = (k: string, e: [number, number, number, string]) => { const l = ev.get(k); if (l) l.push(e); else ev.set(k, [e]); };
  for (const t of w.txns) {
    if (t.at > c || t.at < c - 30 * DAY) continue;
    if (traced.has(t.to)) add(t.to, [t.at, 1, t.amount, `${t.id}|${t.from}`]);
    if (traced.has(t.from)) add(t.from, [t.at, -1, t.amount, t.to]);
  }
  const out = new Map<string, Features>();
  for (const acc of w.accounts) {
    if (!traced.has(acc.id)) continue;
    const e = (ev.get(acc.id) ?? []).sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || (x[3] < y[3] ? -1 : x[3] > y[3] ? 1 : 0));
    const dwell: number[] = [];
    const senders = new Set<string>(), repSenders = new Set<string>();
    let moneyIn = 0, moneyInRep = 0, moneyOut = 0, moneyExit = 0;
    e.forEach(([at, sign, amt, other], i) => {
      if (sign === 1) {
        const cut = other.indexOf("|"), tid = other.slice(0, cut), frm = other.slice(cut + 1);
        senders.add(frm);
        moneyIn += amt;
        if (reported.has(tid)) { repSenders.add(frm); moneyInRep += amt; }
        let left = 0, gone = false;
        for (const [at2, s2, amt2] of e.slice(i + 1)) {
          if (s2 !== -1) continue;
          left += amt2;
          if (left * 2 >= amt) { dwell.push((at2 - at) / MIN); gone = true; break; }
        }
        if (!gone) dwell.push(1440);
      } else {
        moneyOut += amt;
        if (EXITS.has(other)) moneyExit += amt;
      }
    });
    const sig = new Set(signals.get(acc.id) ?? []);
    const row: Features = {
      age_days: (c - acc.openedAt) / DAY,
      days_since_kyc: acc.kycChangedAt !== null ? Math.min(365, (c - acc.kycChangedAt) / DAY) : 365,
      is_current: acc.type === "CURRENT" ? 1 : 0,
      is_salary: acc.type === "SALARY" ? 1 : 0,
      dwell_median_min: dwell.length ? Math.min(1440, median(dwell)) : 1440,
      senders: senders.size,
      reported_senders: repSenders.size,
      share_in_reported: moneyIn ? moneyInRep / moneyIn : 0,
      share_out_exits: moneyOut ? moneyExit / moneyOut : 0,
      txns_per_day: e.length / 30,
      sign_count: sig.size,
    };
    for (const [s, col] of Object.entries(PHONE)) row[col] = sig.has(s as Signal) ? 1 : 0;
    out.set(acc.id, row);
  }
  return out;
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
const z = (f: Features) => MODEL.features.map((k, j) => (f[k]! - MODEL.mean[j]!) / MODEL.scale[j]!);

/** The three class chances (mule, normal, shield), as the trained model gives them (softmax over the classes). */
export function classProbs(f: Features): Record<string, number> {
  const x = z(f);
  const logits = MODEL.coef.map((row, k) => row.reduce((s, w, j) => s + w * x[j]!, MODEL.intercept[k]!));
  const top = Math.max(...logits), ex = logits.map((l) => Math.exp(l - top)), sum = ex.reduce((s, v) => s + v, 0);
  return Object.fromEntries(MODEL.classes.map((c, k) => [c, ex[k]! / sum]));
}

/** The calibrated mule score, 0 to 1 (Platt scaling on the model's raw mule chance, as in train.py's Calibrator). */
export function muleScoreOf(f: Features): number {
  const p = Math.min(1 - 1e-6, Math.max(1e-6, classProbs(f).mule!));
  const s = sigmoid(MODEL.calibration.a * Math.log(p / (1 - p)) + MODEL.calibration.b);
  return Math.min(1, Math.max(0, s));
}

/** How much each clue pushed this account towards "mule" (exact for a linear model: weight times distance from the
 *  average account the model trained on). */
export function contributions(f: Features): number[] {
  const x = z(f), mule = MODEL.coef[MODEL.classes.indexOf("mule")]!;
  return MODEL.features.map((k, j) => (x[j]! - (MODEL.means[j]! - MODEL.mean[j]!) / MODEL.scale[j]!) * mule[j]!);
}

/** Python's fixed-point formatting: an exact half rounds to the even digit (JavaScript's toFixed rounds it up). */
export function pyFixed(x: number, d: number): string {
  const full = Math.abs(x).toFixed(Math.min(100, d + 30));
  const [, frac = ""] = full.split(".");
  if (/^50*$/.test(frac.slice(d))) {
    const trunc = full.slice(0, full.length - (frac.length - d)).replace(/\.$/, "");
    const last = Number(trunc.at(-1));
    if (last % 2 === 0) return (x < 0 ? "-" : "") + trunc;
  }
  return x.toFixed(d);
}
const n0 = (v: number) => pyFixed(v, 0);
const pc = (v: number) => `${pyFixed(v * 100, 0)}%`;

/** Each clue in plain words: [when it pushes towards a mule, when it pushes away]. Same sentences as the pipeline's
 *  scalpel_model/reasons.py, so a clue reads the same whichever side worked it out. */
const TEXT: Record<string, [(v: number) => string, (v: number) => string]> = {
  age_days: [(v) => `Account opened only ${n0(v)} days ago`, (v) => `Account has a long history (${n0(v)} days)`],
  days_since_kyc: [(v) => `Contact details changed ${n0(v)} days ago`, () => "No recent change to contact details"],
  is_current: [() => "Account type is often misused", () => "Business current account with regular trade"],
  is_salary: [() => "Account type is often misused", () => "Salary account with regular income"],
  dwell_median_min: [(v) => `Money left within ${n0(v)} minutes of arriving`, (v) => `Money usually stays a long time (${n0(v)} minutes or more)`],
  senders: [(v) => (v === 1 ? "All the money came from one sender" : `Money came from ${n0(v)} different senders`), (v) => (v === 1 ? "All the money came from one sender" : `Money came from ${n0(v)} different senders`)],
  reported_senders: [(v) => `${n0(v)} people who reported fraud paid into this account`, () => "Few or no fraud reporters paid into this account"],
  share_in_reported: [(v) => `${pc(v)} of money in came from reported fraud`, () => "Most money in is not from reported fraud"],
  share_out_exits: [(v) => `${pc(v)} of money out left as cash, crypto or gold`, () => "Little money leaves as cash, crypto or gold"],
  txns_per_day: [(v) => `Busy account (${pyFixed(v, 1)} payments a day)`, (v) => `Quiet, steady account (${pyFixed(v, 1)} payments a day)`],
  sim_swap: [() => "SIM card swapped in the last 3 days", () => "No recent SIM swap"],
  handset_farm: [() => "Phone handset shared by more than 5 SIMs", () => "Phone handset not shared"],
  call_forwarding: [() => "Call forwarding is switched on", () => "No call forwarding"],
  mnrl: [() => "Number is on the MNRL list of revoked numbers", () => "Number not on the MNRL list"],
  fri_very_high: [() => "DoT fraud-risk rating for the number is Very High", () => "DoT fraud-risk rating is not Very High"],
  simbox: [() => "Calls routed through a SIM box", () => "No SIM-box routing"],
  sign_count: [(v) => `${n0(v)} warning signs at once`, (v) => (v === 0 ? "No warning signs" : `Only ${n0(v)} warning sign${v !== 1 ? "s" : ""}`)],
};
const BINARY = new Set(["is_current", "is_salary", "sim_swap", "handset_farm", "call_forwarding", "mnrl", "fri_very_high", "simbox"]);

/** The score and its reasons for one account: three reasons that agree with the score's direction and are true of the
 *  account, and the five clues that moved it most either way (the "Why?" list). */
export function explain(f: Features): MuleScore {
  const muleScore = Math.round(muleScoreOf(f) * 1e6) / 1e6;
  const up = muleScore >= 0.5;
  const contrib = contributions(f);
  const ranked = MODEL.features.map((k, j) => [k, contrib[j]!] as const).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const reasons: string[] = [];
  for (const [k, cv] of ranked) {
    if ((cv > 0) !== up || (BINARY.has(k) && f[k]! < 0.5)) continue;
    reasons.push(TEXT[k]![up ? 0 : 1](f[k]!));
    if (reasons.length === 3) break;
  }
  const why = ranked.slice(0, 5).map(([k, cv]) => ({
    clue: TEXT[k]![BINARY.has(k) ? (f[k]! >= 0.5 ? 0 : 1) : cv > 0 ? 0 : 1](f[k]!),
    push: Math.round(cv * 1000) / 1000,
  }));
  return { muleScore, reasons, why };
}

/** Score the whole world: the signs on every account, and a score for every account holding traced victim money. */
export function scoreWorld(w: ModelWorld): { signals: Map<string, Signal[]>; scores: Map<string, MuleScore>; features: Map<string, Features> } {
  const signals = computeSignals(w);
  const tr = trace({
    opening: Object.fromEntries(w.accounts.map((a) => [a.id, a.opening])), txns: w.txns as never, asOf: w.now,
    victimTxns: Object.fromEntries(w.complaints.filter((k) => k.reportedAt <= w.now).map((k) => [k.txnId, k.victim])),
  });
  const features = computeFeatures(w, signals, tr);
  return { signals, features, scores: new Map([...features].map(([a, f]) => [a, explain(f)])) };
}
