import { notFound } from "next/navigation";
import { day, inr, when } from "@/lib/format";
import { requireUser } from "@/lib/server/auth";
import { desk } from "@/lib/server/desk";
import { steps, victimStatus } from "@/lib/server/victim";

export default async function VictimPage() {
  const status = victimStatus(await requireUser("victim"), await desk());
  if (!status) notFound();
  const pct = Math.round((status.current / (steps.length - 1)) * 100);
  return (
    <div className="mx-auto max-w-[760px]">
      <p className="label">Bharat Demo Bank · complaint status</p>
      <h1 className="mt-1">Hello, {status.name.split(" ")[0]}</h1>
      <p className="mt-2">{status.scamType} · complaint <strong className="mono">{status.complaint}</strong> (acknowledgement <span className="mono">{status.ack}</span>) · filed {day(status.reportedAt)}</p>
      <p className="mt-1 text-[13px] muted">As of {when(status.asOf, true)} (India time)</p>
      <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="victim-money">
        <div className="card p-4"><dt className="label">You lost</dt><dd className="money text-[22px]" data-testid="v-lost">{inr(status.lost)}</dd></div>
        <div className="card p-4"><dt className="label">Still in accounts we traced</dt><dd className="money text-[22px]" data-testid="v-traced">{inr(status.traced)}</dd></div>
        <div className="card p-4"><dt className="label">On hold for you</dt><dd className="money text-[22px]" data-testid="v-held">{inr(status.held)}</dd></div>
        <div className="card p-4"><dt className="label">Sent back to you</dt><dd className="money text-[22px] text-[var(--good)]" data-testid="v-returned">{inr(status.returned)}</dd></div>
      </dl>
      <section className="card mt-5 p-4" data-testid="victim-progress">
        <h2>Where your complaint is</h2>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-[var(--line)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Complaint progress">
          <div className="h-full rounded-full bg-[var(--good)] transition-all" style={{ width: `${pct}%` }} />
        </div>
        <ol className="mt-3 grid grid-cols-5 gap-2 text-center text-[12.5px]">
          {steps.map((step, i) => (
            <li key={step} aria-current={i === status.current ? "step" : undefined} className={i <= status.current ? "font-semibold" : "muted"}>
              <span className={`mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-full text-[12px] ${i < status.current ? "bg-[var(--good)] text-white" : i === status.current ? "border-2 border-[var(--good)]" : "border border-[var(--line)]"}`}>{i < status.current ? "✓" : i + 1}</span>
              {step}
            </li>
          ))}
        </ol>
      </section>
      <section className="panel mt-4 p-4" data-testid="victim-next"><h2>What happens next?</h2><p className="mt-1">{status.closed ? "The bank has closed this case. Every hold on it is settled." : status.next}</p></section>
      <p className="mt-4 text-[12.5px] muted">Money that has already left the bank (cash, crypto, other banks) can&apos;t be held here. The figures cover only the money still in accounts at Bharat Demo Bank.</p>
    </div>
  );
}
