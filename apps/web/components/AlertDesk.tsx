"use client";
/**
 * Imran's one alert page: who gets hurt, the checks (run by Telco-A's system, green or red), the AI's suggestion,
 * then his call. The pins his call rests on (every pin that doesn't argue against it) are worked out from his trace (nothing to tick by hand). A red check that
 * argues against his call can be overruled only in his own words, and then a second analyst signs it on their own
 * login; so does any high-impact step. The workbench stays behind "Investigate more".
 */
import { count } from "@/lib/format";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bot, Check, Users, X } from "lucide-react";
import type { TAction } from "@/lib/server/telco";
import type { AutoCheck, CallCheck, PinMeaning } from "@/lib/server/tracecheck";
import { VERDICT_LABEL } from "@/lib/pins";
import { ActForm } from "./ActForm";
import { ClearPick } from "./ClearPick";
import { callCheckAction, openGenuineAction, runChecksAction, telcoBlindAction, telcoDecideAction, telcoPrecheckAction, telcoSignoffAction, telcoWithdrawAction } from "@/app/actions";

type Precheck = Awaited<ReturnType<typeof telcoPrecheckAction>>;

export interface AlertDeskProps {
  alert: string; title: string; labels: Record<TAction, string>; reasons: readonly string[];
  /** The handset block's label when DoT is not asked for the national block (CEIR). */
  barLocal?: string;
  /** The reasons that fit each call (the server refuses any other). */
  reasonsFor?: Record<TAction, readonly string[]>;
  ai: { suggest: TAction; confidence: number; drivers: string[] };
  hurt: { action: TAction; genuine: number; line: string; second: boolean; high: boolean }[];
  checks: AutoCheck[] | null;
  /** Rows of the cross-check above still without his answer: the checks run when he saves the last one. */
  rowsLeft?: number;
  /** The records that don't fit the alert, shown on the page and not yet logged as read: running the checks logs them. */
  shown?: string[];
  /** `stops`: a record that rules the step out. `reds`: red checks he would have to overrule. Known once the checks ran. */
  options: { action: TAction; ready: boolean; missing: string[]; stops?: string | null; reds?: number; find?: string }[];
  meanings: PinMeaning[];
  reportable: boolean; linked: { msisdn: string; name: string; caseId: string | null }[];
  pending: { gatewayCalls: number | null; sid: string; by: string; mine: boolean; action: string; why: string[]; at: string; overrules: boolean;
    /** The shift lead's own call, made before he sees the analyst's (null until he makes it). */
    blind: { action: string; note: string; same: boolean; differs?: string | null } | null;
    /** What the shift lead must still open before the server lets him sign (shown up front). */
    needs?: string[];
    /** His own call matched and nothing needs explaining: his own reason stands for the signature. */
    ownReason?: boolean;
    /** The people named in that list, each opening its row in the trace. */
    needLinks?: { key: string; who: string }[];
    /** Genuine lines inside a handset the bar would cut off: each opens its record, and the list clears. */
    genuine?: string[];
    /** Paid links the analyst ruled out: the shift lead gives each his own verdict when he signs. */
    outs?: { explain: boolean; conflict?: boolean; key: string; who: string; paid: string; reason: string; code: string; facts: string[]; refused: string[] }[];
    /** Why the ask came to him, in one line (shown on his panel). */
    whyAsk?: string } | null;
  sentBack: { by: string; note: string; to: string; mine: boolean } | null;
  /** The next open alert, offered once this one waits for the shift lead. */
  next?: { href: string; title: string } | null;
  decided: string | null;
  /** Signed in as the shift lead: he never decides; he makes his own call on an ask, then signs or sends it back. */
  lead?: boolean;
  /** The AI's suggestion and who-gets-hurt stay hidden from the shift lead until he has recorded his own call. */
  hideAi?: boolean;
  /** Evidence pieces, and whether this person opened each (his own call names one he opened). */
  pieces?: { key: string; title: string; opened: boolean }[];
  /** One line on what the analyst did, then the detail (shown to the shift lead with the ask). */
  did?: { line: string; rows: string[]; flags: string[] } | null;
}

const CUTS: string[] = ["BAR_IMEI", "BLOCK_ROUTE", "SUSPEND_TRUNK", "DISCONNECT"];

/** A checklist line with each named person as a link that opens their row in the trace, and each genuine line as a
 *  link that opens its record. */
function withLinks(text: string, people: { key: string; who: string }[], sims: string[] = [], openSim?: (n: string) => void): React.ReactNode {
  const named = people.filter((x) => x.who && text.includes(x.who)).sort((a, b) => b.who.length - a.who.length);
  const lines = sims.filter((n) => text.includes(n));
  if (!named.length && !lines.length) return text;
  const re = new RegExp(`(${[...named.map((x) => x.who), ...lines].map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  return text.split(re).map((part, i) => {
    const x = named.find((y) => y.who === part);
    if (x) return <a key={i} href={`#link-${x.key}`} className="link" data-testid="need-link" onClick={(e) => { e.preventDefault(); window.dispatchEvent(new CustomEvent("scalpel-open-link", { detail: x.key })); }}>{part}</a>;
    if (lines.includes(part) && openSim) return <a key={i} href="#signoff" className="link mono" data-testid="need-genuine" onClick={(e) => { e.preventDefault(); openSim(part); }}>{part}</a>;
    return part;
  });
}
const LIGHT: string[] = ["KEEP_LIVE", "REVERIFY"];

export function AlertDesk(p: AlertDeskProps) {
  const store = `scalpel-alert:${p.lead ? "lead" : "analyst"}:${p.alert}`;
  const [outV, setOutV] = useState<Record<string, string>>({});
  const [act, setAct] = useState<TAction | null>(null);
  const [storedReason, setReason] = useState("");
  // Agreeing with the AI: its reason is filled in. Disagreeing: he picks his own.
  // Only the reasons that fit the picked call are listed; one that no longer fits is cleared.
  const fitting = (act && p.reasonsFor ? p.reasonsFor[act] : p.reasons).filter((r) => act === p.ai.suggest || r !== "Signals match the suggestion");
  const reason = act !== p.ai.suggest && storedReason === "Signals match the suggestion" ? "" : storedReason && !fitting.includes(storedReason) ? "" : storedReason || (act && act === p.ai.suggest && !p.hideAi ? "Signals match the suggestion" : "");
  const [note, setNote] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [check, setCheck] = useState<CallCheck | null>(null);
  const [pre, setPre] = useState<Precheck | null>(null);
  const [reply, setReply] = useState("");
  // Blocking the handset asks DoT for the national block (CEIR) unless he unticks it; the record then says so.
  const [ceir, setCeir] = useState(true);
  // The shift lead's blind call carries the same switch, ticked by default.
  const [blindAct, setBlindAct] = useState<string | null>(null);
  // Genuine lines he opened: their record line, shown under the checklist.
  const router = useRouter();
  const [simRec, setSimRec] = useState<Record<string, string>>({});
  const openSim = (n: string) => { void openGenuineAction(p.alert, n).then((r) => { if (r) setSimRec((x) => ({ ...x, [n]: r })); router.refresh(); }); };
  const [blindCeir, setBlindCeir] = useState(true);
  /** Back to nothing picked: the choice, its reason and everything typed for it. */
  const clear = () => { setAct(null); setReason(""); setAnswers({}); setNote(""); setPicked([]); setCeir(true); setCheck(null); setPre(null); };
  const label = (a: TAction, withCeir: boolean) => (a === "BAR_IMEI" && !withCeir && p.barLocal ? p.barLocal : p.labels[a]);
  // The pre-send check is read again whenever something on the page is saved or a piece of evidence is opened.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    window.addEventListener("scalpel-flash", bump); window.addEventListener("scalpel-evidence", bump);
    return () => { window.removeEventListener("scalpel-flash", bump); window.removeEventListener("scalpel-evidence", bump); };
  }, []);
  // His choices survive a trip to the workbench ("Find it") and back.
  useEffect(() => {
    try { const s = JSON.parse(sessionStorage.getItem(store) ?? "null"); if (s) { setAct(s.act ?? null); setReason(s.reason ?? ""); setAnswers(s.answers ?? {}); } } catch { /* storage blocked */ }
  }, [store]);
  useEffect(() => { try { sessionStorage.setItem(store, JSON.stringify({ act, reason, answers })); } catch { /* storage blocked */ } }, [store, act, reason, answers]);
  const cite = useMemo(() => (act ? p.meanings.filter((m) => !m.against.includes(act)).map((m) => m.key) : []), [act, p.meanings]);
  // He points at the one or two things his call rests on, from what his trace holds.
  const [picked, setPicked] = useState<string[]>([]);
  const [allChips, setAllChips] = useState(false);
  // A step that cuts no one off (keep live, re-verify) needs no "Rests on" pick: it rests on its own record.
  const citable = useMemo(() => (act && !LIGHT.includes(act) ? p.meanings.filter((m) => !m.against.includes(act) && m.positive) : []), [act, p.meanings]);
  const pickedNow = picked.filter((k) => citable.some((m) => m.key === k));
  const citing = pickedNow.map((k) => citable.find((m) => m.key === k)!.label);
  const key = JSON.stringify([act, cite, answers, ceir]);
  useEffect(() => {
    if (!act || p.lead) { setCheck(null); return; }
    let live = true;
    const t = setTimeout(() => {
      callCheckAction(p.alert, act, cite, answers).then((c) => { if (live) setCheck(c); }).catch(() => {});
      telcoPrecheckAction(p.alert, act, ceir).then((c) => { if (live) setPre(c); }).catch(() => {});
    }, 150);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, p.alert, tick]);
  const against = check?.against ?? [];
  // Several red checks of one call take one answer; it is recorded on each of them.
  const one = against.length > 1;
  const kinds = against.map((x) => x.label.split(": ")[0]!);
  const names = [...new Set(kinds)].map((k) => { const n = kinds.filter((x) => x === k).length; return n > 1 ? `${k} on ${n} numbers` : k; }).join("; ");
  const reasons = [...(pre?.ravi ?? []).filter(Boolean), ...(against.length ? [one ? `you overrule ${against.length} red checks` : `you overrule the red check on ${against[0]!.label}`] : [])];
  const needsSecond = !!act && reasons.length > 0;
  const signoff = needsSecond ? `Ravi Menon must sign. ${reasons.map(r => r[0]!.toUpperCase() + r.slice(1) + (r.endsWith(".") ? "" : ".")).join(" ")}` : "";
  const blockers0 = !p.checks ? ["Run the checks first."] : !act ? ["Pick your call."] : !reason ? ["Pick a reason."] : reason === "Other" && note.trim().length < 5 ? ["Explain your reason in the note."] : [...(one && !answers[against[0]!.key]?.trim() ? [`Say once why the ${against.length} red checks don't change the call.`] : []), ...(check?.problems ?? []).filter((x, i, all) => !(x.startsWith("The records don't support") && all.findIndex((y) => y.startsWith("The records don't support")) !== i)).filter((x) => !x.startsWith("Tick the pins") && !(one && x.includes("To go ahead anyway"))), ...(one && answers[against[0]!.key]?.trim() && against.some((x) => !x.answer) ? ["Explain it in your own words (at least 6 words)."] : []), ...(pre?.missing ?? []), ...(p.sentBack?.mine && !reply.trim() ? [`Answer ${p.sentBack.by.split(" ")[0]}'s note in a line first.`] : [])];
  const blockers = blockers0.length || !act || !citable.length || pickedNow.length ? blockers0 : ["Point at 1 or 2 things your call rests on."];
  // Lightest step first: the page passes the options in Telco-A's one ladder order (LADDER).
  const order = p.options;
  const ready = Boolean(act && reason && pre && check && blockers.length === 0);

  // Nothing decided, nothing asked: the shift lead has no call to make here, so there is no card.
  if (p.decided || (p.lead && !p.pending)) return null;
  return (
    <section className="card p-4" data-testid="alert-desk">
      <h2>Your call</h2>

      {p.did && (p.pending?.blind || !p.lead) && (
        <details className="mt-2 text-[13px]" data-testid="what-analyst-did">
          <summary className="cursor-pointer"><b>What {p.pending?.by.split(" ")[0] ?? "the analyst"} did:</b> {p.did.line}{p.did.flags.length > 0 && <span className="text-[var(--warn)]"> · {p.did.flags.join(" · ")}</span>}</summary>
          <ul className="mt-1 list-disc pl-5">{p.did.rows.map((r) => <li key={r}>{r}</li>)}</ul>
        </details>
      )}
      <div className={`mt-3 grid gap-4 ${p.lead ? "lg:grid-cols-3" : ""}`}>
        {p.lead && <div data-testid="hurt">
          <p className="label flex items-center gap-1.5"><Users size={12} aria-hidden />Who gets hurt</p>
          <ul className="mt-1.5 space-y-1.5 text-[13px]">
            {p.hurt.map((x) => (
              <li key={x.action}><b>{p.labels[x.action]}</b>: {x.line}{x.genuine > 0 && <span className="text-[var(--warn)]"> {x.genuine} genuine line{x.genuine === 1 ? "" : "s"} cut.</span>}</li>
            ))}
          </ul>
        </div>}
        <div data-testid="auto-checks">
          <p className="label">The checks</p>
          {p.checks ? (
            <ul className="mt-1.5 space-y-1.5 text-[13px]">
              {p.checks.map((c) => (
                <li key={c.key} className="flex items-start gap-2" data-testid="auto-check" data-key={c.key} data-red={c.red ? "yes" : "no"}>
                  <span className={`chip ${c.verdict === "stops" ? "chip-bad" : c.verdict === "fraud" ? "chip-warn" : "chip-grey"} shrink-0`} data-testid="check-verdict">{c.verdict === "stops" ? <X size={11} aria-hidden /> : <Check size={11} aria-hidden />}{VERDICT_LABEL[c.verdict]}</span>
                  <span><b>{c.title}.</b> {c.says}</span>
                </li>
              ))}
            </ul>
          ) : p.lead ? <p>Imran runs the checks.</p> : (
            <div className="mt-1.5 text-[13px]">
              {p.rowsLeft ? <p data-testid="checks-wait">Save your check of the AI above ({p.rowsLeft} row{p.rowsLeft === 1 ? "" : "s"} left). The checks run with it, and then you pick your call here.</p> : <ActForm action={runChecksAction} hidden={{ alert: p.alert }} label="Run the checks" variant="phone" testid="run-checks" pendingLabel="Checking…">{(p.shown ?? []).map((k) => <input key={k} type="hidden" name="shown" value={k} />)}</ActForm>}
            </div>
          )}
        </div>
        {!p.lead ? null : p.hideAi ? (
          <p className="border border-[var(--line)] p-3 text-[13px]" data-testid="ai-hidden">Telco-A&apos;s AI suggestion and {p.pending ? <>{p.pending.by.split(" ")[0]}&apos;s call stay hidden until you record your own call.</> : <>the analyst&apos;s work stay hidden from you on an open alert: you see them when the analyst asks you to sign and you have recorded your own call.</>} Who gets hurt and the checks are facts from the records: use them.</p>
        ) : (
        <div data-testid="ai-suggests">
          <p className="label flex items-center gap-1.5"><Bot size={12} aria-hidden />Telco-A&apos;s AI suggests</p>
          <p className="mt-1.5 text-[13.5px] font-semibold">{p.labels[p.ai.suggest]} <span className="font-normal muted">(scorecard {Math.round(p.ai.confidence * 100)}/100, network signals only)</span></p>
          <ul className="mt-1 list-disc pl-5 text-[12.5px] muted">{p.ai.drivers.map((d) => <li key={d}>{d}</li>)}</ul>
          <p className="mt-1 text-[12px] muted">The scorecard counts network signals. It does not read the checks or the trace links ruled out. {p.lead ? "" : "The call is yours."}</p>
        </div>
        )}
      </div>

      {p.pending ? (
        <div id="signoff" className="mt-4 rounded-xl border border-[var(--line)] p-3" data-testid="pending-signoff">
          {!p.pending.mine && !p.pending.blind ? (
            <>
              <p className="font-semibold">{p.pending.by} asks the shift lead to sign a call on this alert</p>
              <p className="mt-0.5 text-[12.5px] muted">Make your own call first, from the trace and the checks above. You see {p.pending.by.split(" ")[0]}&apos;s call after yours is recorded; the record keeps both.</p>
              <ActForm action={telcoBlindAction} hidden={{ sid: p.pending.sid }} label="Record my call" variant="phone" testid="blind-record" className="mt-2 space-y-2">
                <fieldset className="group/pick grid gap-1.5 sm:grid-cols-2">
                  {p.options.map((o) => (
                    <label key={o.action} className="flex cursor-pointer items-start gap-2 rounded-xl px-2.5 py-2 text-[13.5px] hover:bg-white/70 has-[:checked]:bg-[var(--accent-tint)]" data-testid={`blind-opt-${o.action}`}>
                      <input type="radio" name="action" value={o.action} className="mt-1 accent-[var(--phone)]" required onChange={() => setBlindAct(o.action)} /><span>{label(o.action, blindCeir)}</span>
                    </label>
                  ))}
                  <div className="sm:col-span-2"><ClearPick testid="blind-clear" onClear={() => { setBlindAct(null); setBlindCeir(true); }} /></div>
                </fieldset>
                {blindAct === "BAR_IMEI" && (
                  <label className="flex items-start gap-2 text-[13px]">
                    <input type="checkbox" name="ceir" checked={blindCeir} onChange={(e) => setBlindCeir(e.target.checked)} className="switch mt-0.5" data-testid="blind-ceir" />
                    <span>Also ask DoT for a national block (CEIR)</span>
                  </label>
                )}
                <input name="note" placeholder="Explain your call in your own words (at least six words)" maxLength={300} className="input w-full py-2" data-testid="blind-note" />
                <label className="flex flex-wrap items-center gap-2 text-[13px]">The evidence your call rests on:
                  <select name="piece" className="input max-w-[280px] py-1.5" data-testid="blind-piece" defaultValue="">
                    <option value="">Pick a piece you opened…</option>
                    {(p.pieces ?? []).map((x) => <option key={x.key} value={x.key}>{x.title}{x.opened ? "" : " (not opened yet)"}</option>)}
                  </select>
                </label>
              </ActForm>
            </>
          ) : (
            <>
              <p className="font-semibold">{p.pending.mine ? `Waiting for Ravi Menon (shift lead) to sign: ${p.pending.action}` : `${p.pending.by.split(" ")[0]} asks you to sign: ${p.pending.action}`}</p>
              <p className="mt-0.5 text-[12.5px] muted">Asked by {p.pending.by}, {p.pending.at}. Nothing changes on the network until it is signed. The sign-off covers the trace as it stood when asked.</p>
              {p.pending.mine && p.next && <Link href={p.next.href} className="btn btn-phone mt-2" data-testid="next-alert">Next alert: {p.next.title}</Link>}
              {p.pending.mine && (p.pending.blind
                ? <p className="mt-2 text-[12.5px] muted" data-testid="withdraw-closed">Ravi has already recorded his own call on this, so it can&apos;t be taken back now. He can still send it back to you.</p>
                : <ActForm action={telcoWithdrawAction} hidden={{ sid: p.pending.sid }} label="Take it back" variant="ghost" size="sm" testid="desk-withdraw" className="mt-2" />)}
              {p.pending.blind && <p className={`mt-1.5 rounded-xl px-3 py-2 text-[13px] ${p.pending.blind.same ? "bg-[var(--good-tint)]" : "bg-[var(--warn-tint)] text-[var(--warn)]"}`} data-testid="blind-result">
                {p.pending.mine ? (p.pending.blind.same ? "The shift lead's own call matched: " : "The shift lead's own call was different: ") : (p.pending.blind.same ? "Your own call matched: " : p.pending.blind.differs === "national block (CEIR)" ? "Your call differs: national block (CEIR). Yours: " : "Your own call was different: ")}{p.pending.blind.action}. &ldquo;{p.pending.blind.note}&rdquo;</p>}
              <ul className="mt-1.5 list-disc pl-5 text-[13px]">{p.pending.why.map((w) => <li key={w}>{w}</li>)}</ul>
              {!p.pending.mine && (p.pending.needs?.length ?? 0) > 0 && (
                <div className="mt-2 border-l-[3px] border-[var(--warn)] px-3 py-1.5 text-[13px]" data-testid="signoff-needs"><b>Before you sign:</b>
                  <ul className="list-disc pl-5">{p.pending.needs!.map((n) => <li key={n}>{withLinks(n, p.pending!.needLinks ?? [], p.pending!.genuine ?? [], openSim)}</li>)}</ul>
                  {(p.pending.needLinks?.length ?? 0) > 1 && <button type="button" className="btn btn-sm mt-1" data-testid="open-need-links"
                    onClick={() => p.pending!.needLinks!.forEach((x) => window.dispatchEvent(new CustomEvent("scalpel-open-link", { detail: x.key })))}>Open the {count(p.pending.needLinks!.length, "links")} to check</button>}
                  <p className="text-[12px] muted">What you open counts at once. The server checks this list again when you press Sign.</p></div>
              )}
              {!p.pending.mine && Object.entries(simRec).map(([n, r]) => <p key={n} className="mt-1.5 border-l-[3px] border-[var(--line-strong)] px-3 py-1 text-[13px]" data-testid="genuine-record">{r}</p>)}
              {!p.pending.mine && (
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <ActForm action={telcoSignoffAction} hidden={{ sid: p.pending.sid, approve: "yes" }} label="Sign it off" variant="phone" testid="signoff-sign" className="contents [&>button]:row-start-4 [&>button]:col-start-1 [&>p]:col-span-2"
                    blocked={(p.pending.outs ?? []).some((o) => !outV[o.key]) ? "Give your own verdict on each link the analyst ruled out first." : null}>
                    {(p.pending.outs ?? []).length > 0 && (
                      <div className="col-span-2 row-start-1 w-full space-y-2 border-l-[3px] border-[var(--warn)] px-3 py-1.5 text-[13px]" data-testid="signoff-outs">
                        <p><b>Your verdict on each link {p.pending.by.split(" ")[0]} ruled out.</b> Put back sends the payment to the bank with the cut.</p>
                        {p.pending.outs!.map((o) => (
                          <div key={o.key} data-testid="signoff-out">
                            <p>{o.conflict && <strong className="text-[var(--bad)]">Records disagree. </strong>}<b>{o.who}</b> paid {o.paid} · {o.code}: &ldquo;{o.reason}&rdquo;</p>
                            {o.refused.length > 0 && <p className="text-[var(--warn)]" data-testid="out-refused">Tried first and refused by the records: {o.refused.join("; ")}.</p>}
                            <ul className="list-disc pl-5 muted" data-testid="out-facts">{o.facts.map((f) => <li key={f}>{f}</li>)}</ul>
                            <select name={`verdict:${o.key}`} value={outV[o.key] ?? ""} onChange={(e) => setOutV((v) => ({ ...v, [o.key]: e.target.value }))} className="input mt-1 py-1.5" data-testid="out-verdict">
                              <option value="">Your verdict…</option>
                              <option value="agree">Agree: it doesn&apos;t belong to this line</option>
                              <option value="putback">Put it back: it belongs to the line</option>
                            </select>
                            {(outV[o.key] === "putback" || (o.explain && outV[o.key] === "agree")) && <input name={`why:${o.key}`} placeholder={outV[o.key] === "agree" ? "Why you agree (your words)" : "Why it belongs to the line (your words)"} className="input mt-1 w-full py-1.5" data-testid="out-why" />}
                          </div>
                        ))}
                      </div>
                    )}
                    {p.pending.ownReason ? <p className="col-span-2 row-start-2 text-[13px] muted" data-testid="own-reason">Your own call matched, so the reason you wrote goes on the signature.</p> : <label className="col-span-2 row-start-2 text-[13px]">
                      {p.pending.gatewayCalls ? `The AI says suspending the trunk stops all ${p.pending.gatewayCalls} calls. Why isn’t the trunk alone enough? Name the trunk in your answer.` : p.pending.overrules ? "Why doesn’t the red check change your call?" : "Why do you agree?"}
                      <input name="note" placeholder="Explain in your own words (at least six words)" maxLength={500} className="input mt-1 py-2" data-testid="signoff-why" />
                    </label>}
                  </ActForm>
                  <ActForm action={telcoSignoffAction} hidden={{ sid: p.pending.sid, approve: "no" }} label="Send back" variant="danger" testid="signoff-sendback" className="contents [&>button]:row-start-4 [&>button]:col-start-2 [&>p]:col-span-2">
                    <input name="note" placeholder="If sending back, tell Imran what to change" className="input col-span-2 row-start-3 py-2" data-testid="signoff-note" />
                  </ActForm>
                </div>
              )}
            </>
          )}
        </div>
      ) : !p.checks ? null : (
        <ActForm action={telcoDecideAction} hidden={{ alert: p.alert }} label={needsSecond ? "Ask Ravi (shift lead) to sign" : "Record decision"} variant="phone" testid="desk-decide" className="mt-4 space-y-3" blocked={ready ? null : blockers[0] ?? "Checking…"} waiting={!ready && blockers.length === 0}
          onBlocked={() => document.querySelector(blockers[0]?.startsWith("Open the evidence") || blockers[0]?.startsWith("Count it") ? "[data-testid=telco-evidence]" : blockers[0]?.startsWith("Give every paid link") ? "[data-testid=telco-trace]" : blockers[0]?.startsWith("Run the checks") ? "[data-testid=auto-checks]" : "[data-testid=desk-decide]")?.scrollIntoView({ block: "start", behavior: "smooth" })}>
          <p className="label">Pick one</p>
          {p.sentBack && <p className="rounded-xl bg-[var(--warn-tint)] px-3 py-2 text-[13px] text-[var(--warn)]">{p.sentBack.by} sent {p.sentBack.mine ? "your" : `${p.sentBack.to}'s`} last call back: &ldquo;{p.sentBack.note}&rdquo;</p>}
          {p.sentBack?.mine && <input name="reply" value={reply} onChange={(e) => setReply(e.target.value)} placeholder={`Your answer to ${p.sentBack.by.split(" ")[0]} (one line, your words)`} className="input w-full py-2" data-testid="desk-reply" />}
          <fieldset className="grid gap-1.5 sm:grid-cols-2">
            {order.map((o) => (
              <label key={o.action} className={`flex items-start gap-2 rounded-xl px-2.5 py-2 text-[13.5px] ${o.ready ? "cursor-pointer hover:bg-white/70 has-[:checked]:bg-[var(--accent-tint)]" : ""}`} data-testid={`desk-opt-${o.action}`}>
                {o.ready ? <input type="radio" name="action" value={o.action} checked={act === o.action} onChange={() => { setAct(o.action); setAnswers({}); setCheck(null); setPre(null); if (o.action !== p.ai.suggest && reason === "Signals match the suggestion") setReason(""); }} className="mt-1 accent-[var(--phone)]" /> : <span className="mt-1 w-[13px] shrink-0" aria-hidden />}
                <span>{label(o.action, ceir)}{o.action === p.ai.suggest && <span className="chip chip-grey ml-1.5">AI</span>}
                  {o.ready && (o.stops ? <span className="chip chip-bad ml-1.5" data-testid="opt-records">Records rule it out</span> : o.reds ? <span className="chip chip-warn ml-1.5" data-testid="opt-records">{o.reds} red check{o.reds === 1 ? "" : "s"} against</span> : <span className="chip chip-good ml-1.5" data-testid="opt-records">Records allow it</span>)}
                  {o.ready && o.stops && <span className="block text-[12px] text-[var(--bad)]">{o.stops}</span>}
                  {(() => { const h = p.hurt.find((x) => x.action === o.action); const g = h?.genuine ?? 0; return <span className={`block text-[12px] ${g ? "text-[var(--warn)]" : "muted"}`} data-testid="opt-cuts">{h?.line || (g ? `Cuts ${g} genuine line${g === 1 ? "" : "s"}` : "Cuts no genuine line")}{h?.second || h?.high ? " Needs the shift lead's signature." : ""}</span>; })()}
                  {!o.ready && <span className="block text-[12px] muted">Needs: {o.missing.join("; ")}. <a className="link" href={o.find ?? `/telco/work?alert=${p.alert}`} data-testid={`desk-find-${o.action}`}>Find it</a></span>}
                  {act === o.action && <span className="mt-1 block"><ClearPick show onClear={clear} testid="desk-clear" /></span>}</span>
              </label>
            ))}
          </fieldset>
          {act === "BAR_IMEI" && (
            <label className="flex items-start gap-2 text-[13px]">
              <input type="checkbox" name="ceir" checked={ceir} onChange={(e) => setCeir(e.target.checked)} className="switch mt-0.5" data-testid="desk-ceir" />
              <span>Also ask DoT for a national block (CEIR)</span>
            </label>
          )}
          {cite.map((k) => <input key={k} type="hidden" name="cite" value={k} />)}
          {pickedNow.map((k) => <input key={`r-${k}`} type="hidden" name="rests" value={k} />)}
          {act && citable.length > 0 && (
            <div data-testid="cite-chips">
              <p className="text-[13px]"><b>Rests on</b> (pick 1 or 2):</p>
              <div className="mt-1 flex flex-wrap gap-1.5">{(allChips ? citable : citable.slice(0, 6)).map((m) => {
                const on = pickedNow.includes(m.key);
                return <button key={m.key} type="button" className={`chip chip-wrap ${on ? "chip-good" : "chip-grey"}`} aria-pressed={on} data-testid="cite-chip"
                  onClick={() => setPicked((x) => on ? x.filter((k) => k !== m.key) : [...x.filter((k) => citable.some((c) => c.key === k)).slice(-1), m.key])}>{on && <Check size={11} className="mr-1 inline" aria-hidden />}{m.label}</button>;
              })}{!allChips && citable.length > 6 && <button type="button" className="link text-[12.5px]" onClick={() => setAllChips(true)} data-testid="cite-more">{citable.length - 6} more</button>}</div>
            </div>
          )}
          {against.length > 0 && (
            <div className="space-y-2" data-testid="desk-against">
              <p className="text-[13px] font-semibold text-[var(--bad)]">Red check{one ? "s" : ""} against this call</p>
              {one ? (
                <label className="block text-[13px]">
                  <span><b>{against.length} checks</b> speak against it ({names}): {[...new Set(against.map((x) => x.says))].join("; ")}. Why don&apos;t they change the call?</span>
                  <textarea rows={2} className="input mt-1" value={answers[against[0]!.key] ?? ""} onChange={(e) => { const w = e.target.value; setAnswers(Object.fromEntries(against.map((x) => [x.key, w]))); }} data-testid="desk-answer" />
                  {against.map((x) => <input key={x.key} type="hidden" name={`answer:${x.key}`} value={answers[x.key] ?? ""} />)}
                </label>
              ) : against.map((x) => (
                <label key={x.key} className="block text-[13px]">
                  <span><b>{x.label}</b> shows {x.says}. Why doesn&apos;t it change the call?</span>
                  <textarea name={`answer:${x.key}`} rows={2} className="input mt-1" value={answers[x.key] ?? ""} onChange={(e) => setAnswers((a) => ({ ...a, [x.key]: e.target.value }))} data-testid="desk-answer" />
                </label>
              ))}
            </div>
          )}
          {act && <div className="flex flex-wrap gap-3">
            <select name="reason" aria-label="Reason for this decision" className="input max-w-[360px]" value={reason} onChange={(e) => setReason(e.target.value)} data-testid="desk-reason">
              <option value="">Why (pick one)…</option>
              {fitting.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <input value={note} onChange={e => setNote(e.target.value)} placeholder={reason === "Other" ? "Your reason, in your words" : "Anything Ravi should know? (optional)"} className="input min-w-[200px] flex-1" data-testid="desk-note" />
            <input type="hidden" name="note" value={[citing.length ? `Citing: ${citing.join("; ")}.` : "", note.trim()].filter(Boolean).join(" ")} />
          </div>}
          {p.reportable && p.linked.length > 0 && act && CUTS.includes(act) && (
            <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" name="report" className="mt-0.5" data-testid="desk-report" />
              <span>Report to DoT the {p.linked.length === 1 ? "phone" : `${count(p.linked.length, "phones")}`} of accounts the bank signed as mules:
                <span className="mt-0.5 block mono text-[12px]" data-testid="desk-report-list">{p.linked.map((l) => `${l.msisdn} (${l.name}${l.caseId ? `, ${l.caseId}` : ""})`).join(" · ")}</span></span></label>
          )}
          {needsSecond && <p className="text-[12.5px]" data-testid="desk-second">{signoff}</p>}
          {act && pre && (
            <div className="rounded-xl border border-[var(--line-strong)] p-3" data-testid="precheck">
              <p className="label">Before it goes out: read it back</p>
              <dl className="mt-1.5 grid gap-x-4 gap-y-1 text-[13px] sm:grid-cols-[150px_1fr]">
                <dt>Reason</dt><dd>{reason}{note.trim() && ` — ${note.trim()}`}</dd>
                {reply.trim() && <><dt>Your reply</dt><dd>{reply}</dd></>}
                {one ? <><dt>{against.length} red checks</dt><dd>{answers[against[0]!.key]}</dd></> : against.map(x => <div className="contents" key={x.key}><dt>{x.label}</dt><dd>{answers[x.key]}</dd></div>)}
                {pre.lines.map((x) => (
                  <div key={x.label} className="contents" data-testid="precheck-line" data-tone={x.tone}>
                    <dt className="font-medium">{x.label}</dt>
                    <dd className={x.tone === "bad" ? "text-[var(--bad)]" : x.tone === "warn" ? "text-[var(--warn)]" : x.tone === "good" ? "text-[var(--good,#1a7f4b)]" : ""}>{x.label === "Sign-off" && needsSecond ? signoff : x.text}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
          {!ready && <p className="text-[12.5px] text-[var(--warn)]" data-testid="desk-why-not">{blockers[0] ?? "Checking…"}</p>}
          {!ready && blockers.length > 1 && <ul className="list-disc pl-5 text-[12.5px] text-[var(--warn)]" data-testid="verdict-blocked">{blockers.slice(1).map((b) => <li key={b}>{b}</li>)}</ul>}
        </ActForm>
      )}
    </section>
  );
}
