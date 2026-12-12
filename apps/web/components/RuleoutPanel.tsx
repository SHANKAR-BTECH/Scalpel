"use client";
/**
 * A line cut at once while the analyst ruled out paid links for reasons the records confirmed: the shift lead reviews
 * those links afterwards. He opens each one, then agrees, or puts them back (the bank then hears about the payments).
 */
import { ActForm } from "./ActForm";
import { ruleoutVerdictAction } from "@/app/actions";
import { inr } from "@/lib/format";

export function RuleoutPanel(p: {
  rid: string; lead: boolean; by: string; at: string;
  links: { key: string; who: string; paid: number; opened: boolean; reason: string; code: string }[];
  done: { verdict: "agree" | "putback"; note: string; by: string; at: string } | null;
}) {
  return (
    <section id="ruleout-review" className="card p-4" data-testid="ruleout-review">
      <h2>Rule-out review</h2>
      <p className="mt-1 text-[13px] muted">{p.by} cut the line at once ({p.at}) and ruled out {p.links.length} paid link{p.links.length === 1 ? "" : "s"} for a reason the records confirmed. The shift lead reviews {p.links.length === 1 ? "it" : "them"} afterwards.</p>
      <ul className="mt-2 list-disc pl-5 text-[13px]">
        {p.links.map((l) => <li key={l.key}><b>{l.who}</b> paid {inr(l.paid)} · <b>{l.code}</b>: &ldquo;{l.reason}&rdquo;{p.lead && !l.opened && !p.done && <span className="text-[var(--warn)]"> · open it in the trace above</span>}</li>)}
      </ul>
      {p.done ? (
        <p className={`mt-2 px-3 py-2 text-[13px] ${p.done.verdict === "agree" ? "bg-[var(--good-tint)]" : "bg-[var(--warn-tint)] text-[var(--warn)]"}`} data-testid="ruleout-done">
          {p.done.by} {p.done.verdict === "agree" ? "agreed" : "put the links back; the bank was told"}, {p.done.at}: &ldquo;{p.done.note}&rdquo;</p>
      ) : p.lead ? (
        <div className="mt-3 flex flex-wrap items-start gap-3">
          <ActForm action={ruleoutVerdictAction} hidden={{ rid: p.rid, verdict: "agree" }} label="Agree with the rule-out" variant="phone" testid="ruleout-agree" className="flex min-w-[260px] flex-1 items-center gap-2">
            <input name="note" placeholder="Why it doesn't belong (your words)" className="input flex-1 py-2" data-testid="ruleout-note" />
          </ActForm>
          <ActForm action={ruleoutVerdictAction} hidden={{ rid: p.rid, verdict: "putback" }} label="Put them back" variant="danger" testid="ruleout-putback" className="flex min-w-[260px] flex-1 items-center gap-2">
            <input name="note" placeholder="Why they belong to the line (your words)" className="input flex-1 py-2" data-testid="ruleout-putback-note" />
          </ActForm>
        </div>
      ) : <p className="mt-2 text-[13px] muted" data-testid="ruleout-waiting">Waiting for the shift lead&apos;s review. The line is already cut.</p>}
    </section>
  );
}
