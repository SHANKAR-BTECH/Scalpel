import { day, inr, when } from "@/lib/format";
import { currentUser } from "@/lib/server/auth";
import { desk } from "@/lib/server/desk";
import { steps, victimStatus } from "@/lib/server/victim";
import { W } from "@/lib/server/world";
import { VICTIM_COMPLAINT } from "@/lib/server/victim";
import { ActForm } from "@/components/ActForm";
import { victimSignIn } from "@/app/actions";

/** The victim's own entry. Signed out, she sees only her own sign-in (never staff sign-in); signed in, her complaint. */
export default async function VictimPage() {
  const u = await currentUser();
  const status = u?.role === "victim" ? victimStatus(u, await desk()) : null;
  if (!status) {
    const cp = W.complaints.find((c) => c.id === VICTIM_COMPLAINT);
    return (
      <div className="mx-auto max-w-[560px]">
        <p className="label">SDB Bank · fraud complaints</p>
        <p className="sim-topline" data-testid="sim-topline">Simulation with fictional data. Not legal advice.</p>
        <h1 className="mt-1">Follow your complaint</h1>
        <p className="mt-2 muted">Enter your complaint number and the acknowledgement number you were given when you reported the fraud.</p>
        <div className="card mt-5 p-5">
          <ActForm action={victimSignIn} label="Show my complaint" className="space-y-3" testid="victim-lookup">
            <div><label htmlFor="complaint" className="text-[13px] font-medium">Complaint number</label><input id="complaint" name="complaint" required placeholder="C00012" className="input mt-1 mono uppercase" autoComplete="off" /></div>
            <div><label htmlFor="ack" className="text-[13px] font-medium">Acknowledgement number</label><input id="ack" name="ack" required className="input mt-1 mono" autoComplete="off" /></div>
          </ActForm>
        </div>
        <Helpline />
        {cp && (
          <div className="panel mt-4 p-4 text-[13px]" data-testid="victim-helper">
            <p className="font-semibold">Reference to try</p>
            <p className="mt-1">Complaint <span className="mono">{cp.id}</span> · acknowledgement <span className="mono">{cp.ack}</span></p>
          </div>
        )}
      </div>
    );
  }
  const pct = Math.round((status.current / (steps.length - 1)) * 100);
  // A closed case with money sent back: every step is done, the last one too.
  const finished = status.closed && status.returned > 0;
  return (
    <div className="mx-auto max-w-[760px]">
      <p className="label">SDB Bank · complaint status</p>
      <p className="sim-topline" data-testid="sim-topline">Simulation with fictional data. Not legal advice.</p>
        <h1 className="mt-1">Hello, {status.name.split(" ")[0]}</h1>
      <p className="mt-2">{status.scamType} · complaint <strong className="mono">{status.complaint}</strong> (acknowledgement <span className="mono">{status.ack}</span>) · filed {day(status.reportedAt)}</p>
      <p className="mt-1 text-[13px] muted">As of {when(status.asOf, true)} (India time). This page updates by itself.</p>
      <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="victim-money">
        <div className="card p-4"><dt className="label">You lost</dt><dd className="money text-[22px]" data-testid="v-lost">{inr(status.lost)}</dd></div>
        <div className="card p-4"><dt className="label">Still in accounts we traced</dt>
          <dd className={status.tracedYet ? "money text-[22px]" : "text-[14px] muted"} data-testid="v-traced">{status.tracedYet ? inr(status.traced) : "Not traced yet"}</dd></div>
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
              <span className={`mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-full text-[12px] ${i < status.current || finished ? "bg-[var(--good)] text-white" : i === status.current ? "border-2 border-[var(--good)]" : "border border-[var(--line)]"}`}>{i < status.current || finished ? "✓" : i + 1}</span>
              {step}
            </li>
          ))}
        </ol>
      </section>
      <section className="panel mt-4 p-4" data-testid="victim-next"><h2>What happens next?</h2><p className="mt-1">{status.closed ? "The bank has closed this case. Every hold on it is settled." : status.next}</p></section>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <section className="card p-4" data-testid="victim-holds">
          <h2>Holds with your money</h2>
          {status.holds.length === 0 ? <p className="mt-1 text-[13.5px] muted">{status.tracedYet ? "No hold yet. A supervisor checks each hold before it is placed." : "Holds come after the bank traces your money."}</p> : (
            <ul className="mt-2 space-y-1.5 text-[13.5px]">
              {status.holds.map((h, i) => (
                <li key={h.id} className="flex flex-wrap items-baseline justify-between gap-2" data-testid="victim-hold">
                  <span>Hold {i + 1} · placed {day(h.at)}</span>
                  <span><span className="money">{inr(h.mine)}</span> of yours · <span className={h.state === "On hold" ? "" : "muted"}>{h.state}</span></span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card p-4" data-testid="victim-timeline">
          <h2>What has happened</h2>
          <ol className="mt-2 space-y-1.5 text-[13.5px]">
            {status.timeline.map((t, i) => <li key={i} className="flex gap-3"><span className="w-[92px] shrink-0 muted">{day(t.at)}</span><span>{t.text}</span></li>)}
          </ol>
        </section>
      </div>
      <Helpline />
      <p className="mt-4 text-[12.5px] muted">Money that has already left the bank (cash, crypto, other banks) can&apos;t be held here. The figures cover only the money still in accounts at SDB Bank.</p>
    </div>
  );
}

function Helpline() {
  return (
    <section className="panel mt-4 p-4 text-[13.5px]" data-testid="victim-helpline">
      <p className="font-semibold">Lost money to a fraud just now?</p>
      <p className="mt-1">Call <strong>1930</strong>, the national cyber crime helpline, or report at <span className="mono">cybercrime.gov.in</span>. The sooner it is reported, the more money can be held.</p>
    </section>
  );
}
