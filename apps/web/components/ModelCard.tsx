/** The mule-score model's view of one account: its score out of 100, whether it is sure, and the clues that pushed
 *  the score up or down. The model is a logistic regression on 17 clues, trained offline and run live on the account's own
 *  statement and phone record (lib/server/mulemodel.ts); the money trace decides
 *  a hold, the model only says who the holder probably is. */
import type { ModelView } from "@/lib/server/coworker";
import { ArrowDown, ArrowUp, BrainCircuit } from "lucide-react";

const READS = { mule: "likely a mule", innocent: "likely innocent", unsure: "unsure" } as const;

export function ModelChip({ m }: { m: ModelView }) {
  return <span className={`chip ${m.sure ? "chip-grey" : "chip-warn"}`} data-testid="model-chip" title="Mule-score model">Model {Math.round(m.score * 100)}/100{m.sure ? "" : " · unsure"}</span>;
}

export function ModelCard({ m }: { m: ModelView }) {
  const pct = Math.round(m.score * 100);
  return (
    <div className="rounded-xl border border-[var(--line-strong)] p-3" data-testid="model-card" data-reads={m.reads}>
      <p className="label flex items-center gap-1.5"><BrainCircuit size={13} aria-hidden />The mule-score model</p>
      <div className="mt-1.5 flex items-center gap-3">
        <span className="money text-[22px] font-bold" data-testid="model-score">{pct}<span className="text-[13px] font-normal muted">/100</span></span>
        <div className="h-2 flex-1 rounded-full bg-[var(--surface-2,#eef0f3)]" aria-hidden>
          <div className={`h-2 rounded-full ${m.reads === "mule" ? "bg-[var(--bad)]" : m.reads === "innocent" ? "bg-[var(--good)]" : "bg-[var(--warn)]"}`} style={{ width: `${Math.max(3, pct)}%` }} />
        </div>
      </div>
      <p className="mt-1 text-[13px]"><b>Reads the holder as {READS[m.reads]}</b>{m.sure ? ", and is sure." : ": the score is in the middle, so a person decides."}</p>
      {m.top.length > 0 && (
        <ul className="mt-2 space-y-1 text-[13px]" data-testid="model-clues">
          {m.top.map((c) => (
            <li key={c.clue} className="flex items-start gap-1.5">
              {c.push >= 0 ? <ArrowUp size={14} className="mt-0.5 shrink-0 text-[var(--bad)]" aria-label="pushes towards mule" /> : <ArrowDown size={14} className="mt-0.5 shrink-0 text-[var(--good)]" aria-label="pushes towards innocent" />}
              <span>{c.clue}</span>
            </li>
          ))}
        </ul>
      )}
      {m.disagree && <p className="mt-2 rounded-lg bg-[var(--warn-tint)] px-2 py-1.5 text-[12.5px]" data-testid="model-disagree">{m.disagree} The trace decides the money.</p>}
      <p className="mt-2 text-[11.5px] muted" data-testid="model-live">Worked out just now from this account&apos;s last 30 days of payments and its phone record. Logistic regression on 17 clues, trained on simulated bank data. ▲ pushes towards mule, ▼ towards innocent.</p>
    </div>
  );
}
