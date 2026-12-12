/**
 * After his call on an alert: did the calls stop, and did the gang turn up again (a new device on the same tower or
 * shop is raised as its own alert, linked back here). Read from Telco-A's records after the decision time.
 */
import Link from "next/link";
import { Activity, Check, Radio } from "lucide-react";

export interface TelcoAfterProps {
  action: string; cut: boolean; ago: string;
  since: { calls: number; last: string | null };
  before: { calls: number; perDay: number };
  follow: { id: string; title: string; rule: string; decided: string | null }[];
}

export function TelcoAfter(p: TelcoAfterProps) {
  const stopped = p.cut && p.since.calls === 0;
  return (
    <section className="card p-4" data-testid="telco-after">
      <h2 className="flex items-center gap-2"><Activity size={17} aria-hidden />4 · After your call</h2>
      <p className="mt-1 text-[13px] muted">{p.action}, {p.ago}. Telco-A&apos;s records since then:</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className={`rounded-xl px-3 py-2.5 ${stopped ? "bg-[var(--good-tint,#eaf7ef)]" : p.cut ? "bg-[var(--bad-tint,#fdecec)]" : "bg-white/70"}`} data-testid="after-calls" data-stopped={stopped ? "yes" : "no"}>
          <span className="label block">Calls from this line since</span>
          <b className="block text-[18px]">{p.since.calls}</b>
          <span className="block text-[12.5px]">{stopped ? <><Check size={12} className="mr-1 inline" aria-hidden />The calls stopped. Before your call it made {p.before.calls.toLocaleString("en-IN")} ({p.before.perDay} new numbers a day).</>
            : p.cut ? `Still calling after the cut${p.since.last ? `, last ${p.since.last}` : ""}: check the network block went through.`
            : `The line stays live, as you decided${p.since.last ? `; last call ${p.since.last}` : ""}.`}</span>
        </div>
        <div className="rounded-xl bg-white/70 px-3 py-2.5" data-testid="after-follow">
          <span className="label flex items-center gap-1"><Radio size={12} aria-hidden />The watch Telco-A set</span>
          {p.follow.length === 0 ? <span className="block text-[13px]">Nothing new yet on this line&apos;s tower, shop or ID documents. A match is raised as its own alert and linked back here.</span> : (
            <ul className="mt-1 space-y-1 text-[13px]">
              {p.follow.map((f) => <li key={f.id} data-testid="after-follow-alert"><Link className="link" href={`/telco/${f.id}`}>{f.title}</Link> <span className="muted">· {f.rule}</span>{f.decided ? <span className="chip chip-grey ml-1">{f.decided}</span> : <span className="chip chip-warn ml-1">Open</span>}</li>)}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
