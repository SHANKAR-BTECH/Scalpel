/** What the fraud officer did on a case before it reached the supervisor or compliance: how she settled each
 *  exception in the complaints, the money moves she ruled "not scam money", and her handover note. */
import type { Desk } from "@/lib/server/desk";
import { intakeChecks, CHOICE_LABEL, endName } from "@/lib/server/live";
import { userById } from "@/lib/users";
import { ago } from "@/lib/format";

export function OfficerWork({ d, caseId, open = false }: { d: Desk; caseId: string; open?: boolean }) {
  const intake = d.intakes.get(caseId);
  const trail = d.trails.get(caseId);
  const hand = d.handovers.get(caseId);
  if (!intake && !hand) return null;
  const ex = intakeChecks(caseId).filter((k) => !k.ok && k.choices.length);
  const cuts = trail?.cuts ?? [];
  const who = (id: string) => userById(id)?.name ?? id;
  return (
    <details className="panel p-4" open={open} data-testid="officer-work" data-case={caseId}>
      <summary className="cursor-pointer text-[14px] font-semibold">{caseId}: what {who(intake?.by ?? hand!.by)} did · {ex.length} exception{ex.length === 1 ? "" : "s"} settled, {cuts.length} money move{cuts.length === 1 ? "" : "s"} ruled out{hand ? ", handover note" : ""}{hand?.warnings.length ? <span className="text-[var(--warn)]" data-testid="ow-warnings"> · sent past {hand.warnings.length} warning{hand.warnings.length === 1 ? "" : "s"}</span> : null}</summary>
      <div className="mt-3 grid gap-4 text-[13.5px] md:grid-cols-3">
        <div>
          <p className="label">Complaints checked</p>
          <ul className="mt-1 space-y-1" data-testid="ow-intake">
            {ex.length ? ex.map((k) => <li key={k.id}><b>{k.title}:</b> {CHOICE_LABEL[intake?.answers[k.id]?.choice ?? "bank"]}. <span className="muted">&ldquo;{intake?.answers[k.id]?.note}&rdquo;</span></li>) : <li className="muted">No exceptions; every check passed.</li>}
          </ul>
        </div>
        <div>
          <p className="label">Ruled not scam money</p>
          <ul className="mt-1 space-y-1" data-testid="ow-cuts">
            {cuts.length ? cuts.map((x) => <li key={`${x.from}>${x.to}`}><b>{endName(x.from)} → {endName(x.to)}</b>. <span className="muted">&ldquo;{x.reason}&rdquo;</span></li>) : <li className="muted">None. Scalpel&apos;s trace stands as run.</li>}
          </ul>
        </div>
        <div>
          <p className="label">Handover note</p>
          {hand ? <>
            <p className="mt-1 whitespace-pre-line" data-testid="ow-handover">{hand.text}</p>
            <p className="mt-1 text-[12.5px] muted">{who(hand.by)}, {ago(hand.at, d.now)}{hand.warnings.length ? ` · sent past ${hand.warnings.length} warning${hand.warnings.length === 1 ? "" : "s"}: ${hand.warnings.join(" ")}` : ""}</p>
          </> : <p className="mt-1 muted">Not sent yet.</p>}
        </div>
      </div>
    </details>
  );
}
