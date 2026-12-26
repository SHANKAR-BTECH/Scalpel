"use server";
/** Server actions: every button that changes something comes here. Each one checks who is signed in. */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminCodeOk, logSignIn, currentUser, signIn, signOut, signInHolder, holderRef, lookupLocked, lookupFailed, lookupPassed } from "@/lib/server/auth";
import * as D from "@/lib/server/desk";
import { field, wholeRupees, exactRupees } from "@/lib/server/validate";
import { model } from "@/lib/server/world";
import { USERS } from "@/lib/users";
import { store } from "@/lib/server/store";
import * as L from "@/lib/server/lookup";
import * as G from "@/lib/server/telcogroup";
import { checkTrace, cleanPins } from "@/lib/server/tracecheck";
import * as B from "@/lib/server/bank";
import { checkTrail, cleanTrail } from "@/lib/server/trailcheck";
import { allow, clientKey, isLocal, firstSlowThisMinute } from "@/lib/server/guard";
import { log } from "@/lib/server/log";

export interface Result { ok: boolean; message: string; at?: number }

/** One browser address may only make so many changes a minute (see guard.ts). This computer itself (local runs,
 *  tests) is never slowed. */
async function slowDown(): Promise<boolean> {
  const k = await clientKey();
  if (isLocal(k) || allow(k)) return false;
  // Noted once a minute per address, so a flood can't flood the security log either.
  if (firstSlowThisMinute(k)) {
    try { await (await store()).secLog({ at: Date.now(), kind: "slowed", who: (await currentUser())?.id ?? "visitor", key: k }); } catch { /* logging only */ }
    log("warn", "slowed", { ip: k });
  }
  return true;
}
const TOO_FAST = "Too many changes from this browser in a short time. Wait a minute and try again.";

async function run(fn: () => Promise<{ message: string }>): Promise<Result> {
  if (await slowDown()) return { ok: false, message: TOO_FAST, at: Date.now() };
  try {
    const r = await fn();
    revalidatePath("/", "layout");
    return { ok: true, message: r.message, at: Date.now() };
  } catch (e) {
    if (e instanceof D.DeskError) return { ok: false, message: e.message, at: Date.now() };
    log("error", "action_failed", { error: e instanceof Error ? e.message.slice(0, 300) : String(e).slice(0, 300) });
    throw e;
  }
}
async function me() {
  const u = await currentUser();
  if (!u || u.role === "victim") throw new D.DeskError("Please sign in again.");
  return u;
}
// Every field goes through the one validation layer: capped text, and whole rupees for amounts.
const str = (f: FormData, k: string, max?: number) => field(f, k, max);
const rupeesToPaise = (s: string) => wholeRupees(s);

export async function loginAs(f: FormData) {
  const id = str(f, "user");
  const u = USERS.find((x) => x.id === id);
  // The victim has her own entry (/victim, with her complaint numbers); staff sign-in never opens her page.
  if (!u || u.role === "victim") redirect("/login");
  if (u.role === "admin" && (await slowDown() || !adminCodeOk(str(f, "code", 200)))) redirect("/login?code=wrong");
  await signIn(u.id);
  await logSignIn(u.id);
  const next = str(f, "next");
  // Only a plain path on this site: no "//", no "..", no backslashes or odd characters that a browser could read as
  // another site.
  redirect(/^\/[a-z][a-z0-9/_-]*(\?[a-z0-9=&_-]*)?$/i.test(next) && !next.includes("//") ? next : u.home);
}
export async function logout() {
  const u = await currentUser();
  const holder = !u && Boolean(await holderRef());
  await signOut(); revalidatePath("/", "layout"); redirect(holder ? "/portal" : u?.role === "victim" ? "/victim" : "/login");
}

/** The victim's own sign-in at /victim: her complaint number and the acknowledgement number she was given. */
export async function victimSignIn(_: Result | null, f: FormData): Promise<Result> {
  if (await slowDown()) return { ok: false, message: TOO_FAST, at: Date.now() };
  const complaint = str(f, "complaint").trim().toUpperCase();
  const ack = str(f, "ack").trim();
  const key = `victim:${complaint.slice(0, 40)}`;
  const { VICTIM_COMPLAINT } = await import("@/lib/server/victim");
  const { W } = await import("@/lib/server/world");
  const cp = W.complaints.find((c) => c.id === VICTIM_COMPLAINT);
  const right = Boolean(cp && complaint === cp.id && ack.replace(/\s/g, "") === cp.ack.replace(/\s/g, ""));
  // Wrong tries lock further guessing; the right pair always gets through, so nobody can lock the real person out.
  if (!right && await lookupLocked(key)) return { ok: false, message: "Too many wrong tries. Wait 15 minutes, or call the 1930 helpline.", at: Date.now() };
  if (!right) {
    await lookupFailed(key);
    return { ok: false, message: "We couldn't find a complaint with those details.", at: Date.now() };
  }
  await lookupPassed(key);
  await signIn("victim");
  await logSignIn("victim");
  redirect("/victim");
}

export async function proposeHoldAction(_: Result | null, f: FormData) {
  return run(async () => D.proposeHold(await me(), str(f, "account"), f.get("amount") ? rupeesToPaise(str(f, "amount")) : Number(str(f, "paise")), str(f, "note")));
}
export async function lockFindingsAction(_: Result | null, f: FormData) {
  return run(async () => D.lockFindings(await me(), str(f, "pid"), {
    path: str(f, "path"), weakStep: str(f, "weakStep"), why: str(f, "why"), amount: str(f, "amount"), carveOut: str(f, "carveOut"),
    police: str(f, "police"), missing: f.getAll("missing").map(String),
  }));
}
export async function reviewBriefAction(_: Result | null, f: FormData) {
  const raw: Record<string, { verdict: string; note: string }> = {};
  for (const k of ["path", "amount", "income", "police"]) raw[k] = { verdict: str(f, `v_${k}`), note: str(f, `n_${k}`) };
  return run(async () => D.reviewBrief(await me(), str(f, "pid"), raw, { viewed: str(f, "viewed").split(",").filter(Boolean), seconds: Number(str(f, "seconds")) || 0 }));
}
/** One press: his answers and his decision together. `was_` carries pass or flag as his page showed each check. */
export async function reviewDecideAction(_: Result | null, f: FormData) {
  const raw: Record<string, { verdict: string; note: string; pass?: boolean }> = {};
  for (const k of ["path", "amount", "income", "police"]) { const was = str(f, `was_${k}`); raw[k] = { verdict: str(f, `v_${k}`), note: str(f, `n_${k}`), ...(was ? { pass: was === "pass" } : {}) }; }
  const list = (k: string) => str(f, k).split(",").filter(Boolean);
  return run(async () => D.reviewAndDecide(await me(), str(f, "pid"), str(f, "approve") === "yes", raw, { viewed: list("viewed"), shown: list("shown"), seconds: Number(str(f, "seconds")) || 0 }, str(f, "note"), str(f, "code"), list("group").length ? list("group") : null));
}
export async function decideAction(_: Result | null, f: FormData) {
  const spot = str(f, "spot").trim();
  return run(async () => D.decide(await me(), str(f, "pid"), str(f, "approve") === "yes", str(f, "note"), {
    checks: f.getAll("check").map(String), spot: spot ? exactRupees(spot) : null, seconds: Number(str(f, "seconds")) || 0, code: str(f, "code"),
  }));
}
export async function approveCleanAction(_: Result | null, f: FormData) {
  return run(async () => D.approveClean(await me(), str(f, "pids").split(",").filter(Boolean), str(f, "note")));
}
export async function proposeReleaseAction(_: Result | null, f: FormData) {
  return run(async () => D.proposeRelease(await me(), str(f, "hold"), str(f, "note")));
}
export async function proposeReturnAction(_: Result | null, f: FormData) {
  return run(async () => D.proposeReturn(await me(), str(f, "hold"), str(f, "order"), str(f, "ref")));
}
export async function closeCaseAction(_: Result | null, f: FormData) {
  return run(async () => D.closeCase(await me(), str(f, "case")));
}
export async function grievanceAction(_: Result | null, f: FormData) {
  return run(async () => D.uploadGrievance(await me(), str(f, "hold")));
}
export async function askTelcoAction(_: Result | null, f: FormData) {
  return run(async () => D.askTelco(await me(), str(f, "case"), str(f, "kind") as "IMEI", str(f, "value"), str(f, "note")));
}
export async function telcoActAction(_: Result | null, f: FormData) {
  return run(async () => D.telcoAct(await me(), str(f, "kind") as "IMEI", str(f, "value")));
}
export async function telcoDecideAction(_: Result | null, f: FormData) {
  const answers: Record<string, string> = {};
  for (const [k, v] of f.entries()) if (k.startsWith("answer:") && typeof v === "string" && v) answers[k.slice(7)] = v;
  return run(async () => D.telcoDecide(await me(), str(f, "alert"), str(f, "action"), str(f, "reason"), str(f, "note"), str(f, "report") === "on",
    { ceir: str(f, "ceir") === "on", cite: f.getAll("cite").map(String), rests: f.getAll("rests").map(String).slice(0, 2), answers, reply: str(f, "reply") || undefined }));
}
export async function runChecksAction(_: Result | null, f: FormData) {
  return run(async () => { const u = await me(); await D.readShown(u, str(f, "alert"), f.getAll("shown").map(String)); return D.runAlertChecks(u, str(f, "alert")); });
}
export async function telcoSignoffAction(_: Result | null, f: FormData) {
  return run(async () => D.telcoSignoff(await me(), str(f, "sid"), str(f, "approve") === "yes", str(f, "note"),
    Object.fromEntries([...f.keys()].filter((k) => k.startsWith("verdict:")).map((k) => [k.slice(8), str(f, k)])),
    Object.fromEntries([...f.keys()].filter((k) => k.startsWith("why:")).map((k) => [k.slice(4), str(f, k)]))));
}
export async function telcoWithdrawAction(_: Result | null, f: FormData) {
  return run(async () => D.telcoWithdraw(await me(), str(f, "sid")));
}
export async function takeBackAction(_: Result | null, f: FormData) {
  return run(async () => D.takeBack(await me(), str(f, "ref")));
}
export async function reviewLinkAction(_: Result | null, f: FormData) {
  return run(async () => D.reviewLink(await me(), str(f, "alert"), str(f, "link"), str(f, "verdict"), str(f, "reason"), str(f, "code")));
}
/** Logs that he opened a link's evidence. No page refresh: it only adds a line to the record. */
export async function openLinkAction(alert: string, link: string) {
  if (await slowDown()) return;
  try { await D.reviewLink(await me(), String(alert), String(link), "opened", ""); } catch { /* logging only */ }
}
/** Logs that he opened one piece of an alert's evidence. No page refresh: it only adds a line to the record. */
/** Logs that he opened a genuine line inside a handset, and returns its record line. */
export async function openGenuineAction(alert: string, msisdn: string) {
  if (await slowDown()) return null;
  try { return (await D.openGenuineLine(await me(), String(alert), String(msisdn))).record; } catch { return null; }
}
export async function openEvidenceAction(alert: string, piece: string) {
  if (await slowDown()) return;
  try { await D.openEvidence(await me(), String(alert), String(piece)); } catch { /* logging only */ }
}
/** The shift lead's "Open all the evidence". */
export async function openAllEvidenceAction(alert: string) {
  if (await slowDown()) return;
  try { await D.openAllEvidence(await me(), String(alert)); } catch { /* logging only */ }
}
export async function telcoCountAction(_: Result | null, f: FormData) {
  return run(async () => D.telcoCount(await me(), str(f, "alert"), str(f, "count")));
}
export async function telcoPrecheckAction(alert: string, action: string, ceir = true) {
  return D.telcoPrecheck(await me(), String(alert), String(action), ceir !== false);
}
export async function telcoBlindAction(_: Result | null, f: FormData) {
  return run(async () => D.telcoBlind(await me(), str(f, "sid"), str(f, "action"), str(f, "note"), str(f, "piece"), str(f, "action") === "BAR_IMEI" ? str(f, "ceir") === "on" : undefined));
}
export async function handoffReplyAction(_: Result | null, f: FormData) {
  return run(async () => D.handoffReply(await me(), str(f, "hid"), str(f, "case"), str(f, "reply")));
}
export async function proofCheckAction(_: Result | null, f: FormData) {
  return run(async () => D.proofCheck(await me(), str(f, "case"), str(f, "pid"), exactRupees(str(f, "amount"))));
}
export async function proofSignAction(_: Result | null, f: FormData) {
  return run(async () => D.proofSign(await me(), str(f, "case")));
}
export async function telcoGroupAction(_: Result | null, f: FormData) {
  return run(async () => D.telcoGroup(await me(), str(f, "alert"), str(f, "anchor"), str(f, "action"), f.getAll("sim").map(String), str(f, "note")));
}
export async function telcoShopAction(_: Result | null, f: FormData) {
  return run(async () => D.telcoShop(await me(), str(f, "alert"), str(f, "pos")));
}
export async function policePacketAction(_: Result | null, f: FormData) {
  return run(async () => D.policePacket(await me(), str(f, "alert")));
}
export async function simCheckAction(_: Result | null, f: FormData) {
  return run(async () => D.simCheck(await me(), str(f, "msisdn")));
}
export async function clockAction(_: Result | null, f: FormData) {
  return run(async () => D.moveClock(await me(), Number(str(f, "days"))));
}
export async function resetAction(_: Result | null, f: FormData) {
  return run(async () => D.resetDemo(await me(), { seeds: str(f, "seeds") === "on" }));
}
export async function markReadAction() {
  if (await slowDown()) return;
  const u = await currentUser();
  const ref = await holderRef();
  const s = await store();
  if (u) await s.markRead(u.id);
  if (ref) await s.markRead(`holder:${ref}`);
}

// ---- account holder ----
export async function holderLookup(_: Result | null, f: FormData): Promise<Result> {
  if ((await currentUser())?.role === "victim") redirect("/victim");
  if (await slowDown()) return { ok: false, message: TOO_FAST, at: Date.now() };
  const ref = str(f, "ref").trim().toUpperCase();
  const last4 = str(f, "last4").trim();
  const d = await D.desk();
  const row = d.holds.find((h) => h.ref === ref);
  const phone = row ? model().accounts.get(row.hold.account)?.a.phone ?? "" : "";
  const right = Boolean(row && /^\d{4}$/.test(last4) && phone.replace(/\D/g, "").endsWith(last4));
  // Wrong tries lock further guessing; the right pair always gets through, so a stranger can't lock the holder out.
  if (!right && await lookupLocked(ref)) return { ok: false, message: "Too many wrong tries. Wait 15 minutes, or call the bank on the number in your SMS.", at: Date.now() };
  // The same answer for a wrong reference and a wrong phone, so nobody can probe which holds exist.
  if (!right) {
    await lookupFailed(ref.slice(0, 40));
    return { ok: false, message: "We couldn't find a hold with those details.", at: Date.now() };
  }
  await lookupPassed(ref);
  await signInHolder(ref);
  await logSignIn(`holder:${ref}`);
  redirect("/portal/status");
}
export async function holderReplyAction(_: Result | null, f: FormData) {
  const ref = await holderRef();
  if (!ref) return { ok: false, message: "Your session ended. Look up your hold again.", at: Date.now() };
  const file = f.get("file");
  // No file picked still arrives as an empty File (some runtimes name it "undefined"): that is no file.
  const picked = file && typeof file === "object" && "name" in file && (file as File).size > 0 ? String((file as File).name) : "";
  const name = picked === "undefined" || picked === "null" ? "" : picked;
  return run(() => D.holderReply(ref, str(f, "text"), name));
}
export async function decideAccountAction(_: Result | null, f: FormData) {
  const amt = str(f, "amount").trim(), firstAmt = str(f, "firstAmount").trim();
  return run(async () => {
    const first = { choice: str(f, "firstChoice") as "HOLD", amount: firstAmt ? exactRupees(firstAmt) : null };
    return D.decideAccount(await me(), str(f, "account"), str(f, "choice") as "HOLD", str(f, "reason"), str(f, "note"), amt ? rupeesToPaise(amt) : null, first);
  });
}
export async function answerSendBackAction(_: Result | null, f: FormData) {
  const amt = str(f, "amount").trim();
  return run(async () => D.answerSendBack(await me(), str(f, "case"), str(f, "account"), str(f, "choice") as "HOLD", amt ? exactRupees(amt) : null, str(f, "answer")));
}
export async function runTraceAction(_: Result | null, f: FormData) {
  return run(async () => D.runTrace(await me(), str(f, "case")));
}
export async function sendPlanAction(_: Result | null, f: FormData) {
  let rows: D.PlanAnswer[] = [];
  try { rows = JSON.parse(str(f, "plan") || "[]"); } catch { rows = []; }
  let extra: D.PlanExtra = {};
  try { extra = JSON.parse(str(f, "extra") || "{}"); } catch { extra = {}; }
  return run(async () => D.sendPlan(await me(), str(f, "case"), Array.isArray(rows) ? rows : [], extra && typeof extra === "object" ? extra : {}));
}
export async function askPoliceAction(_: Result | null, f: FormData) {
  return run(async () => D.askPolice(await me(), str(f, "case"), str(f, "what")));
}
export async function lookupRefAction(_: Result | null, f: FormData) {
  return run(async () => D.lookupPaymentRef(await me(), str(f, "case"), str(f, "ref")));
}
export async function saveIntakeAction(_: Result | null, f: FormData) {
  let answers: Record<string, { choice?: string; note?: string }> = {};
  try { answers = JSON.parse(str(f, "answers") || "{}"); } catch { answers = {}; }
  return run(async () => D.saveIntake(await me(), str(f, "case"), answers && typeof answers === "object" ? answers : {}));
}
export async function saveAndTraceAction(_: Result | null, f: FormData) {
  let answers: Record<string, { choice?: string; note?: string }> = {};
  try { answers = JSON.parse(str(f, "answers") || "{}"); } catch { answers = {}; }
  return run(async () => D.saveAndTrace(await me(), str(f, "case"), answers && typeof answers === "object" ? answers : {}));
}
export async function holderCallAction(_: Result | null, f: FormData) {
  const day = str(f, "review").trim();
  // The review date comes from a date box (yyyy-mm-dd); it is taken as the end of that day, India time.
  const review = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T23:59:00+05:30`) : null;
  return run(async () => D.callHolder(await me(), str(f, "case"), str(f, "account"), str(f, "role"), str(f, "cited").split(",").filter(Boolean), str(f, "reason"), review, str(f, "finding"), str(f, "pick"),
    { how: str(f, "how") === "list" ? "list" : "panel", kept: str(f, "kept") === "yes", expect: str(f, "expect") ? Number(str(f, "expect")) : null }));
}
export async function resignHolderAction(_: Result | null, f: FormData) {
  return run(async () => D.resignHolder(await me(), str(f, "case"), str(f, "account"), Number(str(f, "expect"))));
}
export async function openAccountAction(_: Result | null, f: FormData) {
  return run(async () => D.openAccount(await me(), str(f, "case"), str(f, "account")));
}
export async function batchCallAction(_: Result | null, f: FormData) {
  return run(async () => D.callBatch(await me(), str(f, "case"), str(f, "accounts").split(",").filter(Boolean), str(f, "reason")));
}
export async function cutArrowAction(_: Result | null, f: FormData) {
  return run(async () => D.cutArrow(await me(), str(f, "case"), str(f, "from"), str(f, "to"), str(f, "reason"), str(f, "undo") === "yes"));
}
export async function signoffAction(_: Result | null, f: FormData) {
  return run(async () => D.signoff(await me(), str(f, "did"), str(f, "approve") === "yes", str(f, "note")));
}
export async function tamperAction(_: Result | null, _f: FormData) {
  return run(async () => D.tamperTest(await me()));
}

/* Telco-A lookup tools for the SIM trace workbench (read only: they never change the record). */
async function telcoOnly() {
  const u = await currentUser();
  if (!u || u.role !== "telco") throw new Error("Only Telco-A staff can use these tools.");
}
export async function lookupSubscriber(n: string) { await telcoOnly(); return L.subscriber(n); }
export async function lookupCalls(n: string, from: string | null, to: string | null) { await telcoOnly(); return L.callRecords(n, from, to); }
export async function lookupHandset(imei: string) { await telcoOnly(); return L.handset(imei); }
export async function lookupShop(pos: string) { await telcoOnly(); return L.shopLookup(pos); }
export async function lookupTower(id: string) { await telcoOnly(); return L.tower(id); }
export async function lookupSwitch(n: string) { await telcoOnly(); return L.switchLog(n); }
export async function lookupRoute(id: string) { await telcoOnly(); return L.route(id); }
export async function lookupDoc(doc: string) { await telcoOnly(); return L.kycDoc(doc); }
export async function lookupSisters(n: string) { await telcoOnly(); return G.sisters(n); }
export async function callCheckAction(alert: string, action: string, cite: unknown, answers: unknown) {
  const c = Array.isArray(cite) ? cite.filter((x): x is string => typeof x === "string").slice(0, 400) : [];
  const ans: Record<string, string> = {};
  if (answers && typeof answers === "object") for (const [k, v] of Object.entries(answers as Record<string, unknown>)) if (typeof v === "string") ans[k] = v;
  return D.telcoCallCheck(await me(), alert, action, c, ans);
}
export async function checkTraceAction(alert: string, pins: unknown) {
  await telcoOnly();
  const u = await currentUser();
  if (u && (await import("@/lib/users")).isLead(u)) throw new Error("The trace check is the analyst's tool: the shift lead reads the trace on the alert.");
  return checkTrace(alert, cleanPins(pins));
}
export async function saveTraceAction(alert: string, pins: unknown, ticks: string[], note: string): Promise<Result> {
  return run(async () => D.saveTrace(await me(), alert, pins, Array.isArray(ticks) ? ticks.filter((t) => typeof t === "string") : [], String(note ?? "")));
}

/* Bank lookup tools for the money trail workbench (read only). */
async function bankOnly() {
  const u = await currentUser();
  if (!u || (u.role !== "officer" && u.role !== "supervisor")) throw new Error("Only bank fraud staff can use these tools.");
}
export async function lookupPayment(q: string) { await bankOnly(); return B.payment(String(q ?? "")); }
export async function lookupStatement(acct: string, from: string | null, to: string | null) {
  await bankOnly();
  const day = (x: string | null) => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);
  return B.statement(String(acct ?? ""), day(from), day(to));
}
export async function lookupKyc(acct: string) { await bankOnly(); return B.kyc(String(acct ?? "")); }
export async function checkTrailAction(caseId: string, pins: unknown, holds: unknown) {
  await bankOnly();
  const t = cleanTrail(pins, holds);
  return checkTrail(String(caseId ?? ""), t.pins, t.holds);
}
export async function saveTrailAction(caseId: string, pins: unknown, holds: unknown, note: string): Promise<Result> {
  return run(async () => D.saveTrail(await me(), String(caseId ?? ""), pins, holds, String(note ?? "")));
}

/* Police requests for call records (Telco-A's nodal desk). */
export async function leaOfficerAction(_: Result | null, f: FormData) {
  return run(async () => D.leaOfficer(await me(), str(f, "req"), str(f, "name")));
}
export async function leaCallbackAction(_: Result | null, f: FormData) {
  return run(async () => D.leaCallback(await me(), str(f, "req")));
}
export async function leaNumberAction(_: Result | null, f: FormData) {
  return run(async () => str(f, "number") === "all" ? D.leaNumbers(await me(), str(f, "req")) : D.leaNumber(await me(), str(f, "req"), str(f, "number")));
}
export async function leaDecideAction(_: Result | null, f: FormData) {
  return run(async () => D.leaDecide(await me(), str(f, "req"), str(f, "outcome"), f.getAll("number").map(String), str(f, "from"), str(f, "to"), str(f, "reason"), str(f, "note")));
}

export async function telcoLinkAction(_: Result | null, f: FormData) {
  return run(async () => D.telcoLink(await me(), str(f, "alert")));
}
export async function returnCheckAction(_: Result | null, f: FormData) {
  return run(async () => D.returnCheckRun(await me(), str(f, "rid")));
}
export async function returnDecideAction(_: Result | null, f: FormData) {
  return run(async () => D.returnDecide(await me(), str(f, "rid"), str(f, "outcome"), f.getAll("number").map(String), str(f, "reason"), str(f, "note")));
}
export async function draftSignAction(_: Result | null, f: FormData) {
  const choice: Record<string, string> = {};
  for (const [k, v] of f.entries()) if (k.startsWith("line:")) choice[k.slice(5)] = String(v);
  return run(async () => D.draftSign(await me(), str(f, "alert"), choice));
}

export async function keepOpenedAction(_: Result | null, f: FormData) {
  return run(async () => D.keepOpened(await me(), str(f, "alert"), str(f, "links").split(",").filter(Boolean)));
}
export async function telcoSpotAction(_: Result | null, f: FormData) {
  return run(async () => D.telcoSpot(await me(), str(f, "tid"), str(f, "verdict"), str(f, "note")));
}
export async function ruleoutVerdictAction(_: Result | null, f: FormData) {
  return run(async () => D.ruleoutVerdict(await me(), str(f, "rid"), str(f, "verdict"), str(f, "note"),
    Object.fromEntries([...f.keys()].filter((k) => k.startsWith("each:")).map((k) => [k.slice(5), str(f, k)])),
    Object.fromEntries([...f.keys()].filter((k) => k.startsWith("why:")).map((k) => [k.slice(4), str(f, k)]))));
}
export async function telcoRecheckAction(_: Result | null, f: FormData) {
  return run(async () => D.telcoRecheck(await me(), str(f, "tid"), str(f, "outcome"), str(f, "note")));
}
export async function acceptAiLinksAction(_: Result | null, f: FormData) {
  return run(async () => D.acceptAiLinks(await me(), str(f, "alert")));
}
export async function crossCheckAction(_: Result | null, f: FormData) {
  const pick = (p: string) => Object.fromEntries([...f.keys()].filter((k) => k.startsWith(p)).map((k) => [k.slice(p.length), str(f, k)]));
  return run(async () => D.crossCheckThenRun(await me(), str(f, "alert"), pick("pick:"), pick("why:"), pick("code:"), { together: str(f, "together") === "yes", shown: f.getAll("shown").map(String) }));
}
/** He has read the records shown on the alert (when no other press of his is left to say so). */
export async function readShownAction(_: Result | null, f: FormData) {
  return run(async () => D.readShown(await me(), str(f, "alert"), f.getAll("shown").map(String)));
}

// History desk: keep a copy of finished work (survives a reset), delete your own, admin clears.
export async function keepWorkAction(_: Result | null, f: FormData) {
  const H = await import("@/lib/server/history");
  return run(async () => H.keep(await me(), str(f, "caseId"), str(f, "note")));
}
export async function dropKeptAction(_: Result | null, f: FormData) {
  const H = await import("@/lib/server/history");
  return run(async () => H.drop(await me(), Number(str(f, "id"))));
}
export async function clearHistoryAction(_: Result | null, _f: FormData) {
  const H = await import("@/lib/server/history");
  return run(async () => H.clearAll(await me()));
}
