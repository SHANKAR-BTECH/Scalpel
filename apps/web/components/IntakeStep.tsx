"use client";
/** Step 2 on a case: Scalpel checked every complaint against the bank's own record. Only the exceptions need her, on
 *  top, each settled by a choice and a short note. A "left" count and the Save button stay in view while she works,
 *  and each card says at once what her choice does to the trace. What passed stays open below. */
import { useMemo, useState } from "react";
import { ActForm } from "./ActForm";
import { saveIntakeAction } from "@/app/actions";
import { AlertTriangle, Bot, Check, CheckCircle2, FileText, Landmark } from "lucide-react";
import { inr } from "@/lib/format";

export interface IntakeCheckView {
  id: string; kind: "amount" | "repeat" | "found" | "police"; ok: boolean; victim?: string; amount?: number;
  title: string; said?: string; bank?: string; detail: string; choices: ("bank" | "leave" | "keep")[];
}
const LABEL = { bank: "Use the bank's figure", leave: "Leave it out", keep: "Keep both" } as const;
const MEANS = { bank: "trace the payment at the bank's amount", leave: "drop it from the trace", keep: "count both reports" } as const;

/** What a choice does, in one line, the moment she picks it. */
function effect(k: IntakeCheckView, choice: string): string {
  const amt = inr(k.amount ?? 0);
  if (k.kind === "amount") return choice === "bank" ? `Counted at ${amt}, the bank's figure. The trace follows this payment.` : `${amt} drops out of the trace: ${k.victim}'s money won't be followed or held.`;
  return choice === "leave" ? "Counted once. The money lost stays as the bank's records show." : `Counted twice: the money lost would read ${amt} more than was paid.`;
}

export function IntakeStep({ caseId, summary, checks, saved, canDecide, payments, total, open }: {
  caseId: string; summary: string[]; checks: IntakeCheckView[];
  saved: { by: string; answers: Record<string, { choice: string; note: string }>; leftOut: number } | null;
  canDecide: boolean; payments: number; total: number;
  /** False until the evidence is taken in: the step shows locked. */
  open: boolean;
}) {
  const ex = checks.filter((k) => !k.ok && k.choices.length);
  const notes = checks.filter((k) => !k.ok && !k.choices.length);
  const passed = checks.filter((k) => k.ok);
  const [ans, setAns] = useState<Record<string, { choice: string; note: string }>>(saved?.answers ?? {});
  const settled = (id: string) => Boolean(ans[id]?.choice) && (ans[id]?.note ?? "").trim().length >= 5;
  const left = ex.filter((k) => !settled(k.id)).length;
  const json = useMemo(() => JSON.stringify(ans), [ans]);
  const dropped = ex.filter((k) => k.kind === "amount" && ans[k.id]?.choice === "leave");
  const toTrace = payments - dropped.length;
  const money = total - dropped.reduce((t, k) => t + (k.amount ?? 0), 0);

  if (!open) {
    return (
      <section className="panel p-4 opacity-70" id="step-check" data-testid="intake-locked">
        <p className="label">Step 2 of 5 · Check the complaints</p>
        <p className="mt-1 text-[14px]">Opens when you take in the evidence. Scalpel then checks every complaint against the bank&apos;s records.</p>
      </section>
    );
  }

  if (saved) {
    return (
      <details className="panel p-4" id="step-check" data-testid="intake-done">
        <summary className="cursor-pointer text-[14px] font-semibold">Step 2 · Mismatches settled: {checks.length} checks, {ex.length} exception{ex.length === 1 ? "" : "s"} settled by {saved.by}{saved.leftOut ? `, ${saved.leftOut} payment${saved.leftOut === 1 ? "" : "s"} left out` : ""}</summary>
        <ul className="mt-3 space-y-1.5 text-[13.5px]">
          {ex.map((k) => <li key={k.id}><b>{k.title}:</b> {LABEL[(saved.answers[k.id]?.choice ?? "bank") as keyof typeof LABEL]}. <span className="muted">&ldquo;{saved.answers[k.id]?.note}&rdquo;</span></li>)}
        </ul>
      </details>
    );
  }

  const found = checks.filter((k) => k.kind === "found");
  const work = [
    `Read ${found.length + checks.filter((k) => k.kind === "repeat").length} tickets and ${checks.filter((k) => k.kind === "police").length} police requests.`,
    `Looked up ${found.length} payment references in the bank's records: ${found.filter((k) => k.ok).length} found.`,
    `Compared what each victim says they paid with the bank: ${checks.filter((k) => k.kind === "amount" && !k.ok).length} differ.`,
    `Looked for the same payment reported twice: ${checks.filter((k) => k.kind === "repeat").length} found.`,
    `Checked each police request: ${checks.filter((k) => k.kind === "police" && !k.ok).length} not usable as it stands.`,
  ];

  return (
    <section className="card p-5" id="step-check" data-testid="intake">
      <p className="label">Step 2 of 5 · Check what doesn&apos;t match</p>
      <h2 className="mt-1">Scalpel checked {checks.length} things. {ex.length ? `${ex.length} need${ex.length === 1 ? "s" : ""} you.` : "Nothing needs you."}</h2>
      <ol className="panel mt-3 max-w-[860px] space-y-1 p-3 text-[13.5px]" data-testid="scalpel-work">
        <li className="flex items-center gap-1.5 font-semibold"><Bot size={14} aria-hidden />What Scalpel did with the tickets</li>
        {work.map((x, i) => <li key={x} className="pop-in flex gap-2" style={{ animationDelay: `${i * 180}ms` }}><Check size={14} className="mt-0.5 shrink-0 text-[var(--good)]" aria-hidden />{x}</li>)}
      </ol>
      <ul className="mt-3 max-w-[860px] space-y-0.5 text-[14px]" data-testid="case-summary">{summary.map((x) => <li key={x}>{x}</li>)}</ul>

      {canDecide && (
        <div className="sticky top-[64px] z-10 mt-4 flex flex-wrap items-center gap-3 rounded-2xl border-2 border-[var(--line-strong)] bg-white p-3 shadow-sm" data-testid="intake-bar">
          <p className={`chip ${left ? "chip-warn" : "chip-good"}`} data-testid="left-count">{left ? `${left} of ${ex.length} left to settle` : ex.length ? "All settled" : "Nothing to settle"}</p>
          <p className="text-[13px]" data-testid="trace-preview">The trace will start from <b>{toTrace} of {payments} payments</b>, following <b className="money">{inr(money)}</b>.</p>
          <div className="ml-auto flex items-center gap-2">
            <ActForm action={saveIntakeAction} hidden={{ case: caseId, answers: json }} label="Save my checks" testid="save-intake" disabled={left > 0} />
          </div>
          {left > 0 && <p className="w-full text-[12.5px] muted">To settle a card: pick what to do, then write why in its note box.</p>}
        </div>
      )}

      {ex.length > 0 && (
        <div className="mt-4 space-y-3" data-testid="exceptions">
          {ex.map((k) => {
            const a = ans[k.id] ?? { choice: "", note: "" };
            const ok = settled(k.id);
            return (
              <div key={k.id} className={`rounded-2xl border-2 bg-white p-4 ${ok ? "border-[var(--good)]" : "border-[var(--warn)]"}`} data-testid="exception" data-check={k.id} data-settled={ok ? "yes" : "no"}>
                <p className="flex items-center gap-2 text-[15px] font-semibold">
                  {ok ? <CheckCircle2 size={16} className="text-[var(--good)]" aria-hidden /> : <AlertTriangle size={16} className="text-[var(--warn)]" aria-hidden />}{k.title}
                  {ok && <span className="chip chip-good ml-auto" data-testid="settled">Settled: {LABEL[a.choice as keyof typeof LABEL]}</span>}
                </p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl bg-[var(--surface-2,#f7f8fa)] p-3"><p className="label flex items-center gap-1.5"><FileText size={12} aria-hidden />{k.kind === "repeat" ? "The second report" : "What the victim said"}</p><p className="mt-1 text-[14px] font-medium">{k.said}</p></div>
                  <div className="rounded-xl bg-[var(--surface-2,#f7f8fa)] p-3"><p className="label flex items-center gap-1.5"><Landmark size={12} aria-hidden />{k.kind === "repeat" ? "The first report" : "What the bank shows"}</p><p className="mt-1 text-[14px] font-medium">{k.bank}</p></div>
                </div>
                <p className="mt-2 text-[13px] muted">{k.detail}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {k.choices.map((c) => (
                    <button key={c} type="button" disabled={!canDecide} className={`btn ${a.choice === c ? "btn-primary" : ""}`} aria-pressed={a.choice === c} title={`${LABEL[c]}: ${MEANS[c]}`}
                      onClick={() => setAns((x) => ({ ...x, [k.id]: { ...a, choice: c } }))} data-testid={`choose-${c}`}>{a.choice === c && <Check size={14} aria-hidden />}{LABEL[c]}</button>
                  ))}
                </div>
                {a.choice && <p className="pop-in mt-2 rounded-xl bg-[var(--accent-tint)] px-3 py-2 text-[13.5px]" data-testid="choice-effect">{effect(k, a.choice)}</p>}
                <label className="mt-3 block text-[13px] font-semibold" htmlFor={`note-${k.id}`}>Why? <span className="font-normal muted">(needed to settle this card, a few words)</span></label>
                <input id={`note-${k.id}`} className={`input mt-1 w-full ${a.choice && !ok ? "border-[var(--warn)]" : ""}`} placeholder={k.kind === "repeat" ? "e.g. Same payment, reported on 1930 and the portal" : "e.g. Victim dropped a digit; bank record is the source"} value={a.note} disabled={!canDecide}
                  onChange={(e) => setAns((x) => ({ ...x, [k.id]: { ...a, note: e.target.value } }))} data-testid="exception-note" />
                {a.choice && !ok && <p className="mt-1 text-[12.5px] text-[var(--warn)]" data-testid="needs-note">Now write why, and this card is settled.</p>}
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
      {!canDecide && <p className="mt-4 chip chip-grey">The fraud officer works this case</p>}
    </section>
  );
}
