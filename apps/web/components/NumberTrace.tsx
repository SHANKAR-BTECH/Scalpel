"use client";
/** Telco-A's alert page. The engineer builds the trace by hand in the workbench; this page shows his saved trace,
 *  what the server's check says it supports, and only then opens the decision. The drawn graph (handset → SIMs →
 *  people called → bank complaints) is shown on top of the alert page by TelcoTrace; here it replays after the decision. */
import { useEffect, useState } from "react";
import { useStill } from "./useStill";
import { motion } from "framer-motion";
import Link from "next/link";
import { Check, Lock, PhoneOff, Play, ShieldAlert, TriangleAlert, Wrench } from "lucide-react";
import type { Alert, TAction, TraceView, TNode } from "@/lib/server/telco";
import { ActForm } from "./ActForm";
import { policePacketAction } from "@/app/actions";
import { DecideForm } from "./DecideForm";
import type { PinMeaning } from "@/lib/server/tracecheck";
import { inr, when } from "@/lib/format";
import { TelcoGroup, type GroupView, type GroupLogView, type ShopView } from "./TelcoGroup";

const PACE = 1500;
const STEPS = 6;

export interface DoneView { action: string; agreed: boolean; reason: string; note: string; by: string; at: number; reported: string[]; second?: string | null }
export interface TraceSummary {
  version: number; by: string; at: number; pins: number; shows: string[]; offAlert: string[]; empty: string[]; meanings: PinMeaning[];
  actions: { action: TAction; label: string; ready: boolean; missing: string[]; steps?: { text: string; tool: string; q: string }[] }[];
}
export interface LinkedView { msisdn: string; name: string; account: string; caseId: string | null; band: string }

export interface BlastView { lines: string[]; genuine: number; second: boolean }

export function NumberTrace({ lead = false, a, view, labels, reasons, done, packetAt, linked, now, trace, needs, blasts = {}, groups = [], groupLog = [], shops = [], groupLabels = {}, peers = [] }: {
  lead?: boolean; a: Alert; view: TraceView; labels: Record<TAction, string>; reasons: readonly string[];
  done: DoneView | null; packetAt: number | null; linked: LinkedView[]; now: number; trace: TraceSummary | null; needs?: TraceSummary["actions"];
  blasts?: Partial<Record<TAction, BlastView>>; groups?: GroupView[]; groupLog?: GroupLogView[]; shops?: ShopView[]; groupLabels?: Record<string, string>; peers?: readonly string[];
}) {
  // The replay only exists after the decision; before it the engineer works from his own pins.
  const still = useStill();
  const [frame, setStep] = useState(0);
  const step = still && frame > 0 ? STEPS : frame;
  const running = step > 0 && step < STEPS;
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => setStep((s) => s + 1), PACE);
    return () => clearTimeout(t);
  }, [running, step]);
  const finished = step >= STEPS;
  const bench = `/telco/work?alert=${a.id}`;

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="min-w-0 space-y-5">
        <section className="card p-5" data-testid="my-trace">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2>{lead ? "Imran's trace" : "Your trace"}</h2>
              <p className="mt-0.5 text-[13.5px] muted">Built from Telco-A&apos;s own records: its automatic checks and anything pinned in the workbench. They stay inside Telco-A: banks only ever see DoT&apos;s risk rating.</p>
            </div>
            {!lead && !done && <Link href={bench} className="btn btn-phone" data-testid="open-workbench"><Wrench size={15} aria-hidden />{trace ? "Keep working in the workbench" : "Open the workbench"}</Link>}
          </div>
          {!trace ? (
            <div className="mt-5 rounded-2xl border border-dashed border-[var(--line)] px-4 py-8 text-center text-[14px]" data-testid="trace-empty">
              <p className="font-medium">No trace saved yet.</p>
              <p className="mt-1 muted">Look up the {a.kind === "IMEI" ? "handset" : "number"} {a.value}, read its call records, follow the SIMs, towers and shops, and pin what matters. Then save it here.</p>
            </div>
          ) : (
            <div className="mt-4" data-testid="trace-saved">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] muted">Version {trace.version} · {trace.pins} clue{trace.pins === 1 ? "" : "s"} pinned · saved by {trace.by} · {when(trace.at)}</p>
                <a href={`/api/telco-evidence/${a.id}`} className="btn btn-sm" download data-testid="download-calls">Download call records + summary (CSV)</a>
              </div>
              {trace.shows.length > 0 ? (
                <ul className="mt-3 space-y-1.5 text-[13.5px]" data-testid="trace-shows">
                  {trace.shows.map((f) => <li key={f} className="flex gap-2"><span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[var(--phone)]" />{f}</li>)}
                </ul>
              ) : <p className="mt-3 text-[13.5px] muted">Your pins don&apos;t show anything about this alert yet.</p>}
              {trace.empty.length > 0 && <p className="mt-3 text-[13px] text-[var(--warn)]" data-testid="trace-empty-pins"><b>Pinned, but the record holds nothing:</b> {trace.empty.join("; ")}.</p>}
              {trace.offAlert.length > 0 && (
                <p className="mt-3 flex gap-2 rounded-xl bg-[var(--warn-tint)] px-3 py-2 text-[13px] text-[var(--warn)]" data-testid="trace-offalert">
                  <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden /><span><b>Not part of this alert:</b> {trace.offAlert.join("; ")}. They don&apos;t count as evidence here.</span>
                </p>
              )}
            </div>
          )}
        </section>

        <section className="card p-5" data-testid="telco-decide-panel">
          <h2>Decision</h2>
          {done ? (
            <div className="mt-3 text-[13.5px]" data-testid="telco-decided">
              <p className="font-semibold">{done.action}</p>
              <p className="mt-1"><span className={`chip ${done.agreed ? "chip-good" : "chip-warn"}`}>{done.agreed ? "Agreed with the AI" : "Overruled the AI"}</span> <span className="muted">{done.reason}{done.note ? `: ${done.note}` : ""}</span></p>
              <p className="mt-1 muted">{done.by} · {when(done.at)}{done.second ? ` · signed off by ${done.second}` : ""}</p>
              {done.reported.length > 0 && <p className="mt-2 text-[var(--phone)]">Sent to DoT with the decision: {done.reported.length} linked number{done.reported.length > 1 ? "s" : ""} now rated High for banks. The written report below is separate: it goes only when {lead ? "Imran signs" : "you sign"} it.</p>}
              <div className="mt-3 border-t border-[var(--line)] pt-3">
                <p className="label">What the records hold</p>
                <ul className="mt-1.5 space-y-1.5" data-testid="telco-facts">
                  {a.facts.map((f) => <li key={f} className="flex gap-2"><span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[var(--muted)]" />{f}</li>)}
                </ul>
                {a.clash && (
                  <p className="mt-3 flex gap-2 rounded-xl bg-[var(--warn-tint)] px-3 py-2 text-[13.5px] text-[var(--warn)]" data-testid="telco-clash">
                    <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden /><span><b>What the records show against the scorecard:</b> {a.clash}</span>
                  </p>
                )}
              </div>
            </div>
          ) : lead ? <p>Imran records the decision.</p> : !trace ? (
            <div className="mt-3" data-testid="decide-locked">
              <p className="text-[13.5px]"><Lock size={13} className="mr-1 inline" aria-hidden />Your options open once you save a trace in the workbench with the clues each one needs:</p>
              <ul className="mt-2 space-y-1.5 text-[13.5px]">
                {(needs ?? []).map((x) => (
                  <li key={x.action} data-testid={`opt-${x.action}`} data-ready="no" className="flex items-start gap-2.5 rounded-xl px-2.5 py-2 opacity-70">
                    <input type="radio" disabled className="mt-1" aria-label={labels[x.action]} />
                    <span><span className="font-medium">{labels[x.action]}</span><Steps x={x} alert={a.id} prefix="Needs" /></span>
                  </li>
                ))}
              </ul>
              <button type="button" disabled className="btn btn-phone mt-2" data-testid="telco-decide-off">Record decision</button>
              <span className="ml-2 text-[12.5px] muted">Opens when your saved trace supports an option.</span>
            </div>
          ) : (
            <DecideForm suggest={a.ai.suggest} alert={a.id} options={a.options} trace={trace} labels={labels} reasons={reasons} blasts={blasts} peers={peers}
              ceirOffer={a.options.includes("BAR_IMEI")} linked={linked} reportable={a.reportable} Steps={Steps} BlastLine={BlastLine} />
          )}
        </section>

        {trace && <TelcoGroup alert={a.id} groups={groups} log={groupLog} shops={shops} labels={groupLabels} />}

        {done && (
        <section className="card p-5" data-testid="trace">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2>The whole picture</h2>
              <p className="mt-0.5 text-[13.5px] muted">After the decision: everything the records link to this {a.kind === "IMEI" ? "handset" : "number"}, to check your trace against.</p>
            </div>
            {step === 0 ? (
              <button type="button" className="btn btn-ghost" onClick={() => setStep(1)} data-testid="replay-trace"><Play size={14} aria-hidden />Replay</button>
            ) : finished ? (
              <span className="chip chip-good" data-testid="trace-done"><Check size={13} aria-hidden />Replayed</span>
            ) : (
              <span className="flex items-center gap-2 text-[13px] muted"><span className="spinner" />Replaying…</span>
            )}
          </div>
          <div className="thread mt-4"><div className="thread-fill" style={{ width: `${(step / STEPS) * 100}%`, background: "#0d0d0d" }} /></div>
          {step > 0 && <Graph view={view} step={step} />}

          <ol className={`${step === 0 ? "hidden" : ""} mt-4 space-y-1.5 text-[13.5px]`} data-testid="trace-log">
            {view.log.map((line, i) => (
              <li key={i} className={`flex items-start gap-2 transition-all duration-500 ${step > i ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"}`}>
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 bg-[#0d0d0d]" />
                {line}
              </li>
            ))}
          </ol>
        </section>
        )}

        {done && (view.shown.length > 0 || view.cash.length > 0) && (
          <section className={`grid gap-5 transition-opacity duration-700 lg:grid-cols-2 ${step >= 5 ? "opacity-100" : "pointer-events-none opacity-0"}`}>
            {view.shown.length > 0 && (
              <div className="card p-5" data-testid="shown-numbers">
                <h2>Numbers victims saw</h2>
                <p className="mt-0.5 text-[13.5px] muted">The caller faked these. They belong to other people, so Scalpel never blocks them.</p>
                <ul className="mt-3 space-y-2">
                  {view.shown.map((s) => (
                    <li key={s.number} className="flex items-start justify-between gap-3 border-t border-[var(--line)] pt-2 text-[13.5px] first:border-0 first:pt-0">
                      <span><span className="mono font-semibold">{s.number}</span><span className="block muted">{s.kind === "protected" ? s.owner : `belongs to ${s.owner}`} · shown in {s.calls} call{s.calls > 1 ? "s" : ""}</span></span>
                      <span className="chip chip-grey shrink-0"><PhoneOff size={12} aria-hidden />Never block</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {view.cash.length > 0 && (
              <div className={`card p-5 transition-opacity duration-700 ${step >= 6 ? "opacity-100" : "opacity-0"}`} data-testid="call-to-cash">
                <h2>From the call to the payment</h2>
                <p className="mt-0.5 text-[13.5px] muted">Each victim paid soon after the call ended. This is what links the phone to the money.</p>
                <ul className="mt-3 space-y-2.5">
                  {view.cash.map((c) => (
                    <li key={c.who} className="text-[13.5px]">
                      <div className="flex items-baseline justify-between gap-3"><span className="font-medium">{c.who}</span><span className="money">{inr(c.amount)}</span></div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[12.5px] muted">
                        <span className="whitespace-nowrap">ended {when(c.at)}</span>
                        <span className="h-px flex-1 bg-[var(--phone)] opacity-40" />
                        <span className="whitespace-nowrap font-medium text-[var(--fg)]">{c.mins === 0 ? "during the call" : `${c.mins} min`}</span>
                        <span className="h-px flex-1 bg-[var(--accent)] opacity-40" />
                        <span className="whitespace-nowrap">paid {when(c.paidAt)} · {c.caseId ?? ""}</span>
                      </div>
                    </li>
                  ))}
                </ul>
                {view.totals.medianMins !== null && <p className="mt-3 text-[13px]">Half of the {view.totals.people} victims paid within <b>{view.totals.medianMins} minutes</b>. {inr(view.totals.paid)} lost in all.</p>}
              </div>
            )}
          </section>
        )}
      </div>

      <aside className="min-w-0 space-y-5 xl:sticky xl:top-24">
        {!trace ? (
          <section className="card p-5 text-[13.5px]" data-testid="ai-locked">
            <h2>Network counters and Telco-A&apos;s AI</h2>
            <p className="mt-2 muted"><Lock size={13} className="mr-1 inline" aria-hidden />They open once you have saved a trace, so your first read of the records is your own.</p>
          </section>
        ) : <>
        <section className="card p-5" data-testid="signals">
          <h2>Network counters</h2>
          <p className="mt-1 text-[12.5px] muted">Raw counts from the switch. What they mean for this alert is your call.</p>
          <ul className="mt-3 space-y-3">
            {a.gauges.map((g, i) => (
              <li key={g.label} data-testid="gauge">
                <div className="flex items-baseline justify-between gap-3 text-[13.5px]"><span>{g.label}</span><span className="font-medium">{g.text}</span></div>
                <div className="thread mt-1.5" style={{ height: 5 }}>
                  <div className="thread-fill" style={{ width: `${g.level * 100}%`, transitionDelay: `${i * 120}ms`, background: "var(--phone)" }} />
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="card p-5" data-testid="telco-ai">
          <div className="flex items-baseline justify-between gap-3">
            <h2>Telco-A&apos;s AI suggests</h2>
            <span className="money text-[15px]" title="0.25 plus 0.75 times the weights that fired, at most 0.97">scorecard {Math.round(a.ai.confidence * 100)}/100</span>
          </div>
          <p className="mt-1 text-[17px] font-semibold">{labels[a.ai.suggest]}</p>
          <ul className="mt-2 space-y-1 text-[13px]" data-testid="telco-why">
            {a.ai.why.map((w) => (
              <li key={w.clue} className="grid grid-cols-[1fr_90px] items-center gap-3">
                <span>{w.clue}</span>
                <span className="h-2 rounded-full bg-[var(--line)]"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, (w.push / 0.3) * 100)}%`, background: "var(--phone)" }} /></span>
              </li>
            ))}
          </ul>
          {a.ai.why[0] && <p className="mt-2 text-[12.5px]" data-testid="telco-what-if">Without &ldquo;{a.ai.why[0].clue}&rdquo; the scorecard would be {Math.round(Math.min(0.97, 0.25 + 0.75 * a.ai.why.slice(1).reduce((t, w) => t + w.push, 0)) * 100)}/100.{a.ai.why.length === 1 ? " Nothing else fired." : ""}</p>}
          <p className="mt-2 text-[12.5px] muted">It reads network counters only. It does not see company registrations, police letters or who owned the number before. That part is your trace.</p>
        </section>
        </>}

        {a.cases.length > 0 && a.calls.length > 0 && (
          <section className="card p-5" data-testid="police-panel">
            <h2 className="flex items-center gap-2"><ShieldAlert size={17} className="text-[var(--phone)]" aria-hidden />Police packet</h2>
            <p className="mt-1 text-[13.5px] muted">The {a.calls.length} call records, for the investigating officer on {a.cases.join(", ")} only. The bank never receives them.</p>
            {packetAt ? <p className="mt-3 chip chip-good" data-testid="packet-done">Prepared {when(packetAt)}</p>
              : lead ? <p>Imran prepares the police packet.</p> : trace ? <ActForm action={policePacketAction} hidden={{ alert: a.id }} label="Prepare for police" variant="ghost" size="sm" testid="police-packet" className="mt-3" />
              : <p className="mt-3 text-[13px] muted"><Lock size={13} className="mr-1 inline" aria-hidden />After you save a trace.</p>}
          </section>
        )}
        <p className="text-[12px] muted">Clock {when(now)}</p>
      </aside>
    </div>
  );
}

function Steps({ x, alert, prefix }: { x: TraceSummary["actions"][number]; alert: string; prefix: string }) {
  if (!x.steps?.length) return <span className="mt-0.5 block text-[12px] muted">{prefix}: {x.missing.join("; ")}</span>;
  return (
    <span className="mt-0.5 block text-[12px] muted">{prefix}:{" "}
      {x.steps.map((st, i) => (
        <span key={st.text}>{i > 0 && "; "}{st.text} <Link href={`/telco/work?alert=${alert}&tool=${st.tool}&q=${encodeURIComponent(st.q)}`} className="link whitespace-nowrap font-medium text-[var(--phone)]" data-testid={`find-${x.action}`}>Find it</Link></span>
      ))}
    </span>
  );
}

function BlastLine({ b, action }: { b?: BlastView; action: TAction }) {
  if (!b) return null;
  return (
    <span className={`mt-1 block rounded-lg px-2 py-1 text-[12px] ${b.genuine ? "bg-[var(--warn-tint)] text-[var(--warn)]" : "bg-white/60 muted"}`} data-testid={`blast-${action}`} data-genuine={b.genuine}>
      <b>Who else gets cut off:</b> {b.lines.join(" ")}
    </span>
  );
}

/** Four columns joined by threads. Columns appear as the trace reaches them. */
export function Graph({ view, step, out, glow, mark, onPick, calm, next }: { view: TraceView; step: number; out?: Set<string>;
  /** Money paths shine and flow toward the bank (the AI's analysis graph). */
  glow?: boolean;
  /** People to point out: the AI's doubts (yellow) and the links to check (dashed). */
  mark?: Record<string, "doubt" | "spot" | "done">;
  /** A click on a person in the graph. */
  onPick?: (id: string) => void;
  /** Work map: neutral boxes and grey lines, so only the marks stand out. */
  calm?: boolean;
  /** The person to work next (drawn in ink, tagged NEXT). */
  next?: string | null }) {
  const cols: { title: string; nodes: TNode[]; more: number; at: number }[] = [
    { title: "SIMs", nodes: view.sims, more: view.simsMore, at: 2 },
    { title: "People called", nodes: view.people, more: view.peopleMore, at: 4 },
    ...(view.bank.length ? [{ title: "At the bank", nodes: view.bank, more: 0, at: 6 }] : []),
  ];
  const ROW = 50, TOP = 34, W = 980;
  const rows = Math.max(1, ...cols.map((c) => c.nodes.length + (c.more ? 1 : 0)));
  const H = TOP + rows * ROW + 6;
  const xs = [20, 230, 520, 800].slice(0, cols.length + 1);
  const NW = [180, 230, 250, 170];
  const y = (i: number, n: number) => TOP + (rows - n) * ROW / 2 + i * ROW;
  const pos = new Map<string, { x: number; y: number; w: number }>();
  cols.forEach((c, ci) => { const n = c.nodes.length + (c.more ? 1 : 0); c.nodes.forEach((nd, i) => pos.set(nd.id, { x: xs[ci + 1]!, y: y(i, n), w: NW[ci + 1]! })); });
  const dev = { x: xs[0]!, y: y(0, 1), w: NW[0]! };
  const tone = (t: TNode["tone"]) => calm ? "#bdbdbd" : t === "victim" ? "var(--bad)" : t === "bank" ? "var(--accent)" : t === "forward" ? "var(--warn)" : t === "customer" ? "var(--good)" : "var(--phone)";
  return (
    <div className="mt-4 overflow-x-auto" data-testid="trace-graph">
      <svg viewBox={`0 0 ${W} ${H}`} className="min-w-[760px]" role="img" aria-label="Trace from the handset to its SIMs, the people called and the bank complaints">
        <defs>
          <filter id="money-glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.4" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        </defs>
        {cols.map((c, ci) => <text key={c.title} x={xs[ci + 1]} y={14} fontSize={12} fill="var(--muted)" opacity={step >= c.at ? 1 : 0} style={{ transition: "opacity .4s" }} fontFamily="var(--font-mono)" letterSpacing=".06em">{c.title.toUpperCase()}</text>)}
        <text x={xs[0]} y={14} fontSize={12} fill="var(--muted)" opacity={step >= 1 ? 1 : 0} fontFamily="var(--font-mono)" letterSpacing=".06em">DEVICE</text>
        {/* device → SIMs */}
        {view.sims.map((s, i) => { const p = pos.get(s.id)!; return <path key={s.id} d={curve(dev.x + dev.w, dev.y + 18, p.x, p.y + 18)} fill="none" stroke="var(--phone)" strokeWidth={1.3} opacity={step >= 2 ? 0.45 : 0} style={{ transition: `opacity .5s ${i * 60}ms` }} />; })}
        {view.edges.map(([f, t], i) => {
          const a = pos.get(f), b = pos.get(t);
          if (!a || !b) return null;
          const late = t.startsWith("b:");
          const cut = out?.has(f) || out?.has(t);
          const hot = calm && next === t;
          return <path key={i} d={curve(a.x + a.w, a.y + 18, b.x, b.y + 18)} fill="none" stroke={calm ? (hot ? "var(--fg)" : "#d6d6d6") : cut ? "#bbb" : late ? "var(--accent)" : "var(--bad)"} strokeDasharray={cut ? "4 4" : undefined} strokeWidth={glow && !cut ? 1.8 : 1.2} opacity={step >= (late ? 6 : 4) ? (calm ? (hot ? 0.9 : 1) : cut ? 0.6 : glow ? 0.85 : 0.4) : 0}
            className={glow && !cut ? "flow" : undefined} filter={glow && !cut ? "url(#money-glow)" : undefined} style={{ transition: `opacity .6s ${i * 40}ms` }} />;
        })}
        <Node x={dev.x} y={dev.y} w={dev.w} label={view.device.label} sub={view.device.sub} color={calm ? "var(--fg)" : "var(--phone)"} on={step >= 1} strong calm={calm} />
        {cols.map((c, ci) => {
          const n = c.nodes.length + (c.more ? 1 : 0);
          return (
            <g key={c.title}>
              {c.nodes.map((nd, i) => <Node key={nd.id} x={xs[ci + 1]!} y={y(i, n)} w={NW[ci + 1]!} label={nd.label} sub={out?.has(nd.id) ? "ruled out" : nd.sub} color={out?.has(nd.id) ? "#bbb" : tone(nd.tone)} on={step >= c.at} delay={i * 70} struck={out?.has(nd.id)}
                mark={mark?.[nd.id]} onPick={onPick && mark?.[nd.id] ? () => onPick(nd.id) : undefined} calm={calm} next={next === nd.id} />)}
              {c.more > 0 && <text x={xs[ci + 1]! + 10} y={y(c.nodes.length, n) + 22} fontSize={12} fill="var(--muted)" opacity={step >= c.at ? 1 : 0} style={{ transition: "opacity .4s" }}>+ {c.more} more</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function Node({ x, y, w, label, sub, color, on, delay = 0, strong, struck, mark, onPick, calm, next }: { x: number; y: number; w: number; label: string; sub: string; color: string; on: boolean; delay?: number; strong?: boolean; struck?: boolean; mark?: "doubt" | "spot" | "done"; onPick?: () => void; calm?: boolean; next?: boolean }) {
  const still = useStill();
  // Waiting nodes stay readable (grey edge); when the trace reaches them they spring in with their colour.
  return (
    <motion.g initial={false} animate={{ opacity: on ? 1 : 0, scale: on ? 1 : 0.9, x: on ? 0 : -12, y: on ? 0 : 10 }} transition={still ? {duration:0} : { type: "spring", stiffness: 420, damping: 26, delay: on ? delay / 1000 : 0 }} style={{ transformOrigin: `${x + w / 2}px ${y + 19}px` }}>
      {!calm && mark && on && <rect x={x - 4} y={y - 4} width={w + 8} height={46} fill={mark === "doubt" ? "var(--hi, #ffe14d)" : "none"} opacity={mark === "doubt" ? 0.55 : 1} stroke={mark === "done" ? "var(--good)" : "var(--fg)"} strokeWidth={1.2} strokeDasharray={mark === "spot" ? "4 3" : undefined} data-mark={mark} />}
      <rect x={x} y={y} width={w} height={38} rx={calm ? 0 : 4} fill="#fff" stroke={on ? (calm && (mark === "doubt" || mark === "spot") ? "var(--fg)" : color) : "#d4d4d4"} strokeWidth={next ? 2.4 : calm && (mark === "doubt" || mark === "spot") ? 1.4 : on && strong ? 1.6 : 1} onClick={onPick} style={onPick ? { cursor: "pointer" } : undefined} data-mark={calm ? mark : undefined} data-next={next ? "yes" : undefined} />
      {!calm && <rect x={x} y={y + 8} width={3} height={22} fill={on ? color : "#c8c8c8"} />}
      {calm && mark && on && (() => {
        // One tag per person, top right: what to do with it, or that it's done.
        const t = mark === "done" ? "✓ DONE" : next ? (mark === "doubt" ? "NEXT · DOUBT" : "NEXT · CHECK") : mark === "doubt" ? "DOUBT" : "CHECK";
        const tw = t.length * 6.4 + 10;
        return <g onClick={onPick} style={onPick ? { cursor: "pointer" } : undefined} data-testid="map-tag">
          <rect x={x + w - tw - 4} y={y + 4} width={tw} height={14} fill={mark === "done" ? "#fff" : next ? "var(--fg)" : "#fbf1c7"} stroke={mark === "done" ? "none" : next ? "var(--fg)" : "#cdb45c"} strokeWidth={0.8} />
          <text x={x + w - tw + 1} y={y + 14.5} fontSize={9.5} fontFamily="var(--font-mono)" letterSpacing=".04em" fill={mark === "done" ? "var(--good)" : next ? "#fff" : "var(--fg)"}>{t}</text>
        </g>;
      })()}
      <text x={x + 11} y={y + 16} fontSize={12.5} fontWeight={600} fill={struck ? "var(--muted)" : "var(--fg)"} textDecoration={struck ? "line-through" : undefined} fontFamily={label.startsWith("+") || /^\d/.test(label) ? "var(--font-mono)" : undefined}>{clip(label, Math.floor((calm && mark ? w - 90 : w) / 7.4))}</text>
      <text x={x + 11} y={y + 31} fontSize={11} fill="var(--muted)">{clip(sub, Math.floor(w / 6))}</text>
    </motion.g>
  );
}
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const curve = (x1: number, y1: number, x2: number, y2: number) => { const m = (x1 + x2) / 2; return `M${x1},${y1} C${m},${y1} ${m},${y2} ${x2},${y2}`; };
