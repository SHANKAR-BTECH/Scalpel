"use client";
/** Under "More tools" on an alert: the trace he builds by hand in the workbench, what it shows, the network counters and
 *  the AI's scorecard. He decides in "Your call" (AlertDesk); once decided, the record and the whole picture show here.
 *  Graph is the network drawing used on the alert, in the full-size panel and here. */
import Link from "next/link";
import { Check, Lock, PhoneOff, ShieldAlert, TriangleAlert, Wrench } from "lucide-react";
import type { Alert, TAction, TraceView, TNode } from "@/lib/server/telco";
import { ActForm } from "./ActForm";
import { policePacketAction } from "@/app/actions";
import type { PinMeaning } from "@/lib/server/tracecheck";
import { count, clipKeepMoney, inr, when } from "@/lib/format";
import { TelcoGroup, type GroupView, type GroupLogView, type ShopView } from "./TelcoGroup";

export interface DoneView { action: string; agreed: boolean; lighter?: boolean; reason: string; note: string; by: string; at: number; reported: string[]; second?: string | null }
export interface TraceSummary {
  version: number; by: string; at: number; pins: number; shows: string[]; offAlert: string[]; empty: string[]; meanings: PinMeaning[];
  actions: { action: TAction; label: string; ready: boolean; missing: string[]; steps?: { text: string; tool: string; q: string }[] }[];
}
export function NumberTrace({ lead = false, a, view, labels, done, packetAt, now, trace, groups = [], groupLog = [], shops = [], groupLabels = {} }: {
  lead?: boolean; a: Alert; view: TraceView; labels: Record<TAction, string>;
  done: DoneView | null; packetAt: number | null; now: number; trace: TraceSummary | null;
  groups?: GroupView[]; groupLog?: GroupLogView[]; shops?: ShopView[]; groupLabels?: Record<string, string>;
}) {
  const bench = `/telco/work?alert=${a.id}`;

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_330px] 2xl:grid-cols-[minmax(0,1fr)_400px]">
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

        {done && (
        <section className="card p-5" data-testid="telco-decide-panel">
          <h2>Decision</h2>
            <div className="mt-3 text-[13.5px]" data-testid="telco-decided">
              <p className="font-semibold">{done.action}</p>
              <p className="mt-1"><span className={`chip ${done.agreed || done.lighter ? "chip-good" : "chip-warn"}`}>{done.agreed ? "Agreed with the AI" : done.lighter ? "Lighter step than the AI" : "Overruled the AI"}</span> <span className="muted">{done.reason}{done.note ? `: ${done.note}` : ""}</span></p>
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
        </section>
        )}

        {trace && <TelcoGroup alert={a.id} groups={groups} log={groupLog} shops={shops} labels={groupLabels} />}

        {done && (
        <section className="card p-5" data-testid="trace">
          <h2>The whole picture</h2>
          <p className="mt-0.5 text-[13.5px] muted">Everything the records link to this {a.kind === "IMEI" ? "handset" : "number"}.</p>
          <Graph view={view} />
          <ol className="mt-4 list-disc space-y-1.5 pl-5 text-[13.5px]" data-testid="trace-log">
            {view.log.map((line) => <li key={line}>{line}</li>)}
          </ol>
        </section>
        )}

        {done && (view.shown.length > 0 || view.cash.length > 0) && (
          <section className="grid gap-5 lg:grid-cols-2">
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
              <div className="card p-5" data-testid="call-to-cash">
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
                {view.totals.medianMins !== null && <p className="mt-3 text-[13px]">Half of the {count(view.totals.people, "victims")} paid within <b>{view.totals.medianMins} minutes</b>. {inr(view.totals.paid)} lost in all.</p>}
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
            <p className="mt-1 text-[13.5px] muted">The {count(a.calls.length, "call records")}, for the investigating officer on {a.cases.join(", ")} only. The bank never receives them.</p>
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

const NODE_H = 42, NODE_ROW = 52;
type Mark = "doubt" | "spot" | "done";
const STRIPE: Record<TNode["tone"], { ink: string; says: string }> = {
  sim: { ink: "var(--phone)", says: "SIM or line" }, victim: { ink: "var(--bad)", says: "Person who paid or was called" }, customer: { ink: "var(--good)", says: "Ordinary customer" },
  forward: { ink: "var(--warn)", says: "Number calls are forwarded to" }, bank: { ink: "var(--fg)", says: "Complaint at the bank" },
};
const TAG: Record<Mark, { text: string; says: string; fill: string; ink: string }> = {
  spot: { text: "CHECK", says: "in the sample you check", fill: "#fff", ink: "var(--fg)" },
  doubt: { text: "YOU DECIDE", says: "the AI left it to you", fill: "var(--hi, #ffe14d)", ink: "var(--fg)" },
  done: { text: "DONE", says: "you answered it", fill: "var(--good-tint)", ink: "var(--good)" },
};

/** The network, left to right: the device, its SIMs, the people called, the bank complaints. Every box carries a stripe
 *  for what it is, every line an arrow, and the key under the picture names them. */
export function Graph({ view, out, mark, onPick }: { view: TraceView; out?: Set<string>;
  /** People with a row in his check: still to check, left to him, or done. */
  mark?: Record<string, Mark>;
  /** A click on a person with a row. */
  onPick?: (id: string) => void }) {
  const cols: { title: string; nodes: TNode[]; more: number; w: number }[] = [
    { title: "SIMs", nodes: view.sims, more: view.simsMore, w: 206 },
    { title: "People called", nodes: view.people, more: view.peopleMore, w: 290 },
    ...(view.bank.length ? [{ title: "At the bank", nodes: view.bank, more: 0, w: 170 }] : []),
  ];
  const DEV = 190, GAP = 44, TOP = 26;
  let left = DEV;
  const xs = cols.map((c) => { const x = left + GAP; left = x + c.w; return x; });
  const W = left, size = (c: (typeof cols)[number]) => c.nodes.length + (c.more ? 1 : 0);
  const rows = Math.max(1, ...cols.map(size));
  const H = TOP + rows * NODE_ROW;
  const y = (i: number, n: number) => TOP + ((rows - n) * NODE_ROW) / 2 + i * NODE_ROW;
  const pos = new Map<string, { x: number; y: number; w: number }>();
  cols.forEach((c, ci) => c.nodes.forEach((n, i) => pos.set(n.id, { x: xs[ci]!, y: y(i, size(c)), w: c.w })));
  const devY = y(0, 1), mid = NODE_H / 2;
  const curve = (x1: number, y1: number, x2: number, y2: number) => { const m = (x1 + x2) / 2; return `M${x1},${y1} C${m},${y1} ${m},${y2} ${x2 - 2},${y2}`; };
  const cutOff = (id: string) => Boolean(out?.has(id));
  const edges = view.edges.map(([f, t]) => ({ f, t, a: pos.get(f), b: pos.get(t), kind: cutOff(f) || cutOff(t) ? "out" as const : t.startsWith("b:") ? "bank" as const : "call" as const })).filter((e) => e.a && e.b && e.b.x > e.a.x);
  const INKS = { sim: "var(--phone)", call: "#8b919b", bank: "var(--fg)", out: "#b8bcc4" } as const;
  const tones = [...new Set(cols.flatMap((c) => c.nodes.filter((n) => !cutOff(n.id)).map((n) => n.tone)))];
  const marks = (Object.keys(TAG) as Mark[]).filter((m) => mark && view.people.some((n) => mark[n.id] === m));
  const line = (k: keyof typeof INKS, text: string) => <li key={k} className="inline-flex items-center gap-1.5"><svg width="28" height="10" aria-hidden><line x1="0" y1="5" x2="22" y2="5" stroke={INKS[k]} strokeWidth="1.8" strokeDasharray={k === "out" ? "4 3" : undefined} /><path d="M20,1 L28,5 L20,9 Z" fill={INKS[k]} /></svg>{text}</li>;
  const fit = (t: string, px: number, per: number) => clipKeepMoney(t, Math.floor(px / per));
  return (
    <div className="mt-4" data-testid="trace-graph">
      <div className="overflow-x-auto">
        <svg viewBox={`-1 0 ${W + 2} ${H}`} className="w-full" style={{ minWidth: Math.min(W, 740), maxWidth: W * 1.12 }} role="img" aria-label="Trace from the handset to its SIMs, the people called and the bank complaints">
          <defs>{(Object.keys(INKS) as (keyof typeof INKS)[]).map((k) => <marker key={k} id={`net-${k}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill={INKS[k]} /></marker>)}</defs>
          {[/^\+/.test(view.device.label) ? "Line" : "Device", ...cols.map((c) => c.title)].map((t, i) => <text key={t} x={i ? xs[i - 1] : 0} y={13} fontSize="10.5" fontWeight="700" letterSpacing="0.05em" fill="var(--muted)">{t.toUpperCase()}</text>)}
          {view.sims.map((n) => { const p = pos.get(n.id)!; return <path key={n.id} d={curve(DEV, devY + mid, p.x, p.y + mid)} fill="none" stroke={INKS.sim} strokeWidth="1.3" opacity=".7" markerEnd="url(#net-sim)" />; })}
          {edges.map((e) => <path key={`${e.f}>${e.t}`} d={curve(e.a!.x + e.a!.w, e.a!.y + mid, e.b!.x, e.b!.y + mid)} fill="none" stroke={INKS[e.kind]} strokeWidth="1.3" strokeDasharray={e.kind === "out" ? "4 4" : undefined} opacity={e.kind === "call" ? 0.75 : 1} markerEnd={`url(#net-${e.kind})`} />)}
          <g>
            <rect x="0" y={devY} width={DEV} height={NODE_H} fill="#fff" stroke="var(--fg)" strokeWidth="1.6" />
            <text x="12" y={devY + 18} fontSize="12.5" fontWeight="600" fill="var(--fg)">{fit(view.device.label, DEV - 20, 6.9)}</text>
            <text x="12" y={devY + 33} fontSize="11" fill="var(--muted)">{fit(view.device.sub.split(": ")[0]!, DEV - 20, 5.4)}</text>
            <title>{`${view.device.label} · ${view.device.sub}`}</title>
          </g>
          {cols.map((c, ci) => (
            <g key={c.title}>
              {c.nodes.map((n, i) => {
                const gone = cutOff(n.id), m = mark?.[n.id], tag = m && TAG[m], tw = tag ? tag.text.length * 6.1 + 10 : 0;
                const go = m && onPick ? () => onPick(n.id) : undefined;
                return (
                  <g key={n.id} transform={`translate(${xs[ci]},${y(i, size(c))})`} onClick={go} style={go ? { cursor: "pointer" } : undefined} data-mark={m} data-out={gone ? "yes" : undefined}>
                    <rect width={c.w} height={NODE_H} fill="#fff" stroke={m === "doubt" ? "var(--fg)" : "var(--line-strong)"} strokeWidth={m === "doubt" ? 1.5 : 1} strokeDasharray={gone ? "4 3" : undefined} />
                    <rect width="4" height={NODE_H} fill={gone ? INKS.out : STRIPE[n.tone].ink} />
                    <text x="12" y="18" fontSize="12.5" fontWeight="600" fill={gone ? "var(--muted)" : "var(--fg)"} textDecoration={gone ? "line-through" : undefined}>{fit(n.label, c.w - 20 - (tw ? tw + 6 : 0), 7.1)}</text>
                    <text x="12" y="33" fontSize="11" fill="var(--muted)">{fit(gone ? "ruled out" : n.sub, c.w - 20, 5.4)}</text>
                    {tag && <g data-testid="map-tag"><rect x={c.w - tw - 5} y="5" width={tw} height="15" fill={tag.fill} stroke={m === "done" ? "none" : "var(--fg)"} strokeWidth=".8" /><text x={c.w - tw} y="16" fontSize="9.5" fontFamily="var(--font-mono)" fill={tag.ink}>{tag.text}</text></g>}
                    <title>{`${n.label} · ${gone ? "ruled out" : n.sub}`}</title>
                  </g>
                );
              })}
              {c.more > 0 && <text x={xs[ci]! + 12} y={y(c.nodes.length, size(c)) + 25} fontSize="12" fill="var(--muted)">+ {c.more} more</text>}
            </g>
          ))}
        </svg>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-[12.5px] muted" data-testid="graph-key">
        {view.sims.length > 0 && line("sim", /^\+/.test(view.device.label) ? "SIM on the line" : "SIM in the device")}
        {edges.some((e) => e.kind === "call") && line("call", "Call")}
        {edges.some((e) => e.kind === "bank") && line("bank", "Payment reported to the bank")}
        {edges.some((e) => e.kind === "out") && line("out", "Ruled out by you")}
        {tones.map((t) => <li key={t} className="inline-flex items-center gap-1.5"><svg width="20" height="14" aria-hidden><rect x=".5" y=".5" width="19" height="13" fill="#fff" stroke="var(--line-strong)" /><rect width="4" height="14" fill={STRIPE[t].ink} /></svg>{STRIPE[t].says}</li>)}
        {marks.map((m) => <li key={m} className="inline-flex items-center gap-1.5"><span className="mono px-1 text-[10.5px]" style={{ background: TAG[m].fill, color: TAG[m].ink, outline: m === "done" ? undefined : "1px solid var(--fg)" }}>{TAG[m].text}</span>{TAG[m].says}</li>)}
      </ul>
    </div>
  );
}
