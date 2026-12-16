/** How often people change each kind of Scalpel's drafts: the honest measure of where it needs a person. */
import { Users } from "lucide-react";
import type { learningView } from "@/lib/server/coworker";

const DRAFT: Record<string, string> = { HOLD: "hold drafts", NO_HOLD: "don't-hold drafts", SEND_BACK: "send-back drafts" };

export function LearningPanel({ view, compact = false }: { view: ReturnType<typeof learningView>; compact?: boolean }) {
  if (!view.kinds.length) return compact ? null : (
    <section className="card mt-6 p-4" data-testid="learning"><h2 className="flex items-center gap-2 text-[16px]"><Users size={17} aria-hidden />How often people change Scalpel&apos;s drafts</h2><p className="mt-1 text-[13.5px] muted">No drafts decided yet.</p></section>
  );
  return (
    <section className={`card p-4 ${compact ? "" : "mt-6"}`} data-testid="learning">
      <h2 className="flex items-center gap-2 text-[16px]"><Users size={17} aria-hidden />How often people change Scalpel&apos;s drafts</h2>
      <p className="mt-1 text-[13.5px]" data-testid="overrule-rates">People changed {view.kinds.map((k) => `${k.overruled} of ${k.drafts} ${DRAFT[k.choice]}`).join(", ")}{view.topUps ? ` · ${view.topUps} mule call${view.topUps === 1 ? "" : "s"}` : ""}.</p>
      {view.kinds.some((k) => k.toPerson) ? (
        <p className="mt-1 text-[13.5px]" data-testid="learned">Because of that, Scalpel no longer groups its {view.kinds.filter((k) => k.toPerson).map((k) => DRAFT[k.choice]).join(" or ")}: each one goes to a person&apos;s own call.</p>
      ) : null}
    </section>
  );
}
