"use client";
/** The traced case, with Scalpel as a co-worker. The network graph is the centre: she can click any arrow between
 *  two accounts and rule it "not scam money", or click an account to open it. Below it, "Who holds the money?"
 *  (HolderWork) is where she makes and signs her calls, then sends the plan to Vikram. */
import { useEffect, useState } from "react";
import type { Graph } from "@/lib/server/graph";
import type { Choice } from "@/lib/server/judge";
import type { DraftRow } from "@/lib/server/coworker";
import { useStill } from "./useStill";
import { TrailGraph } from "./TrailGraph";
import { SentBack } from "./SentBack";
import { HolderWork, LastLine, useLast } from "./HolderWork";
import { ActForm } from "./ActForm";
import { cutArrowAction } from "@/app/actions";
import { inr, inrShort, count } from "@/lib/format";
import { Scissors, X } from "lucide-react";

export interface DoneItem { id: string; name: string; choice: Choice; agreed: boolean; status: string; changed: boolean }
export interface PhoneHelp { device: string; victims: number; calls: number; band: string }
export interface LiveStats { ms: number; txnsRead: number; payments: number; moves: number; hops: number; exits: number; reached: number; cleared: number; leftOut: number; movedOut: number; catchable: number;
  /** Accounts holding under Rs 1,000 of it (too small to hold), and the figures with her mule calls. */
  small?: number; withCalls?: { here: number; gone: number } | null }
export interface CutView { from: string; to: string; fromName: string; toName: string; reason: string }
interface TraceInfo { ms: number; txnsRead: number; flows: number; hops: { hop: number; accounts: number; money: number }[]; movedOut: number; catchable: number }

const PACE = 1100;
const CHOICE: Record<Choice, string> = { HOLD: "Hold", NO_HOLD: "Don't hold, watch", SEND_BACK: "Send back to police" };
export function CaseWork({ caseId, graph, trail, rows, done, canDecide, phone, stats, cuts, names, now, whose }: {
  /** The officer's name when someone else is looking (two-person screens say who did what). */
  whose?: string;
  now: number; caseId: string; graph: Graph; trail: { version: number; source: string; by: string } | null; rows: DraftRow[]; done: DoneItem[]; canDecide: boolean;
  phone: PhoneHelp | null; stats: LiveStats | null; cuts: CutView[]; names: Record<string, string>;
}) {
  const still = useStill();
  const last = useLast();
  const [info, setInfo] = useState<TraceInfo | null>(null);
  const [reveal, setReveal] = useState<number | undefined>(undefined);
  const [playing, setPlaying] = useState(false);
  const [pick, setPick] = useState<{ from: string; to: string; amount: number } | null>(null);
  // The account whose panel is open below (clicked in the groups or on the graph).
  const [focus, setFocus] = useState<string | null>(null);
  // Arrows can be ruled out (or put back) only until the plan is sent: after that the trail is fixed.
  const canCut = trail?.source === "scalpel" && canDecide && done.length === 0 && !rows.some((r) => r.returned);
  const key = trail ? `scalpel-traced:${caseId}` : "";

  const play = async () => {
    setPlaying(true); setReveal(0); setInfo(null);
    try {
      const r = await fetch(`/api/trace/${caseId}`, { cache: "no-store" });
      if (r.ok) setInfo(await r.json()); else setPlaying(false);
    } catch { setPlaying(false); setReveal(undefined); }
  };
  // The first time she sees the trace, it plays; after that the graph is drawn in full (Replay plays it again).
  useEffect(() => {
    if (!trail || trail.source !== "scalpel") return;
    let seen = false;
    try { seen = localStorage.getItem(key) === "1"; localStorage.setItem(key, "1"); } catch { /* private mode: just play */ }
    if (!seen) void play();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (!playing || !info || reveal === undefined) return;
    if (still) { setReveal(graph.cols.length - 1); setPlaying(false); return; }
    if (reveal >= graph.cols.length - 1) { const t = setTimeout(() => setPlaying(false), PACE); return () => clearTimeout(t); }
    const t = setTimeout(() => setReveal((x) => (x ?? 0) + 1), PACE);
    return () => clearTimeout(t);
  }, [playing, info, reveal, graph.cols.length, still]);

  if (!trail) return null;
  const shown = reveal !== undefined ? info ? reveal : 0 : undefined;
  const hopsShown = info && reveal !== undefined ? info.hops.filter((h) => h.hop + 1 <= reveal) : [];
  const scalpel = trail.source === "scalpel";
  return (
    <div className="space-y-5">
      <section className="card p-5" data-testid="trace-graph">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="label">Where the money went</p>
            <h2 className="mt-1 flex items-center gap-2">{playing && (info ? <span className="live-dot" /> : <span className="spinner" />)} The trace from the payments {whose ?? "you"} confirmed</h2>
          </div>
          <div className="flex items-center gap-3">
            <p className="text-[13px] muted">{scalpel ? "Scalpel's trace" : whose ? `${whose}'s trail` : "Your hand-built trail"} · version {trail.version}</p>
            {!playing && <button type="button" className="btn btn-sm" onClick={play} data-testid="replay-trace">Replay</button>}
          </div>
        </div>
        <div className="mt-3 grid gap-4 xl:grid-cols-[1fr_320px]">
          <div className="min-w-0">
            <TrailGraph g={graph} reveal={shown} onEdge={canCut ? (e) => setPick(e) : undefined} picked={pick ? `${pick.from}>${pick.to}` : null}
              focus={focus} onNode={canDecide && rows.length ? (id) => { if (rows.some((r) => r.account === id)) { setFocus(id); setTimeout(() => document.querySelector("[data-testid=box-detail]")?.scrollIntoView({ block: "nearest" }), 60); } } : undefined} />
            {canCut && <p className="mt-2 text-[12.5px] muted">Click an account to open it. Click an arrow to rule a payment out as not scam money.</p>}
          </div>
          <div className="space-y-3">
            {pick && canCut && (
              <div className="rounded-2xl border-2 border-[var(--warn)] bg-white p-3 text-[13.5px]" data-testid="cut-panel">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold">{names[pick.from] ?? pick.from} → {names[pick.to] ?? pick.to}</p>
                  <button type="button" aria-label="Close" onClick={() => setPick(null)}><X size={15} aria-hidden /></button>
                </div>
                <p className="mt-1 muted">{inr(pick.amount)} of victims&apos; money moved on along this arrow.</p>
                {cuts.some((c) => c.from === pick.from && c.to === pick.to)
                  ? <p className="mt-2 text-[13px]" data-testid="cut-already">You ruled this out. Put it back below if that was wrong.</p>
                  : <ActForm action={cutArrowAction} hidden={{ case: caseId, from: pick.from, to: pick.to }} label={<span className="inline-flex items-center gap-1.5"><Scissors size={14} aria-hidden />Not scam money</span>} variant="ghost" size="sm" className="mt-2 space-y-2" testid="cut-arrow" onDone={() => setPick(null)}>
                    <input name="reason" className="input" placeholder="Why? e.g. holder sold goods, invoice seen" data-testid="cut-reason" />
                  </ActForm>}
              </div>
            )}
            <ol className="panel space-y-2 p-4 text-[13px]" data-testid="trace-log">
              {stats && <>
                <li>Started from <b>{count(stats.payments, "confirmed payments")}</b>{stats.leftOut ? <> ({stats.leftOut} left out by you)</> : null}.</li>
                <li>Read {stats.txnsRead.toLocaleString("en-IN")} bank payments in <b>{stats.ms} ms</b> and followed the money across {count(stats.hops, "layers")}.</li>
                <li>{count(stats.exits, "times")} money left the bank: <b className="money" data-testid="trace-gone">{inr(stats.movedOut)}</b> gone.</li>
                <li><b className="money" data-testid="trace-here">{inr(stats.catchable)}</b> still here: <b data-testid="trace-accounts">{count(stats.reached, "accounts")}</b> hold {inr(1000_00)} or more{stats.small ? `, ${count(stats.small, "more")} hold less` : ""}.</li>
                {stats.withCalls && <li data-testid="trace-with-calls">With {whose ? `${whose}'s` : "your"} mule calls: <b className="money">{inr(stats.withCalls.here)}</b> still here, <b className="money">{inr(stats.withCalls.gone)}</b> gone.</li>}
                {stats.cleared > 0 && <li>{count(cuts.length, "arrows")} ruled out by you ({count(stats.cleared, "payments")}).</li>}
              </>}
              {playing && !info && <li className="muted">Running the engine…</li>}
              {info && (reveal ?? 99) >= 1 && phone && <li className="pop-in">Telco-A: one {phone.device} called {phone.victims} victims ({phone.calls} calls). Rating shared: <b className="text-[var(--phone)]">{phone.band}</b>.</li>}
              {hopsShown.map((h) => <li key={h.hop} className="pop-in">{h.hop === 4 ? "Layer 4+" : h.hop === 1 ? "First accounts" : `Layer ${h.hop}`}: {h.accounts} accounts, <b className="money">{inrShort(h.money)}</b> still there.</li>)}
            </ol>
            {cuts.length > 0 && (
              <div className="panel p-3 text-[13px]" data-testid="cuts">
                <p className="label">You ruled out</p>
                <ul className="mt-1.5 space-y-2">
                  {cuts.map((c) => (
                    <li key={`${c.from}>${c.to}`}><b>{c.fromName} → {c.toName}</b><span className="block muted">&ldquo;{c.reason}&rdquo;</span>
                      {canCut && <ActForm action={cutArrowAction} hidden={{ case: caseId, from: c.from, to: c.to, undo: "yes", reason: "" }} label="Put it back" variant="ghost" size="sm" className="mt-1" testid="uncut" />}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </section>

      {rows.some((r) => r.returned) && canDecide && <SentBack caseId={caseId} rows={rows.filter((r) => r.returned)} />}
      {rows.length > 0 && canDecide && !rows.some((r) => r.returned) && <HolderWork last={last} caseId={caseId} rows={rows} cuts={cuts} now={now} open={focus} setOpen={(id) => { setFocus(id); if (id) setTimeout(() => document.querySelector("[data-testid=box-detail]")?.scrollIntoView({ block: "nearest" }), 60); }} />}
      {rows.length > 0 && !canDecide && <p className="panel p-4 text-[14px] muted">The fraud officer is reviewing Scalpel&apos;s draft for {count(rows.length, "accounts")}.</p>}
      {rows.length === 0 && done.length > 0 && (
        <div className="panel p-4" data-testid="case-done">
          <p className="font-semibold">Every account on this trail is decided.</p>
          {last && <LastLine last={last} />}
          <p className="mt-1 text-[13.5px] muted">{done.some((x) => x.status === "with supervisor" || x.status === "waiting sign-off") ? "Holds are with the supervisor. " : done.some((x) => x.status === "held") ? "The supervisor has decided the holds. " : ""}Compliance sees Scalpel&apos;s draft next to every final call.</p>
        </div>
      )}
      {rows.length === 0 && done.length === 0 && <p className="panel p-4 text-[14px] muted">This trail doesn&apos;t reach an account with ₹1,000 or more of victims&apos; money.</p>}
      {done.length > 0 && (
        <section data-testid="decided">
          <h2 className="text-[17px]">Decided ({done.length})</h2>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {done.map((x) => (
              <li key={x.id} id={`acct-${x.id}`} data-account={x.id} className="rounded-xl border border-[var(--line-strong)] bg-white p-3 text-[13.5px]">
                <p className="font-semibold">{x.name}</p>
                <p className="muted">{CHOICE[x.choice]}{x.changed ? " · changed Scalpel's draft" : ""}</p>
                <p className="mt-1"><span className={`chip ${x.status === "held" ? "chip-good" : x.status === "with supervisor" ? "chip-warn" : "chip-grey"}`} data-testid={x.status === "held" ? "held-chip" : x.status === "with supervisor" ? "pending-chip" : "decided-chip"}>{x.status}</span></p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

