"use client";
/** On a case: Scalpel checked every complaint against the bank's own record. Only the exceptions need her. One click
 *  on a choice settles a card (with a reason she can edit), and one button saves her answers and starts the trace.
 *  What passed sits folded in a short table. No sticky bars, no step boxes. */
import { useMemo, useState } from "react";
import Link from "next/link";
import { ActForm } from "./ActForm";
import { saveAndTraceAction } from "@/app/actions";
import { AlertTriangle, CheckCircle2, ListChecks } from "lucide-react";
import { count, inr } from "@/lib/format";

export interface IntakeCheckView {
  id: string; kind: "amount" | "repeat" | "found" | "police"; ok: boolean; victim?: string; amount?: number;
  title: string; said?: string; bank?: string; detail: string; choices: ("bank" | "leave" | "keep")[];
}
const LABEL = { bank: "Use the bank's figure", leave: "Leave it out", keep: "Keep both" } as const;

/** The reason filled in when she picks; she can change it. */
function reasonFor(k: IntakeCheckView, choice: string): string {
  if (k.kind === "amount") return choice === "bank" ? "Bank record is the source; the victim's figure differs." : "Not sure it is the same payment; left out.";
  return choice === "leave" ? "Same payment reported twice; counted once." : "Two separate payments; counted both.";
}

/** What a choice does, in one line. */
function effect(k: IntakeCheckView, choice: string): string {
  const amt = inr(k.amount ?? 0);
  if (k.kind === "amount") return choice === "bank" ? `Traced at ${amt}, the bank's figure.` : `${amt} drops out of the trace.`;
  return choice === "leave" ? "Counted once." : `Counted twice: ${amt} more than was paid.`;
}

export function IntakeStep({ caseId, summary, checks, saved, canDecide, payments, total }: {
  caseId: string; summary: string[]; checks: IntakeCheckView[];
  saved: { by: string; answers: Record<string, { choice: string; note: string }>; leftOut: number } | null;
  canDecide: boolean; payments: number; total: number;
}) {
  const ex = checks.filter((k) => !k.ok && k.choices.length);
  const notes = checks.filter((k) => !k.ok && !k.choices.length);
  const passed = checks.filter((k) => k.ok);
  const [ans, setAns] = useState<Record<string, { choice: string; note: string }>>(saved?.answers ?? {});
  const settled = (id: string) => Boolean(ans[id]?.choice) && (ans[id]?.note ?? "").trim().length >= 5;
  const left = ex.filter((k) => !settled(k.id)).length;
  const [flag, setFlag] = useState(false);
  const json = useMemo(() => JSON.stringify(ans), [ans]);
  const dropped = ex.filter((k) => k.kind === "amount" && ans[k.id]?.choice === "leave");
  const toTrace = payments - dropped.length;
  const money = total - dropped.reduce((t, k) => t + (k.amount ?? 0), 0);

  if (saved) {
    return (
      <details className="fold" id="step-check" data-testid="intake-done">
        <summary><ListChecks size={16} aria-hidden />Checks done: {checks.length} checked{saved.by ? `, ${ex.length} settled by ${saved.by}` : ""}{saved.leftOut ? `, ${saved.leftOut} payment${saved.leftOut === 1 ? "" : "s"} left out` : ""}</summary>
        <ul className="space-y-1 text-[13.5px]">
          {ex.map((k) => <li key={k.id}><b>{k.title}:</b> {LABEL[(saved.answers[k.id]?.choice ?? "bank") as keyof typeof LABEL]}. <span className="muted">{saved.answers[k.id]?.note}</span></li>)}
        </ul>
      </details>
    );
  }

  const found = checks.filter((k) => k.kind === "found");
  const police = checks.filter((k) => k.kind === "police");

  return (
    <section className="card p-5" id="step-check" data-testid="intake">
      <h2>{ex.length ? `${ex.length} thing${ex.length === 1 ? "" : "s"} don't match the bank` : "Everything matches the bank"}</h2>
      <p className="mt-1 text-[13.5px] muted" data-testid="scalpel-work">
        Scalpel checked {count(found.length, "payment references")}, every amount, and the police {police.length === 1 ? "request" : "requests"} on the {police.length === 1 ? "account" : `${police.length} accounts`} victims paid first: {passed.length} passed{ex.length ? `, ${ex.length} need${ex.length === 1 ? "s" : ""} you` : ""}.
      </p>

      {ex.length > 0 && (
        <div className="mt-4 space-y-2" data-testid="exceptions">
          {ex.map((k) => {
            const a = ans[k.id] ?? { choice: "", note: "" };
            const ok = settled(k.id);
            return (
              <div key={k.id} className={`rounded-xl border px-4 py-3 ${ok ? "border-[var(--good)]" : flag ? "border-2 border-[var(--bad)]" : "border-[var(--warn)]"}`} data-testid="exception" data-check={k.id} data-settled={ok ? "yes" : "no"}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <p className="flex min-w-[220px] flex-1 items-center gap-2 text-[14px] font-semibold">
                    {ok ? <CheckCircle2 size={15} className="shrink-0 text-[var(--good)]" aria-hidden /> : <AlertTriangle size={15} className="shrink-0 text-[var(--warn)]" aria-hidden />}{k.title}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {k.choices.map((c) => (
                      <button key={c} type="button" disabled={!canDecide} className={`btn btn-sm ${a.choice === c ? "btn-primary" : ""}`} aria-pressed={a.choice === c}
                        onClick={() => setAns((x) => {
                          const prev = x[k.id];
                          const auto = !prev?.note || (prev.choice && prev.note === reasonFor(k, prev.choice));
                          return { ...x, [k.id]: { choice: c, note: auto ? reasonFor(k, c) : prev!.note } };
                        })} data-testid={`choose-${c}`}>{LABEL[c]}</button>
                    ))}
                  </div>
                </div>
                <p className="mt-1.5 text-[13px] muted">{k.kind === "repeat" ? <>{k.said} · first: {k.bank}</> : <>{k.said} · {k.bank}</>}</p>
                {a.choice && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
                    <span data-testid="choice-effect">{effect(k, a.choice)}</span>
                    <label className="sr-only" htmlFor={`note-${k.id}`}>Reason</label>
                    <input id={`note-${k.id}`} className={`input min-w-[240px] flex-1 py-1 text-[13px] ${ok ? "" : "border-[var(--warn)]"}`} value={a.note} disabled={!canDecide}
                      onChange={(e) => setAns((x) => ({ ...x, [k.id]: { ...a, note: e.target.value } }))} data-testid="exception-note" />
                    {!ok && <span className="text-[12.5px] text-[var(--warn)]" data-testid="needs-note">Add a reason (5+ letters)</span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {notes.length > 0 && (
        <ul className="mt-2 space-y-1 text-[13px]" data-testid="intake-notes">
          {notes.map((k) => <li key={k.id} className="rounded-lg bg-[var(--warn-tint)] px-3 py-1.5"><b>{k.title}</b> · {k.bank}. {k.detail}</li>)}
        </ul>
      )}

      {canDecide && (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--line)] pt-4" data-testid="intake-go">
          <ActForm action={saveAndTraceAction} hidden={{ case: caseId, answers: json }} label={`Save and start the trace (${toTrace} of ${count(payments, "payments")})`} pendingLabel="Tracing…" testid="save-intake"
            blocked={left > 0 ? `Pick an option on ${left === 1 ? "the card" : `the ${left} cards`} marked in red above${ex.some((k) => ans[k.id]?.choice) ? " (each needs a reason of 5+ letters)" : ""}.` : null}
            onBlocked={() => { setFlag(true); document.querySelector("[data-testid=exception][data-settled=no]")?.scrollIntoView({ block: "center" }); }} />
          <p className="text-[13px]" data-testid="left-count">
            {left > 0 ? <span className="text-[var(--warn)]">{left === 1 ? "1 card" : `${left} cards`} above still need{left === 1 ? "s" : ""} your pick.</span>
              : <span className="muted" data-testid="trace-preview">Follows <b className="money">{inr(money)}</b> from {toTrace} of {count(payments, "payments")}.</span>}
          </p>
          <Link href={`/case/${caseId}/work`} className="ml-auto text-[13px] underline underline-offset-2" data-testid="open-trail">Follow it by hand instead</Link>
        </div>
      )}
      {!canDecide && <p className="mt-4 chip chip-grey">The fraud officer works this case</p>}

      <details className="mt-4" data-testid="passed-box">
        <summary className="cursor-pointer text-[13px] muted">{count(passed.length, "checks")} passed</summary>
        <table className="mt-2 w-full text-[13px]" data-testid="passed">
          <tbody>
            {passed.map((k) => (
              <tr key={k.id} className="border-t border-[var(--line)]">
                <td className="py-1 pr-4 font-medium">{k.title}</td>
                <td className="py-1 muted">{k.bank}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <details className="mt-2" data-testid="case-summary">
        <summary className="cursor-pointer text-[13px] muted">About this case</summary>
        <ul className="mt-2 max-w-[860px] space-y-0.5 text-[13.5px]">{summary.map((x) => <li key={x}>{x}</li>)}</ul>
      </details>
    </section>
  );
}
