"use client";
/** Step 1 on a case: every complaint next to the bank's own record. Scalpel ran the routine checks; only the
 *  exceptions need her, on top. What passed stays open below, so anyone can read what Scalpel checked. The trace
 *  starts only after she settles every exception, and only from the payments she confirmed. */
import { useMemo, useState } from "react";
import { ActForm } from "./ActForm";
import { saveIntakeAction, runTraceAction } from "@/app/actions";
import { AlertTriangle, Check, FileText, Landmark } from "lucide-react";

export interface IntakeCheckView {
  id: string; kind: "amount" | "repeat" | "found" | "police"; ok: boolean; victim?: string;
  title: string; said?: string; bank?: string; detail: string; choices: ("bank" | "leave" | "keep")[];
}
const LABEL = { bank: "Use the bank's figure", leave: "Leave it out", keep: "Keep both" } as const;

export function IntakeStep({ caseId, summary, checks, saved, started, canDecide, payments }: {
  caseId: string; summary: string[]; checks: IntakeCheckView[];
  saved: { by: string; answers: Record<string, { choice: string; note: string }>; leftOut: number } | null;
  started: boolean; canDecide: boolean; payments: number;
}) {
  const ex = checks.filter((k) => !k.ok && k.choices.length);
  const notes = checks.filter((k) => !k.ok && !k.choices.length);
  const passed = checks.filter((k) => k.ok);
  const [ans, setAns] = useState<Record<string, { choice: string; note: string }>>(saved?.answers ?? {});
  const done = ex.filter((k) => ans[k.id]?.choice && (ans[k.id]?.note ?? "").trim().length >= 5);
  const json = useMemo(() => JSON.stringify(ans), [ans]);
  const locked = Boolean(saved) || !canDecide;

  if (started) {
    return (
      <details className="panel p-4" data-testid="intake-done">
        <summary className="cursor-pointer text-[14px] font-semibold">{saved
          ? <>Step 1 · Complaints checked: {checks.length} checks, {ex.length} exception{ex.length === 1 ? "" : "s"} settled by {saved.by}{saved.leftOut ? `, ${saved.leftOut} payment${saved.leftOut === 1 ? "" : "s"} left out` : ""}</>
          : <>Step 1 · This trail was started before the complaint check, so no exceptions were settled. Every complaint&apos;s payment was traced.</>}</summary>
        {saved && <ul className="mt-3 space-y-1.5 text-[13.5px]">
          {ex.map((k) => <li key={k.id}><b>{k.title}:</b> {LABEL[(saved?.answers[k.id]?.choice ?? "bank") as keyof typeof LABEL]}. <span className="muted">&ldquo;{saved?.answers[k.id]?.note}&rdquo;</span></li>)}
        </ul>}
      </details>
    );
  }

  return (
    <section className="card p-5" data-testid="intake">
      <p className="label">Step 1 of 3 · Check the complaints</p>
      <h2 className="mt-1">Scalpel checked {checks.length} things. {ex.length ? `${ex.length} need${ex.length === 1 ? "s" : ""} you.` : "Nothing needs you."}</h2>
      <ul className="mt-2 max-w-[860px] space-y-0.5 text-[14px]" data-testid="case-summary">{summary.map((x) => <li key={x}>{x}</li>)}</ul>

      {ex.length > 0 && (
        <div className="mt-4 space-y-3" data-testid="exceptions">
          {ex.map((k) => {
            const a = ans[k.id] ?? { choice: "", note: "" };
            return (
              <div key={k.id} className="rounded-2xl border-2 border-[var(--warn)] bg-white p-4" data-testid="exception" data-check={k.id}>
                <p className="flex items-center gap-2 text-[15px] font-semibold"><AlertTriangle size={16} className="text-[var(--warn)]" aria-hidden />{k.title}</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl bg-[var(--surface-2,#f7f8fa)] p-3"><p className="label flex items-center gap-1.5"><FileText size={12} aria-hidden />{k.kind === "repeat" ? "The second report" : "What the victim said"}</p><p className="mt-1 text-[14px] font-medium">{k.said}</p></div>
                  <div className="rounded-xl bg-[var(--surface-2,#f7f8fa)] p-3"><p className="label flex items-center gap-1.5"><Landmark size={12} aria-hidden />{k.kind === "repeat" ? "The first report" : "What the bank shows"}</p><p className="mt-1 text-[14px] font-medium">{k.bank}</p></div>
                </div>
                <p className="mt-2 text-[13px] muted">{k.detail}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {k.choices.map((c) => (
                    <button key={c} type="button" disabled={locked} className={`btn ${a.choice === c ? "btn-primary" : ""}`} aria-pressed={a.choice === c}
                      onClick={() => setAns((x) => ({ ...x, [k.id]: { ...a, choice: c } }))} data-testid={`choose-${c}`}>{LABEL[c]}</button>
                  ))}
                  <input className="input min-w-[240px] flex-1" placeholder="Your note: why (needed)" value={a.note} disabled={locked}
                    onChange={(e) => setAns((x) => ({ ...x, [k.id]: { ...a, note: e.target.value } }))} data-testid="exception-note" />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {notes.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-[13.5px]" data-testid="intake-notes">
          {notes.map((k) => <li key={k.id} className="rounded-xl bg-[var(--warn-tint)] px-3 py-2"><b>{k.title}</b> · {k.bank}. {k.detail}</li>)}
        </ul>
      )}

      <div className="mt-4">
        <p className="label">Passed ({passed.length})</p>
        <ul className="mt-2 grid gap-x-6 gap-y-1.5 text-[13.5px] md:grid-cols-2" data-testid="passed">
          {passed.map((k) => (
            <li key={k.id} className="flex gap-2"><Check size={15} className="mt-0.5 shrink-0 text-[var(--good,#1f8a4c)]" aria-hidden />
              <span><b>{k.title}.</b> {k.kind === "found" ? <>{k.bank}. <span className="muted">{k.said}</span></> : k.kind === "amount" ? <span className="muted">{k.said}; {(k.bank ?? "").toLowerCase()}.</span> : <span className="muted">{k.bank}. {k.detail}</span>}</span></li>
          ))}
        </ul>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-[var(--line)] pt-4">
        {!canDecide ? <span className="chip chip-grey">The fraud officer works this case</span>
          : !saved ? <>
            <ActForm action={saveIntakeAction} hidden={{ case: caseId, answers: json }} label="Save my checks" testid="save-intake" disabled={done.length < ex.length} />
            <p className="text-[13px] muted">{done.length < ex.length ? `Settle ${ex.length - done.length} more exception${ex.length - done.length === 1 ? "" : "s"}: pick one and write why.` : "Ready. Saving records your answers under your name."}</p>
          </> : <>
            <ActForm action={runTraceAction} hidden={{ case: caseId }} label={`Start the trace from ${payments} confirmed payment${payments === 1 ? "" : "s"}`} testid="trace-it" pendingLabel="Tracing…" />
            <p className="text-[13px] muted" data-testid="trace-input">Step 2. Using {payments} confirmed payment{payments === 1 ? "" : "s"}{saved.leftOut ? `; ${saved.leftOut} left out by you` : ""}. The engine runs now, on these only.</p>
          </>}
      </div>
    </section>
  );
}
