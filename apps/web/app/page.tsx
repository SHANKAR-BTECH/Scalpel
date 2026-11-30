import Link from "next/link";
import { headline, model, W } from "@/lib/server/world";
import { CountUp } from "@/components/CountUp";

export default function Home() {
  const h = headline();
  const m = model();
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
            <Link href="/verify" className="btn btn-ghost">Verify an evidence file</Link>
          </div>
        </div>
        <div className="card p-5">
          <h2>Right now at Bharat Demo Bank</h2>
          <dl className="mt-3 grid grid-cols-2 gap-4">
            <div><dt className="label">Fraud complaints</dt><dd className="money text-[30px]"><CountUp value={h.complaints} /></dd></div>
            <div><dt className="label">Linked into cases</dt><dd className="money text-[30px]"><CountUp value={h.cases} /></dd></div>
            <div><dt className="label">Victims reported</dt><dd className="money text-[30px]"><CountUp value={reported} format="inrShort" /></dd></div>
            <div><dt className="label">Still in accounts</dt><dd className="money text-[30px]"><CountUp value={catchable} format="inrShort" /></dd></div>
          </dl>
          <p className="mt-4 border-t border-[var(--line)] pt-3 text-[13.5px]">One SIM box with {rig.sims.length} SIMs made the calls behind {m.casesOfRig.get(rig.id)?.length ?? 0} separate cases.</p>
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
