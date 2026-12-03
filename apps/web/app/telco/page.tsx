import Link from "next/link";
import { Stagger } from "@/components/Stagger";
import { ChevronRight, Smartphone, Phone } from "lucide-react";
import { requireUser } from "@/lib/server/auth";
import { desk, phoneTarget } from "@/lib/server/desk";
import { model, W } from "@/lib/server/world";
import { alerts, alertById, alertShown, ACTION_LABEL } from "@/lib/server/telco";
import { returnItems, returnShown, outcomeLabel } from "@/lib/server/returns";
import { checkTrace } from "@/lib/server/tracecheck";
import { alertForTarget } from "@/lib/server/telco";
import { ActForm } from "@/components/ActForm";
import { simCheckAction, telcoActAction } from "@/app/actions";
import { ago, count } from "@/lib/format";
import { userById } from "@/lib/users";

export default async function Telco() {
  const me = await requireUser("telco");
  const d = await desk();
  const m = model();
  const list = alerts().filter((a) => alertShown(a, d.telcoByAlert));
  const back = returnItems().filter((r) => returnShown(r, d.telcoByAlert));
  const backOpen = back.filter((r) => !d.returnByItem.has(r.id));
  const waiting = d.telcoPending.filter((x) => x.status === "pending");
  const waitingIds = new Set(waiting.map((x) => x.alert));
  const open = list.filter((a) => !d.telcoByAlert.has(a.id) && !waitingIds.has(a.id));
  const toSign = waiting.filter((x) => x.by !== me.id);
  const openAsks = d.asks.filter((a) => !a.done);
  const shown = [...new Set(W.calls.map((c) => c.shownCaller).filter((n) => m.spoofed.has(n)))].slice(0, 4);
  const who = (id: string) => userById(id)?.name.split(" ")[0] ?? id;
  if (me.id === "ravi") {
    // The shift lead's own desk: what waits for his signature, what he signed, and how the desk decided.
    const mine = d.telcoPending.filter((x) => x.signedBy === me.id).reverse();
    const recent = [...d.telco].reverse().slice(0, 8);
    return (
      <div>
        <h1>Shift lead desk</h1>
        <p className="mt-1 max-w-[780px] muted">Big steps on Telco-A&apos;s alerts come to you for a second signature. Check the evidence on the alert, then sign it or send it back with a reason.</p>
        <section className="card mt-4 border-[var(--phone)] p-4" data-testid="to-sign">
          <h2>Waiting for your sign-off ({toSign.length})</h2>
          {toSign.length === 0 ? <p className="mt-2 text-[14px] muted">Nothing waiting. When Imran asks for your signature, it shows here.</p> : (
            <ul className="mt-2 space-y-1.5 text-[14px]">
              {toSign.map((x) => <li key={x.sid}><Link className="link" href={`/telco/${x.alert}#signoff`}>{ACTION_LABEL[x.action]} on {alertById(x.alert)?.title ?? x.alert}</Link> <span className="muted">· asked by {who(x.by)} {ago(x.at, d.now)}</span></li>)}
            </ul>
          )}
        </section>
        <section className="card mt-5 p-4" data-testid="lead-signed">
          <h2>Your sign-offs ({mine.length})</h2>
          {mine.length === 0 ? <p className="mt-2 text-[14px] muted">You haven&apos;t signed or sent back anything yet.</p> : (
            <ul className="mt-2 space-y-1.5 text-[14px]">
              {mine.map((x) => <li key={x.sid}><Link className="link" href={`/telco/${x.alert}`}>{ACTION_LABEL[x.action]} on {alertById(x.alert)?.title ?? x.alert}</Link> <span className={`chip ml-1 ${x.status === "signed" ? "chip-good" : "chip-warn"}`}>{x.status === "signed" ? "Signed" : "Sent back"}</span>{x.signNote ? <span className="muted"> · &ldquo;{x.signNote}&rdquo;</span> : null}</li>)}
            </ul>
          )}
        </section>
        <section className="card mt-5 p-4" data-testid="lead-desk">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2>The desk</h2>
            <p className="text-[13px] muted">{count(open.length, "alerts")} open · {list.filter((a) => d.telcoByAlert.has(a.id)).length} decided · {toSign.length} waiting for you · {d.telco.filter((t) => !t.agreed).length} overruled the AI</p>
          </div>
          {recent.length === 0 ? <p className="mt-2 text-[14px] muted">No alert decided yet.</p> : (
            <ul className="mt-2 space-y-1.5 text-[14px]">
              {recent.map((t) => <li key={t.tid}><Link className="link" href={`/telco/${t.alert}`}>{alertById(t.alert)?.title ?? t.alert}</Link>: {ACTION_LABEL[t.action]} by {who(t.by)} {ago(t.at, d.now)}{t.second ? <span className="muted"> · signed by {t.second === me.name ? "you" : t.second}</span> : null} <span className={`chip ml-1 ${t.agreed ? "chip-good" : "chip-warn"}`}>{t.agreed ? "With the AI" : "AI overruled"}</span></li>)}
            </ul>
          )}
        </section>
      </div>
    );
  }
  return (
    <div>
      <h1>Alerts from Telco-A&apos;s AI</h1>
      <p className="mt-1 max-w-[780px] muted">Telco-A's AI flags handsets and numbers that look like fraud. Open one to check it and decide. Big steps are signed off by Ravi Menon, the shift lead, on his own login.</p>

      {(() => {
        // Calls another analyst asked this person to sign: first thing on their page.
        const mine = d.telcoPending.filter((x) => x.status === "pending" && x.by !== me.id);
        if (!mine.length) return null;
        return (
          <section className="card mt-4 border-[var(--phone)] p-4" data-testid="to-sign">
            <h2>Waiting for your sign-off ({mine.length})</h2>
            <ul className="mt-2 space-y-1.5 text-[14px]">
              {mine.map((x) => <li key={x.sid}><Link className="link" href={`/telco/${x.alert}#signoff`}>{ACTION_LABEL[x.action]} on {alertById(x.alert)?.title ?? x.alert}</Link> <span className="muted">· asked by {userById(x.by)?.name ?? x.by}</span></li>)}
            </ul>
          </section>
        );
      })()}
      <p className="mt-3 text-[14px]" data-testid="telco-need">{open.length + openAsks.length + backOpen.length + toSign.length} need you: {count(open.length, "alerts")} to decide, {count(openAsks.length, "bank requests")}, {count(backOpen.length, "numbers")} coming back{toSign.length ? `, ${count(toSign.length, "calls")} to sign off` : ""}.{waiting.length - toSign.length > 0 ? ` ${count(waiting.length - toSign.length, "calls")} waiting for Ravi to sign.` : ""}</p>
      <section className="card board mt-5" data-testid="alerts">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line-strong)] px-4 py-3">
          <h2>{count(open.length, "alerts")} to decide</h2>
          <p className="text-[13px] muted">{list.filter((a) => d.telcoByAlert.has(a.id)).length} decided{waitingIds.size ? ` · ${waitingIds.size} waiting for Ravi` : ""} · {d.telco.filter((t) => !t.agreed).length} overruled the AI</p>
        </div>
        <Stagger as="ul">
          {list.map((a) => {
            const t = d.telcoByAlert.get(a.id);
            const Icon = a.kind === "IMEI" ? Smartphone : Phone;
            const tr = d.traces.get(a.id);
            const ready = tr ? checkTrace(a.id, tr.pins).actions.filter((x) => x.ready).length : 0;
            return (
              <li key={a.id} className="board-row" data-testid="alert-card">
                <Link href={`/telco/${a.id}`} className="grid items-center gap-x-5 gap-y-2 px-4 py-3.5 md:grid-cols-[minmax(240px,1.3fr)_minmax(220px,1fr)_150px_20px]" data-testid="open-trace">
                  <span className="flex min-w-0 items-start gap-3">
                    <Icon size={18} className="mt-0.5 shrink-0 text-[var(--phone)]" aria-hidden />
                    <span className="min-w-0">
                      <span className="block font-semibold">{a.title}</span>
                      <span className="block truncate mono text-[12px] muted">{a.sub}</span>
                      <span className="mt-0.5 block text-[12.5px] muted">{a.rule}</span>
                    </span>
                  </span>
                  <span className="text-[13px]" data-testid="trace-state">
                    {t ? <><span className="label block">Decided</span><span className="block">{ACTION_LABEL[t.action]}</span></>
                      : waitingIds.has(a.id) ? <><span className="label block">Waiting for Ravi</span><span className="block">{ACTION_LABEL[waiting.find((x) => x.alert === a.id)!.action]}</span></>
                      : tr ? <><span className="label block">{tr.by && tr.by !== me.id ? `${userById(tr.by)?.name.split(" ")[0] ?? "Telco-A"}'s trace` : "Your trace"} · version {tr.version}</span><span className="block">{tr.pins.length} clue{tr.pins.length === 1 ? "" : "s"} pinned · {ready} action{ready === 1 ? "" : "s"} with evidence</span></>
                      : <><span className="label block">What the AI saw</span><span className="block line-clamp-2 muted">{a.facts[0] ?? a.rule}</span></>}
                  </span>
                  <span>
                    {t ? <span className={`chip ${t.agreed ? "chip-good" : "chip-warn"}`}>{t.agreed ? "Decided with AI" : "AI overruled"}</span>
                      : waitingIds.has(a.id) ? <span className="chip chip-warn">Waiting for sign-off</span>
                      : a.after ? <span className="chip chip-warn" data-testid="watch-chip">From the watch on {a.after.alert}</span>
                      : <span className="chip chip-phone">New</span>}
                    {t && <span className="mt-1 block text-[12px] muted">{userById(t.by)?.name.split(" ")[0]} · {ago(t.at, d.now)}</span>}
                  </span>
                  <ChevronRight size={16} className="hidden text-[var(--muted)] md:block" aria-hidden />
                </Link>
              </li>
            );
          })}
        </Stagger>
      </section>

      <section className="card board mt-7" data-testid="returns">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line-strong)] px-4 py-3">
          <h2>Coming back to you {backOpen.length > 0 && <span className="chip chip-blue ml-1 align-middle">{backOpen.length} open</span>}</h2>
          <p className="text-[13px] muted">Your past decisions, coming back: re-verifications, appeals and customer reports</p>
        </div>
        {back.length === 0 && <p className="px-4 py-3 text-[14px] muted">Nothing yet. Lines you put on re-verify, and lines you block, come back here when someone answers.</p>}
        <ul>
          {back.map((r) => {
            const x = d.returnByItem.get(r.id);
            return (
              <li key={r.id} className="board-row" data-testid="return-row" data-rid={r.id}>
                <Link href={`/telco/returns/${r.id}`} className="grid items-center gap-x-5 gap-y-1 px-4 py-3 md:grid-cols-[minmax(240px,1.3fr)_minmax(200px,1fr)_20px]">
                  <span><span className="block font-semibold">{r.title}</span><span className="block text-[12.5px] muted">{r.from}{r.after ? ` · follows your decision on ${r.after.alert}` : ""}</span></span>
                  <span className="text-[13px]">{x ? <><span className="label block">Decided</span>{outcomeLabel(r.id, x.outcome)}</> : <span className="chip chip-phone">New</span>}</span>
                  <ChevronRight size={16} className="hidden text-[var(--muted)] md:block" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="mt-7">
        <h2>Requests from banks {openAsks.length > 0 && <span className="chip chip-blue ml-1 align-middle">{openAsks.length} new</span>}</h2>
        {openAsks.length === 0 && <p className="mt-2 text-[14px] muted">No open requests. Bharat Demo Bank&apos;s officer can send one from any case.</p>}
        <ul className="mt-2 space-y-2" data-testid="asks">
          {openAsks.map((a) => {
            const t = phoneTarget(a.kind, a.value, d.now, d.checks);
            return (
              <li key={a.aid} className="card flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="text-[14px]"><p className="font-semibold">{t.label}</p><p className="muted text-[13px]">{userById(a.by)?.name}, Bharat Demo Bank · {a.caseId} · {ago(a.at, d.now)}</p></div>
                {(() => {
                  const al = alertForTarget(a.value);
                  // On an alert, the bank's request is decided there (checks, who gets hurt, Ravi's sign-off).
                  if (al && !d.telcoByAlert.has(al.id)) return <Link href={`/telco/${al.id}`} className="btn btn-phone btn-sm" data-testid="ask-alert">Decide on alert {al.id}</Link>;
                  return <ActForm action={telcoActAction} hidden={{ kind: a.kind, value: a.value }} label={al ? "Send the bank the decision" : t.refusal.length ? "Check and answer" : "Block"} variant="phone" size="sm" testid="ask-block" />;
                })()}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="mt-7 grid gap-5 lg:grid-cols-2">
        <div className="card p-4">
          <h2>Block a number the victim saw?</h2>
          <p className="mt-1 text-[13.5px] muted">These numbers were faked by the callers and belong to other people, so blocks are refused.</p>
          <ul className="mt-3 space-y-3" data-testid="spoofed">
            {shown.map((n) => {
              const t = phoneTarget("MSISDN", n, d.now, d.checks);
              const owner = W.spoofedOwners.find((o) => o.msisdn === n)?.holder.name ?? W.protectedNumbers.find((p) => p.msisdn === n)?.owner ?? "a genuine subscriber";
              const tried = d.actions.filter((a) => a.value === n).at(-1);
              return (
                <li key={n} className="border-t border-[var(--line)] pt-3 text-[13.5px] first:border-0 first:pt-0">
                  <p className="mono font-semibold">{n} <span className="font-sans font-normal muted">· belongs to {owner}</span></p>
                  {tried ? <p className="mt-1 chip chip-bad">Block refused {ago(tried.at, d.now)}: {t.refusal[0]}</p> : <ActForm action={telcoActAction} hidden={{ kind: "MSISDN", value: n }} label="Try to block it" variant="ghost" size="sm" className="mt-2" testid="try-spoof" />}
                </li>
              );
            })}
          </ul>
        </div>
        <div className="card p-4">
          <h2>SIM-swap check</h2>
          <p className="mt-1 text-[13.5px] muted">When the SIM was last changed. A swap in the last 3 days is a warning sign.</p>
          <ActForm action={simCheckAction} label="Check" variant="phone" className="mt-3 flex flex-wrap gap-2" testid="sim-check">
            <input name="msisdn" required defaultValue={W.soloSims[0]?.msisdn} className="input mono w-[220px]" aria-label="Phone number" />
          </ActForm>
          <ul className="mt-3 space-y-1 text-[13px]">
            {d.checks.slice(-6).reverse().map((c, i) => (
              <li key={i}><span className="mono">{c.msisdn}</span>: {c.swappedHoursAgo === null ? "no swap on record" : `swapped ${c.swappedHoursAgo} h ago`} <span className="muted">· {ago(c.at, d.now)}</span></li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
