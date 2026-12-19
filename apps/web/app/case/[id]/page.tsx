import Link from "next/link";
import { CallerCheck } from "@/components/CallerCheck";
import { ChevronLeft, Phone } from "lucide-react";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/server/auth";
import { desk, phoneTarget, CUTS_LINE, returnsAfter, ASK_CLOCK } from "@/lib/server/desk";
import { caseById, model, holderName, W, GATEWAY } from "@/lib/server/world";
import { caseGraph } from "@/lib/server/graph";
import { TrailGraph } from "@/components/TrailGraph";
import { ActForm } from "@/components/ActForm";
import { CaseWork, type DoneItem, type PhoneHelp, type LiveStats, type CutView } from "@/components/CaseWork";
import { IntakeStep } from "@/components/IntakeStep";
import { EvidenceStep, LookupRef } from "@/components/EvidenceStep";
import { How } from "@/components/How";
import { BankHandoff } from "@/components/TelcoHandoff";
import { intakeChecks, endName, ruledOutMoney, evidencePacket } from "@/lib/server/live";
import { caseMoney, fairTrace, heldOnCase, HOLDABLE } from "@/lib/server/money";
import { draftPlan, liveOf } from "@/lib/server/coworker";
import { askTelcoAction, runTraceAction } from "@/app/actions";
import { ago, inr, when, count, plainRefusal, clockLeft } from "@/lib/format";
import { userById } from "@/lib/users";
import { alerts, alertForTarget, ACTION_LABEL, actLabel, type TAction } from "@/lib/server/telco";

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("officer", "supervisor");
  const { id } = await params;
  const c = caseById(id);
  if (!c) notFound();
  const m = model();
  const d = await desk();
  const g = caseGraph(c, d);
  const trail = d.trails.get(c.id);
  const lv = liveOf(d, c.id);
  const reach = new Set((trail?.reached ?? []).filter((a) => c.accounts.includes(a)));
  const txById = new Map(W.txns.map((t) => [t.id, t]));
  const victimOf = new Map(c.complaints.map((x) => [x.txnId, x.victim]));
  const goneKeys = new Set((trail?.pins ?? []).filter((p) => p.kind === "gone" || p.kind === "payment").map((p) => {
    const t = txById.get(p.ref);
    return !t ? "" : p.kind === "payment" ? `V:${victimOf.get(t.id)}>${t.to}` : `${t.from}>${t.to}`;
  }));
  const graph = lv ? caseGraph(lv.view, d, undefined, undefined, lv.views) : trail ? caseGraph(c, d, reach, goneKeys) : g;
  const viewOf = (a: string) => lv?.views.get(a) ?? m.accounts.get(a)!;
  const accts = [...new Set([...c.accounts, ...(lv?.view.accounts ?? [])])].filter((a) => reach.has(a)).map(viewOf);
  const withMoney = accts.filter((v) => v.traced >= 1000_00);
  const done: DoneItem[] = [];
  // Every decision recorded on this case is listed, even one whose account the mule calls later emptied.
  for (const v of [...new Set([...withMoney.map((x) => x.a.id), ...d.decisions.filter((x) => x.caseId === c.id).map((x) => x.account)])].map(viewOf)) {
    const dec = d.decisionByAccount.get(v.a.id);
    // A decision made on another case's trail is that case's (its hold is counted there).
    if (!dec || dec.caseId !== c.id) continue;
    const pr = dec.pid ? d.proposals.find((p) => p.pid === dec.pid) : undefined;
    const status = d.holdByAccount.get(v.a.id)?.caseId === c.id ? "held" : pr?.status === "pending" ? "with supervisor" : dec.needsSignoff && !dec.signoff ? "waiting sign-off" : dec.signoff?.approved ? "signed off" : "recorded";
    done.push({ id: v.a.id, name: holderName(v.a), choice: dec.choice, agreed: dec.agreed, status, changed: dec.changedAfterAi });
  }
  const rows = draftPlan(d, c.id, (x) => userById(x)?.name ?? x);
  const heldTotal = heldOnCase(d, c.id, withMoney.map((v) => v.a.id)).amount;
  const linked = [...new Set(c.rigs.flatMap((r) => (m.casesOfRig.get(r) ?? []).filter((x) => x !== c.id)))];
  const lead = c.rigs.map((r) => W.rigs.find((x) => x.id === r)).find(Boolean);
  const bands = accts.map((v) => v.phone?.fri).filter(Boolean) as string[];
  const BAND: Record<string, string> = { VERY_HIGH: "Very high", HIGH: "High", MEDIUM: "Medium", LOW: "Low" };
  const top = ["VERY_HIGH", "HIGH", "MEDIUM", "LOW"].find((b) => bands.includes(b));
  const phoneHelp: PhoneHelp | null = c.calls.length ? {
    device: lead ? `${lead.kind === "simbox" ? "SIM box" : "handset"} with ${lead.sims.length} SIMs` : "recently swapped SIM",
    victims: new Set(c.calls.map((k) => k.to)).size, calls: c.calls.length, band: top ? `${BAND[top]} on the mule phones` : "not rated",
  } : null;
  const log = d.chain.filter((e) => e.caseId === c.id).reverse();
  const asks = d.asks.filter((a) => a.caseId === c.id);
  const rigTargets = c.rigs.map((r) => {
    const rig = W.rigs.find((x) => x.id === r);
    if (r === GATEWAY.id) return { rig: null, gw: true, t: phoneTarget("MSISDN", GATEWAY.pilot, d.now, d.checks), kind: "MSISDN" as const, value: GATEWAY.pilot };
    return rig ? { rig, gw: false, t: phoneTarget("IMEI", rig.imei, d.now, d.checks), kind: "IMEI" as const, value: rig.imei } : { rig: null, gw: false, t: phoneTarget("MSISDN", r, d.now, d.checks), kind: "MSISDN" as const, value: r };
  });
  // Step 1: the complaints against the bank's own record.
  const checks = intakeChecks(c.id);
  const intake = d.intakes.get(c.id);
  const leftOut = intake?.leftOut.length ?? 0;
  // The header is the trace's facts: every holder counted at a fair share, so her labels never move these figures.
  // Mule calls (own money counted as spent first) show as a second line under them, and in the holds.
  // One calculation for every screen (lib/server/money.ts): the inbox, this header, the trace box and the Mules page agree.
  const money = caseMoney(d, c.id)!;
  const stillHere = money.here;
  const muleCount = money.withCalls?.calls ?? 0;
  const withCalls = money.withCalls;
  // Two-person screens say who did what: anyone but the officer who traced the case sees her name, not "your".
  const officer = trail && trail.by !== u.id ? userById(trail.by)?.name ?? trail.by : null;
  const whose = officer ? `${officer}'s` : "your";
  const placedOrPending = heldTotal + d.proposals.filter((p) => p.caseId === c.id && p.kind === "HOLD" && p.status === "pending").reduce((t, p) => t + p.amount, 0);
  const drafted = rows.reduce((t, r) => t + (r.choice === "HOLD" ? r.amount : 0), 0) + placedOrPending;
  const fairDrafted = rows.reduce((t, r) => t + (r.choice === "HOLD" ? r.draft : 0), 0) + placedOrPending;
  const days = Math.max(1, Math.round((c.lastReportAt - c.firstAt) / 86_400_000));
  const summary = [
    `${count(c.complaints.length, "people")} reported a ${c.scamType.toLowerCase()} scam over ${count(days, "days")}, from ${when(c.firstAt)}. They lost ${inr(c.reported)} in all.`,
    `How they were tricked, in the first victim's words: "${c.complaints[0]!.story}"`,
    c.calls.length ? `The calls came from ${phoneHelp!.device === "recently swapped SIM" ? "a recently swapped SIM" : `one ${phoneHelp!.device}`}: ${count(c.calls.length, "calls")} to ${count(phoneHelp!.victims, "victims")}.` : "No scam calls are linked to these victims at Telco-A.",
    `Their money reached ${count(c.accounts.length, "accounts")} at this bank. The police sent a hold request for each of them.`,
  ];
  const cuts: CutView[] = (trail?.cuts ?? []).map((x) => ({ ...x, fromName: endName(x.from), toName: endName(x.to) }));
  const names = Object.fromEntries(graph.nodes.map((n) => [n.id, n.label]));
  // Money the officer took out of the trace: ruled "not scam money", or a complaint she left out at the check.
  const base = fairTrace(d, c.id);
  const ruled = base && trail ? ruledOutMoney(base) : 0;
  const outPays = money.takenOut - ruled;
  // The workflow: take in the evidence, check it, follow the money, review Scalpel's draft, send to Vikram.
  const paid = c.complaints.reduce((t, k) => t + (txById.get(k.txnId)?.amount ?? 0), 0);
  // The trace box states the same figures as the header: fair share first, her mule calls second.
  const stats: LiveStats | null = lv ? { ...lv.stats, leftOut: trail?.leftOut.length ?? 0, movedOut: money.gone, catchable: money.here, reached: money.holding.length, small: money.small,
    withCalls: money.withCalls ? { here: money.withCalls.here, gone: money.withCalls.gone } : null } : null;
  return (
    <div>
      <Link href="/inbox" className="inline-flex items-center gap-1 text-[13px] muted hover:text-[var(--fg)]"><ChevronLeft size={15} aria-hidden />Inbox</Link>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label"><span className="mono">{c.id}</span> · {count(c.complaints.length, "complaints")} · first {when(c.firstAt)}</p>
          <h1 className="mt-1">{c.scamType}: {count(c.complaints.length, "victims")}</h1>
        </div>
        <dl className={`grid grid-cols-2 gap-x-6 gap-y-2 text-right ${["sm:grid-cols-4", "sm:grid-cols-5", "sm:grid-cols-6"][Number(ruled + outPays >= 100) + Number(money.returned >= 100)]}`} data-testid="case-numbers">
          <div><dt className="text-[12px] muted">Lost by victims</dt><dd className="text-[20px]"><How v={inr(c.reported)} how={`The ${count(c.complaints.length, "complaints")} on this case, at the bank's record of each payment.`} /></dd></div>
          <div><dt className="text-[12px] muted">Still at our bank</dt><dd className="text-[20px] text-[var(--accent)]" data-testid="still-here"><How v={inr(stillHere)} how={`Victims' money still in our accounts, each holder counted at a fair share.${money.scattered >= 100 ? ` ${inr(money.scattered)} of it sits in accounts too small to draw.` : ""} Lost ${inr(money.lost)} = still here ${inr(money.here)} + gone ${inr(money.gone)}${money.takenOut >= 100 ? ` + taken out by ${officer ?? "you"} ${inr(money.takenOut)}` : ""}${money.returned >= 100 ? ` + sent back to victims ${inr(money.returned)}` : ""}.`} />
            {withCalls && <span className="block text-[12px] muted" data-testid="still-with-calls">{inr(withCalls.here)} with {whose} {count(muleCount, "mule calls")}</span>}</dd></div>
          <div><dt className="text-[12px] muted">Already gone</dt><dd className="text-[20px]" data-testid="gone"><How v={inr(money.gone)} how="Victims' money that left the bank: cash at ATMs, crypto, gold, or other banks." />
            {withCalls && <span className="block text-[12px] muted">{inr(withCalls.gone)} with {whose} {count(muleCount, "mule calls")}</span>}</dd></div>
          {money.returned >= 100 && <div><dt className="text-[12px] muted">Returned to victims</dt><dd className="text-[20px]" data-testid="returned-total">{inr(money.returned)}</dd></div>}
          {ruled + outPays >= 100 && <div><dt className="text-[12px] muted">Taken out by {officer ?? "you"}</dt><dd className="text-[20px]" data-testid="ruled-total"><How v={inr(ruled + outPays)} how={[ruled >= 100 && `${inr(ruled)} went along arrows ${officer ?? "you"} ruled "not scam money".`, outPays >= 100 && `${inr(outPays)} is the complaint ${officer ?? "you"} left out at the check.`].filter(Boolean).join(" ")} /></dd></div>}
          <div><dt className="text-[12px] muted">Holds proposed</dt><dd className="text-[20px]" data-testid="held-total"><How v={trail ? inr(drafted) : "—"} how={trail ? `Holds on the plan, waiting for Vikram, or placed (${inr(heldTotal)} placed).` : "Scalpel drafts holds after the trace."} />
            {trail && <span className="block text-[12px] muted" data-testid="held-placed">{inr(heldTotal)} placed</span>}
            {trail && drafted !== fairDrafted && <span className="block text-[12px] muted">fair share {inr(fairDrafted)}</span>}</dd></div>
        </dl>
      </div>

      {(() => {
        const hs = d.handoffs.filter((h) => h.links.some((l) => l.caseId === c.id));
        if (!hs.length) return null;
        return <div className="mt-5"><BankHandoff now={d.now} canAnswer={u.role === "officer"} items={hs.map((h) => ({ hid: h.hid, caseId: c.id, alert: h.alert, action: actLabel(h.action, h.ceir), cuts: (CUTS_LINE as readonly string[]).includes(h.action), at: h.at, due: h.due,
          restored: (() => { const x = returnsAfter(d, h.alert).find((y) => y.outcome === "RESTORE"); return x ? `${when(x.at)}, ${userById(x.by)?.name ?? x.by}: ${x.reason.toLowerCase()}.` : null; })(),
          links: h.links.filter((l) => l.caseId === c.id), reply: h.replies[c.id] ? { ...h.replies[c.id]!, by: userById(h.replies[c.id]!.by)?.name ?? h.replies[c.id]!.by } : null }))} /></div>;
      })()}
      {(() => {
        // The tickets and the finished check are two folds in one outline; an unfinished check is its own step below.
        const evidence = <EvidenceStep caseId={c.id} packet={evidencePacket(c.id)} canDecide={u.role === "officer"} open={false}
          asks={(d.policeAsks.get(c.id) ?? []).map((x) => ({ what: x.what, to: x.to, by: userById(x.by)?.name ?? x.by, ago: ago(x.at, d.now) }))} />;
        const saved = intake ? { by: userById(intake.by)?.name ?? intake.by, answers: intake.answers, leftOut } : trail ? { by: "", answers: {}, leftOut: 0 } : null;
        const check = <IntakeStep caseId={c.id} summary={summary} checks={checks} canDecide={u.role === "officer"} payments={c.complaints.length} total={paid} saved={saved} />;
        return saved ? <div className="fold-group mt-5">{evidence}{check}</div>
          : <><div className="fold-group mt-5">{evidence}</div><div className="mt-5">{check}</div></>;
      })()}

      {trail ? <div className="mt-5" id="step-trace"><CaseWork whose={officer ?? undefined} caseId={c.id} graph={graph} trail={{ version: trail.version, source: trail.source, by: trail.by }} rows={rows} done={done} canDecide={u.role === "officer"} phone={phoneHelp} stats={stats} cuts={cuts} names={names} now={d.now} /></div>
        : intake && (
          <section className="card mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 p-4" id="step-trace" data-testid="follow-step">
            {u.role === "officer"
              ? <ActForm action={runTraceAction} hidden={{ case: c.id }} label={`Start the trace (${count(c.complaints.length - leftOut, "payments")})`} testid="trace-it" pendingLabel="Tracing…" />
              : <p className="text-[14px]">Checks saved. The trace hasn&apos;t started yet.</p>}
            <Link href={`/case/${c.id}/work`} className="ml-auto text-[13px] underline underline-offset-2" data-testid="open-trail">Follow it by hand instead</Link>
          </section>
        )}
      {trail && (
        <section className="panel mt-5 p-3" data-testid="trail-card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 text-[13px] muted">Trail version {trail.version}, {trail.source === "scalpel" ? "traced by Scalpel" : "built by hand"} for {userById(trail.by)?.name ?? trail.by} {ago(trail.at, d.now)}: {count(money.holding.length, "accounts")} hold {inr(HOLDABLE)} or more of victims&apos; money{money.small ? `, ${count(money.small, "more")} hold less` : ""}.</p>
            <Link href={`/case/${c.id}/work`} className="btn btn-sm" data-testid="open-trail">Check the trail by hand</Link>
          </div>
        </section>
      )}
      <details className="fold mt-5" data-testid="more">
        <summary><Phone size={16} aria-hidden />Phones, payment lookup and activity <span className="fold-hint">· calls Telco-A traced, look up a payment reference, the case&apos;s activity log</span></summary>
      {u.role === "officer" && <div className="panel mt-3 p-3" data-testid="lookup"><LookupRef caseId={c.id} /></div>}

      <section className="mt-3">
        <aside className="grid items-start gap-3 lg:grid-cols-2">
          <div className="card p-4" id="phone-panel" data-testid="phone-panel">
            <h2 className="text-[var(--phone)]">The phone behind it</h2>
            <p className="mt-1 text-[14px]">{c.calls.length} scam calls reached these victims.</p>
            {(() => {
              // The same case at Telco-A: the alerts its fraud desk works on these calls. Banks see the outcome only, never call records.
              const tal = alerts().filter((a) => a.cases.includes(c.id));
              if (!tal.length) return null;
              return (
                <div className="mt-3 rounded-xl border border-[var(--line)] p-3 text-[13px]" data-testid="telco-on-case">
                  <p className="label">Calls traced by Telco-A</p>
                  <ul className="mt-1 space-y-1">
                    {tal.map((a) => {
                      const t = d.telcoByAlert.get(a.id), tr = d.traces.get(a.id);
                      return <li key={a.id}><span className="mono">{a.id}</span>: {t ? <>{actLabel(t.action, t.ceir)} <span className="muted">({userById(t.by)?.name ?? t.by}, {ago(t.at, d.now)})</span></> : tr ? <span className="muted">trace in progress (version {tr.version})</span> : <span className="muted">not worked yet</span>}{a.cases.length > 1 && <span className="muted"> · also behind {a.cases.filter((x) => x !== c.id).join(", ")}</span>}</li>;
                    })}
                  </ul>
                  <p className="mt-1 text-[12px] muted">Telco-A shares its decision with the bank, never the call records.</p>
                </div>
              );
            })()}
            <ul className="mt-3 space-y-3">
              {rigTargets.map(({ rig, gw, t, kind, value }) => {
                const ask = asks.find((a) => a.kind === kind && a.value === value);
                const done = d.actions.find((a) => a.kind === kind && a.value === value && a.outcome === "BLOCKED");
                // The alert's decision at Telco-A is the latest word on this phone.
                const al = alertForTarget(value), dec = al ? d.telcoByAlert.get(al.id) : undefined;
                return (
                  <li key={value} className="rounded-xl bg-[var(--phone-tint)] p-3 text-[13.5px]">
                    <p className="font-semibold text-[var(--phone)]">{gw ? `Internet calling line (SIP trunk ${GATEWAY.trunk})` : rig ? `${rig.kind === "simbox" ? "SIM box" : "One handset"} with ${rig.sims.length} SIMs` : "One SIM, swapped recently"}</p>
                    <p className="mono text-[12px] muted">{kind === "IMEI" ? `IMEI ${value}` : value}</p>
                    {gw && <p className="mt-1 text-[12.5px] muted">Rented by {GATEWAY.company}. On this kind of line the caller sets the number shown, so victims saw other people&apos;s numbers (below).</p>}
                    {rig && <p className="mt-1 text-[12.5px] muted">Cell {rig.cell}. {rig.kind === "simbox" ? "Its calls go out over the radio network through its own SIMs, so victims saw those SIMs' real numbers." : ""}</p>}
                    {dec ? <p className="mt-2 chip chip-wrap chip-good" data-testid="phone-decided">Telco-A decided on alert {al!.id}: {actLabel(dec.action, dec.ceir)}, {ago(dec.at, d.now)}</p>
                      : done ? <p className="mt-2 chip chip-good">Blocked by Telco-A {ago(done.at, d.now)}</p>
                      : ask?.done?.outcome === "LIMITED" ? <p className="mt-2 chip chip-wrap chip-warn">Telco-A limited it: {ask.done.reasons[0]}</p>
                      : ask?.done ? <p className="mt-2 chip chip-wrap chip-bad">Telco-A did not block it: {plainRefusal(ask.done.reasons[0] ?? "")}</p>
                      : ask ? <p className={`mt-2 chip ${d.now > ask.at + ASK_CLOCK ? "chip-bad" : "chip-warn"}`} data-testid="ask-clock">Asked Telco-A {ago(ask.at, d.now)} · reply {clockLeft(ask.at + ASK_CLOCK, d.now)}</p>
                      : u.role === "officer" && (
                        <ActForm action={askTelcoAction} hidden={{ case: c.id, kind, value, note: `Calls behind ${c.id}` }} label={kind === "IMEI" ? "Ask Telco-A to block this handset" : gw ? "Ask Telco-A to stop this line" : "Ask Telco-A to block this SIM"} variant="phone" size="sm" className="mt-2" testid={`ask-${kind}`} />
                      )}
                    {t.signals.length > 0 && <p className="mt-2 text-[12px] muted">Signs: {t.signals.map((s) => SIGN[s] ?? s).join(", ")}</p>}
                  </li>
                );
              })}
            </ul>
            {c.shownCallers.filter((s) => s.spoofed).map((s) => <CallerCheck key={s.msisdn} msisdn={s.msisdn} calls={s.calls} spoofed={s.spoofed} isProtected={s.protected} owner={s.owner} />)}
            {linked.length > 0 && <p className="mt-3 text-[13px]">The same phone or line is behind {linked.map((l, i) => <span key={l}>{i > 0 && ", "}<Link className="link" href={`/case/${l}`}>{l}</Link></span>)}.</p>}
          </div>

          <div className="card p-4">
            <h2>Activity on this case</h2>
            {log.length === 0 && <p className="mt-2 text-[13.5px] muted">Nothing done yet.</p>}
            <ol className="mt-2 space-y-2 text-[13px]" data-testid="case-log">
              {log.slice(0, 12).map((e) => (
                <li key={e.seq}><span className="muted">{when(e.at)}</span><br />{describe(e)}</li>
              ))}
            </ol>
          </div>
        </aside>
      </section>
      </details>
    </div>
  );
}

const SIGN: Record<string, string> = {
  HANDSET_GT5_SIMS: "more than 5 SIMs in one handset", SIMBOX_ROUTE: "behaves like a SIM box (one tower, calls out only)", SIM_SWAP_LT_72H: "SIM swapped in the last 3 days",
  GE3_CASE_LINKED_SENDERS: "called 3 or more victims", CALL_FORWARDING_ACTIVE: "call forwarding on", FRI_VERY_HIGH: "DoT fraud-risk rating very high", MNRL_LISTED: "on the revoked-numbers list",
};

function describe(e: { type: string; actor: string; payload: unknown }): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p = e.payload as Record<string, any>;
  const who = userById(e.actor)?.name ?? (e.actor.startsWith("holder:") ? "The account holder" : e.actor === "system" ? "Scalpel" : e.actor);
  const acct = p.account ? holderName(model().accounts.get(p.account)!.a) : "";
  switch (e.type) {
    case "PROPOSE": return `${who} proposed ${p.kind === "HOLD" ? `a hold of ${inr(p.amount)}` : p.kind === "RETURN" ? `returning ${inr(p.amount)} to the victims` : "a release"} on ${acct}`;
    case "DECIDE": return `${who} ${p.approved ? "approved" : "rejected"} it${p.note ? `: "${p.note}"` : ""}`;
    case "HOLD_PLACED": return `Hold ${p.ref} placed: ${inr(p.amount)} on ${acct}`;
    case "NOTICE_SENT": return `Account holder told by ${p.channel} (${p.ref})`;
    case "REPLY_RECEIVED": return `Account holder explained (${p.ref})`;
    case "GRM_UPLOADED": return `${who} sent the explanation to the police (${p.ref})`;
    case "RELEASED": return `Hold released`;
    case "RETURNED": return `Held money returned to ${count((p.split as unknown[] ?? []).length, "victims")}`;
    case "CASE_CLOSED": return `${who} signed the case closed`;
    case "TELCO_ASK": return `${who} asked Telco-A to block ${p.kind === "IMEI" ? "handset" : "number"} ${p.value}`;
    case "TELCO_ACTION": return `Telco-A ${p.outcome === "BLOCKED" ? "blocked" : p.outcome === "LIMITED" ? "limited" : "refused to block"} ${p.value}`;
    case "EVIDENCE_EXPORTED": return `${who} downloaded the evidence file`;
    case "TRACE_SAVED": return `${who} saved the SIM trace for ${p.alert}, version ${p.version}`;
    case "TRAIL_SAVED": return p.source === "scalpel" ? `${who} ${p.version === 1 ? "started Scalpel's trace" : `re-ran the trace (version ${p.version})`}${typeof p.note === "string" && p.version !== 1 ? `: ${p.note}` : ""}` : `${who} saved the money trail, version ${p.version} (${count((p.pins as unknown[]).length, "pins")})`;
    case "DECISION": return `${who} decided ${acct}: ${p.choice === "HOLD" ? `hold${p.amount ? ` ${inr(p.amount)}` : ""}` : p.choice === "NO_HOLD" ? "no hold, watch" : "send back to police"}${p.trail ? ` (trail v${p.trail.version})` : ""}`;
    case "TELCO_DECISION": return `Telco-A (${who}) decided ${p.alert}: ${p.action in ACTION_LABEL ? actLabel(p.action as TAction, Boolean(p.ceir)).toLowerCase() : p.action}`;
    case "TELCO_GROUP": return `Telco-A (${who}) acted on ${(p.sims as unknown[]).length} linked SIMs from ${p.alert}`;
    case "TELCO_SHOP": return `Telco-A (${who}) ${p.outcome === "SUSPENDED" ? "suspended" : "could not suspend"} shop ${p.pos}`;
    case "POLICE_PACKET": return `Telco-A packed call records for ${p.alert} for the police (not shared with the bank)`;
    case "DRAFT_SIGNED": return `Telco-A (${who}) signed its report to DoT on ${p.alert}`;
    case "TELCO_PENDING": return `Telco-A (${who}) asked Ravi Menon, the shift lead, to sign off: ${p.action in ACTION_LABEL ? actLabel(p.action as TAction, Boolean(p.ceir)) : "an action"} on ${p.alert}`;
    case "TELCO_SIGNOFF": return `${who} ${p.approved ? "signed off" : "sent back"} Telco-A's call${p.note ? `: "${p.note}"` : ""}`;
    case "TELCO_LINK": return `Telco-A (${who}) ${p.ok ? "linked" : "could not link"} ${p.alert} to ${p.to}`;
    case "CEIR_REQUEST": return `Telco-A asked DoT's stolen-handset register to bar handset ${p.imei} (${p.alert})`;
    case "DOT_FRI": return `DoT raised the fraud-risk rating of ${count((p.msisdns as unknown[] ?? []).length, "numbers")} to high after Telco-A's report on ${p.alert}`;
    case "SIM_CHECK": return `${who} checked whether ${p.msisdn}'s SIM was swapped: ${p.swappedHoursAgo === null ? "no recent swap" : `swapped ${p.swappedHoursAgo} hours ago`}`;
    case "SIGNOFF": return `${who} ${p.approved ? "signed off" : "turned down"} a change to Scalpel's draft${p.note ? `: "${p.note}"` : ""}`;
    case "REVIEW_FINDINGS": return `${who} recorded their checks of the hold${p.afterAssistant ? " (revised)" : ""}`;
    case "PROOF_CHECK": return `${who} spot-checked a hold on ${acct}: ${p.ok ? "it matched the record" : "it did not match the record"}`;
    case "PROOF_SIGNED": return `${who} signed the proof of the case's holds`;
    case "SEED_HOLDS": return "Four holds were waiting for the supervisor's review";
    case "CLOCK_MOVED": return `${who} moved the clock on ${count(Number(p.days) || 0, "days")}`;
    case "LEA_CHECK": return `${who} checked a police request (${p.ref}): ${p.ok ? "it matched" : "it did not match"}`;
    case "LEA_DECISION": return `${who} decided a police request: ${String(p.outcome).toLowerCase().replace(/_/g, " ")}`;
    case "RETURN_CHECK": return `${who} checked a request to bring numbers back into service`;
    case "RETURN_DECISION": return `${who} decided a request to bring numbers back into service: ${String(p.outcome).toLowerCase().replace(/_/g, " ")}`;
    case "HOLDER_CALL": return p.call ? `${who} called ${acct || "an account"}: ${String((p.call as { role: string }).role) === "mule" ? "acting as a mule (suspected)" : String((p.call as { role: string }).role) === "innocent" ? "innocent receiver" : String((p.call as { role: string }).role) === "takeover" ? "account taken over" : "can't tell yet"}` : `${who} took back a call on ${acct || "an account"}`;
    case "POLICE_ASK": return `${who} asked ${p.to} for the ${p.what}`;
    case "EVIDENCE_TAKEN": return `${who} took in the evidence: the complaints and the police requests`;
    case "INTAKE_SAVED": return `${who} checked the complaints: ${count(Object.keys((p.answers as object) ?? {}).length, "exceptions")} settled${(p.leftOut as unknown[])?.length ? `, ${count((p.leftOut as unknown[]).length, "payments")} left out` : ""}`;
    case "ACCOUNT_OPENED": return `${who} opened ${acct || "an account"} on the plan`;
    case "PLAN_NOTE": return `${who} sent the handover note to Vikram${(p.warnings as unknown[])?.length ? ` (past ${count((p.warnings as unknown[]).length, "warnings")} from Scalpel's check)` : ""}`;
    default: return `${who} made a change to the case`;
  }
}
