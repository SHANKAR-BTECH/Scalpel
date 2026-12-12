import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server/auth";
import { headline, model, W } from "@/lib/server/world";
import { desk } from "@/lib/server/desk";
import { allHere } from "@/lib/server/money";
import { inr } from "@/lib/format";
import { CountUp } from "@/components/CountUp";
import { Orbit } from "@/components/Orbit";

export default async function Home() {
  // The victim stays on her own page; the staff landing is not for her.
  if ((await currentUser())?.role === "victim") redirect("/victim");
  const m = model();
  const d = await desk();
  const h = headline(new Map(), allHere(d));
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
          <p className="mt-4 max-w-[560px] text-[16.5px] muted">Scalpel traces the victims' money and the scam calls, holds only what was stolen, and records every step.</p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link href="/login" className="btn btn-primary">Sign in to the demo</Link>
            <Link href="/portal" className="btn btn-ghost">My money is on hold</Link>
            <Link href="/victim" className="btn btn-ghost" data-testid="home-victim">I lost money to a fraud</Link>
            <Link href="/verify" className="btn btn-ghost">Verify an evidence file</Link>
          </div>
          <Orbit />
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
            <p className="col-span-2 text-[12.5px] muted">{placed.length === 0 ? "No hold placed yet." : `On the ${placed.length} ${placed.length === 1 ? "hold" : "holds"} placed so far, compared with freezing exactly what the police asked.`}</p>
          </div>
          <p className="mt-3 border-t border-[var(--line)] pt-3 text-[13.5px]">One SIM box with {rig.sims.length} SIMs made the calls behind {m.casesOfRig.get(rig.id)?.length ?? 0} separate cases.</p>
        </div>
      </section>
      <section className="mt-10">
        <h2>How a case moves</h2>
        <ol className="steps mt-4">
          {[
            ["Follow", "Complaints that share accounts or phones become one case. Scalpel traces the money; Telco-A traces the calls."],
            ["Decide", "Scalpel drafts a hold for each account with the payments behind it. The officer reviews it; a supervisor approves."],
            ["Close", "The holder can explain online. When a court or police order sends the money back, the bank records it, the split goes to each victim, and compliance closes the case."],
          ].map(([t, d]) => (
            <li key={t} className="step"><h3>{t}</h3><p className="mt-1 text-[14px] muted">{d}</p></li>
          ))}
        </ol>
      </section>
    </div>
  );
}
