"use client";
/**
 * Ask Scalpel (rule-based). The answers are worked out on the server from the case record; this box only matches a
 * typed question to one of them by its key words. If nothing matches, it says so and lists what it can answer.
 */
import { useState } from "react";
import { Bot } from "lucide-react";
import { understand, matchAnswer, type AskAnswer } from "@/lib/askmatch";

export type { AskAnswer };
export { matchAnswer };

const STARTERS = ["why", "judge", "amount", "mind", "salary", "police"];

/** The other account a question names, if any (by first name or full name), so Ask doesn't answer it about this one. */
export function otherNamed(question: string, self: string | undefined, others: string[]): string | null {
  const q = ` ${question.toLowerCase().replace(/[^a-z\s]/g, " ")} `;
  const mine = new Set((self ?? "").toLowerCase().split(/\s+/).filter(Boolean));
  for (const n of others) {
    const parts = n.toLowerCase().split(/\s+/).filter(Boolean);
    if (q.includes(` ${parts.join(" ")} `) || (parts[0] && parts[0].length >= 3 && !mine.has(parts[0]) && q.includes(` ${parts[0]} `))) return n;
  }
  return null;
}

interface Turn { q: string; a: string | null; closest: AskAnswer[]; note?: string }

export function AskScalpel({ answers, testid = "ask", self, others = [] }: { answers: AskAnswer[]; testid?: string; self?: string; others?: string[] }) {
  const [log, setLog] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);
  // Every answer stays (newest first); asking the same thing twice in a row doesn't repeat it.
  const push = (t: Turn) => setLog((l) => (l[0] && l[0].a === t.a && t.a !== null ? l : [t, ...l].slice(0, 50)));
  const ask = (q: string, hit: AskAnswer) => push({ q, a: hit.a, closest: [] });
  const typed = (q: string) => {
    const other = otherNamed(q, self, others);
    if (other) { push({ q, a: `I answer about ${self ?? "this account"} here. Open ${other}'s row and ask there.`, closest: [] }); return; }
    const m = understand(q, answers);
    push({ q, a: m.answer?.a ?? null, closest: m.closest, note: m.note });
  };
  const visible = answers.filter((x) => !x.hidden);
  const shown = all ? visible : visible.filter((x) => STARTERS.includes(x.id));
  return (
    <div className="rounded-xl border border-[var(--line)] p-2.5" data-testid={testid}>
      <p className="flex items-center gap-1.5 label"><Bot size={12} aria-hidden />Ask Scalpel (rule-based assistant, answers from this case&apos;s record)</p>
      <form className="mt-1.5 flex gap-2" onSubmit={(e) => { e.preventDefault(); const q = text.trim(); if (q) { typed(q); setText(""); } }}>
        <input className="input py-1.5" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask anything about this account, e.g. paisa kahan gaya? or what is a payment id" data-testid="ask-input" aria-label="Ask Scalpel a question" />
        <button type="submit" className="btn btn-sm" data-testid="ask-send">Ask</button>
      </form>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {shown.map((x) => <button key={x.id} type="button" className="chip chip-grey" onClick={() => ask(x.q, x)} data-testid="ask-q">{x.q}</button>)}
        {!all && visible.length > shown.length && <button type="button" className="chip chip-grey" onClick={() => setAll(true)} data-testid="ask-more">More questions…</button>}
      </div>
      {log.length > 0 && (
        <ul className="mt-2 max-h-[360px] space-y-2 overflow-y-auto" data-testid="ask-log">
          {log.map((x, i) => (
            <li key={`${log.length - i}`} className={i ? "opacity-70" : ""}>
              <p className="text-[12.5px] font-semibold">{x.q}</p>
              {x.a ? <p data-testid={i === 0 ? "ask-a" : undefined}>{x.a}</p>
                : (
                  <div className="muted" data-testid={i === 0 ? "ask-a" : undefined}>
                    <p>{x.note ?? "I can't answer that from this account's record."}{x.closest.length > 0 && " Closest I can answer:"}</p>
                    {x.closest.length > 0 && <div className="mt-1 flex flex-wrap gap-1.5">{x.closest.map((c) => <button key={c.id} type="button" className="chip chip-grey" onClick={() => ask(c.q, c)} data-testid="ask-closest">{c.q}</button>)}</div>}
                  </div>
                )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
