"use client";
/**
 * Ask Scalpel (rule-based). The answers are worked out on the server from the case record; this box only matches a
 * typed question to one of them by its key words. If nothing matches, it says so and lists what it can answer.
 */
import { useState } from "react";
import { Bot } from "lucide-react";

export interface AskAnswer { id: string; q: string; keys: string[]; a: string }

const STARTERS = ["why", "amount", "mind", "salary", "police"];

/** Best answer for a question: the one whose key words appear most. Ties go to the earlier (more common) answer. */
export function matchAnswer(question: string, answers: AskAnswer[]): AskAnswer | null {
  const words = question.toLowerCase().replace(/[^a-z0-9₹\s]/g, " ").split(/\s+/).filter(Boolean);
  let best: AskAnswer | null = null, top = 0;
  for (const x of answers) {
    const hits = x.keys.filter((k) => words.some((w) => w === k || (k.length >= 4 && w.startsWith(k)) || (w.length >= 5 && k.startsWith(w)))).length;
    if (hits > top) { best = x; top = hits; }
  }
  return best;
}

export function AskScalpel({ answers, testid = "ask" }: { answers: AskAnswer[]; testid?: string }) {
  const [log, setLog] = useState<{ q: string; a: string | null }[]>([]);
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);
  const ask = (q: string, hit: AskAnswer | null) => setLog((l) => [{ q, a: hit?.a ?? null }, ...l].slice(0, 4));
  const shown = all ? answers : answers.filter((x) => STARTERS.includes(x.id));
  return (
    <div className="rounded-xl border border-[var(--line)] p-2.5" data-testid={testid}>
      <p className="flex items-center gap-1.5 label"><Bot size={12} aria-hidden />Ask Scalpel (rule-based assistant, answers from this case&apos;s record)</p>
      <form className="mt-1.5 flex gap-2" onSubmit={(e) => { e.preventDefault(); const q = text.trim(); if (q) { ask(q, matchAnswer(q, answers)); setText(""); } }}>
        <input className="input py-1.5" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about this account, e.g. why not freeze everything?" data-testid="ask-input" aria-label="Ask Scalpel a question" />
        <button type="submit" className="btn btn-sm" data-testid="ask-send">Ask</button>
      </form>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {shown.map((x) => <button key={x.id} type="button" className="chip chip-grey" onClick={() => ask(x.q, x)} data-testid="ask-q">{x.q}</button>)}
        {!all && answers.length > shown.length && <button type="button" className="chip chip-grey" onClick={() => setAll(true)} data-testid="ask-more">More questions…</button>}
      </div>
      {log.length > 0 && (
        <ul className="mt-2 space-y-2" data-testid="ask-log">
          {log.map((x, i) => (
            <li key={`${log.length - i}`} className={i ? "opacity-70" : ""}>
              <p className="text-[12.5px] font-semibold">{x.q}</p>
              {x.a ? <p data-testid={i === 0 ? "ask-a" : undefined}>{x.a}</p>
                : <p className="muted" data-testid={i === 0 ? "ask-a" : undefined}>I can only answer questions about this account&apos;s record. Try one of these: {answers.map((y) => y.q.toLowerCase().replace(/\?$/, "")).join("; ")}.</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
