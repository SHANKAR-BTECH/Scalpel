/** The case's workflow, always in view: what is done, what she is on now, and what opens each locked step. */
import Link from "next/link";
import { Check, Lock } from "lucide-react";

export interface StepView { id: string; title: string; state: "done" | "now" | "locked"; hint: string }

export function StepBar({ steps }: { steps: StepView[] }) {
  return (
    <nav aria-label="Steps on this case" className="card p-3" data-testid="step-bar">
      <ol className="grid gap-2 sm:grid-cols-5">
        {steps.map((s, i) => (
          <li key={s.id} data-testid="step" data-state={s.state}>
            <Link href={`#${s.id}`} className={`flex h-full flex-col gap-0.5 rounded-xl border-2 px-3 py-2 text-[13px] ${s.state === "now" ? "border-[var(--fg,#0d0d0d)] bg-[var(--accent-tint)]" : s.state === "done" ? "border-[var(--good)] bg-[var(--good-tint)]" : "border-[var(--line)] bg-white opacity-70"}`}>
              <span className="flex items-center gap-1.5 font-semibold">
                {s.state === "done" ? <Check size={14} className="text-[var(--good)]" aria-hidden /> : s.state === "locked" ? <Lock size={13} className="muted" aria-hidden /> : <span className="live-dot" />}
                {i + 1}. {s.title}
              </span>
              <span className="text-[12px] muted">{s.hint}</span>
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
