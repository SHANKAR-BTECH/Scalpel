import Link from "next/link";
import { CallerCheck } from "@/components/CallerCheck";
import { ChevronLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/server/auth";
import { desk, phoneTarget } from "@/lib/server/desk";
import { caseById, model, holderName, W, GATEWAY } from "@/lib/server/world";
import { caseGraph } from "@/lib/server/graph";
import { TrailGraph } from "@/components/TrailGraph";
import { ActForm } from "@/components/ActForm";
import { CaseWork, type DoneItem, type PhoneHelp, type LiveStats, type CutView } from "@/components/CaseWork";
import { IntakeStep } from "@/components/IntakeStep";
import { EvidenceStep, LookupRef } from "@/components/EvidenceStep";
import { StepBar, type StepView } from "@/components/StepBar";
import { How } from "@/components/How";
import { intakeChecks, endName, ruledOutMoney, evidencePacket } from "@/lib/server/live";
import { draftPlan, liveOf } from "@/lib/server/coworker";
import { askTelcoAction, runTraceAction } from "@/app/actions";
import { ago, inr, when, count, plainRefusal } from "@/lib/format";
import { userById } from "@/lib/users";
import { LearningPanel } from "@/components/LearningPanel";
import { learningView } from "@/lib/server/coworker";
import { alerts, alertForTarget, ACTION_LABEL } from "@/lib/server/telco";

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
  for (const v of withMoney) {
    const dec = d.decisionByAccount.get(v.a.id);
    if (!dec) continue;
    const pr = dec.pid ? d.proposals.find((p) => p.pid === dec.pid) : undefined;
    const status = d.holdByAccount.has(v.a.id) ? "held" : pr?.status === "pending" ? "with supervisor" : dec.needsSignoff && !dec.signoff ? "waiting sign-off" : dec.signoff?.approved ? "signed off" : "recorded";
    done.push({ id: v.a.id, name: holderName(v.a), choice: dec.choice, agreed: dec.agreed, status, changed: dec.changedAfterAi });
  }
  const rows = draftPlan(d, c.id, (x) => userById(x)?.name ?? x);
  const heldTotal = withMoney.reduce((s, v) => s + (d.holdByAccount.get(v.a.id)?.hold.amount ?? 0), 0);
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
  const view = lv?.view ?? c;
  const drafted = rows.reduce((t, r) => t + (r.choice === "HOLD" ? r.amount : 0), 0) + heldTotal + d.proposals.filter((p) => p.caseId === c.id && p.kind === "HOLD" && p.status === "pending").reduce((t, p) => t + p.amount, 0);
  const days = Math.max(1, Math.round((c.lastReportAt - c.firstAt) / 86_400_000));
  const summary = [
    `${count(c.complaints.length, "people")} reported a ${c.scamType.toLowerCase()} scam over ${count(days, "days")}, from ${when(c.firstAt)}. They lost ${inr(c.reported)} in all.`,
    `How they were tricked, in the first victim's words: "${c.complaints[0]!.story}"`,
    c.calls.length ? `The calls came from ${phoneHelp!.device === "recently swapped SIM" ? "a recently swapped SIM" : `one ${phoneHelp!.device}`}: ${count(c.calls.length, "calls")} to ${count(phoneHelp!.victims, "victims")}.` : "No scam calls are linked to these victims at Telco-A.",
    `Their money reached ${count(c.accounts.length, "accounts")} at this bank. The police sent a hold request for each account the victims paid.`,
  ];
  const cuts: CutView[] = (trail?.cuts ?? []).map((x) => ({ ...x, fromName: endName(x.from), toName: endName(x.to) }));
  const names = Object.fromEntries(graph.nodes.map((n) => [n.id, n.label]));
  // Money the officer took out of the trace: ruled "not scam money", or a complaint she left out at the check.
  const ruled = lv ? ruledOutMoney(lv) : 0;
  const outPays = (trail?.leftOut ?? intake?.leftOut ?? []).reduce((t, id) => t + (W.txns.find((x) => x.id === id)?.amount ?? 0), 0);
  // The workflow: take in the evidence, check it, follow the money, review Scalpel's draft, send to Vikram.
  const taken = d.taken.get(c.id);
  const isIn = Boolean(taken || intake || trail);
  const paid = c.complaints.reduce((t, k) => t + (txById.get(k.txnId)?.amount ?? 0), 0);
  const sent = done.length > 0;
  const steps: StepView[] = [
    { id: "step-evidence", title: "Take in evidence", state: isIn ? "done" : "now", hint: isIn ? "Complaints and police requests in" : "Read what arrived, take it in" },
    { id: "step-check", title: "Check complaints", state: intake || trail ? "done" : isIn ? "now" : "locked", hint: intake || trail ? "Exceptions settled" : isIn ? "Settle what Scalpel flagged" : "Opens when the evidence is in" },
    { id: "step-trace", title: "Follow the money", state: trail ? "done" : intake ? "now" : "locked", hint: trail ? (trail.source === "scalpel" ? "Traced with Scalpel" : "Traced by hand") : intake ? "With Scalpel, or by hand" : "Opens when the checks are saved" },
    { id: "step-board", title: "Review the holds", state: sent ? "done" : trail ? "now" : "locked", hint: sent ? "Reviewed" : trail ? "Check Scalpel's draft, agree or change" : "Opens after the trace" },
    { id: "step-send", title: "Send to Vikram", state: sent ? "done" : "locked", hint: sent ? "With the supervisor" : "Opens when the boxes you must check are done" },
  ];
  const stats: LiveStats | null = lv ? { ...lv.stats, leftOut: trail?.leftOut.length ?? 0, movedOut: lv.view.movedOut, catchable: lv.view.catchable } : null;
  return (
    <div>
      <Link href="/inbox" className="inline-flex items-center gap-1 text-[13px] muted hover:text-[var(--fg)]"><ChevronLeft size={15} aria-hidden />Inbox</Link>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label"><span className="mono">{c.id}</span> · {count(c.complaints.length, "complaints")} · first {when(c.firstAt)}</p>
          <h1 className="mt-1">{c.scamType}: {count(c.complaints.length, "victims")}</h1>
        </div>
        <dl className={`grid grid-cols-2 gap-x-6 gap-y-2 text-right ${ruled + outPays >= 100 ? "sm:grid-cols-5" : "sm:grid-cols-4"}`} data-testid="case-numbers">
          <div><dt className="text-[12px] muted">Lost by victims</dt><dd className="text-[20px]"><How v={inr(c.reported)} how={`What the ${count(c.complaints.length, "complaints")} on this case say the victims paid, added up.`} /></dd></div>
          <div><dt className="text-[12px] muted">Still at our bank</dt><dd className="text-[20px] text-[var(--accent)]"><How v={inr(view.catchable)} how={`The trace follows each victim's payment, share by share, through every account it passed. This is their money still sitting in our accounts${lv ? `, from the ${count(lv.stats.payments, "payments")} you confirmed` : ""}.`} /></dd></div>
          <div><dt className="text-[12px] muted">Scalpel says hold</dt><dd className="text-[20px]" data-testid="held-total"><How v={trail ? inr(drafted) : "—"} how={trail ? `Scalpel's drafted holds still on the board, plus holds waiting for Vikram or placed (${inr(heldTotal)} placed so far). A hold never exceeds the victims' money in that account.` : "Scalpel drafts holds after the trace."} /></dd></div>
          <div><dt className="text-[12px] muted">Already gone</dt><dd className="text-[20px]"><How v={inr(view.movedOut)} how="Victims' money that left the bank: cash at ATMs, crypto, gold, or other banks. A hold can't reach it; other banks must be asked." /></dd></div>
          {ruled + outPays >= 100 && <div><dt className="text-[12px] muted">Taken out by you</dt><dd className="text-[20px]" data-testid="ruled-total"><How v={inr(ruled + outPays)} how={[ruled >= 100 && `${inr(ruled)} went along arrows you ruled "not scam money": paid on to someone innocent, so Scalpel stops following it.`, outPays >= 100 && `${inr(outPays)} is the complaint you left out at the check.`, "Still here + already gone + taken out by you = lost by victims (give or take rounding)."].filter(Boolean).join(" ")} /></dd></div>}
        </dl>
      </div>

      {u.role === "officer" && <div className="mt-4"><LearningPanel view={learningView(d)} compact /></div>}
      <div className="mt-5"><StepBar steps={steps} /></div>
      <div className="mt-5"><EvidenceStep caseId={c.id} packet={evidencePacket(c.id)} canDecide={u.role === "officer"} taken={isIn ? (taken ? { by: userById(taken.by)?.name ?? taken.by, at: ago(taken.at, d.now) } : { by: "the officer", at: "" }) : null} /></div>
      <div className="mt-5"><IntakeStep caseId={c.id} summary={summary} checks={checks} canDecide={u.role === "officer"} payments={c.complaints.length} total={paid} open={isIn}
        saved={intake ? { by: userById(intake.by)?.name ?? intake.by, answers: intake.answers, leftOut } : trail ? { by: "nobody (the trail was started before the check)", answers: {}, leftOut: 0 } : null} /></div>

      {trail ? <div className="mt-5" id="step-trace"><CaseWork caseId={c.id} graph={graph} trail={{ version: trail.version, source: trail.source, by: trail.by }} rows={rows} done={done} canDecide={u.role === "officer"} phone={phoneHelp} stats={stats} cuts={cuts} names={names} /></div>
        : (
          <section className={`card mt-5 p-5 ${intake ? "" : "opacity-80"}`} id="step-trace" data-testid="follow-step">
            <p className="label">Step 3 of 5 · Follow the money</p>
            <h2 className="mt-1">{intake ? "Pick how to follow the money" : "Opens when your checks are saved"}</h2>
            <p className="mt-1 max-w-[860px] text-[14px]">{intake ? `Scalpel can trace all ${count(c.complaints.length - leftOut, "confirmed payments")} now and draw the network, for you to check and challenge. Or follow each payment yourself on the hand workbench.` : "Settle the exceptions above and save, then trace with Scalpel. You can follow the money by hand at any time."}</p>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <div className={`rounded-2xl border-2 p-4 ${intake ? "border-[var(--fg,#0d0d0d)]" : "border-[var(--line)]"}`}>
                <p className="font-semibold">Trace with Scalpel <span className="chip chip-blue ml-1">recommended</span></p>
                <p className="mt-1 text-[13px] muted">Runs the engine on the payments you confirmed{leftOut ? `; ${leftOut} left out by you` : ""}. You can rule out any arrow that wasn&apos;t scam money, and the holds re-run.</p>
                {intake && u.role === "officer"
                  ? <><ActForm action={runTraceAction} hidden={{ case: c.id }} label={`Start the trace from ${count(c.complaints.length - leftOut, "confirmed payments")}`} testid="trace-it" pendingLabel="Tracing…" className="mt-3" />
                    <p className="sr-only" data-testid="trace-input">Step 3. Using {c.complaints.length - leftOut} confirmed payments{leftOut ? `; ${leftOut} left out by you` : ""}.</p></>
                  : <button type="button" className="btn mt-3" disabled data-testid="trace-locked">Start the trace</button>}
              </div>
              <div className="rounded-2xl border-2 border-[var(--line-strong)] p-4">
                <p className="font-semibold">Follow it by hand</p>
                <p className="mt-1 text-[13px] muted">Open each payment and statement yourself, and pin where the money went. Scalpel then drafts holds for the accounts your trail reaches.</p>
                <Link href={`/case/${c.id}/work`} className="btn mt-3" data-testid="open-trail">Check the trail by hand</Link>
              </div>
            </div>
            <p className="sr-only" data-testid="board-locked">The board opens after the trace.</p>
          </section>
        )}
      {trail && (
        <section className="panel mt-5 p-3" data-testid="trail-card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 text-[13px] muted">Trail version {trail.version}, {trail.source === "scalpel" ? "traced by Scalpel" : "built by hand"} for {userById(trail.by)?.name ?? trail.by} {ago(trail.at, d.now)}: {reach.size} of this case&apos;s accounts still hold victims&apos; money.</p>
            <Link href={`/case/${c.id}/work`} className="btn btn-sm" data-testid="open-trail">Check the trail by hand</Link>
          </div>
        </section>
      )}
      {u.role === "officer" && <div className="panel mt-5 p-3" data-testid="lookup"><LookupRef caseId={c.id} /></div>}

      <section className="mt-6">
        <aside className="grid items-start gap-3 lg:grid-cols-2">
          <div className="card p-4" data-testid="phone-panel">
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
                      return <li key={a.id}><span className="mono">{a.id}</span>: {t ? <>{ACTION_LABEL[t.action]} <span className="muted">({userById(t.by)?.name ?? t.by}, {ago(t.at, d.now)})</span></> : tr ? <span className="muted">trace in progress (version {tr.version})</span> : <span className="muted">not worked yet</span>}{a.cases.length > 1 && <span className="muted"> · also behind {a.cases.filter((x) => x !== c.id).join(", ")}</span>}</li>;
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
                    {dec ? <p className="mt-2 chip chip-wrap chip-good" data-testid="phone-decided">Telco-A decided on alert {al!.id}: {ACTION_LABEL[dec.action]}, {ago(dec.at, d.now)}</p>
                      : done ? <p className="mt-2 chip chip-good">Blocked by Telco-A {ago(done.at, d.now)}</p>
                      : ask?.done ? <p className="mt-2 chip chip-wrap chip-bad">Telco-A did not block it: {plainRefusal(ask.done.reasons[0] ?? "")}</p>
                      : ask ? <p className="mt-2 chip chip-warn">Asked Telco-A {ago(ask.at, d.now)}</p>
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
    case "TELCO_ACTION": return `Telco-A ${p.outcome === "BLOCKED" ? "blocked" : "refused to block"} ${p.value}`;
    case "EVIDENCE_EXPORTED": return `${who} downloaded the evidence file`;
    case "TRACE_SAVED": return `${who} saved the SIM trace for ${p.alert}, version ${p.version}`;
    case "TRAIL_SAVED": return p.source === "scalpel" ? `${who} ${p.version === 1 ? "started Scalpel's trace" : `re-ran the trace (version ${p.version})`}${typeof p.note === "string" && p.version !== 1 ? `: ${p.note}` : ""}` : `${who} saved the money trail, version ${p.version} (${count((p.pins as unknown[]).length, "pins")})`;
    case "DECISION": return `${who} decided ${acct}: ${p.choice === "HOLD" ? `hold${p.amount ? ` ${inr(p.amount)}` : ""}` : p.choice === "NO_HOLD" ? "no hold, watch" : "send back to police"}${p.trail ? ` (trail v${p.trail.version})` : ""}`;
    case "TELCO_DECISION": return `Telco-A (${who}) decided ${p.alert}: ${(ACTION_LABEL as Record<string, string>)[p.action]?.toLowerCase() ?? p.action}`;
    case "TELCO_GROUP": return `Telco-A (${who}) acted on ${(p.sims as unknown[]).length} linked SIMs from ${p.alert}`;
    case "TELCO_SHOP": return `Telco-A (${who}) ${p.outcome === "SUSPENDED" ? "suspended" : "could not suspend"} shop ${p.pos}`;
    case "POLICE_PACKET": return `Telco-A packed call records for ${p.alert} for the police (not shared with the bank)`;
    case "DRAFT_SIGNED": return `Telco-A (${who}) signed its report to DoT on ${p.alert}`;
    case "TELCO_PENDING": return `Telco-A (${who}) asked Ravi Menon, the shift lead, to sign off: ${(ACTION_LABEL as Record<string, string>)[p.action] ?? "an action"} on ${p.alert}`;
    case "TELCO_SIGNOFF": return `${who} ${p.approved ? "signed off" : "sent back"} Telco-A's call${p.note ? `: "${p.note}"` : ""}`;
    case "TELCO_LINK": return `Telco-A (${who}) ${p.ok ? "linked" : "could not link"} ${p.alert} to ${p.to}`;
    case "CEIR_REQUEST": return `Telco-A asked DoT's stolen-handset register to bar handset ${p.imei} (${p.alert})`;
    case "DOT_FRI": return `DoT raised the fraud-risk rating of ${count((p.msisdns as unknown[] ?? []).length, "numbers")} to high after Telco-A's report on ${p.alert}`;
    case "SIM_CHECK": return `${who} checked whether ${p.msisdn}'s SIM was swapped: ${p.swappedHoursAgo === null ? "no recent swap" : `swapped ${p.swappedHoursAgo} hours ago`}`;
    case "SIGNOFF": return `${who} ${p.approved ? "signed off" : "turned down"} a change to Scalpel's draft${p.note ? `: "${p.note}"` : ""}`;
    case "REVIEW_FINDINGS": return `${who} recorded their checks of the hold${p.afterAssistant ? " (revised)" : ""}`;
    case "PROOF_CHECK": return `${who} spot-checked a hold on ${acct}: ${p.ok ? "it matched the record" : "it did not match the record"}`;
    case "PROOF_SIGNED": return `${who} signed the proof of the case's holds`;
    case "SEED_HOLDS": return "Four holds were placed for the supervisor's review";
    case "CLOCK_MOVED": return `${who} moved the demo clock on ${count(Number(p.days) || 0, "days")}`;
    case "LEA_CHECK": return `${who} checked a police request (${p.ref}): ${p.ok ? "it matched" : "it did not match"}`;
    case "LEA_DECISION": return `${who} decided a police request: ${String(p.outcome).toLowerCase().replace(/_/g, " ")}`;
    case "RETURN_CHECK": return `${who} checked a request to bring numbers back into service`;
    case "RETURN_DECISION": return `${who} decided a request to bring numbers back into service: ${String(p.outcome).toLowerCase().replace(/_/g, " ")}`;
    case "EVIDENCE_TAKEN": return `${who} took in the evidence: the complaints and the police requests`;
    case "INTAKE_SAVED": return `${who} checked the complaints: ${count(Object.keys((p.answers as object) ?? {}).length, "exceptions")} settled${(p.leftOut as unknown[])?.length ? `, ${count((p.leftOut as unknown[]).length, "payments")} left out` : ""}`;
    case "PLAN_NOTE": return `${who} sent the handover note to Vikram${(p.warnings as unknown[])?.length ? ` (past ${count((p.warnings as unknown[]).length, "warnings")} from Scalpel's check)` : ""}`;
    default: return `${who} made a change to the case`;
  }
}
