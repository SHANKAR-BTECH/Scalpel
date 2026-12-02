/** What Scalpel has learned from people's catches, and how often people overrule each kind of its drafts. */
import { GraduationCap } from "lucide-react";
import type { learningView } from "@/lib/server/coworker";
import { LEARN_AFTER } from "@/lib/server/coworker";

const DRAFT: Record<string, string> = { HOLD: "hold drafts", NO_HOLD: "don't-hold drafts", SEND_BACK: "send-back drafts" };

export function LearningPanel({ view, compact = false }: { view: ReturnType<typeof learningView>; compact?: boolean }) {
  const shown = compact ? view.lessons.filter((l) => l.caught > 0) : view.lessons;
  if (compact && !shown.length && !view.kinds.length) return null;
  return (
    <section className={`card p-4 ${compact ? "" : "mt-6"}`} data-testid="learning">
      <h2 className="flex items-center gap-2 text-[16px]"><GraduationCap size={17} aria-hidden />What Scalpel learned from people</h2>
      <ul className="mt-2 space-y-2 text-[13.5px]">
        {shown.map((l) => (
          <li key={l.id} data-testid={`lesson-${l.id}`} data-learned={l.learned ? "yes" : "no"}>
            <span className={`chip mr-2 ${l.learned ? "chip-good" : "chip-grey"}`}>{l.learned ? "Learned" : `Caught ${l.caught} time${l.caught === 1 ? "" : "s"} · learns at ${LEARN_AFTER}`}</span>
            <b>{l.title}.</b> <span className="muted">{l.now}</span>
          </li>
        ))}
      </ul>
      {view.kinds.length > 0 && (
        <p className="mt-2 text-[12.5px] muted" data-testid="overrule-rates">People changed {view.kinds.map((k) => `${k.overruled} of ${k.drafts} ${DRAFT[k.choice]}`).join(", ")}.</p>
      )}
      <p className="mt-1 text-[11.5px] muted">Rule-based: after {LEARN_AFTER} catches of the same mistake, Scalpel stops making it. Nothing is retrained; the change is written on the admin page.</p>
    </section>
  );
}
