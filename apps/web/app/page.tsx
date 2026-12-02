import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server/auth";
import { headline, model, W } from "@/lib/server/world";
import { desk } from "@/lib/server/desk";
import { inr } from "@/lib/format";
import { CountUp } from "@/components/CountUp";

export default async function Home() {
  // The victim stays on her own page; the staff landing is not for her.
  if ((await currentUser())?.role === "victim") redirect("/victim");
  const h = headline();
  const m = model();
  const d = await desk();
  // Live from the record: every hold placed, and what freezing exactly as the police asked would have frozen there.
  const placed = d.holds.map((r) => ({ held: r.hold.amount, v: m.accounts.get(r.hold.account)! }));
  const held = placed.reduce((t, x) => t + x.held, 0);
  const spared = placed.reduce((t, x) => t + Math.max(0, (x.v.request.asksWholeAccount ? x.v.balance : Math.min(x.v.balance, x.v.request.amountRequested ?? 0)) - x.held), 0);
  const rig = W.rigs.reduce((a, b) => (b.sims.length > a.sims.length ? b : a));
  const { reported, catchable } = h;
  return (
    <div>
      <section className="grid gap-8 py-6 lg:grid-cols-[1.25fr_0.75fr] lg:items-center">
        <div>
          <p className="label">Bharat Demo Bank · Telco-A</p>
          <h1 className="display mt-3">Hold the scam money,<br /><span className="text-[#9a9a9a]">not the account.</span><br />Block the scam phone,<br /><span className="text-[#9a9a9a]">not the number.</span></h1>
          <p className="mt-4 max-w-[560px] text-[16.5px] muted">Scalpel follows money from the victim through every mule account, and the calls back to the phone that made them. It suggests the smallest lawful action, a second person approves it, and every step is written into a record nobody can quietly change.</p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link href="/login" className="btn btn-primary">Sign in to the demo</Link>
            <Link href="/portal" className="btn btn-ghost">My money is on hold</Link>
            <Link href="/victim" className="btn btn-ghost" data-testid="home-victim">I lost money to a fraud</Link>
            <Link href="/verify" className="btn btn-ghost">Verify an evidence file</Link>
          </div>
        </div>
        <div className="card p-5">
          <h2>Right now at Bharat Demo Bank</h2>
          <dl className="mt-3 grid grid-cols-2 gap-4">
            <div><dt className="label">Fraud complaints</dt><dd className="money text-[30px]"><CountUp value={h.complaints} /></dd></div>
            <div><dt className="label">Linked into cases</dt><dd className="money text-[30px]"><CountUp value={h.cases} /></dd></div>
            <div><dt className="label">Victims reported</dt><dd className="money text-[30px]"><CountUp value={reported} format="inrShort" /></dd></div>
            <div><dt className="label">Victims&apos; money here</dt><dd className="money text-[30px]"><CountUp value={catchable} format="inrShort" /></dd></div>
          </dl>
          <div className="mt-4 grid grid-cols-2 gap-4 border-t border-[var(--line)] pt-3" data-testid="live-headline">
            <div><p className="label">Victims&apos; money held</p><p className="money text-[22px]" data-testid="live-held">{inr(held)}</p></div>
            <div><p className="label" title="Money the police asked to freeze that the trace does not link to a victim">Not frozen: no victim link traced</p><p className="money text-[22px] text-[var(--good)]" data-testid="live-spared">{inr(spared)}</p></div>
            <p className="col-span-2 text-[12.5px] muted">{placed.length === 0 ? "No hold placed yet: both figures fill in from the record as holds are approved." : `From the record, on the ${placed.length} ${placed.length === 1 ? "hold" : "holds"} placed so far: the second figure is what freezing exactly as the police asked would have frozen, minus what was held.`}</p>
          </div>
          <p className="mt-3 border-t border-[var(--line)] pt-3 text-[13.5px]">One SIM box with {rig.sims.length} SIMs made the calls behind {m.casesOfRig.get(rig.id)?.length ?? 0} separate cases.</p>
        </div>
      </section>
      <section className="mt-10">
        <h2>How a case moves</h2>
        <ol className="steps mt-4">
          {[
            ["Follow", "Police requests and complaints arrive at the bank. Scalpel joins complaints that share accounts or phones into one case, traces where the money went, and draws the network. Telco-A traces the calls back to the handset."],
            ["Decide", "Scalpel drafts a call for every account: how much to hold, why, and the payments that prove it. The officer checks the rows it is unsure of, changes what is wrong, and owns the plan. A supervisor answers Scalpel's brief and approves."],
            ["Close", "The holder is told and can explain online, deadlines are tracked, and the money goes back to the victims on an order. Compliance signs the case closed, and anyone can verify the evidence file."],
          ].map(([t, d]) => (
            <li key={t} className="step"><h3>{t}</h3><p className="mt-1 text-[14px] muted">{d}</p></li>
          ))}
        </ol>
      </section>
    </div>
  );
}
