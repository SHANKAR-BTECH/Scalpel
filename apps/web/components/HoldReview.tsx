"use client";
import { AskScalpel, type AskAnswer } from "./AskScalpel";
/**
 * The supervisor's review of one hold, with Scalpel as co-worker. Scalpel's brief comes first: four checks, each
 * passed or flagged, each with its key fact on one line. The checks that need him (flagged ones, one passed check
 * picked at random, and the amount when a mule call moved it) have their evidence open; he answers Fine or Problem.
 * His answers pick the one button, Approve or Send back, with a drafted note; it saves his review and the decision
 * together. Going the other way needs his own written reason.
 */
import { useEffect, useRef, useState } from "react";
import { Bot, Check, ChevronDown, Circle, Shuffle, TriangleAlert } from "lucide-react";
import { ActForm } from "./ActForm";
import { reviewDecideAction } from "@/app/actions";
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
  call?: { role: string; scalpel: string | null; cited: string[]; why: string | null; review: string | null; overdue: boolean; fair: number; how?: string | null;
    /** Her standard reason didn't match the account's record: the fact that disagrees. */
    mismatch?: string | null } | null }

export function HoldReview({ pid, r, brief, saved, priya, ask, group = null }: { pid: string; r: Review; brief: BriefCheck[]; saved: SavedReview | null; priya: PriyaWork | null; ask?: AskAnswer[] | null;
  /** This hold is the clean group's picked one: when his answers find nothing wrong, approving here approves the group. */
  group?: { pids: string[] } | null }) {
  // The checks that need him show their evidence from the start, so he reads before he answers.
  const must = brief.filter((c) => c.must);
  const [open, setOpen] = useState<Set<string>>(() => new Set(must.map((c) => c.key)));
  // Kept apart on the record: evidence he opened himself, and evidence that was open already and came on his screen.
  const [viewed, setViewed] = useState<string[]>([]);
  const [shown, setShown] = useState<string[]>([]);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === "undefined") return;
    const o = new IntersectionObserver((es) => es.forEach((e) => {
      const k = (e.target as HTMLElement).dataset.evidence!;
      if (e.isIntersecting) setShown((x) => (x.includes(k) ? x : [...x, k]));
    }), { threshold: 0.3 });
    root.current.querySelectorAll("[data-evidence]").forEach((el) => o.observe(el));
    return () => o.disconnect();
  }, []);
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(brief.map((c) => [c.key, saved?.answers[c.key]?.verdict ?? ""])));
  const [notes, setNotes] = useState<Record<string, string>>(() => Object.fromEntries(brief.map((c) => [c.key, saved?.answers[c.key]?.note ?? ""])));
  const t0 = useRef(Date.now());
  const [secs, setSecs] = useState(0);
  useEffect(() => { const t = setInterval(() => setSecs(Math.round((Date.now() - t0.current) / 1000)), 1000); return () => clearInterval(t); }, []);
  // On the record an answer agrees or disagrees with Scalpel; on screen it is always Fine or Problem.
  const fineIs = (c: BriefCheck) => (c.pass ? "agree" : "disagree"), problemIs = (c: BriefCheck) => (c.pass ? "disagree" : "agree");
  const left = must.filter((c) => !v[c.key]);
  const problems = brief.filter((c) => v[c.key] === problemIs(c));
  const names = (l: BriefCheck[]) => l.map((c) => c.title.toLowerCase()).join(", ");
  const answered = brief.filter((c) => v[c.key]), rest = brief.filter((c) => !v[c.key]);
  const waits = left.length ? `Answer ${names(left)} first: Fine or Problem.` : null;
  // His answers decide the main button; the other way is one small link and needs his own written reason.
  const [flip, setFlip] = useState(false);
  const [flag, setFlag] = useState(false);
  const back = problems.length > 0 !== flip;
  const key = problems.map((c) => c.key).join("+");
  useEffect(() => setFlip(false), [key]);
  const all = group && !problems.length ? group.pids : null;
  const [code, setCode] = useState("");
  const draftCode = problems[0] ? CODE_OF[problems[0].key] : "";
  useEffect(() => setCode(draftCode), [draftCode]);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => setNote(null), [key, flip]);
  const drafted = flip ? "" : problems.length ? problems.map((c) => c.fact).join(" ") : `Checked ${names(answered)}: fine.`;
  const words = note ?? drafted;
  const fields: Record<string, string | number> = { pid, viewed: viewed.join(","), shown: shown.join(","), seconds: secs };
  for (const c of brief) { fields[`v_${c.key}`] = v[c.key] ?? ""; fields[`n_${c.key}`] = v[c.key] === problemIs(c) ? notes[c.key] ?? "" : ""; fields[`was_${c.key}`] = c.pass ? "pass" : "flag"; }
  const reasonLeft = flip && words.trim().length < 10 ? (back ? "You found no problem: say why it goes back (at least 10 letters)." : "Your answers found a problem: say why you approve it anyway (at least 10 letters).") : null;

  return (
    <div ref={root} className="mt-4 space-y-3" data-testid="hold-review">
      {priya && (
        <div className={`rounded-xl px-3 py-2.5 text-[13.5px] ${priya.changed ? "bg-[var(--warn-tint)]" : "bg-[var(--surface-2,#f7f8fa)]"}`} data-testid="priya-strip">
          <p className="label">{priya.by}&apos;s work</p>
          {priya.draft ? (
            <p className="mt-0.5">{priya.topUp ? <span data-testid="top-up">Scalpel&apos;s fair share <b>{priya.draft.replace(/^hold /, "")}</b> + <b>{inr(priya.topUp)}</b> {priya.upstream ? "from mule calls upstream" : `from the mule call ${priya.by} signed`}.</span>
              : priya.changed ? <>Scalpel drafted <b>{priya.draft}</b>; {priya.by} changed it to <b>{priya.final}</b>. Why: {priya.reason}{priya.note ? ` (“${priya.note}”)` : ""}.</>
              : <>Scalpel drafted <b>{priya.draft}</b>; {priya.by} {priya.reviewed === "agree" ? "reviewed it and agreed" : priya.reviewed === "unopened" ? "sent it as drafted" : "kept it"}.{priya.note ? ` “${priya.note}”` : ""}</>}</p>
          ) : <p className="mt-0.5">{priya.by} proposed <b>{priya.final}</b>. {priya.reason}{priya.note ? ` (“${priya.note}”)` : ""}</p>}
          {priya.call && (
            <p className="mt-1" data-testid="priya-call">Her call: <b>{priya.call.role}</b>{priya.call.scalpel && priya.call.scalpel !== priya.call.role ? ` (Scalpel read ${priya.call.scalpel.toLowerCase()})` : ""}. Cited: {priya.call.cited.join(", ")}.{priya.call.why ? ` Why: ${priya.call.why}.` : ""}{priya.call.how ? ` ${priya.call.how}` : ""}
              {priya.call.mismatch && <span className="block font-semibold text-[var(--bad)]" data-testid="reason-mismatch">Priya&apos;s reason doesn&apos;t match the data: {priya.call.mismatch}.</span>}
              {priya.call.review && <span className={priya.call.overdue ? " font-semibold text-[var(--bad)]" : ""}> Review by {priya.call.review}{priya.call.overdue ? " (overdue)" : ""}.</span>}</p>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-[var(--line)]">
        <p className="flex items-center gap-1.5 px-3 py-2 label"><Bot size={13} aria-hidden />Scalpel&apos;s review brief: {brief.filter((c) => !c.pass).length ? `${brief.filter((c) => !c.pass).length} flagged` : "nothing flagged"}, {must.length} for you to answer</p>
        {[...must, ...brief.filter((c) => !c.must)].map((c) => {
          const isOpen = open.has(c.key), ans = v[c.key];
          return (
            <div key={c.key} className="border-t border-[var(--line)] px-3 py-2.5" data-testid={`brief-${c.key}`} data-pass={c.pass ? "yes" : "no"} data-must={c.must ? "yes" : "no"}>
              <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                {/* A check that waits for him never wears a tick: the tick is his, or Scalpel's on a check it settled. */}
                <span className={`mt-0.5 ${ans === problemIs(c) || (!ans && !c.pass) ? "text-[var(--warn)]" : ans || !c.must ? "text-[var(--good)]" : "text-[var(--muted)]"}`}>{ans === problemIs(c) || (!ans && !c.pass) ? <TriangleAlert size={16} aria-hidden /> : ans || !c.must ? <Check size={16} aria-hidden /> : <Circle size={16} aria-hidden />}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{c.title}</span>
                  {!c.pass && <span className="chip chip-warn ml-2">Flagged</span>}
                  {c.spot && <span className="chip chip-blue ml-2 inline-flex items-center gap-1" data-testid="brief-spot"><Shuffle size={11} aria-hidden />Random check</span>}
                  <span className="block text-[13.5px]">{c.says}</span>
                  <span className="block text-[12.5px] muted" data-testid="brief-fact">{c.fact}</span>
                </span>
                <button type="button" className="btn btn-sm" onClick={() => { setOpen((o) => { const n = new Set(o); if (isOpen) n.delete(c.key); else n.add(c.key); return n; }); if (!isOpen) setViewed((x) => (x.includes(c.key) ? x : [...x, c.key])); }} aria-expanded={isOpen} data-testid={`open-${c.key}`}>
                  {isOpen ? "Hide evidence" : "Open evidence"} <ChevronDown size={14} className={`inline transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden />
                </button>
              </div>
              {isOpen && (
                <div className="mt-2 rounded-xl border border-[var(--line)] px-3 py-3 text-[13.5px]" data-evidence={c.must ? c.key : undefined} data-testid={`evidence-${c.key}`}>
                  {VIEW[c.key] === "path" && <PathView r={r} />}
                  {VIEW[c.key] === "amount" && <StatementView r={r} />}
                  {VIEW[c.key] === "police" && <PoliceView r={r} />}
                  {VIEW[c.key] === "impact" && <ImpactView r={r} />}
                </div>
              )}
              {(c.must || isOpen || ans) && (
                <div className={`mt-2 flex flex-wrap items-center gap-2 text-[13px] ${flag && c.must && !ans ? "w-fit rounded-lg ring-2 ring-[var(--bad)]" : ""}`}>
                  {([["Fine", fineIs(c)], ["Problem", problemIs(c)]] as const).map(([say, val]) => (
                    <label key={say} className={`inline-flex cursor-pointer items-center gap-1.5 rounded border px-3 py-1.5 ${ans === val ? "border-[var(--fg)] bg-[var(--hi)] font-semibold" : "border-[var(--line-strong)] bg-white"}`}>
                      <input type="radio" name={`answer-${pid}-${c.key}`} checked={ans === val} onChange={() => setV((x) => ({ ...x, [c.key]: val }))} data-testid={`${val}-${c.key}`} />{say}
                    </label>
                  ))}
                  {ans === problemIs(c) && <input className="input flex-1 py-1.5" aria-label={`What you saw on ${c.title.toLowerCase()}`} placeholder="What did you see? (optional)" value={notes[c.key] ?? ""} onChange={(e) => setNotes((x) => ({ ...x, [c.key]: e.target.value }))} data-testid={`note-${c.key}`} />}
                </div>
              )}
            </div>
          );
        })}
        {saved && saved.revised > 0 && <p className="px-3 pb-3 text-[12.5px]"><span className="chip chip-warn" data-testid="revised-chip">answers changed {saved.revised}×</span></p>}
      </div>
      {ask && ask.length > 0 && <AskScalpel answers={ask} testid="vikram-ask" />}

      <div className="space-y-2 border-t border-[var(--line)] pt-4" data-testid="decide-area">
        <p className="text-[13px]" data-testid="checked-line">{answered.length ? <>You checked: <b>{names(answered)}</b>.</> : "You have checked nothing yet."}{rest.length > 0 && <span className="muted"> Not checked by you: {names(rest)}.</span>}</p>
        <ActForm key={back ? "back" : "approve"} action={reviewDecideAction} hidden={{ ...fields, approve: back ? "no" : "yes", code: back ? code : "", group: !back && all ? all.join(",") : "", note: words }}
          label={back ? "Send back" : all ? `Approve all ${all.length}` : `Approve ${inr(r.sum.hold)}`} variant={back ? "danger" : "primary"} testid={back ? "reject" : all ? "spot-clean-approve" : "approve"} pendingLabel={back ? "Sending back…" : "Approving…"}
          blocked={waits ?? (back && !code ? "Pick why you are sending it back." : reasonLeft)} onBlocked={() => setFlag(true)} className="space-y-2">
          {!waits && (
            <div className="flex flex-wrap gap-2">
              {back && <select className="input max-w-[300px] py-2" value={code} onChange={(e) => setCode(e.target.value)} data-testid="back-code" aria-label="Why send it back">
                <option value="">Why send it back?</option>
                {CODES.map((x) => <option key={x}>{x}</option>)}
              </select>}
              <input className="input min-w-[260px] flex-1 py-2" aria-label={back ? "Note to the officer" : "Note"} value={words} onChange={(e) => setNote(e.target.value)} placeholder={flip ? "Your reason (Meera sees it)" : back ? "Note to the officer" : "Note (Meera sees it)"} data-testid={back ? "back-note" : all ? "spot-clean-note" : "approve-note"} />
            </div>
          )}
        </ActForm>
        {!waits && <button type="button" className="text-[13px] underline underline-offset-2" onClick={() => setFlip((x) => !x)} data-testid="decide-other">{flip ? "Go back" : back ? "Approve it anyway" : "Send it back instead"}</button>}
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
