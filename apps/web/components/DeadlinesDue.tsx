/**
 * Hold clocks that are overdue or due soon, on top of the officer's inbox and the supervisor's approvals, so a missed
 * deadline is seen where the work starts and not only on the clock board.
 */
import Link from "next/link";
import type { Desk, HoldRow } from "@/lib/server/desk";
import { model, holderName } from "@/lib/server/world";
import { day, inDays } from "@/lib/format";

/** The earliest clock still running on a hold (the one the clock board shows). */
export function nextClock(h: HoldRow) {
  return h.clocks.filter((c) => c.dueAt && ["RUNNING", "ALERT", "EXPIRED"].includes(c.state)).sort((a, b) => a.dueAt! - b.dueAt!)[0];
}

/** Active holds with a clock past due or in its warning window, most late first. */
export function holdsDue(d: Pick<Desk, "holds">) {
  return d.holds.filter((h) => h.hold.state === "ACTIVE")
    .flatMap((h) => h.clocks.filter((c) => c.dueAt && (c.state === "EXPIRED" || c.state === "ALERT")).map((c) => ({ h, c })))
    .sort((a, b) => a.c.dueAt! - b.c.dueAt!);
}

export function DeadlinesDue({ d }: { d: Pick<Desk, "holds" | "now"> }) {
  const due = holdsDue(d);
  if (!due.length) return null;
  const late = due.filter((x) => x.c.state === "EXPIRED").length;
  const m = model();
  return (
    <section className={`mt-5 rounded-xl border-2 p-3 text-[13.5px] ${late ? "border-[var(--bad)]" : "border-[var(--warn)] bg-[var(--warn-tint)]"}`} data-testid="deadlines-due">
      <p className="font-semibold">{late ? `${late} hold deadline${late === 1 ? "" : "s"} missed` : "Hold deadlines due soon"}{late && due.length > late ? `, ${due.length - late} due soon` : ""}</p>
      <ul className="mt-1 space-y-0.5">{due.slice(0, 6).map(({ h, c }) => (
        <li key={h.hold.id + c.clock.id}><Link className="link" href="/holds">{holderName(m.accounts.get(h.hold.account)!.a)}</Link> <span className="mono text-[12px]">{h.ref}</span>: {c.clock.label}{" "}
          <span className={c.state === "EXPIRED" ? "font-semibold text-[var(--bad)]" : "muted"}>({c.state === "EXPIRED" ? `was due ${day(c.dueAt!)}` : `due ${day(c.dueAt!)}, ${inDays(c.dueAt!, d.now)}`})</span></li>
      ))}{due.length > 6 && <li><Link className="link" href="/holds">{due.length - 6} more on the clock board</Link></li>}</ul>
    </section>
  );
}
