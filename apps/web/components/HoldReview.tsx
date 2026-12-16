"use client";
import { AskScalpel, type AskAnswer } from "./AskScalpel";
/**
 * The supervisor's review of one hold, with Scalpel as co-worker. Scalpel's brief comes first: four checks, each
 * passed or flagged, each with its key fact on one line and the evidence one click away. He answers Agree or
 * Disagree on every flagged check and on one passed check picked at random (he can answer any other). Scalpel then
 * drafts the decision note from his answers; he edits it and decides. Going against his own answers needs a reason.
 */
import { useEffect, useRef, useState } from "react";
import { Bot, Check, ChevronDown, Shuffle, TriangleAlert } from "lucide-react";
import { ActForm } from "./ActForm";
import { approveCleanAction, decideAction, reviewBriefAction } from "@/app/actions";
import type { HoldReview as Review } from "@/lib/server/review";
import type { BriefCheck, BriefKey } from "@/lib/server/coworker";
import type { Findings } from "@/lib/server/findings";
import { inr, when, day } from "@/lib/format";

const CODES = ["Trail doesn't reach this account", "Amount doesn't match the trail", "Police request not usable yet", "Holder needs a carve-out (pension or salary)", "Looks innocent: don't hold", "Other"];
const CODE_OF: Record<BriefKey, string> = { path: CODES[0]!, amount: CODES[1]!, police: CODES[2]!, income: CODES[3]! };
const VIEW: Record<BriefKey, "path" | "amount" | "police" | "impact"> = { path: "path", amount: "amount", income: "impact", police: "police" };

export interface SavedReview { answers: Record<string, { verdict: string; note: string }>; problem: boolean; findings: Findings; revised: number; passAt?: Record<string, boolean> | null }
export interface PriyaWork { by: string; draft: string | null; final: string; changed: boolean;
  /** A mule call's top-up on Scalpel's own read (paise): agreement with Scalpel, shown plainly, never as a change. */
  topUp?: number | null;
  /** The top-up comes from mule calls on other accounts upstream, not a call on this one. */
  upstream?: boolean; reviewed: string | null; reason: string; note: string | null;
  /** Her call on who holds the money: what she cited, Scalpel's own read, and a review date for "can't tell yet". */
  call?: { role: string; scalpel: string | null; cited: string[]; why: string | null; review: string | null; overdue: boolean; fair: number;
    /** Her standard reason didn't match the account's record: the fact that disagrees. */
    mismatch?: string | null } | null }

export function HoldReview({ pid, r, brief, saved, priya, ask, group = null }: { pid: string; r: Review; brief: BriefCheck[]; saved: SavedReview | null; priya: PriyaWork | null; ask?: AskAnswer[] | null;
  /** This hold is the clean group's picked one: once his saved review finds nothing wrong, approving here approves the group. */
  group?: { pids: string[] } | null }) {
  // Flagged checks show their evidence from the start, so he reads before he answers. Nothing is locked.
  const [open, setOpen] = useState<Set<string>>(() => new Set(brief.filter((c) => !c.pass).map((c) => c.key)));
  const [seen, setSeen] = useState<Set<string>>(() => new Set(brief.filter((c) => !c.pass).map((c) => c.key)));
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(brief.map((c) => [c.key, saved?.answers[c.key]?.verdict ?? ""])));
  useEffect(() => { if (saved) setV(Object.fromEntries(brief.map((c) => [c.key, saved.answers[c.key]?.verdict ?? ""]))); }, [saved, brief]);
  const t0 = useRef(Date.now());
  const [secs, setSecs] = useState(0);
  useEffect(() => { const t = setInterval(() => setSecs(Math.round((Date.now() - t0.current) / 1000)), 1000); return () => clearInterval(t); }, []);
  const left = brief.filter((c) => c.must && !v[c.key]);
  // Unsaved changes: decide opens again once they are saved.
  const dirty = saved ? brief.some((c) => (saved.answers[c.key]?.verdict ?? "") !== (v[c.key] ?? "")) : brief.some((c) => v[c.key]);
  // His answers, read against Scalpel's pass/flag as he saw it when he answered (a later lesson never changes them).
  const passOf = (c: BriefCheck) => saved?.passAt?.[c.key] ?? c.pass;
  const problems = saved ? brief.filter((c) => (passOf(c) ? saved.answers[c.key]?.verdict === "disagree" : saved.answers[c.key]?.verdict !== "disagree")) : [];
  const draftCode = problems[0] ? CODE_OF[problems[0].key] : "";
  const draftNote = problems.length ? `Scalpel's draft: ${problems.map((c) => c.fact).join(" ")}` : "Checked with Scalpel's brief: path, amount, income and police request hold.";
  const [code, setCode] = useState(draftCode);
  useEffect(() => setCode(draftCode), [draftCode]);

  return (
    <div className="mt-4 space-y-3" data-testid="hold-review">
      {priya && (
        <div className={`rounded-xl px-3 py-2.5 text-[13.5px] ${priya.changed ? "bg-[var(--warn-tint)]" : "bg-[var(--surface-2,#f7f8fa)]"}`} data-testid="priya-strip">
          <p className="label">{priya.by}&apos;s work</p>
          {priya.draft ? (
            <p className="mt-0.5">{priya.topUp ? <span data-testid="top-up">Scalpel&apos;s fair share <b>{priya.draft.replace(/^hold /, "")}</b> + <b>{inr(priya.topUp)}</b> {priya.upstream ? "from mule calls upstream" : `from the mule call ${priya.by} signed`}.</span>
              : priya.changed ? <>Scalpel drafted <b>{priya.draft}</b>; {priya.by} changed it to <b>{priya.final}</b>. Why: {priya.reason}{priya.note ? ` (“${priya.note}”)` : ""}.</>
              : <>Scalpel drafted <b>{priya.draft}</b>; {priya.by} {priya.reviewed === "agree" ? "reviewed it and agreed" : priya.reviewed === "unopened" ? "sent it as drafted without opening it" : "kept it"}.{priya.note ? ` “${priya.note}”` : ""}</>}</p>
          ) : <p className="mt-0.5">{priya.by} proposed <b>{priya.final}</b>. {priya.reason}{priya.note ? ` (“${priya.note}”)` : ""}</p>}
          {priya.call && (
            <p className="mt-1" data-testid="priya-call">Her call: <b>{priya.call.role}</b>{priya.call.scalpel && priya.call.scalpel !== priya.call.role ? ` (Scalpel read ${priya.call.scalpel.toLowerCase()})` : ""}. Cited: {priya.call.cited.join(", ")}.{priya.call.why ? ` Why: ${priya.call.why}.` : ""}
              {priya.call.mismatch && <span className="block font-semibold text-[var(--bad)]" data-testid="reason-mismatch">Priya&apos;s reason doesn&apos;t match the data: {priya.call.mismatch}.</span>}
              {priya.call.review && <span className={priya.call.overdue ? " font-semibold text-[var(--bad)]" : ""}> Review by {priya.call.review}{priya.call.overdue ? " (overdue)" : ""}.</span>}</p>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-[var(--line)]">
        <p className="flex items-center gap-1.5 border-b border-[var(--line)] px-3 py-2 label"><Bot size={13} aria-hidden />Scalpel&apos;s review brief: {brief.filter((c) => !c.pass).length ? `${brief.filter((c) => !c.pass).length} flagged` : "nothing flagged"}, {brief.filter((c) => c.must).length} for you to answer</p>
        <ActForm action={reviewBriefAction} hidden={{ pid }} label={saved ? "Save my changed answers" : "Save my review"} testid="save-review" disabled={left.length > 0 || (Boolean(saved) && !dirty)} className="space-y-0">
          <input type="hidden" name="viewed" value={[...seen].join(",")} />
          <input type="hidden" name="seconds" value={secs} />
          {brief.map((c) => {
            const isOpen = open.has(c.key);
            return (
              <div key={c.key} className="border-b border-[var(--line)] px-3 py-2.5" data-testid={`brief-${c.key}`} data-pass={c.pass ? "yes" : "no"} data-must={c.must ? "yes" : "no"}>
                <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                  <span className={`mt-0.5 ${c.pass ? "text-[var(--good)]" : "text-[var(--warn)]"}`}>{c.pass ? <Check size={16} aria-hidden /> : <TriangleAlert size={16} aria-hidden />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold">{c.title}</span>
                    {c.must && !c.spot && <span className="chip chip-warn ml-2">Needs your answer</span>}
                    {c.spot && <span className="chip chip-blue ml-2 inline-flex items-center gap-1" data-testid="brief-spot"><Shuffle size={11} aria-hidden />Random check</span>}
                    <span className="block text-[13.5px]">{c.says}</span>
                    <span className="block text-[12.5px] muted" data-testid="brief-fact">{c.fact}</span>
                  </span>
                  <button type="button" className="btn btn-sm" onClick={() => { setOpen((o) => { const n = new Set(o); if (isOpen) n.delete(c.key); else n.add(c.key); return n; }); setSeen((s) => new Set(s).add(c.key)); }} aria-expanded={isOpen} data-testid={`open-${c.key}`}>
                    {isOpen ? "Hide evidence" : "Open evidence"} <ChevronDown size={14} className={`inline transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden />
                  </button>
                </div>
                {isOpen && (
                  <div className="mt-2 rounded-xl border border-[var(--line)] px-3 py-3 text-[13.5px]">
                    {VIEW[c.key] === "path" && <PathView r={r} />}
                    {VIEW[c.key] === "amount" && <StatementView r={r} />}
                    {VIEW[c.key] === "police" && <PoliceView r={r} />}
                    {VIEW[c.key] === "impact" && <ImpactView r={r} />}
                  </div>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-3 pl-7 text-[13px]">
                  <label className="inline-flex items-center gap-1.5"><input type="radio" name={`v_${c.key}`} value="agree" checked={v[c.key] === "agree"} onChange={() => setV((x) => ({ ...x, [c.key]: "agree" }))} data-testid={`agree-${c.key}`} />{c.pass ? "Yes, it's fine" : "Yes, that's a problem"}</label>
                  <label className="inline-flex items-center gap-1.5"><input type="radio" name={`v_${c.key}`} value="disagree" checked={v[c.key] === "disagree"} onChange={() => setV((x) => ({ ...x, [c.key]: "disagree" }))} data-testid={`disagree-${c.key}`} />{c.pass ? "No, there's a problem" : "No, it's fine"}</label>
                  {v[c.key] === "disagree" && <input name={`n_${c.key}`} className="input flex-1 py-1.5" placeholder="What did you see? (optional)" defaultValue={saved?.answers[c.key]?.note ?? ""} data-testid={`note-${c.key}`} />}
                </div>
              </div>
            );
          })}
          <div className="px-3 pt-3">{left.length > 0 && <p className="text-[12.5px] muted" data-testid="answers-left">Answer {left.map((c) => c.title.toLowerCase()).join(", ")} to save.</p>}</div>
        </ActForm>
        {saved && saved.revised > 0 && <p className="px-3 pb-3 text-[12.5px]"><span className="chip chip-warn" data-testid="revised-chip">answers changed {saved.revised}×</span></p>}
      </div>
      {ask && ask.length > 0 && <AskScalpel answers={ask} testid="vikram-ask" />}

      <div className="space-y-3 border-t border-[var(--line)] pt-4" data-testid="decide-area">
        {!saved || dirty ? <p className="text-[13px] muted" data-testid="decide-locked">{saved ? "Save your changed answers, then decide." : "Answer the checks and save your review; then approve or send back."}</p> : (
          <p className="rounded-xl bg-[var(--phone-tint)] px-3 py-2 text-[13.5px]" data-testid="draft-decision">
            <span className="label flex items-center gap-1.5"><Bot size={12} aria-hidden />Scalpel&apos;s draft decision, from your answers</span>
            {problems.length ? <>Send back: {problems.map((c) => c.title.toLowerCase()).join(", ")}. Approving it anyway needs your written reason (Meera sees it).</> : <>Approve: every check holds on your answers.</>}
          </p>
        )}
        <div className="flex flex-wrap items-start gap-3">
          {group && saved && !dirty && !problems.length ? (
            <ActForm action={approveCleanAction} hidden={{ pids: group.pids.join(",") }} label={`Approve all ${group.pids.length}`} testid="spot-clean-approve" pendingLabel="Approving…" className="flex flex-wrap items-center gap-2">
              <input name="note" className="input w-72 py-2" data-testid="spot-clean-note" placeholder="One note for all of them (Meera sees it)" />
            </ActForm>
          ) : (
          <ActForm action={decideAction} hidden={{ pid, approve: "yes", seconds: secs }} label="Approve" testid="approve" disabled={!saved || dirty} className="flex flex-wrap items-center gap-2">
            <input key={`a-${saved?.revised}-${problems.length}`} name="note" defaultValue={saved && !problems.length ? draftNote : ""} placeholder={problems.length ? "Why approve anyway? (needed)" : "Note"} className="input w-72 py-2" data-testid="approve-note" />
          </ActForm>
          )}
          <ActForm action={decideAction} hidden={{ pid, approve: "no", seconds: secs, code }} label="Send back" variant="danger" testid="reject" disabled={!saved || dirty} className="grid min-w-[300px] flex-1 gap-2">
            <select className="input py-2" value={code} onChange={(e) => setCode(e.target.value)} data-testid="back-code" aria-label="Why send it back">
              <option value="">Why send it back?</option>
              {CODES.map((x) => <option key={x}>{x}</option>)}
            </select>
            <input key={`b-${saved?.revised}-${problems.length}`} name="note" defaultValue={problems.length ? draftNote : ""} placeholder="Note to Priya" className="input py-2" data-testid="back-note" />
          </ActForm>
        </div>
      </div>
      <p className="text-[12px] muted">Time on this hold: <span className="timer">{secs >= 60 ? `${Math.floor(secs / 60)} min ${secs % 60} s` : `${secs} s`}</span>. Compliance sees Scalpel&apos;s brief, your answers and any changes.</p>
    </div>
  );
}

function PathView({ r }: { r: Review }) {
  if (!r.path.length) return <p>The officer&apos;s saved trail has no pinned payment into this account.</p>;
  return (
    <div>
      <p className="muted">From the officer&apos;s saved trail{r.trailVersion ? ` (version ${r.trailVersion})` : ""}: the pinned steps that lead here, named as the statement names them.</p>
      <ol className="mt-2 space-y-1.5" data-testid="review-path">
        {r.path.map((s, i) => (
          <li key={s.id} className="flex flex-wrap items-baseline gap-x-2">
            <span className="mono text-[12px] muted">{i + 1}.</span>
            <span>{s.from}</span><span className="muted">→</span><span className="font-medium">{s.to}</span>
            <span className="money">{inr(s.amount)}</span><span className="text-[12px] muted">{when(s.at)} · <span className="mono">{s.id}</span></span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function StatementView({ r }: { r: Review }) {
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-3 gap-3">
        <div><dt className="label">Hold asked</dt><dd className="money text-[16px]">{inr(r.sum.hold)}</dd></div>
        <div><dt className="label">Officer&apos;s figure</dt><dd className="money text-[16px]">{r.sum.officer === null ? "none written" : inr(r.sum.officer)}</dd></div>
        <div><dt className="label">Police asked</dt><dd className="money text-[16px]">{r.sum.asked === null ? "Whole a/c" : inr(r.sum.asked)}</dd></div>
      </dl>
      <div className="rounded-xl border border-[var(--line)] p-3" data-testid="money-sum">
        <p className="label">How the victims&apos; money here adds up</p>
        <table className="mt-1 w-full text-[12.5px]">
          <thead><tr className="muted"><th className="text-left font-normal">Credit</th><th className="text-right font-normal">Payment</th><th className="text-right font-normal">Victims&apos; money in it</th><th className="text-right font-normal">Running total</th></tr></thead>
          <tbody>
            {r.money.ins.map((x) => (
              <tr key={x.id} data-testid="money-in"><td>{x.from} <span className="mono muted">{x.id}</span></td><td className="money text-right">{inr(x.amount)}</td><td className="money text-right">{inr(x.victims)}</td><td className="money text-right">{inr(x.running)}</td></tr>
            ))}
            <tr className="border-t border-[var(--line)]"><td colSpan={3}>Moved on again ({r.money.outCount} {r.money.outCount === 1 ? "payment" : "payments"} out)</td><td className="money text-right" data-testid="money-out">− {inr(r.money.outTotal)}</td></tr>
            {r.money.other > 0 && <tr><td colSpan={3}>Victims of other cases, also here</td><td className="money text-right" data-testid="money-other">+ {inr(r.money.other)}</td></tr>}
            <tr className="font-semibold"><td colSpan={3}>Victims&apos; money here</td><td className="money text-right" data-testid="money-still">{inr(r.money.still)}</td></tr>
          </tbody>
        </table>
        <p className={`mt-1 text-[12.5px] ${r.sum.hold <= r.money.still + 100 ? "text-[var(--good)]" : "text-[var(--bad)]"}`} data-testid="money-vs-hold">
          Hold {inr(r.sum.hold)} {r.sum.hold <= r.money.still + 100 ? "is within" : "is more than"} the {inr(r.money.still)} of victims&apos; money here.
        </p>
      </div>
      {r.rows.length > 0 ? (
        <div className="max-h-[300px] overflow-auto">
          <table className="table w-full min-w-[600px] text-[12.5px]" data-testid="review-rows">
            <thead><tr><th>Time</th><th>From / to</th><th className="text-right">Debit</th><th className="text-right">Credit</th><th className="text-right">Balance</th></tr></thead>
            <tbody>
              {r.rows.map((x) => (
                <tr key={x.id} data-pinned={x.pinned ? "yes" : "no"}>
                  <td className="whitespace-nowrap">{when(x.at)}</td>
                  <td className="max-w-[240px]"><span className="block">{x.other}{x.pinned && <span className="chip chip-grey ml-1.5">pinned</span>}</span><span className="mono block truncate muted">{x.narration}</span></td>
                  <td className="money text-right">{x.dir === "out" ? inr(x.amount) : ""}</td>
                  <td className="money text-right">{x.dir === "in" ? inr(x.amount) : ""}</td>
                  <td className="money text-right">{inr(x.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[12px] muted">Opening balance {inr(r.opening)}. Every row in the window, a day either side of the officer&apos;s pins.</p>
        </div>
      ) : <p className="muted">No statement rows in the trail&apos;s window.</p>}
    </div>
  );
}

function PoliceView({ r }: { r: Review }) {
  const p = r.police;
  return (
    <dl className="grid gap-2 sm:grid-cols-2" data-testid="review-police">
      <div><dt className="label">Request</dt><dd className="mono">{p.id}</dd></div>
      <div><dt className="label">From</dt><dd>{p.issuer}</dd></div>
      <div><dt className="label">Signed</dt><dd>{p.signed ? "Yes" : "No"}</dd></div>
      <div><dt className="label">Magistrate told</dt><dd>{p.magistrate ? day(p.magistrate) : "Not yet"}</dd></div>
      <div><dt className="label">Asks for</dt><dd>{p.asked}</dd></div>
      <div><dt className="label">Received</dt><dd>{when(p.receivedAt, true)}</dd></div>
    </dl>
  );
}

function ImpactView({ r }: { r: Review }) {
  const i = r.impact;
  return (
    <div data-testid="review-impact">
      <dl className="grid grid-cols-3 gap-3">
        <div><dt className="label">Balance now</dt><dd className="money text-[16px]">{inr(i.balance)}</dd></div>
        <div><dt className="label">Hold</dt><dd className="money text-[16px]">{inr(i.hold)}</dd></div>
        <div><dt className="label">Left to use</dt><dd className="money text-[16px]">{inr(i.left)}</dd></div>
      </dl>
      <p className="mt-2">{i.before ? <>Before this period: {i.before}{i.monthly ? ` (about ${inr(i.monthly)} a month)` : ""}</> : "No regular income on record before this period."}</p>
    </div>
  );
}
