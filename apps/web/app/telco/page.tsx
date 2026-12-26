import Link from "next/link";
import { ChevronRight, Smartphone, Phone } from "lucide-react";
import { requireUser } from "@/lib/server/auth";
import { desk, phoneTarget } from "@/lib/server/desk";
import { alerts, alertById, alertShown, ACTION_LABEL, actLabel } from "@/lib/server/telco";
import { returnItems, returnShown, outcomeLabel } from "@/lib/server/returns";
import { checkTrace } from "@/lib/server/tracecheck";
import { alertForTarget, traceLinks } from "@/lib/server/telco";
import { alertHere, alertTrace } from "@/lib/server/telcotrace";
import { caseMoney } from "@/lib/server/money";
import { ASK_CLOCK, myPieces, countLocked, spotCandidates, rechecksDue } from "@/lib/server/desk";
import { ActForm } from "@/components/ActForm";
import { telcoActAction, telcoSpotAction } from "@/app/actions";
import { ago, clockLeft, count, inr, when } from "@/lib/format";
import { userById, isLead, USERS } from "@/lib/users";
import { leaRequests } from "@/lib/server/lea";
import { pieceKeys, alertEvidence } from "@/lib/server/telcoevidence";

export default async function Telco() {
  const me = await requireUser("telco");
  const d = await desk();
  // Most money the bank can still hold first (open alerts), then the rest in their usual order.
  const hereOf = new Map(alerts().map((a) => [a.id, alertHere(d, a)]));
  const stage = (id: string) => (d.telcoByAlert.has(id) ? 2 : d.telcoPending.some((x) => x.alert === id && x.status === "pending") ? 1 : 0);
  const list = alerts().filter((a) => alertShown(a, d.telcoByAlert))
    .map((a, i) => ({ a, i, k: d.telcoByAlert.has(a.id) ? -1 : hereOf.get(a.id) ?? 0 })).sort((x, y) => y.k - x.k || x.i - y.i).map((x) => x.a)
    // What he can work on now comes first, then what waits for the shift lead, then what is decided.
    .sort((x, y) => stage(x.id) - stage(y.id));
  const back = returnItems().filter((r) => returnShown(r, d.telcoByAlert));
  const backOpen = back.filter((r) => !d.returnByItem.has(r.id));
  const waiting = d.telcoPending.filter((x) => x.status === "pending");
  const waitingIds = new Set(waiting.map((x) => x.alert));
  const open = list.filter((a) => !d.telcoByAlert.has(a.id) && !waitingIds.has(a.id));
  const toSign = waiting.filter((x) => x.by !== me.id);
  const police = leaRequests().filter(r => !d.leaByReq.has(r.id));
  const rechecks = rechecksDue(d).filter(x => x.t.by === me.id);
  const bankPending = d.handoffs.reduce((n, h) => n + [...new Set(h.links.map(l => l.caseId))].filter(cid => !h.replies[cid]).length, 0);
  const openAsks = d.asks.filter((a) => !a.done);
  const who = (id: string) => userById(id)?.name.split(" ")[0] ?? id;
  if (isLead(me)) {
    // The shift lead's own desk: what waits for his signature, what he signed, and how the desk decided.
    const mine = d.telcoPending.filter((x) => x.signedBy === me.id).reverse();
    const recent = [...d.telco].reverse().slice(0, 8);
    // The floor puts fresh money first: what the bank can still hold, weighed down by days since the last victim call.
    const lastCall = (a: (typeof open)[number]) => a.calls.filter((c) => c.at <= d.now).at(-1)?.at ?? 0;
    const urgency = (a: (typeof open)[number]) => (hereOf.get(a.id) ?? 0) / (1 + Math.max(0, d.now - lastCall(a)) / 86_400_000);
    const floor = [...open].sort((x, y) => urgency(y) - urgency(x));
    const reviews = d.ruleoutReviews.filter((r) => !r.done);
    return (
      <div>
        <h1>Shift lead desk</h1>
        <p className="mt-1 max-w-[780px] muted">Big steps on Telco-A&apos;s alerts come to you for a second signature. Check the evidence on the alert, then sign it or send it back with a reason.</p>
        <section className="card mt-4 border-[var(--phone)] p-4" data-testid="to-sign">
          <h2>Waiting for your sign-off ({toSign.length})</h2>
          {toSign.length === 0 ? <p className="mt-2 text-[14px] muted empty">Nothing waiting. Imran acts next: when he asks for your signature, it shows here.</p> : (
            <ul className="mt-2 space-y-1.5 text-[14px]">
              {[...toSign].sort((x, y) => x.at - y.at).map((x) => <li key={x.sid}><Link className="link" href={`/telco/${x.alert}#signoff`}>{x.blind ? actLabel(x.action, x.ceir) : `A call on ${alertById(x.alert)?.title ?? x.alert}: make your own call first`} ({x.alert})</Link> <span className="muted">· asked by {who(x.by)}</span> <span className={`chip ml-1 ${d.now - x.at > 30 * 60_000 ? "chip-bad" : "chip-grey"}`} data-testid="ask-age">waiting {ago(x.at, d.now).replace(/ ago$/, "")}</span></li>)}
            </ul>
          )}
        </section>
        {reviews.length > 0 && (
          <section className="card mt-5 p-4" data-testid="lead-ruleouts">
            <h2>Rule-outs to review ({reviews.length})</h2>
            <p className="mt-1 text-[13px] muted">Lines already cut, where the analyst ruled out paid links for a reason the records confirmed. Open each link, then agree or put them back.</p>
            <ul className="mt-2 space-y-1.5 text-[14px]">
              {reviews.map((r) => <li key={r.rid}><Link className="link" href={`/telco/${r.alert}#ruleout-review`}>{alertById(r.alert)?.title ?? r.alert}</Link> <span className="muted">· {r.links.length} paid link{r.links.length === 1 ? "" : "s"} ruled out by {who(r.by)} {ago(r.at, d.now)}</span></li>)}
            </ul>
          </section>
        )}
        <details className="fold mt-5" data-testid="lead-floor">
          <summary>Imran&apos;s open alerts ({open.length}) <span className="fold-hint">· nothing here waits for you</span></summary>
          <p className="text-[13px] muted">Most money the bank can still hold, most recently called, comes first. The AI&apos;s suggestion stays hidden from you until you record your own call.</p>
          {open.length === 0 ? <p className="mt-2 text-[14px] muted empty">No open alerts.</p> : (
            <ul className="mt-2 divide-y divide-[var(--line)] text-[13.5px]">
              {floor.map((a) => {
                const an = USERS.find((u) => u.role === "telco" && !u.lead)!.id;
                const keys = pieceKeys(a), mp = myPieces(d, a.id, an);
                const at = alertTrace(d, a);
                const paid = at.links.filter((l) => l.paid && !l.alsoOn);
                const rev = paid.filter((l) => l.review).length;
                const last = a.calls.filter((c) => c.at <= d.now).at(-1)?.at;
                const misfit = alertEvidence(a).exceptions.length;
                return (
                  <li key={a.id} className="grid gap-x-4 gap-y-0.5 py-2 md:grid-cols-[minmax(220px,1.4fr)_130px_minmax(200px,1fr)_minmax(160px,1fr)]" data-testid="floor-row">
                    <span><Link className="link" href={`/telco/${a.id}`}>{a.title}</Link> <span className="mono text-[12px] muted">{a.id}</span></span>
                    <span>{hereOf.get(a.id) ? <><b>{inr(hereOf.get(a.id)!)}</b><span className="block text-[12px] muted">bank can still hold</span></> : <span className="muted">no bank money</span>}</span>
                    <span>{mp.size || rev ? <>{who(an)}: {mp.size} of {keys.length} pieces{paid.length ? ` · ${rev} of ${count(paid.length, "paid links")} reviewed` : ""}</> : <span className="muted">Not started</span>}{countLocked(d, a.id, an) ? <span className="chip chip-warn ml-1">count locked</span> : null}</span>
                    <span className="muted">{last ? `last call ${ago(last, d.now)}` : "no victim calls"}{misfit ? <span className="chip chip-warn ml-1">{misfit === 1 ? "1 record speaks" : `${misfit} records speak`} against it</span> : null}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </details>
        {(() => {
          const spots = spotCandidates(d);
          const todo = spots.filter((x) => !x.done);
          return (
            <section className="card mt-5 p-4" data-testid="lead-spots" hidden={!spots.length}>
              <h2>Spot-checks ({todo.length})</h2>
              <p className="mt-1 text-[13px] muted">Calls made without your signature: every one that overruled the AI, kept links in bulk within seconds of opening them, or missed the count, and 1 in 5 of the rest. Open the alert&apos;s evidence, then agree or flag it.</p>
              {spots.length === 0 ? <p className="mt-2 text-[14px] muted empty">Nothing to spot-check yet.</p> : (
                <ul className="mt-2 space-y-2 text-[13.5px]">
                  {spots.map(({ t, why, done }) => (
                    <li key={t.tid} className="border-b border-[var(--line)] pb-2" data-testid="spot-row">
                      <Link className="link" href={`/telco/${t.alert}`}>{t.alert} · {alertById(t.alert)?.title ?? t.alert}</Link>: {actLabel(t.action, t.ceir)} by {who(t.by)} {ago(t.at, d.now)} <span className="chip chip-grey ml-1">{why}</span>
                      {done ? <span className={`chip ml-1 ${done.verdict === "agree" ? "chip-good" : "chip-bad"}`}>{done.verdict === "agree" ? "You agreed" : `You flagged it: "${done.note}"`}</span> : (
                        <div className="mt-1.5 flex flex-wrap items-start gap-2">
                          <ActForm action={telcoSpotAction} hidden={{ tid: t.tid, verdict: "agree" }} label="Agree" variant="phone" size="sm" testid="spot-agree" className="flex min-w-[260px] flex-1 items-center gap-2"
                            blocked={myPieces(d, t.alert, me.id).size >= 2 ? null : "Open at least two pieces of the alert's evidence first."}>
                            <input name="note" placeholder="What you checked (your words)" className="input flex-1 py-1.5" data-testid="spot-agree-note" />
                          </ActForm>
                          <ActForm action={telcoSpotAction} hidden={{ tid: t.tid, verdict: "flag" }} label="Flag it" variant="danger" size="sm" testid="spot-flag" className="flex min-w-[260px] flex-1 items-center gap-2"
                            blocked={myPieces(d, t.alert, me.id).size >= 2 ? null : "Open at least two pieces of the alert's evidence first."}>
                            <input name="note" placeholder="What is wrong with the call (your words)" className="input flex-1 py-1.5" data-testid="spot-note" />
                          </ActForm>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })()}
        <section className="card mt-5 p-4" data-testid="lead-signed" hidden={!mine.length}>
          <h2>Your sign-offs ({mine.length})</h2>
          {mine.length === 0 ? <p className="mt-2 text-[14px] muted">You haven&apos;t signed or sent back anything yet.</p> : (
            <ul className="mt-2 space-y-1.5 text-[14px]">
              {mine.map((x) => <li key={x.sid}><Link className="link" href={`/telco/${x.alert}`}>{actLabel(x.action, x.ceir)} ({x.alert})</Link> <span className={`chip ml-1 ${x.status === "signed" ? "chip-good" : "chip-warn"}`}>{x.status === "signed" ? "Signed" : "Sent back"}</span>{x.signedAt && ` · ${when(x.signedAt)}`}{x.signNote ? <span className="muted"> · &ldquo;{x.signNote}&rdquo;</span> : null}</li>)}
            </ul>
          )}
        </section>
        <section className="card mt-5 p-4" data-testid="lead-desk" hidden={!recent.length}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2>The desk</h2>
            <p className="text-[13px] muted">{count(open.length, "alerts")} open · {list.filter((a) => d.telcoByAlert.has(a.id)).length} decided · {toSign.length} waiting for you · {d.telco.filter((t) => !t.agreed && !t.lighter).length} overruled the AI{d.telco.some((t) => t.lighter) ? ` · ${d.telco.filter((t) => t.lighter).length} lighter than the AI` : ""}</p>
          </div>
          {(
            <ul className="mt-2 space-y-1.5 text-[14px]">
              {recent.map((t) => <li key={t.tid}><Link className="link" href={`/telco/${t.alert}`}>{alertById(t.alert)?.title ?? t.alert}</Link>: {actLabel(t.action, t.ceir)} by {who(t.by)} {when(t.at)}{t.second ? <span className="muted"> · signed by {t.second === me.name ? "you" : t.second}</span> : null} <span className={`chip ml-1 ${t.agreed || t.lighter ? "chip-good" : "chip-warn"}`}>{t.agreed ? "With the AI" : t.lighter ? "Lighter step than the AI" : "AI overruled"}</span></li>)}
            </ul>
          )}
        </section>
      </div>
    );
  }
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3"><h1>Alerts from Telco-A&apos;s AI</h1><Link href="/telco/work" className="link text-[14px]" data-testid="lookup-number">Look up a number</Link></div>
      <p className="mt-1 max-w-[780px] muted">Telco-A's AI flags handsets and numbers that look like fraud. Open one to check it and decide. Big steps are signed off by Ravi Menon, the shift lead, on his own login.</p>

      {(() => {
        // Calls another analyst asked this person to sign: first thing on their page.
        const mine = d.telcoPending.filter((x) => x.status === "pending" && x.by !== me.id);
        if (!mine.length) return null;
        return (
          <section className="card mt-4 border-[var(--phone)] p-4" data-testid="to-sign">
            <h2>Waiting for your sign-off ({mine.length})</h2>
            <ul className="mt-2 space-y-1.5 text-[14px]">
              {mine.map((x) => <li key={x.sid}><Link className="link" href={`/telco/${x.alert}#signoff`}>{x.blind ? actLabel(x.action, x.ceir) : `A call on ${alertById(x.alert)?.title ?? x.alert}: make your own call first`} ({x.alert})</Link> <span className="muted">· asked by {userById(x.by)?.name ?? x.by}</span></li>)}
            </ul>
          </section>
        );
      })()}
      {(() => {
        // Only what is there: no line of zeros.
        const need: React.ReactNode[] = [open.length ? <>{count(open.length, "alerts")} to decide</> : null, openAsks.length ? <a className="link" href="#asks">{count(openAsks.length, "bank requests")}</a> : null, backOpen.length ? <a className="link" href="#returns">{count(backOpen.length, "numbers")} coming back</a> : null,
          rechecks.length ? <a className="link" href="#shift">{count(rechecks.length, "re-checks")}</a> : null, police.length ? <Link className="link" href="/telco/police">{count(police.length, "police requests")}</Link> : null, toSign.length ? <>{count(toSign.length, "calls")} to sign off</> : null].filter(Boolean);
        const wait = [bankPending ? `${count(bankPending, "replies")} from the bank` : "", waiting.length - toSign.length > 0 ? `Ravi to sign ${count(waiting.length - toSign.length, "calls")}` : ""].filter(Boolean);
        return <p className="mt-3 text-[14px]" data-testid="telco-need"><b>Needs you:</b> {need.length ? need.map((x, i) => <span key={i}>{i ? " · " : ""}{x}</span>) : "nothing right now"}{wait.length ? <span className="muted"> · Waiting for {wait.join(" and ")}</span> : null}</p>;
      })()}
      {(() => {
        // What came back on his own calls: the bank's answers, Ravi's notes, the re-checks after a cut.
        const follow: { key: string; text: string; href: string; due: number | null; tone: "good" | "warn" | "bad" | "plain" }[] = [];
        for (const h of d.handoffs) for (const cid of [...new Set(h.links.map((l) => l.caseId))]) {
          const r = h.replies[cid];
          follow.push(r ? { key: `${h.hid}:${cid}`, text: `${cid}: the bank replied "${r.reply === "HELD" ? "Held" : r.reply === "TOO_LATE" ? "Too late" : "Not ours"}" on ${h.alert}`, href: `/telco/${h.alert}`, due: null, tone: r.reply === "HELD" ? "good" : "warn" }
            : { key: `${h.hid}:${cid}`, text: `${cid}: waiting for the bank to say if it held the money (${h.alert})`, href: `/telco/${h.alert}`, due: h.due, tone: "plain" });
        }
        for (const x of d.telcoPending.filter((y) => y.status === "sent-back" && y.by === me.id && !d.telcoByAlert.has(y.alert)))
          follow.push({ key: x.sid, text: `Ravi sent back your call on ${x.alert}: "${x.signNote ?? ""}"`, href: `/telco/${x.alert}`, due: null, tone: "bad" });
        for (const r of rechecks) follow.push({ key: `rc:${r.t.tid}`, text: `Re-check ${r.t.alert}: did the calls stop after your cut?`, href: `/telco/${r.t.alert}#recheck`, due: r.due, tone: r.due < d.now ? "bad" : "plain" });
        for (const x of d.spots.filter((y) => y.verdict === "flag" && d.telco.find((t) => t.tid === y.tid)?.by === me.id)) follow.push({ key: `sp:${x.tid}`, text: `Ravi flagged your call on ${x.alert}: "${x.note}"`, href: `/telco/${x.alert}`, due: null, tone: "bad" });
        for (const x of waiting.filter((y) => y.by === me.id)) follow.push({ key: x.sid, text: `Waiting for Ravi to sign ${x.alert}: asked ${ago(x.at, d.now)}${d.now - x.at > 30 * 60_000 ? ". Over 30 min: call him" : ""}`, href: `/telco/${x.alert}`, due: null, tone: d.now - x.at > 30 * 60_000 ? "bad" : "plain" });
        for (const r of d.reviewLog.filter((y) => y.putBack && d.telcoByAlert.get(y.alert)?.by === me.id && !d.ruleoutReviews.some((z) => z.alert === y.alert && z.links.includes(y.link))))
          follow.push({ key: `pb:${r.alert}:${r.link}`, text: `${who(r.by)} put back a link you ruled out on ${r.alert}: "${r.reason.replace(/^Put back by the shift lead: /, "")}"`, href: `/telco/${r.alert}`, due: null, tone: "bad" });
        for (const r of d.ruleoutReviews.filter((y) => y.by === me.id && y.done?.verdict === "putback")) follow.push({ key: `rr:${r.rid}`, text: `Ravi put back links you ruled out on ${r.alert}: "${r.done!.note}"`, href: `/telco/${r.alert}#ruleout-review`, due: null, tone: "bad" });
        if (!follow.length) return null;
        const TONE = { good: "text-[var(--good)]", bad: "text-[var(--bad)]", warn: "text-[var(--warn)]", plain: "" };
        return (
          <section className="card mt-4 scroll-mt-20 p-4" id="shift" data-testid="shift-follow">
            <h2>Follow-ups on your calls ({follow.length})</h2>
            <ul className="mt-2 space-y-1.5 text-[13.5px]">
              {follow.map((f) => (
                <li key={f.key} className="flex flex-wrap items-baseline justify-between gap-x-3" data-testid="follow-up">
                  <Link href={f.href} className={`link ${TONE[f.tone]}`}>{f.text}</Link>
                  {f.due !== null && <span className={`chip ${f.due < d.now ? "chip-bad" : "chip-grey"}`} data-testid="follow-clock">{clockLeft(f.due, d.now)}</span>}
                </li>
              ))}
            </ul>
          </section>
        );
      })()}
      {openAsks.length > 0 && <section className="mt-5">
        <h2>Requests from banks {openAsks.length > 0 && <span className="chip chip-blue ml-1 align-middle">{openAsks.length} new</span>}</h2>
        <ul className="mt-2 space-y-2" id="asks" data-testid="asks">
          {openAsks.map((a) => {
            const t = phoneTarget(a.kind, a.value, d.now, d.checks);
            return (
              <li key={a.aid} className="card flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="text-[14px]"><p className="font-semibold">{t.label}</p><p className="muted text-[13px]">{userById(a.by)?.name}, SDB Bank · {a.caseId} · {ago(a.at, d.now)}</p>
                  {(() => { const m = Math.round((a.at + ASK_CLOCK - d.now) / 60_000); return <span className={`chip mt-1 ${m < 0 ? "chip-bad" : "chip-grey"}`} data-testid="ask-clock">{m < 0 ? `Late: the 2-hour reply time ran out ${ago(a.at + ASK_CLOCK, d.now)}` : `Reply within ${m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`}`}</span>; })()}</div>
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
      </section>}

      <section className="card board mt-5" data-testid="alerts">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line-strong)] px-4 py-3">
          <h2>{count(open.length, "alerts")} to decide</h2>
          <p className="text-[13px] muted">{list.filter((a) => d.telcoByAlert.has(a.id)).length} decided{waitingIds.size ? ` · ${waitingIds.size} waiting for Ravi` : ""} · {d.telco.filter((t) => !t.agreed && !t.lighter).length} overruled the AI{d.telco.some((t) => t.lighter) ? ` · ${d.telco.filter((t) => t.lighter).length} lighter than the AI` : ""}</p>
        </div>
        <ul>
          {list.map((a) => {
            const t = d.telcoByAlert.get(a.id);
            const Icon = a.kind === "IMEI" ? Smartphone : Phone;
            const tr = d.traces.get(a.id);
            const ready = tr ? checkTrace(a.id, tr.pins).actions.filter((x) => x.ready).length : 0;
            return (
              <li key={a.id} className="board-row" data-testid="alert-card">
                <Link href={`/telco/${a.id}`} className="grid items-center gap-x-5 gap-y-2 px-4 py-3.5 md:grid-cols-[minmax(240px,1.2fr)_minmax(200px,1fr)_minmax(220px,0.8fr)_20px]" data-testid="open-trace">
                  <span className="flex min-w-0 items-start gap-3">
                    <Icon size={18} className="mt-0.5 shrink-0 text-[var(--phone)]" aria-hidden />
                    <span className="min-w-0">
                      <span className="block font-semibold">{a.title}</span>
                      <span className="block mono text-[12px] muted md:truncate">{a.sub}</span>
                    </span>
                  </span>
                  <span className="text-[13px]" data-testid="trace-state">
                    {t ? <><span className="label block">Decided</span><span className="block">{actLabel(t.action, t.ceir)}</span></>
                      : waitingIds.has(a.id) ? (() => { const w = waiting.find((x) => x.alert === a.id)!; return <><span className="label block">Waiting for Ravi</span><span className="block">{w.by === me.id || w.blind ? actLabel(w.action, w.ceir) : "Make your own call first"}</span></>; })()
                      : tr ? <><span className="label block">{tr.by && tr.by !== me.id ? `${userById(tr.by)?.name.split(" ")[0] ?? "Telco-A"}'s trace` : "Your trace"} · version {tr.version}</span><span className="block">{tr.pins.length} clue{tr.pins.length === 1 ? "" : "s"} pinned · {ready} action{ready === 1 ? "" : "s"} with evidence</span></>
                      : <span className="block muted">{a.facts[0] ?? a.rule}</span>}
                  </span>
                  <span>
                    {t ? <span className={`chip ${t.agreed || t.lighter ? "chip-good" : "chip-warn"}`}>{t.agreed ? "Decided with AI" : t.lighter ? "Lighter step than the AI" : "AI overruled"}</span>
                      : waitingIds.has(a.id) ? <span className="chip chip-warn">Waiting for sign-off</span>
                      : a.after ? <span className="chip chip-warn" data-testid="watch-chip">From the watch on {a.after.alert}</span>
                      : tr ? <span className="chip chip-grey">In progress</span> : null}
                    {t && <span className="mt-1 block text-[12px] muted">{userById(t.by)?.name.split(" ")[0]} · {ago(t.at, d.now)}</span>}
                    {!t && (() => {
                      const keys = pieceKeys(a), op = myPieces(d, a.id, me.id), n = keys.filter((k) => op.has(k)).length;
                      const counted = d.telcoCounts.get(a.id)?.some((c) => c.ok && c.by === me.id);
                      return n > 0 ? <span className="mt-1 block text-[12px] muted" data-testid="alert-evidence">Evidence {n}/{keys.length}{counted ? " · counted" : ""}</span> : null;
                    })()}
                    {!t && (hereOf.get(a.id) ?? 0) > 0 && (() => {
                      const last = Math.max(0, ...[...new Set(traceLinks(a).map((l) => l.caseId).filter(Boolean) as string[])].map((c) => caseMoney(d, c)?.lastMoveAt ?? 0));
                      return <span className="mt-1 block text-[12px]" data-testid="alert-here"><b>{inr(hereOf.get(a.id)!)}</b> the bank can still hold{last ? <span className="muted"> · money last moved {ago(last, d.now)}</span> : null}</span>;
                    })()}
                  </span>
                  <ChevronRight size={16} className="hidden text-[var(--muted)] md:block" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      {back.length > 0 && <section className="card board mt-7 scroll-mt-20" id="returns" data-testid="returns">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line-strong)] px-4 py-3">
          <h2>Coming back to you {backOpen.length > 0 && <span className="chip chip-blue ml-1 align-middle">{backOpen.length} open</span>}</h2>
          <p className="text-[13px] muted">Your past decisions, coming back: re-verifications, appeals and customer reports</p>
        </div>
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
      </section>}

    </div>
  );
}
