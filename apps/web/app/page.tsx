import { ArrowUpRight, GitFork, Receipt, Stamp } from "lucide-react";
import "./home.css";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server/auth";
import { headline, model, W } from "@/lib/server/world";
import { desk } from "@/lib/server/desk";
import { allHere, allLeft, holdBasis } from "@/lib/server/money";
import { CountUp } from "@/components/CountUp";
import { count, inr, inrShort } from "@/lib/format";
import { Orbit } from "@/components/Orbit";

export default async function Home() {
  // The victim stays on her own page; the staff landing is not for her.
  if ((await currentUser())?.role === "victim") redirect("/victim");
  const m = model();
  const d = await desk();
  const h = headline(new Map(), allHere(d));
  // Live from the record: every active hold (as on /assure), and what freezing exactly as the police asked would have frozen there.
  const placed = d.holds.filter((r) => r.hold.state === "ACTIVE").map((r) => ({ held: r.hold.amount, traced: holdBasis(d, r.caseId, r.hold.account).traced, v: m.accounts.get(r.hold.account)! }));
  // Victims' money held is the held amount up to the traced victims' money in each account (as on /assure and the
  // proof); anything held above it is shown apart, never counted as victims' money.
  const held = placed.reduce((t, x) => t + Math.min(x.held, Math.round(x.traced)), 0);
  const noLink = placed.reduce((t, x) => t + Math.max(0, x.held - Math.round(x.traced)), 0);
  const spared = placed.reduce((t, x) => t + Math.max(0, (x.v.request.asksWholeAccount ? x.v.balance : Math.min(x.v.balance, x.v.request.amountRequested ?? 0)) - x.held), 0);
  const sentBack = d.holds.reduce((t, h) => t + (h.returned?.split.reduce((s, l) => s + l.amount, 0) ?? 0), 0);
  const rig = W.rigs.reduce((a, b) => (b.sims.length > a.sims.length ? b : a));
  const { reported, catchable } = h;
  // Holds are sized with the officer's mule calls, so the figure they compare with is shown beside the fair-share one.
  const left = allLeft(d);
  return (
    <div className="landing">
      <section className="hero">
        <div>
          <p className="label">SDB Bank · Telco-A</p>
          <h1 className="display mt-3">{["Hold the scam money,", "not the account.", "Block the scam phone,", "not the number."].map((line, i) =>
            <span key={line}>{line.split(" ").map((word, j) => <span key={j} style={{animationDelay: (i * 4 + j) * 32 + "ms"}}>{word} </span>)}</span>)}</h1>
          <p className="mt-4 max-w-[560px] text-[16.5px] muted">Scalpel traces the victims' money and the scam calls, holds only what was stolen, and records every step.</p>
          <div className="hero-actions">
            <Link href="/login" className="btn btn-primary">Sign in</Link>
            <Link href="/portal" className="btn btn-ghost">My money is on hold</Link>
            <Link href="/victim" className="btn btn-ghost" data-testid="home-victim">I lost money to a fraud</Link>
            <Link href="/verify" className="btn btn-ghost">Verify an evidence file</Link>
          </div>
        </div>
        <div className="hero-data">
          <Orbit />
          <section className="bank-summary card">
            <div>
              <h2>Right now at SDB Bank</h2>
              <dl className="summary-grid">
                <div><dt className="label">Fraud complaints</dt><dd className="money text-[30px]"><CountUp delay={0} value={h.complaints} /></dd></div>
                <div><dt className="label">Linked into cases</dt><dd className="money text-[30px]"><CountUp delay={80} value={h.cases} /></dd></div>
                <div><dt className="label">Victims reported</dt><dd className="money text-[30px]"><CountUp delay={160} value={reported} format="inrShort" /></dd></div>
                <div><dt className="label">Victims&apos; money here</dt><dd className="money text-[30px]"><CountUp delay={240} value={catchable} format="inrShort" /></dd>{left.calls > 0 && <dd className="text-[12px] muted" data-testid="live-with-calls">{inrShort(left.here)} with the officer&apos;s {count(left.calls, "mule calls")}</dd>}</div>
              </dl>
              <div className="held-grid" data-testid="live-headline">
                <div><span className="ratio" aria-hidden style={{background: held + spared ? `conic-gradient(var(--ink) ${100 * held / (held + spared)}%,var(--good) 0)` : "var(--line)"}} /><p className="label">Victims&apos; money held</p><p className="money text-[22px]" data-testid="live-held"><CountUp delay={320} value={held} format="inr" /></p></div>
                <div><p className="label" title="Money the police asked to freeze that the trace does not link to a victim">Not frozen on held accounts: no victim link traced</p><p className="money text-[22px] text-[var(--good)]" data-testid="live-spared"><CountUp delay={400} value={spared} format="inr" /><ArrowUpRight size={16} aria-hidden className="inline" /></p></div>
                {sentBack > 0 && <p className="col-span-2 text-[13.5px]" data-testid="live-returned">Returned to victims: <b className="money">{inr(sentBack)}</b></p>}
                <p className="col-span-2 text-[12.5px] muted">{placed.length === 0 ? (d.holds.length ? "No active hold." : "No hold placed yet.") : `On the ${placed.length} active ${placed.length === 1 ? "hold" : "holds"}, compared with freezing exactly what the police asked.`}{noLink >= 100 ? <span className="block text-[var(--bad)]" data-testid="live-nolink">Held with no victim link traced: {inr(noLink)}.</span> : null}</p>
              </div>
              <p className="mt-3 border-t border-[var(--line)] pt-3 text-[13.5px]">One SIM box with {rig.sims.length} SIMs made the calls behind {m.casesOfRig.get(rig.id)?.length ?? 0} separate cases.</p>
            </div>
          </section>
        </div>
      </section>
      <section className="mt-10 timeline">
        <h2>How a case moves</h2>
        <ol className="steps mt-4">
          {[
            ["Follow", "Complaints that share accounts or phones become one case. Scalpel traces the money; Telco-A traces the calls."],
            ["Decide", "Scalpel drafts a hold for each account with the payments behind it. The officer reviews it; a supervisor approves."],
            ["Close", "The holder can explain online. When a court or police order sends the money back, the bank records it, the split goes to each victim, and compliance closes the case."],
          ].map(([t, d], i) => {
            const Icon = [GitFork, Receipt, Stamp][i]!;
            return (
            <li key={t} className="step"><span className="art"><Icon aria-hidden size={28} strokeWidth={1.6} /></span><h3>{t}</h3><p className="mt-1 text-[14px] muted">{d}</p></li>
          ); })}
        </ol>
      </section>
    </div>
  );
}
