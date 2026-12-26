import Link from "next/link";
import { TickAllButHers } from "@/components/TickAllButHers";
import { notFound } from "next/navigation";
import { ChevronLeft, Inbox, History } from "lucide-react";
import { requireUser } from "@/lib/server/auth";
import { desk, RETURN_REASONS_FOR } from "@/lib/server/desk";
import { returnById, returnShown, returnCheck, outcomeLabel, CHECK_LABEL } from "@/lib/server/returns";
import { actLabel } from "@/lib/server/telco";
import { checkTrace } from "@/lib/server/tracecheck";
import { ClearPick } from "@/components/ClearPick";
import { ActForm } from "@/components/ActForm";
import { returnCheckAction, returnDecideAction } from "@/app/actions";
import { istYear, when } from "@/lib/format";
import { isLead, userById } from "@/lib/users";

export default async function ReturnItemPage({ params }: { params: Promise<{ id: string }> }) {
  const lead = isLead(await requireUser("telco"));
  const { id } = await params;
  const r = returnById(id);
  if (!r) notFound();
  const d = await desk();
  if (!returnShown(r, d.telcoByAlert)) notFound();
  const done = d.returnByItem.get(r.id);
  const checked = d.returnChecks.filter((c) => c.rid === r.id).at(-1);
  const prev = r.after ? d.telcoByAlert.get(r.after.alert) : undefined;
  const tr = r.after ? d.traces.get(r.after.alert) : undefined;
  const meanings = tr ? new Map(checkTrace(r.after!.alert, tr.pins).pins.map((m) => [m.key, m])) : new Map();
  const sims = checked && r.check === "doc" ? returnCheck(r).sims ?? [] : [];
  const pinsShown = (prev?.cited ?? []).filter((k) => meanings.get(k)?.positive !== false);
  // The shop that sold most of the SIMs on her ID, when it sold more than half of them.
  const shop = (() => { const n = new Map<string, number>(); for (const x of sims) n.set(x.pos, (n.get(x.pos) ?? 0) + 1); const top = [...n.entries()].sort((a, b) => b[1] - a[1])[0]; return top && top[1] * 2 > sims.length ? `${top[1]} of ${sims.length} sold by ${top[0]}` : null; })();
  return (
    <div>
      <Link href="/telco" className="link inline-flex items-center gap-1 text-[13.5px]"><ChevronLeft size={15} aria-hidden />All alerts</Link>
      <h1 className="mt-2">{r.title}</h1>
      <p className="mt-1 mono text-[13px] muted">{r.number}</p>
      <div className="mt-5 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0 space-y-5">
          <section className="card p-5" data-testid="return-story">
            <h2 className="flex items-center gap-2"><Inbox size={17} className="text-[var(--phone)]" aria-hidden />What came in</h2>
            <p className="mt-1 text-[13px] muted">From {r.from}</p>
            <p className="mt-3 text-[14.5px]">{r.story}</p>
            {r.shown && <p className="mt-3 rounded-xl bg-[var(--phone-tint)] px-3.5 py-2.5 text-[13.5px]"><span className="label block">ID shown at {r.shown.shop}</span>{r.shown.name} · <span className="mono">{r.shown.doc}</span></p>}
          </section>

          {prev && (
            <section className="card p-5" data-testid="return-prev">
              <h2 className="flex items-center gap-2"><History size={17} className="text-[var(--phone)]" aria-hidden />Your decision on {r.after!.alert}</h2>
              <p className="mt-1 text-[14px]">{when(prev.at)}: {actLabel(prev.action, prev.ceir).charAt(0).toLowerCase() + actLabel(prev.action, prev.ceir).slice(1)} ({prev.reason.charAt(0).toLowerCase() + prev.reason.slice(1)}). {prev.note && <span className="muted">Note: {prev.note}</span>}</p>
              <p className="mt-3 label">The pins it rested on</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[13.5px]">
                {/* Only the pins that showed something; the meaning is printed only when it adds to the label. */}
                {pinsShown.map((k) => { const m = meanings.get(k); return <li key={k}>{m ? <>{m.label}{!m.label.toLowerCase().includes(m.says.toLowerCase()) && <>: <span className="muted">{m.says}</span></>}</> : k}</li>; })}
                {pinsShown.length === 0 && <li className="muted">None cited.</li>}
              </ul>
            </section>
          )}

          <section className="card p-5" data-testid="return-check">
            <h2>{CHECK_LABEL[r.check]}</h2>
            <p className="mt-0.5 text-[13.5px] muted">{r.check === "kyc" ? "The record Telco-A holds, next to what was shown at the shop. You make the comparison." : r.check === "doc" ? "Every SIM Telco-A holds on her ID document, with the shop that sold it." : "Telco-A's records on this line as they stand now, not as the letter says."}</p>
            {checked ? (
              <div data-testid="return-check-done">
                <ul className="mt-3 space-y-1 text-[14px]">{checked.lines.map((l) => <li key={l}>{l}</li>)}{shop && <li data-testid="return-shop">{shop}</li>}</ul>
              </div>
            ) : !lead && !done && <ActForm action={returnCheckAction} hidden={{ rid: r.id }} label={CHECK_LABEL[r.check]} variant="ghost" size="sm" testid="return-run" className="mt-3" />}
          </section>
        </div>

        <aside className="card p-5 xl:sticky xl:top-20" data-testid="return-decide-panel">
          <h2>Your decision</h2>
          {done ? (
            <div className="mt-2 text-[14px]" data-testid="return-done">
              <p className="font-semibold">{outcomeLabel(r.id, done.outcome)}</p>
              {done.numbers.length > 0 && <p className="mt-1 mono text-[12.5px]">{done.numbers.join(" · ")}</p>}
              <p className="mt-1 muted">{done.reason}. {done.note}</p>
              {done.flags.map((f) => <p key={f} className="mt-2 chip chip-warn" data-testid="return-flag">{f}</p>)}
              <p className="mt-2 text-[12.5px] muted">{userById(done.by)?.name}, {when(done.at)}</p>
            </div>
          ) : lead ? <p>Imran checks and decides this report.</p> : !checked ? (
            <p className="mt-2 text-[13.5px] muted">Run the check first. The choices open once the record is on the page.</p>
          ) : (
            <ActForm action={returnDecideAction} hidden={{ rid: r.id }} label="Record decision" variant="phone" testid="return-decide" className="mt-3 space-y-3">
              <fieldset className="group/pick space-y-1.5">
                {r.options.map((o) => (
                  <label key={o} className="flex items-start gap-2.5 rounded-xl px-2.5 py-2 text-[14px] hover:bg-white/70 has-[:checked]:bg-[var(--accent-tint)]">
                    <input type="radio" name="outcome" value={o} className="mt-1 accent-[var(--phone)]" data-testid={`ret-${o}`} />{outcomeLabel(r.id, o)}
                  </label>
                ))}
                <ClearPick testid="ret-clear" />
              </fieldset>
              {sims.length > 0 && (
                <fieldset className="rounded-2xl border border-[var(--line)] p-3">
                  <legend className="px-1 label">SIMs to cut (if you cut)</legend>
                  {r.kind === "report" && <TickAllButHers own={r.number} />}
                  <ul className="space-y-1 text-[13px]">
                    {sims.map((x) => (
                      <li key={x.msisdn}><label className="flex items-start gap-2"><input type="checkbox" name="number" value={x.msisdn} className="mt-1" data-testid="ret-sim" data-n={x.msisdn} />
                        <span><span className="mono">{x.msisdn}</span>{x.msisdn === r.number && <span className="ml-1.5 chip chip-phone">the number she gave</span>} <span className="muted">· {x.kycName} · {x.pos} · since {istYear(x.at)}</span></span></label></li>
                    ))}
                  </ul>
                </fieldset>
              )}
              <label className="block"><span className="label">Reason</span>
                <select name="reason" className="input mt-1" defaultValue="" data-testid="ret-reason"><option value="">Pick a reason…</option>{r.options.map((o) => <optgroup key={o} label={`If you ${outcomeLabel(r.id, o).charAt(0).toLowerCase()}${outcomeLabel(r.id, o).slice(1)}`}>{RETURN_REASONS_FOR[o].filter((x) => x !== "Other").map((x) => <option key={o + x} value={x}>{x}</option>)}</optgroup>)}<option value="Other">Other</option></select>
              </label>
              <textarea name="note" className="input min-h-[72px]" placeholder="What you checked, and what the customer will be told" data-testid="ret-note" />
            </ActForm>
          )}
        </aside>
      </div>
    </div>
  );
}
