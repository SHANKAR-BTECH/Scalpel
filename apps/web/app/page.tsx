import Link from "next/link";
import { headline, model, W } from "@/lib/server/world";
import { CountUp } from "@/components/CountUp";
import { loginAs } from "@/app/actions";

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
      <section className="mt-10" data-testid="story">
        <h2>The 7-minute story</h2>
        <p className="mt-1 text-[14px] muted">One fraud, start to finish, across the bank and Telco-A. Open each step in order; each signs you in as that person.</p>
        <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {STORY.map((x, i) => (
            <li key={x.who} className="card p-4">
              <p className="label">Step {i + 1} · {x.mins} min</p>
              <h3 className="mt-1 text-[16px]">{x.who}</h3>
              <p className="mt-1 text-[13.5px] muted">{x.what}</p>
              {x.user ? (
                <form action={loginAs} className="mt-3">
                  <input type="hidden" name="user" value={x.user} /><input type="hidden" name="next" value={x.href} />
                  <button className="btn btn-sm" data-testid={`story-${i + 1}`}>Open as {x.who.split(",")[0]}</button>
                </form>
              ) : <Link href={x.href} className="btn btn-sm mt-3 inline-flex" data-testid={`story-${i + 1}`}>Open</Link>}
            </li>
          ))}
        </ol>
      </section>
      <section className="mt-10">
        <h2>How a case moves</h2>
        <ol className="steps mt-4">
          {[
            ["Follow", "Police requests and complaints arrive at the bank. Scalpel joins complaints that share accounts or phones into one case and traces where the money went next. Telco-A traces the calls back to the phone."],
            ["Decide", "The officer makes her own call on each account first; only then does Scalpel's view open next to hers, and it never suggests more than the victims' money. Telco-A's analyst decides on the handset or SIM box, never a spoofed number."],
            ["Prove", "A supervisor approves, the account holder is told and can explain online, deadlines are tracked, and compliance downloads an evidence file anyone can verify."],
          ].map(([t, d]) => (
            <li key={t} className="step"><h3>{t}</h3><p className="mt-1 text-[14px] muted">{d}</p></li>
          ))}
        </ol>
      </section>
    </div>
  );
}

const STORY: { who: string; user: string | null; href: string; mins: number; what: string }[] = [
  { who: "Priya, fraud officer", user: "priya", href: "/case/CASE-001", mins: 2, what: "Press Trace it on CASE-001: the money network draws itself, Scalpel drafts a call for each account, and she checks the rows it flags (one is wrong) before sending." },
  { who: "Vikram, supervisor", user: "vikram", href: "/approvals", mins: 1.5, what: "Four holds wait, each with Scalpel's brief. He answers the flagged checks and a random one, and catches the brief that is wrong." },
  { who: "The account holder", user: null, href: "/portal", mins: 0.5, what: "Look up the live hold with its reference and explain the money online." },
  { who: "Imran, Telco-A analyst", user: "imran", href: "/telco/RIG-1", mins: 1.5, what: "Trace the SIM box behind CASE-001 and decide on the handset, never the spoofed number." },
  { who: "Meera, compliance", user: "meera", href: "/assure", mins: 1, what: "See Scalpel's drafts against people's calls (how many of its mistakes they caught), both desks in one record, and the evidence file." },
  { who: "Anyone: verify", user: null, href: "/verify", mins: 0.5, what: "Check an evidence file in the browser, then try a tampered one and watch it fail." },
];
