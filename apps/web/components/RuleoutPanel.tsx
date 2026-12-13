"use client";
import { useState } from "react";
/**
 * A line cut at once while the analyst ruled out paid links for reasons the records confirmed: the shift lead reviews
 * those links afterwards. He opens each one, then agrees, or puts them back (the bank then hears about the payments).
 */
import { ActForm } from "./ActForm";
import { ruleoutVerdictAction } from "@/app/actions";
import { inr } from "@/lib/format";

export function RuleoutPanel(p: {
  rid: string; lead: boolean; by: string; at: string;
  links: { key: string; who: string; paid: number; opened: boolean; explain: boolean; reason: string; code: string }[];
  done: { verdict: "agree" | "putback"; note: string; by: string; at: string } | null;
}) {
  const [v, setV] = useState<Record<string, string>>({});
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
        <ActForm action={ruleoutVerdictAction} hidden={{ rid: p.rid, verdict: "each" }} label="Record my verdicts" variant="phone" testid="ruleout-record" className="mt-3 space-y-2"
          blocked={p.links.some((l) => !v[l.key]) ? "Give each link a verdict: agree or put it back." : null}>
          {p.links.map((l) => (
            <label key={l.key} className="flex flex-wrap items-center gap-2 text-[13px]"><b>{l.who}</b>
              <select name={`each:${l.key}`} value={v[l.key] ?? ""} onChange={(e) => setV((x) => ({ ...x, [l.key]: e.target.value }))} className="input py-1.5" data-testid="ruleout-each">
                <option value="">Your verdict…</option>
                <option value="agree">Agree: it doesn&apos;t belong to this line</option>
                <option value="putback">Put it back: the bank is told</option>
              </select>
              {(v[l.key] === "putback" || (v[l.key] === "agree" && l.explain)) && <input name={`why:${l.key}`} placeholder={v[l.key] === "agree" ? "Why you agree (your words)" : "Why it belongs to the line (your words)"} className="input min-w-[240px] flex-1 py-1.5" data-testid="ruleout-why" />}
            </label>
          ))}
          <input name="note" placeholder="Your review in a line (your words)" className="input w-full py-2" data-testid="ruleout-note" />
        </ActForm>
      ) : <p className="mt-2 text-[13px] muted" data-testid="ruleout-waiting">Waiting for the shift lead&apos;s review. The line is already cut.</p>}
    </section>
  );
}
