import { notFound } from "next/navigation";
import { day, inr, when } from "@/lib/format";
import { requireUser } from "@/lib/server/auth";
import { steps, victimStatus } from "@/lib/server/victim";

export default async function VictimPage() {
  const status = victimStatus(await requireUser("victim"));
  if (!status) notFound();
  return (
    <div className="mx-auto max-w-[760px]">
      <p className="label">Bharat Demo Bank</p>
      <h1 className="mt-1">My complaint</h1>
      <p className="mt-2">Complaint <strong className="mono">{status.complaint}</strong> · Filed {day(status.reportedAt)}</p>
      <p className="mt-1 text-[13px] muted">Status as of {when(status.asOf, true)} (India time)</p>
      <dl className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="card p-4"><dt>Your money traced in bank accounts</dt><dd className="money text-[24px]">{inr(status.tracedPaise, { paise: true })}</dd></div>
        <div className="card p-4"><dt>Your money on hold</dt><dd className="money text-[24px]">{inr(status.heldPaise, { paise: true })}</dd></div>
      </dl>
      <section className="card mt-5 p-4">
        <h2>Complaint progress</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5">
          {steps.map((step, i) => <li key={step} aria-current={i === status.current ? "step" : undefined}>
            {step} <span className="chip">{i === status.current ? "Current step" : i < status.current ? "Done" : "Waiting"}</span>
          </li>)}
        </ol>
      </section>
      <section className="panel mt-4 p-4"><h2>What happens next?</h2><p className="mt-1">{status.next}</p></section>
    </div>
  );
}
