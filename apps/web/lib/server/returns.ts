/**
 * Imran's past decisions coming back to him. A line he put on re-verify comes back when someone shows ID at a
 * shop; a company or a hospital he blocked appeals; a customer he never met reports SIMs she never bought.
 * Each item appears only after the decision it follows (Lakshmi's report comes in on its own). He re-opens the
 * record, checks what the person brought against what Telco-A holds, and restores, keeps or cuts, with reasons.
 *
 * What the record supports is worked out for the audit sample only (returnRecordOutcome) and never shown
 * before he decides.
 */
import { alertById, type TAction } from "./telco";
import { T, norm } from "./telcodata";
import { W } from "./world";
import { istYear } from "@/lib/format";

export type ReturnOutcome = "RESTORE" | "KEEP" | "DISCONNECT" | "CUT_OTHERS";
export const RETURN_LABEL: Record<ReturnOutcome, string> = {
  RESTORE: "Restore the line",
  KEEP: "Keep the block",
  DISCONNECT: "Disconnect it and add it to the revoked list",
  CUT_OTHERS: "Cut the SIMs she never bought, keep her own line",
};
/** The words for an outcome on one item: on a customer's report nothing is blocked yet, so "keep" means leave it. */
export const outcomeLabel = (rid: string, o: ReturnOutcome) => (o === "KEEP" && rid === "RET-7" ? "Leave every line as it is" : RETURN_LABEL[o]);

/** The one check each kind needs before a decision: the record Telco-A holds, looked up again now. */
export type ReturnCheckKind = "kyc" | "evidence" | "doc";
export const CHECK_LABEL: Record<ReturnCheckKind, string> = {
  kyc: "Compare with the KYC record on file",
  evidence: "Re-open the evidence your decision rests on",
  doc: "Look up every SIM on her ID document",
};

export interface ReturnItem {
  id: string; kind: "reverify" | "appeal" | "report"; title: string; number: string;
  /** Appears once this alert got one of these decisions; none means it comes in on its own. */
  after: { alert: string; actions: TAction[] } | null;
  from: string; story: string;
  /** What the person brought (for a re-verify): the name and ID shown at the shop. */
  shown: { name: string; doc: string; shop: string } | null;
  check: ReturnCheckKind; options: ReturnOutcome[];
}

const sub = (n: string) => T.subscribers.find((s) => norm(s.msisdn) === norm(n));

let cache: ReturnItem[] | null = null;
export function returnItems(): ReturnItem[] {
  if (cache) return cache;
  const out: ReturnItem[] = [];
  const s2 = alertById("SIM-2"), s1 = alertById("SIM-1");
  if (s2) {
    const r = sub(s2.value);
    if (r) out.push({
      id: "RET-1", kind: "reverify", title: "Owner came to re-verify", number: s2.value, after: { alert: "SIM-2", actions: ["REVERIFY"] },
      from: "Telco-A shop, Patna (store staff)", story: "A customer came to the counter saying their phone stopped making calls. They brought their Aadhaar card; the store scanned it and sent it to the fraud desk.",
      shown: { name: r.kycName, doc: r.kycDoc, shop: "Telco-A own store, Patna" }, check: "kyc", options: ["RESTORE", "KEEP", "DISCONNECT"],
    });
  }
  if (s1) {
    const r = sub(s1.value);
    // Someone else comes to claim the swapped line, on another person's ID: the mule's handler.
    const other = T.subscribers.find((x) => x.kycDoc.startsWith("XXXX") && x.kycName !== r?.kycName && x.pos.startsWith("POS-") && !x.swaps.length && x.chakshu === 0 && Number(norm(x.msisdn).slice(-1)) === 7);
    if (r && other) out.push({
      id: "RET-2", kind: "reverify", title: "Someone came to re-verify", number: s1.value, after: { alert: "SIM-1", actions: ["REVERIFY"] },
      from: "New Star Telecom, Nalanda (retailer)", story: "A man came to the retailer to get outgoing calls back on this number. He showed an Aadhaar card; the retailer sent the scan to the fraud desk.",
      shown: { name: other.kycName, doc: other.kycDoc, shop: "New Star Telecom, Nalanda" }, check: "kyc", options: ["RESTORE", "KEEP", "DISCONNECT"],
    });
  }
  const appeal = (id: string, alert: string, actions: TAction[], title: string, fromWho: string, story: string, options: ReturnOutcome[] = ["RESTORE", "KEEP"]) => {
    const a = alertById(alert);
    if (a) out.push({ id, kind: "appeal", title, number: a.value, after: { alert, actions }, from: fromWho, story, shown: null, check: "evidence", options });
  };
  // What a company says about its own lines comes from its papers on file: how many SIMs, which letter.
  const papers = (alert: string) => {
    const a = alertById(alert);
    const subs = a ? (a.kind === "IMEI" ? T.attach.filter((x) => x.imei === a.value).map((x) => sub(x.msisdn)) : [sub(a.value)]).filter(Boolean) : [];
    const b = subs[0]?.bulk;
    return { n: subs.length, letter: b?.letter ?? "on file" };
  };
  const words = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
  const say = (n: number) => words[n] ?? String(n);
  const cabs = papers("BULK-1"), parcel = papers("BIZ-1");
  appeal("RET-3", "BULK-1", ["BAR_IMEI", "REVERIFY"], "Metro Cabs appeals the block", "Sunil Hegde, Fleet Manager, Metro Cabs Pvt Ltd",
    `Our ${say(cabs.n)} dispatch lines went dead this morning. Drivers cannot reach the desk and riders are stranded. These SIMs are on our company papers at your enterprise desk (letter ${cabs.letter}). Please restore them.`);
  appeal("RET-4", "BIZ-1", ["BAR_IMEI", "REVERIFY"], "Swift Parcel appeals the block", "Meghna Rao, Operations Head, Swift Parcel Logistics Pvt Ltd",
    `Our delivery agents' ${parcel.n} SIMs stopped calling customers. Parcels are coming back undelivered. The SIMs are our registered business connection, and our messages go out under our registered header.`);
  appeal("RET-5", "SPAM-1", ["LABEL_SPAM"], "City Care Hospital appeals the spam label", "Dr. Anand Kulkarni, Medical Director, City Care Hospital, Pune",
    "Patients now see a spam warning when our reminder line calls, and many have missed vaccination appointments. This is our registered transactional line.");
  appeal("RET-6", "ABUSE-1", ["DISCONNECT"], "QuickRupee appeals the disconnection", "Rohit Malhotra, Director, QuickRupee Finserv Pvt Ltd",
    "We are a registered company with a registered sender ID and our papers were checked at your enterprise desk. Disconnecting our line is unfair. Restore it today or we will escalate.");
  // Lakshmi's own report, through the government portal where people see every SIM on their ID.
  // She is found in the records: the longest-held line on an ID document that also carries SIMs sold recently,
  // under other names, at another shop. The portal shows her all of them.
  const now = W.now;
  const byDoc = new Map<string, typeof T.subscribers>();
  for (const x of T.subscribers) if (x.kycDoc.startsWith("XXXX")) byDoc.set(x.kycDoc, [...(byDoc.get(x.kycDoc) ?? []), x]);
  const lak = [...byDoc.values()].map((v) => {
    const own = [...v].sort((a, b) => a.activatedAt - b.activatedAt)[0]!;
    const others = v.filter((x) => x !== own && x.kycName !== own.kycName && x.pos !== own.pos && x.activatedAt > now - 90 * 86_400_000);
    return { own, ok: others.length >= 3 && others.length === v.length - 1 && own.activatedAt < now - 3 * 365 * 86_400_000 };
  }).filter((x) => x.ok).sort((a, b) => a.own.activatedAt - b.own.activatedAt)[0]?.own;
  const years = lak ? Math.floor((now - lak.activatedAt) / (365.25 * 86_400_000)) : 0;
  if (lak) out.push({
    id: "RET-7", kind: "report", title: "\"Not my number\" report from a customer", number: lak.msisdn, after: null,
    from: `${lak.kycName}, through Sanchar Saathi ("Not my number")`,
    story: `I have only one mobile number, ${lak.msisdn}, for ${years > 1 ? `${years} years` : "years"}. The portal shows many more numbers on my Aadhaar that I never bought. Please cut those off. Do not cut my own number: my pension and bank messages come on it.`,
    shown: null, check: "doc", options: ["CUT_OTHERS", "KEEP"],
  });
  cache = out;
  return out;
}
export const returnById = (id: string) => returnItems().find((r) => r.id === id);

/** What the record supports on an item, for the audit sample only (never shown before he decides). Worked out
 *  from the same record he re-opens, not from a list of answers: an ID shown at the shop either matches the KYC
 *  on file or it doesn't; an appeal stands on company papers or a registered transactional sender unless citizens
 *  report the line for fraud talk; a customer's own report cuts the SIMs on her ID sold to other names. */
export function returnRecordOutcome(r: ReturnItem): ReturnOutcome {
  const rec = sub(r.number) ?? sub(T.attach.find((x) => x.imei === r.number)?.msisdn ?? "-");
  if (r.check === "kyc") return rec && r.shown && rec.kycDoc === r.shown.doc && rec.kycName === r.shown.name ? "RESTORE" : "DISCONNECT";
  if (r.check === "doc") {
    const others = T.subscribers.filter((s) => rec && s.kycDoc === rec.kycDoc && s.kycName !== rec.kycName);
    return others.length ? "CUT_OTHERS" : "KEEP";
  }
  const a = r.after ? alertById(r.after.alert) : undefined;
  const subs = (a?.kind === "IMEI" ? T.attach.filter((x) => x.imei === a.value).map((x) => sub(x.msisdn)) : [rec]).filter(Boolean);
  const fraudTalk = subs.some((x) => x!.chakshu > 0 && /OTP|bank|KYC|money|pay/i.test(x!.chakshuKind ?? "") && !/no money/i.test(x!.chakshuKind ?? ""));
  if (fraudTalk) return "KEEP";
  const papers = subs.length > 0 && subs.every((x) => x!.bulk);
  const transactional = Boolean(rec?.dlt && /transactional/i.test(rec.dlt.type));
  return papers || transactional ? "RESTORE" : "KEEP";
}

/** Whether an item is on his desk: it follows one of his decisions (or comes in on its own). */
export const returnShown = (r: ReturnItem, decided: Map<string, { action: TAction }>) => !r.after || r.after.actions.includes(decided.get(r.after.alert)?.action as TAction);

/** One line of facts already on record: where the last swap was done, where the line usually connects, and where this
 *  request came from. No rule and no outcome: he makes the comparison. */
function whereLine(rec: NonNullable<ReturnType<typeof sub>>, store: string): string | null {
  const swap = rec.swaps.at(-1);
  if (!swap) return null;
  const shop = T.shops.find((x) => x.pos === swap.pos);
  const district = new Map(T.towers.map((t) => [t.id, t.district]));
  const seen = new Map<string, number>();
  for (const c of T.cdr) if (norm(c.from) === norm(rec.msisdn) && c.at < swap.at) { const k = district.get(c.cell); if (k) seen.set(k, (seen.get(k) ?? 0) + 1); }
  const usual = [...seen.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return [`Swapped at ${shop ? `${shop.name}, ${shop.district}` : swap.pos}`, usual ? `usual towers ${usual}` : "", store ? `this request: ${store}` : ""].filter(Boolean).join(" · ");
}

/** The record looked up again for the check he runs. Facts only, side by side; he makes the comparison. */
export function returnCheck(r: ReturnItem): { lines: string[]; sims?: { msisdn: string; kycName: string; pos: string; at: number }[] } {
  const rec = sub(r.number) ?? sub(T.attach.find((x) => x.imei === r.number)?.msisdn ?? "-");
  if (r.check === "kyc") {
    return { lines: [
      `On file for ${r.number}: ${rec?.kycName ?? "no record"}, ID ${rec?.kycDoc ?? "none"}, connected since ${rec ? istYear(rec.activatedAt) : "unknown"}.`,
      `Shown at the shop: ${r.shown?.name}, ID ${r.shown?.doc}.`,
      ...(rec ? [whereLine(rec, r.shown?.shop ?? "")].filter(Boolean) as string[] : []),
    ] };
  }
  if (r.check === "doc") {
    const sims = T.subscribers.filter((s) => rec && s.kycDoc === rec.kycDoc).map((s) => ({ msisdn: s.msisdn, kycName: s.kycName, pos: s.pos, at: s.activatedAt }));
    return { lines: [`${sims.length} SIMs on ID ${rec?.kycDoc ?? ""}, under ${new Set(sims.map((s) => s.kycName)).size} names.`], sims };
  }
  const b = rec?.bulk, c = rec?.chakshu ?? 0;
  return { lines: [
    `Company papers on file: ${b ? `${b.company}, checked at the enterprise desk (${b.letter})` : "none"}.`,
    `Business sender registration: ${rec?.dlt ? `${rec.dlt.header} (${rec.dlt.type})` : "none"}.`,
    `Citizen reports: ${c ? `${c}, "${rec?.chakshuKind ?? "no category"}"` : "none"}.`,
  ] };
}
