"use client";
/** Calls the supervisor sent back: his note, the account's statement, and what the officer does now. Her plan stays as
 *  recorded; here she changes only what happens to this account, with her answer in words. */
import { useState } from "react";
import type { DraftRow } from "@/lib/server/coworker";
import { ActForm } from "./ActForm";
import { ClearPick } from "./ClearPick";
import { answerSendBackAction } from "@/app/actions";
import { count, inr, when } from "@/lib/format";
import { rowText } from "./HolderWork";

type Choice = "HOLD" | "NO_HOLD" | "SEND_BACK";

export function SentBack({ caseId, rows }: { caseId: string; rows: DraftRow[] }) {
  return (
    <section className="card p-5" data-testid="sent-back">
      <h2>{count(rows.length, "calls")} {rows.every((r) => r.returned!.own) ? "taken back by you" : "came back to you"}</h2>
      <p className="mt-0.5 text-[13.5px] muted">{rows.every((r) => r.returned!.own) ? "Decide each account again." : "Read the note, then decide this account again."} A hold goes to the supervisor again.</p>
      <ul className="mt-4 space-y-4">{rows.map((r) => <Row key={r.account} r={r} caseId={caseId} />)}</ul>
    </section>
  );
}

function Row({ r, caseId }: { r: DraftRow; caseId: string }) {
  // Nothing is picked for her: sending the same figure again is a choice she makes, not the default.
  const [choice, setChoice] = useState<Choice | null>(null);
  const [amount, setAmount] = useState(String(Math.round(r.amount / 100)));
  const [answer, setAnswer] = useState("");
  const options: { id: Choice; label: string }[] = [
    ...(r.choice === "HOLD" ? [{ id: "HOLD" as const, label: "Hold" }] : []),
    { id: "NO_HOLD", label: "Don't hold" },
    { id: "SEND_BACK", label: "Send the request back to the police" },
  ];
  const typed = Number(amount.replace(/[₹,\s]/g, ""));
  const blocked = !choice ? "Pick what happens to this account."
    : choice === "HOLD" && !(Number.isInteger(typed) && typed > 0) ? "Type the amount in whole rupees."
    : choice === "HOLD" && typed * 100 > r.amount ? `At most ${inr(r.amount)}: that is the victims' money here.`
    : answer.trim().length < 10 ? (r.returned!.own ? "Say in a few words why you changed it." : "Answer the note in a few words.") : null;
  return (
    <li className="rounded-xl border border-[var(--line-strong)] bg-white p-4" data-testid="sent-back-row" data-account={r.account} id={`acct-${r.account}`}>
      <p className="font-semibold">{r.name} <span className="mono text-[12px] font-normal muted">{r.account}</span></p>
      <p className="text-[12.5px] muted">{r.sub} · victims&apos; money here {inr(r.traced)}</p>
      <p className="mt-2 border-l-2 border-[var(--warn)] pl-3 text-[13.5px]" data-testid="sent-back-note">{r.returned!.own ? "You took this back before it was approved." : <>{r.returned!.by}: &ldquo;{r.returned!.note}&rdquo;</>}</p>
      <details className="fold mt-2"><summary>Statement</summary>
        <table className="w-full text-[13px]"><tbody>
          {[...r.ledger].sort((x, y) => x.at - y.at).map((e) => (
            <tr key={e.id} className="border-b border-[var(--line)]"><td className="py-1 pr-2 whitespace-nowrap muted">{when(e.at)}</td><td className="py-1 pr-2">{rowText(e)}</td><td className="money py-1 text-right whitespace-nowrap">{e.kind === "out" ? "−" : "+"}{inr(e.amount)}</td></tr>
          ))}
        </tbody></table>
      </details>
      <ActForm action={answerSendBackAction} hidden={{ case: caseId, account: r.account, choice: choice ?? "" }} label="Record my answer" className="mt-3 space-y-2" testid="answer-send" blocked={blocked}>
        <fieldset className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13.5px]">
          <legend className="sr-only">What happens to {r.name}&apos;s account</legend>
          {options.map((o) => (
            <label key={o.id} className="flex cursor-pointer items-center gap-1.5">
              <input type="radio" name="pick" value={o.id} checked={choice === o.id} onChange={() => setChoice(o.id)} data-testid={`answer-${o.id}`} />{o.label}
            </label>
          ))}
          <ClearPick show={choice !== null} onClear={() => setChoice(null)} testid="answer-clear" />
        </fieldset>
        {choice === "HOLD" && <label className="block text-[13px]">Amount in rupees (was {inr(r.amount)})
          <input name="amount" inputMode="numeric" className="input mt-1 max-w-[200px]" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="answer-amount" /></label>}
        <input name="answer" aria-label={r.returned!.own ? "Why you changed it" : "Your answer to the note"} placeholder={r.returned!.own ? "Why you changed it" : "Your answer to the note"} maxLength={400} className="input" value={answer} onChange={(e) => setAnswer(e.target.value)} data-testid="answer-text" />
      </ActForm>
    </li>
  );
}
