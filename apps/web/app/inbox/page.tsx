import Link from "next/link";
import { Stagger } from "@/components/Stagger";
import { ChevronRight } from "lucide-react";
import { requireUser } from "@/lib/server/auth";
import { desk } from "@/lib/server/desk";
import { headline, model, holderName } from "@/lib/server/world";
import { caseMoney, caseLeft, allLeft, heldOnCase } from "@/lib/server/money";
import { ago, inr, inrShort, count } from "@/lib/format";
import { SortSelect } from "@/components/SortSelect";
import { DeadlinesDue } from "@/components/DeadlinesDue";
import { clockLeft } from "@/lib/format";

const SORTS = {
  leaving: { label: "Live cases first, most money at risk per minute", fn: (_a: S, _b: S) => 0 },
  money: { label: "Most victims' money still to decide", fn: (a: S, b: S) => b.open - a.open },
  urgent: { label: "Most urgent (money × victims ÷ minutes)", fn: (a: S, b: S) => b.priority - a.priority },
  newest: { label: "Newest complaint", fn: (a: S, b: S) => b.lastReportAt - a.lastReportAt },
  victims: { label: "Most victims", fn: (a: S, b: S) => b.complaints.length - a.complaints.length },
  fastest: { label: "Money moves fastest", fn: (a: S, b: S) => a.minutesToCashOut - b.minutesToCashOut },
} as const;
type S = ReturnType<typeof model>["cases"][number] & { here: number; before: number | null; lastMoveAt: number | null; holding: string[]; held: number; open: number; waiting: number; free: number; worked: boolean };
/** A case is "live" while its last ticket is under a day old: only then is "passes money on in ~N min" a real clock. */
const LIVE_MS = 86_400_000;

/** Golden hour first: live cases by money per minute, then the rest by money still to decide. A case with nothing left
 *  for the officer to decide drops below every case that still needs her, live or not. */
const atRiskFirst = (now: number) => (a: S, b: S) => {
  if ((a.open > 0) !== (b.open > 0)) return a.open > 0 ? -1 : 1;
  const la = now - a.lastReportAt < LIVE_MS, lb = now - b.lastReportAt < LIVE_MS;
  if (la !== lb) return la ? -1 : 1;
  if (la) return b.open / Math.max(1, b.minutesToCashOut) - a.open / Math.max(1, a.minutesToCashOut);
  return b.open - a.open;
};

export default async function Inbox({ searchParams }: { searchParams: Promise<{ sort?: string }> }) {
  await requireUser("officer", "supervisor");
  const { sort = "leaving" } = await searchParams;
  const key = (sort in SORTS ? sort : "leaving") as keyof typeof SORTS;
  const m = model();
  const d = await desk();
  // Every figure here comes from the same calculation as the case page (lib/server/money.ts).
  // The queue ranks on the money in accounts nobody has decided yet: held money isn't leaving, and money she decided
  // to leave free is not work.
  const cases: S[] = m.cases.map((c) => { const mo = caseMoney(d, c.id); const here = mo?.withCalls?.here ?? mo?.here ?? c.catchable; const heldAmt = heldOnCase(d, c.id, mo?.holding ?? []).amount;
    const left = caseLeft(d, c.id) ?? { notHeld: here, toDecide: here, waiting: 0 };
    return { ...c, here, before: mo?.withCalls && mo.withCalls.here !== mo.here ? mo.here : null, lastMoveAt: mo?.lastMoveAt ?? null, holding: mo?.holding ?? [], held: heldAmt, open: left.toDecide, waiting: left.waiting, free: Math.max(0, left.notHeld - left.toDecide - left.waiting),
      worked: d.decisions.some((x) => x.caseId === c.id) || d.holds.some((x) => x.caseId === c.id) }; }).sort(key === "leaving" ? atRiskFirst(d.now) : SORTS[key].fn);
  const held = (c: S) => heldOnCase(d, c.id, c.holding).accounts;
  const hl = headline();
  // The sum of the cards below: with mule calls, where any were made.
  const total = allLeft(d).here;
  // "Can't tell yet" calls whose review date has come: back at the top of her inbox.
  const due = d.decisions.filter((x) => x.open && x.holderCall?.role === "unsure" && x.holderCall.review !== null && x.holderCall.review <= d.now);
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1>{count(cases.length, "cases")} from {hl.complaints} complaints</h1>
          <p className="mt-1 muted" data-testid="inbox-how">Tickets reach the bank on their own from the cybercrime portal (1930 helpline and cybercrime.gov.in). Scalpel groups tickets that paid the same accounts into one case and puts cases with work left first, live ones on top. {inrShort(total)} of victims' money is still sitting in accounts at this bank.</p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="sort" className="whitespace-nowrap text-[13px] muted">Sort by</label>
          <SortSelect value={key} options={Object.entries(SORTS).map(([k, v]) => ({ value: k, label: v.label }))} />
        </div>
      </div>
      <DeadlinesDue d={d} />
      {due.length > 0 && (
        <section className="mt-5 rounded-xl border-2 border-[var(--warn)] bg-[var(--warn-tint)] p-3 text-[13.5px]" data-testid="reviews-due">
          <p className="font-semibold">Reviews due: {count(due.length, "accounts")} you marked &quot;can&apos;t tell yet&quot;</p>
          <ul className="mt-1 space-y-0.5">{due.map((x) => <li key={x.did}><Link className="link" href={`/case/${x.caseId}`}>{holderName(m.accounts.get(x.account)!.a)}</Link> <span className="muted">({x.caseId}, review was due {ago(x.holderCall!.review!, d.now)})</span></li>)}</ul>
        </section>
      )}
      <Stagger className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="case-list">
        {cases.map((c, i) => {
          const h = held(c);
          const withMoney = c.holding;
          // Only this case's own proposals: an account shared with another case counts where it was proposed.
          const pending = c.accounts.filter((a) => d.pendingByAccount.get(a)?.caseId === c.id).length;
          const started = d.trails.has(c.id);
          const linked = [...new Set(c.rigs.flatMap((r) => (m.casesOfRig.get(r) ?? []).filter((x) => x !== c.id)))];
          const live = d.now - c.lastReportAt < LIVE_MS;
          const soon = live && c.minutesToCashOut <= 60;
          return (
            <Link key={c.id} href={`/case/${c.id}`} className={`card group block p-4 transition-shadow hover:shadow-md ${i === 0 && key === "leaving" && c.open > 0 ? "ring-2 ring-[var(--warn)]" : ""}`} data-testid="case-row" data-case={c.id}>
              <span className="flex items-center justify-between gap-2">
                <span className="min-w-0"><span className="font-semibold">{c.scamType}</span> <span className="mono text-[12px] muted">{c.id}</span></span>
                <ChevronRight size={16} className="shrink-0 text-[var(--muted)] transition-transform duration-300 group-hover:translate-x-0.5" aria-hidden />
              </span>
              <span className="mt-3 block text-[12px] muted">Money still here</span>
              <span className="money block text-[26px] leading-tight text-[var(--accent-ink)]" data-testid="case-here">{inr(c.here)}</span>
              {c.before !== null && <span className="block text-[12px] muted">{inr(c.before)} before mule calls</span>}
              {c.worked && <span className="block text-[12.5px]" data-testid="case-open">{c.open >= 100 ? <><b>{inr(c.open)}</b> still to decide</>
                : c.waiting >= 100 ? <><b>{inr(c.waiting)}</b> waits for the supervisor</>
                : c.free >= 100 ? <>All decided · <b>{inr(c.free)}</b> left free</>
                : c.held > 0 ? "All of it held" : "All decided"}</span>}
              <span className={`mt-2 inline-flex rounded-full px-2.5 py-0.5 text-[13px] font-medium ${soon ? "bg-[var(--warn-tint)] text-[var(--warn-ink,#8a5a00)]" : "bg-[var(--surface-2,#f7f8fa)]"}`} data-testid="case-leaves">{live ? `Accounts pass money on in ~${c.minutesToCashOut} min` : c.lastMoveAt ? `Money last moved ${ago(c.lastMoveAt, d.now)}` : `Accounts usually pass money on in ~${c.minutesToCashOut} min`}</span>
              <span className="mt-3 block text-[13px] muted">{count(c.complaints.length, "victims")} · last ticket {ago(c.lastReportAt, d.now)}</span>
              <span className="mt-2 flex flex-wrap gap-1.5">
                {started ? <span className="chip">{h.length} of {withMoney.length} held</span> : <span className="chip chip-grey">Not started</span>}
                {pending > 0 && <span className="chip chip-warn">{pending} waiting approval</span>}
                {linked.length > 0 && <span className="chip text-[var(--phone)]">Same phone as {linked.join(", ")}</span>}
                {d.handoffs.filter((x) => !x.replies[c.id] && x.links.some((l) => l.caseId === c.id)).slice(0, 1).map((x) =>
                  <span key={x.hid} className={`chip ${d.now > x.due ? "chip-bad" : "chip-warn"}`} data-testid="case-handoff">Telco-A waiting · {clockLeft(x.due, d.now)}</span>)}
              </span>
            </Link>
          );
        })}
      </Stagger>
    </div>
  );
}
