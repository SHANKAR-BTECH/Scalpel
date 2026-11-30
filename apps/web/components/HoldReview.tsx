"use client";
/**
 * The supervisor's check of one hold. He reads the neutral evidence (the officer's path, the full statement window,
 * the police request, what the hold leaves), writes his own findings and locks them on the server. Only then does
 * the rule-based assistant say where the record disagrees with him, and the AI's view opens. He may revise; the
 * record counts each revision as made after the assistant. Going against his own findings needs a written reason.
 */
import { useEffect, useRef, useState } from "react";
import { Bot, ChevronDown, Lock } from "lucide-react";
import { ActForm } from "./ActForm";
import { decideAction, lockFindingsAction } from "@/app/actions";
import type { HoldReview as Review } from "@/lib/server/review";
import type { Findings } from "@/lib/server/findings";
import { inr, when, day } from "@/lib/format";

const CODES = ["Trail doesn't reach this account", "Amount doesn't match the trail", "Police request not usable yet", "Holder needs a carve-out (pension or salary)", "Looks innocent: don't hold", "Other"];
const MISSING = ["Not signed", "Magistrate not told", "Asks for the whole account", "Other"];
const VIEWS: { key: "path" | "amount" | "police" | "impact"; title: string; ask: string }[] = [
  { key: "path", title: "Money path", ask: "The steps the officer's trail says lead to this account." },
  { key: "amount", title: "Statement", ask: "Every row in the window the trail covers. Her pins are marked." },
  { key: "police", title: "Police request", ask: "The request as it reached the bank." },
  { key: "impact", title: "Holder impact", ask: "What the hold leaves the holder." },
];

export interface LockedView { findings: Findings; revisedAfter: number; problem: boolean; disagree: { area: string; text: string }[] }

export function HoldReview({ pid, r, ai, locked }: { pid: string; r: Review; ai?: { text: string | null; score: string | null; clash: string | null }; locked: LockedView | null }) {
  const [open, setOpen] = useState<string | null>("path");
  const [editing, setEditing] = useState(!locked);
  const [code, setCode] = useState("");
  const t0 = useRef(Date.now());
  const [secs, setSecs] = useState(0);
  useEffect(() => { const t = setInterval(() => setSecs(Math.round((Date.now() - t0.current) / 1000)), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (locked) setEditing(false); }, [locked]);

  return (
    <div className="mt-4 space-y-3" data-testid="hold-review">
      {r.seed && <p className="chip chip-grey" data-testid="seed-chip">Demo seed</p>}
      {VIEWS.map((c) => (
        <div key={c.key} className="rounded-xl border border-[var(--line)]" data-testid={`check-${c.key}`}>
          <button type="button" onClick={() => setOpen((o) => (o === c.key ? null : c.key))} aria-expanded={open === c.key} className="flex w-full items-center gap-3 px-3 py-2.5 text-left" data-testid={`open-${c.key}`}>
            <span className="flex-1"><span className="font-semibold">{c.title}</span><span className="block text-[12.5px] muted">{c.ask}</span></span>
            <ChevronDown size={16} className={`transition-transform ${open === c.key ? "rotate-180" : ""}`} aria-hidden />
          </button>
          {open === c.key && (
            <div className="border-t border-[var(--line)] px-3 py-3 text-[13.5px]">
              {c.key === "path" && <PathView r={r} />}
              {c.key === "amount" && <StatementView r={r} />}
              {c.key === "police" && <PoliceView r={r} />}
              {c.key === "impact" && <ImpactView r={r} />}
            </div>
          )}
        </div>
      ))}

      {editing ? (
        <ActForm action={lockFindingsAction} hidden={{ pid }} label={locked ? "Lock revised findings" : "Lock my findings"} variant="primary" testid="lock-findings" className="space-y-3 rounded-2xl border border-[var(--line)] p-3">
          <p className="flex items-center gap-1.5 font-semibold"><Lock size={14} aria-hidden />Your findings</p>
          <fieldset className="space-y-1 text-[13.5px]">
            <legend className="label">Money path</legend>
            <label className="flex items-center gap-2"><input type="radio" name="path" value="reaches" defaultChecked={locked?.findings.path === "reaches"} required data-testid="f-path-reaches" />Every step holds, back to a victim&apos;s payment</label>
            <label className="flex items-center gap-2"><input type="radio" name="path" value="broken" defaultChecked={locked?.findings.path === "broken"} data-testid="f-path-broken" />A step doesn&apos;t hold</label>
            <select name="weakStep" className="input mt-1" defaultValue={locked?.findings.weakStep ?? ""} data-testid="f-weak">
              <option value="">If a step doesn&apos;t hold: which one?</option>
              {r.path.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.from} → {s.to}, {inr(s.amount)}</option>)}
            </select>
            <input name="why" className="input" placeholder="Why that step doesn't hold" defaultValue={locked?.findings.why ?? ""} data-testid="f-why" />
          </fieldset>
          <fieldset className="space-y-1 text-[13.5px]">
            <legend className="label">Amount</legend>
            <label className="flex items-center gap-2"><input type="radio" name="amount" value="within" defaultChecked={locked?.findings.amount === "within"} required data-testid="f-amount-within" />The hold stays within the victims&apos; money I can see</label>
            <label className="flex items-center gap-2"><input type="radio" name="amount" value="too-much" defaultChecked={locked?.findings.amount === "too-much"} data-testid="f-amount-over" />The hold is more than that</label>
            <span className="mt-1 block">Does the holder need a carve-out (pension or salary)?</span>
            <label className="mr-4 inline-flex items-center gap-2"><input type="radio" name="carveOut" value="yes" defaultChecked={locked?.findings.carveOut === true} required data-testid="f-carve-yes" />Yes</label>
            <label className="inline-flex items-center gap-2"><input type="radio" name="carveOut" value="no" defaultChecked={locked?.findings.carveOut === false} data-testid="f-carve-no" />No</label>
          </fieldset>
          <fieldset className="space-y-1 text-[13.5px]">
            <legend className="label">Police request</legend>
            <label className="flex items-center gap-2"><input type="radio" name="police" value="usable" defaultChecked={locked?.findings.police === "usable"} required data-testid="f-police-usable" />Usable as it stands</label>
            <label className="flex items-center gap-2"><input type="radio" name="police" value="not-usable" defaultChecked={locked?.findings.police === "not-usable"} data-testid="f-police-not" />Not usable. Missing:</label>
            <span className="flex flex-wrap gap-x-4 gap-y-1 pl-6">
              {MISSING.map((m) => <label key={m} className="inline-flex items-center gap-1.5"><input type="checkbox" name="missing" value={m} defaultChecked={locked?.findings.missing.includes(m)} data-testid="f-missing" />{m}</label>)}
            </span>
          </fieldset>
          <p className="text-[12.5px] muted">Locked findings go into the record. The assistant compares them with the record only after you lock them.</p>
        </ActForm>
      ) : locked && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-[var(--line)] p-3 text-[13.5px]" data-testid="my-findings">
            <p className="flex items-center gap-1.5 font-semibold"><Lock size={14} aria-hidden />Your locked findings{locked.revisedAfter > 0 && <span className="chip chip-warn ml-1.5" data-testid="revised-chip">revised {locked.revisedAfter}× after the assistant</span>}</p>
            <ul className="mt-1 space-y-0.5">
              <li>Money path: {locked.findings.path === "reaches" ? "every step holds" : `step ${r.path.findIndex((s) => s.id === locked.findings.weakStep) + 1} doesn't hold (${locked.findings.why})`}</li>
              <li>Amount: {locked.findings.amount === "within" ? "within the victims' money" : "more than the victims' money"}; carve-out {locked.findings.carveOut ? "needed" : "not needed"}</li>
              <li>Police request: {locked.findings.police === "usable" ? "usable" : `not usable (${locked.findings.missing.join(", ")})`}</li>
            </ul>
            <button type="button" className="link mt-1 text-[12.5px]" onClick={() => setEditing(true)} data-testid="revise">Revise my findings</button>
          </div>
          <div className="rounded-2xl bg-[var(--phone-tint)] p-3 text-[13.5px]" data-testid="assistant">
            <p className="flex items-center gap-1.5 label"><Bot size={13} aria-hidden />Assistant (rule-based) · where the record disagrees with you</p>
            {locked.disagree.length === 0 ? <p className="mt-1" data-testid="assistant-agrees">The record agrees with your findings on all three.</p> : (
              <ul className="mt-1 space-y-1.5" data-testid="assistant-disagree">
                {locked.disagree.map((x) => <li key={x.area + x.text}><b>{x.area}:</b> {x.text}</li>)}
              </ul>
            )}
            <p className="mt-2 text-[12px] muted">I compare, I don&apos;t decide. The call is yours.</p>
          </div>
          <div className="space-y-1 text-[13.5px]" data-testid="review-ai">
            {ai?.text && <p><span className="label block">Officer&apos;s AI suggested</span>{ai.text}</p>}
            {ai?.score && <p><span className="label block">Mule score</span>{ai.score}</p>}
            {ai?.clash && <p className="rounded-xl bg-[var(--warn-tint)] px-3 py-2 text-[var(--warn)]"><b>Evidence clashes:</b> {ai.clash}</p>}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-start gap-3 border-t border-[var(--line)] pt-4">
        {!locked && <p className="w-full text-[13px] muted" data-testid="decide-locked">Approve and send back open once your findings are locked.</p>}
        {locked && <p className="w-full text-[12.5px] muted">Your findings {locked.problem ? "say this hold has a problem: approving it needs a written reason" : "found no problem: sending it back needs a written reason"}. Meera sees it.</p>}
        <ActForm action={decideAction} hidden={{ pid, approve: "yes", seconds: secs }} label="Approve" testid="approve" disabled={!locked || editing} className="flex flex-wrap items-center gap-2">
          <input name="note" placeholder="Note (why, if against your findings)" className="input w-64 py-2" data-testid="approve-note" />
        </ActForm>
        <ActForm action={decideAction} hidden={{ pid, approve: "no", seconds: secs, code }} label="Send back" variant="danger" testid="reject" disabled={!locked || editing} className="flex min-w-[320px] flex-1 flex-wrap items-center gap-2">
          <select className="input min-w-[230px] flex-1 py-2" value={code} onChange={(e) => setCode(e.target.value)} data-testid="back-code" aria-label="Why send it back">
            <option value="">Why send it back?</option>
            {CODES.map((x) => <option key={x}>{x}</option>)}
          </select>
          <input name="note" placeholder="Note to the officer" className="input flex-1 py-2" data-testid="back-note" />
        </ActForm>
      </div>
      <p className="text-[12px] muted">Time on this hold: {secs >= 60 ? `${Math.floor(secs / 60)} min ${secs % 60} s` : `${secs} s`}. Compliance sees your findings, any revisions, and how long you spent.</p>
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
