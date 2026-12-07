"use client";
/** Steps 2 and 3 on a case, with Scalpel as a co-worker.
 *  Step 2: the engine has traced the payments she confirmed. The network graph is the centre; she can click any arrow
 *  between two accounts and rule it "not scam money" with a reason. Scalpel re-runs the trace and the holds change.
 *  Step 3: Scalpel's draft as boxes in three lanes (Hold, Needs you, Don't hold). On a box Scalpel asked her to check
 *  she types the victims' money still here, read off the evidence, before Agree unlocks; changes need her note.
 *  Before sending, Scalpel checks her plan. The decision is hers; the record keeps the draft, her edits and notes. */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Graph } from "@/lib/server/graph";
import type { Choice } from "@/lib/server/judge";
import type { DraftRow } from "@/lib/server/coworker";
import { TrailGraph } from "./TrailGraph";
import { ModelCard, ModelChip } from "./ModelCard";
import { ActForm } from "./ActForm";
import { How } from "./How";
import { cutArrowAction, sendPlanAction } from "@/app/actions";
import { inr, inrShort, when, count } from "@/lib/format";
import { Bot, Eye, Plus, Scissors, Shuffle, X } from "lucide-react";

export interface DoneItem { id: string; name: string; choice: Choice; agreed: boolean; status: string; changed: boolean }
export interface PhoneHelp { device: string; victims: number; calls: number; band: string }
export interface LiveStats { ms: number; txnsRead: number; payments: number; moves: number; hops: number; exits: number; reached: number; cleared: number; leftOut: number; movedOut: number; catchable: number }
export interface CutView { from: string; to: string; fromName: string; toName: string; reason: string }
interface TraceInfo { ms: number; txnsRead: number; flows: number; hops: { hop: number; accounts: number; money: number }[]; movedOut: number; catchable: number }

const PACE = 1100;
const CHOICE: Record<Choice, string> = { HOLD: "Hold", NO_HOLD: "Don't hold, watch", SEND_BACK: "Send back to police" };
const CHANGE = ["My trail shows victims' money here", "Long-standing account with normal history", "Looks like account takeover (SIM swap), not a mule", "Police request can't be used as it is", "Score unclear: hold now, check more", "Phone risk rating disagrees", "Other"];
const KIND: Record<string, string> = { victim: "paid in by the victim", move: "passed on from", salary: "salary from", pension: "pension from" };
const LANES: { id: DraftRow["lane"]; title: string; help: string }[] = [
  { id: "you", title: "Needs you", help: "Scalpel is unsure, or picked one at random. Open each and check the evidence." },
  { id: "hold", title: "Hold", help: "Scalpel is sure: the trace puts victims' money here." },
  { id: "none", title: "Don't hold", help: "Too little victims' money, or the request can't be used." },
];

interface Answer { verdict: "agree" | "change" | ""; reason: string; choice: Choice; amount: string; note: string; typed: string; notes: string[] }
const rupees = (x: string) => Math.round(Number(x.replace(/[₹,\s]/g, "")) * 100) || 0;

export function CaseWork({ caseId, graph, trail, rows, done, canDecide, phone, stats, cuts, names }: {
  caseId: string; graph: Graph; trail: { version: number; source: string; by: string } | null; rows: DraftRow[]; done: DoneItem[]; canDecide: boolean;
  phone: PhoneHelp | null; stats: LiveStats | null; cuts: CutView[]; names: Record<string, string>;
}) {
  const [info, setInfo] = useState<TraceInfo | null>(null);
  const [reveal, setReveal] = useState<number | undefined>(undefined);
  const [playing, setPlaying] = useState(false);
  const [pick, setPick] = useState<{ from: string; to: string; amount: number } | null>(null);
  // Arrows can be ruled out (or put back) only until the plan is sent: after that the trail is fixed.
  const canCut = trail?.source === "scalpel" && canDecide && done.length === 0;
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
    try { seen = sessionStorage.getItem(key) === "1"; sessionStorage.setItem(key, "1"); } catch { /* private mode: just play */ }
    if (!seen) void play();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (!playing || !info || reveal === undefined) return;
    if (reveal >= graph.cols.length - 1) { const t = setTimeout(() => setPlaying(false), PACE); return () => clearTimeout(t); }
    const t = setTimeout(() => setReveal((x) => (x ?? 0) + 1), PACE);
    return () => clearTimeout(t);
  }, [playing, info, reveal, graph.cols.length]);
  useEffect(() => { if (!trail || rows.length === 0) forgetPlans(caseId); }, [caseId, trail, rows.length]);

  if (!trail) return null;
  const shown = reveal !== undefined ? info ? reveal : 0 : undefined;
  const hopsShown = info && reveal !== undefined ? info.hops.filter((h) => h.hop + 1 <= reveal) : [];
  const scalpel = trail.source === "scalpel";
  return (
    <div className="space-y-5">
      <section className="card p-5" data-testid="trace-graph">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="label">Step 3 of 5 · Where the money went</p>
            <h2 className="mt-1 flex items-center gap-2">{playing && (info ? <span className="live-dot" /> : <span className="spinner" />)} The trace from the payments you confirmed</h2>
          </div>
          <div className="flex items-center gap-3">
            <p className="text-[13px] muted">{scalpel ? "Scalpel's trace" : "Your hand-built trail"} · version {trail.version}</p>
            {!playing && <button type="button" className="btn btn-sm" onClick={play} data-testid="replay-trace">Replay</button>}
          </div>
        </div>
        <div className="mt-3 grid gap-4 xl:grid-cols-[1fr_320px]">
          <div className="min-w-0">
            <TrailGraph g={graph} reveal={shown} onEdge={canCut ? (e) => setPick(e) : undefined} picked={pick ? `${pick.from}>${pick.to}` : null} />
            {canCut && <p className="mt-2 text-[12.5px] muted">Click any arrow between two accounts to check that payment. If it wasn&apos;t scam money (a real sale, a family transfer), rule it out: Scalpel re-runs the trace.</p>}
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
                <li>{count(stats.exits, "times")} money left the bank: <b className="money">{inrShort(stats.movedOut)}</b> gone.</li>
                <li><b>{count(stats.reached, "accounts")}</b> still hold victims&apos; money: <b className="money">{inrShort(stats.catchable)}</b> can be held.</li>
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
        {rows.some((r) => r.model) && (
          <div className="mt-4 border-t border-[var(--line)] pt-3" data-testid="model-table">
            <p className="label flex items-center gap-1.5"><Bot size={13} aria-hidden />The mule-score model on the accounts the trace reached</p>
            <p className="mt-0.5 text-[12.5px] muted">The trace says where the money is. The model says who the holder probably is. Unsure scores, and scores that disagree with the trace, go to you.</p>
            <ul className="mt-2 grid gap-1.5 text-[13px] md:grid-cols-2">
              {[...rows].filter((r) => r.model).sort((a, b) => Number(a.model!.sure && !a.model!.disagree) - Number(b.model!.sure && !b.model!.disagree) || b.model!.score - a.model!.score).map((r) => (
                <li key={r.account} className="flex items-center gap-2" data-testid="model-row" data-sure={r.model!.sure && !r.model!.disagree ? "yes" : "no"}>
                  <span className="w-[150px] shrink-0 truncate font-semibold">{r.name}</span>
                  <span className="mono w-[52px] shrink-0 text-right">{Math.round(r.model!.score * 100)}/100</span>
                  <span className="h-1.5 w-[70px] shrink-0 rounded-full bg-[var(--surface-2,#eef0f3)]"><span className={`block h-1.5 rounded-full ${r.model!.reads === "mule" ? "bg-[var(--bad)]" : r.model!.reads === "innocent" ? "bg-[var(--good)]" : "bg-[var(--warn)]"}`} style={{ width: `${Math.max(4, Math.round(r.model!.score * 100))}%` }} /></span>
                  <span className={`min-w-0 truncate ${r.model!.sure && !r.model!.disagree ? "muted" : "text-[var(--warn)]"}`}>{r.model!.disagree ? "disagrees with the trace" : r.model!.sure ? r.model!.top[0]?.clue ?? "" : "unsure: check"}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {rows.length > 0 && canDecide && <Board caseId={caseId} rows={rows} cuts={cuts} />}
      {rows.length > 0 && !canDecide && <p className="panel p-4 text-[14px] muted">The fraud officer is reviewing Scalpel&apos;s draft for {count(rows.length, "accounts")}.</p>}
      {rows.length === 0 && done.length > 0 && (
        <div className="panel p-4" data-testid="case-done">
          <p className="font-semibold">Every account on this trail is decided.</p>
          <p className="mt-1 text-[13.5px] muted">Holds are with the supervisor. Compliance sees Scalpel&apos;s draft next to every final call.</p>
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

/** Forget saved plan work for this case, except the one draft still open (if any). */
function forgetPlans(caseId: string, keep = "") {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(`scalpel-plan:${caseId}:`) && k !== keep) localStorage.removeItem(k);
    }
  } catch { /* storage blocked */ }
}

function Board({ caseId, rows, cuts }: { caseId: string; rows: DraftRow[]; cuts: CutView[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [ans, setAns] = useState<Record<string, Answer>>({});
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [extra, setExtra] = useState<Set<string>>(new Set());
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [quiet, setQuiet] = useState<string>("");
  const [override, setOverride] = useState("");
  const [handover, setHandover] = useState<string | null>(null);
  const detail = useRef<HTMLDivElement>(null);
  // Her work survives a refresh: kept in this browser for this draft until the plan is sent.
  const key = `scalpel-plan:${caseId}:${rows.map((r) => `${r.account}.${r.choice}.${r.amount}`).join("|")}`;
  const loaded = useRef(false);
  useEffect(() => {
    forgetPlans(caseId, key);
    try { const s = JSON.parse(localStorage.getItem(key) ?? "null"); if (s) { setAns(s.ans ?? {}); setSeen(new Set(s.seen ?? [])); setExtra(new Set(s.extra ?? [])); setMine(new Set(s.mine ?? [])); } } catch { /* storage blocked */ }
    loaded.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (!loaded.current) return;
    try { localStorage.setItem(key, JSON.stringify({ ans, seen: [...seen], extra: [...extra], mine: [...mine] })); } catch { /* storage blocked */ }
  }, [key, ans, seen, extra, mine]);

  const get = (r: DraftRow): Answer => ans[r.account] ?? { verdict: "", reason: "", choice: r.choice, amount: r.choice === "HOLD" ? String(Math.floor(r.amount / 100)) : "", note: "", typed: "", notes: [] };
  const set = (r: DraftRow, x: Partial<Answer>) => { setAns((a) => ({ ...a, [r.account]: { ...get(r), ...x } })); setMine((m) => new Set(m).add(r.account)); };
  const amountError = (r: DraftRow, a: Answer): string | null => {
    if (a.verdict !== "change" || a.choice !== "HOLD") return null;
    const t = a.amount.replace(/[₹,\s]/g, "");
    if (!/^\d+$/.test(t)) return "Type whole rupees, digits only.";
    const p = Number(t) * 100;
    if (r.cap < 1000_00) return "There isn't ₹1,000 of victims' money here to hold.";
    if (p < 1000_00) return "A hold must be at least ₹1,000.";
    if (p > r.cap) return `At most ${inr(r.cap)}: the victims' money here, within what the police asked.`;
    return null;
  };
  const needs = (r: DraftRow) => r.must || extra.has(r.account);
  const typedOk = (r: DraftRow, a: Answer) => !r.must || (a.typed.trim() !== "" && Math.abs(rupees(a.typed) - r.proof) < 100);
  const noteText = (a: Answer) => [a.note.trim(), ...a.notes.map((x) => x.trim())].filter(Boolean).join(" · ");
  const ok = (r: DraftRow) => {
    const a = get(r);
    if (a.verdict === "agree") return typedOk(r, a);
    if (a.verdict === "change") return a.reason !== "" && amountError(r, a) === null && noteText(a).length >= 5;
    return false;
  };
  const must = rows.filter(needs);
  const asked = rows.filter((r) => r.must);
  const corrected = rows.filter((r) => { const a = ans[r.account]; return mine.has(r.account) && r.lean === "salary" && a?.verdict === "change" && a.choice === "HOLD" && rupees(a.amount) > (r.choice === "HOLD" ? r.amount : 0); });
  const alike = rows.filter((r) => r.lean === "salary" && !corrected.includes(r) && !mine.has(r.account));
  const fixOf = corrected[0] ? ans[corrected[0].account]! : null;
  const fixKey = corrected.map((r) => r.account).join(",");
  const left = must.filter((r) => !ok(r));
  const holdOf = (r: DraftRow) => { const a = ans[r.account]; const c = a?.verdict === "change" ? a.choice : r.choice; return c === "HOLD" ? (a?.verdict === "change" ? rupees(a.amount) : r.amount) : 0; };
  const holds = rows.reduce((s, r) => s + holdOf(r), 0);
  const unopened = rows.filter((r) => !seen.has(r.account) && !ans[r.account]?.verdict);

  // Scalpel checks her plan before it goes.
  const warnings = useMemo(() => {
    const w: string[] = [];
    const here = rows.reduce((s, r) => s + (r.cap >= 1000_00 ? r.cap : 0), 0);
    const gap = here - holds;
    if (gap >= 10_000_00 && gap > here * 0.1) w.push(`${inr(gap)} of victims' money on this trail is not covered by any hold.`);
    const skipped = alike.filter((r) => ans[r.account]?.verdict !== "change");
    if (corrected.length && skipped.length) w.push(`You held ${corrected[0]!.name}'s full amount but left ${skipped.map((r) => r.name).join(", ")} with the same salary pattern.`);
    if (unopened.length) w.push(`${count(unopened.length, "boxes")} ${unopened.length === 1 ? "was" : "were"} never opened (${inr(unopened.reduce((t, r) => t + (r.choice === "HOLD" ? r.amount : 0), 0))} of holds go as Scalpel drafted).`);
    return w;
  }, [rows, holds, alike, corrected, ans, unopened]);
  const drafted = useMemo(() => {
    const lines: string[] = [`${rows.length} accounts, holds of ${inr(holds)}.`];
    for (const r of rows) {
      const a = ans[r.account];
      if (a?.verdict === "change") lines.push(`${r.name}: changed to ${a.choice === "HOLD" ? `hold ₹${Number(a.amount.replace(/[₹,\s]/g, "")).toLocaleString("en-IN")}` : CHOICE[a.choice].toLowerCase()} (${a.reason}). ${noteText(a)}`);
      else if (a?.verdict === "agree" && a.notes.length) lines.push(`${r.name}: agreed. ${a.notes.join(" · ")}`);
    }
    for (const c of cuts) lines.push(`Ruled out ${c.fromName} → ${c.toName}: ${c.reason}`);
    return lines.join("\n");
  }, [rows, ans, holds, cuts]);
  const plan = useMemo(() => JSON.stringify(rows.map((r) => {
    const a = ans[r.account];
    if (!a || !a.verdict || !ok(r)) return { account: r.account, verdict: "" };
    return { account: r.account, verdict: a.verdict, reason: a.verdict === "change" ? a.reason : "The payments match the draft", note: a.note, notes: a.notes.filter((x) => x.trim()), typed: a.typed ? rupees(a.typed) : null,
      choice: a.verdict === "change" ? a.choice : r.choice, amount: a.verdict === "change" && a.choice === "HOLD" ? rupees(a.amount) : null };
  })), [ans, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const extraJson = JSON.stringify({ handover: handover ?? drafted, warnings, override });
  const cur = rows.find((r) => r.account === open) ?? null;
  const openBox = (id: string) => { setOpen(id); setSeen((s) => new Set(s).add(id)); setTimeout(() => detail.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 30); };

  return (
    <section className="card p-5" id="step-board" data-testid="plan">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 label"><Bot size={13} aria-hidden />Step 4 of 5 · Scalpel&apos;s draft, for your review</p>
          <h2 className="mt-0.5">{count(rows.length, "accounts")}: holds of <How v={inr(holds)} how={`The sum of the holds on the board right now, with your changes. A hold is never more than the victims' money still in the account.`} /></h2>
        </div>
        <p className="chip chip-blue" data-testid="reviews-left">{asked.filter((r) => ok(r)).length} of {asked.length} checked</p>
      </div>
      <dl className="mt-3 grid gap-2 text-[12.5px] sm:grid-cols-4" data-testid="key">
        <div><dt className="font-semibold">Draft</dt><dd className="muted">what Scalpel proposes</dd></div>
        <div><dt className="font-semibold">Needs you</dt><dd className="muted">Scalpel is unsure; Agree opens after you type the figure</dd></div>
        <div><dt className="font-semibold">Random check</dt><dd className="muted">Scalpel was sure; picked at random so sure ones get checked too</dd></div>
        <div><dt className="font-semibold">Agree / Change</dt><dd className="muted">recorded under your name, with your notes</dd></div>
      </dl>

      {corrected.length > 0 && alike.some((r) => ans[r.account]?.verdict !== "change") && quiet !== fixKey && (
        <div className="mt-4 rounded-xl border-2 border-[var(--warn)] bg-[var(--warn-tint)] p-3 text-[13.5px]" data-testid="ripple">
          <p className="flex items-center gap-1.5 font-semibold"><Bot size={14} aria-hidden />You raised {corrected.map((r) => r.name).join(" and ")} past my salary carve-out.</p>
          <p className="mt-1">I made the same carve-out on {alike.map((r) => `${r.name} (draft: ${r.choice === "HOLD" ? `hold ${inr(r.amount)}` : "don't hold"}; trace: ${inr(r.fix)})`).join(", ")}. If you&apos;re right, they hold too little as well.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn btn-sm" data-testid="ripple-mark" onClick={() => setExtra((x) => { const y = new Set(x); alike.forEach((r) => y.add(r.account)); return y; })}>Mark them for my review</button>
            <button type="button" className="btn btn-sm btn-primary" data-testid="ripple-apply" onClick={() => {
              setExtra((x) => { const y = new Set(x); alike.forEach((r) => y.add(r.account)); return y; });
              setSeen((x) => { const y = new Set(x); alike.forEach((r) => y.add(r.account)); return y; });
              setAns((c) => { const n = { ...c }; for (const r of alike) n[r.account] = { verdict: "change", choice: "HOLD", amount: String(Math.floor(r.fix / 100)), reason: fixOf!.reason, note: `Same fix as ${corrected[0]!.name}: the trace already keeps the holder's own money out.`, typed: "", notes: [] }; return n; });
            }}>Apply the same fix to {alike.length === 1 ? "it" : `all ${alike.length}`}</button>
            <button type="button" className="btn btn-sm btn-ghost" data-testid="ripple-dismiss" onClick={() => setQuiet(fixKey)}>Not the same case</button>
          </div>
        </div>
      )}

      <div className="mt-4 grid gap-3 lg:grid-cols-3" data-testid="lanes">
        {LANES.map((L) => {
          const xs = rows.filter((r) => r.lane === L.id);
          return (
            <div key={L.id} className={`rounded-2xl border-2 p-3 ${L.id === "you" ? "border-[var(--accent)] bg-[var(--accent-tint,#eef4ff)]" : "border-[var(--line-strong)] bg-[var(--surface-2,#f7f8fa)]"}`} data-testid={`lane-${L.id}`}>
              <p className="text-[15px] font-bold">{L.title} <span className="muted">({xs.length})</span></p>
              <p className="text-[12px] muted">{L.help}</p>
              <ul className="mt-2 space-y-2">
                {xs.map((r) => {
                  const a = get(r), answered = ok(r), on = open === r.account;
                  return (
                    <li key={r.account} data-testid="plan-row" data-account={r.account} data-must={r.must ? "yes" : "no"} data-draft={r.choice} data-lean={r.lean ?? ""} data-fix={r.fix} data-proof={r.proof}>
                      <button type="button" onClick={() => openBox(r.account)} aria-pressed={on} data-testid="open-row"
                        className={`w-full rounded-xl border-2 bg-white p-3 text-left shadow-sm transition ${on ? "border-[var(--fg)]" : needs(r) && !answered ? "border-[var(--accent)]" : "border-[var(--line-strong)]"} hover:border-[var(--fg)]`}>
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="text-[15px] font-bold">{r.name}</span>
                          <span className="money text-[17px] font-bold" data-testid="draft-chip">{r.choice === "HOLD" ? inr(r.amount) : r.choice === "NO_HOLD" ? "No hold" : "Send back"}</span>
                        </span>
                        <span className="mt-1 block text-[13px]">{r.why1}</span>
                        <span className="mt-1.5 flex flex-wrap gap-1.5">
                          {r.model && <ModelChip m={r.model} />}
                          {r.must && !r.spot && <span className="chip chip-warn inline-flex items-center gap-1" data-testid="flag-chip"><Eye size={12} aria-hidden />Needs your eye</span>}
                          {r.spot && <span className="chip chip-blue inline-flex items-center gap-1" data-testid="spot-chip"><Shuffle size={12} aria-hidden />Random check</span>}
                          {extra.has(r.account) && !r.must && <span className="chip chip-warn" data-testid="ripple-chip">Same carve-out</span>}
                          {a.verdict && answered && <span className={`chip ${a.verdict === "agree" ? "chip-good" : "chip-warn"}`} data-testid="row-status">{a.verdict === "agree" ? "Agreed" : `Changed: ${a.choice === "HOLD" ? `hold ₹${Number(a.amount.replace(/[₹,\s]/g, "")).toLocaleString("en-IN")}` : CHOICE[a.choice].toLowerCase()}`}</span>}
                        </span>
                      </button>
                    </li>
                  );
                })}
                {xs.length === 0 && <li className="text-[13px] muted">None.</li>}
              </ul>
            </div>
          );
        })}
      </div>

      <div ref={detail} className="scroll-mt-24">
        {cur && <BoxDetail r={cur} a={get(cur)} set={(x) => set(cur, x)} typedOk={typedOk(cur, get(cur))} amountError={amountError(cur, get(cur))} ok={ok(cur)}
          next={() => { const nx = must.find((x) => x.account !== cur.account && !ok(x)); if (nx) openBox(nx.account); else setOpen(null); }} />}
      </div>

      <div className="mt-5 space-y-3 border-t border-[var(--line)] pt-4" id="step-send" data-testid="presend">
        {warnings.length > 0 && (
          <div className="rounded-xl border-2 border-[var(--warn)] bg-[var(--warn-tint)] p-3 text-[13.5px]" data-testid="presend-warnings">
            <p className="flex items-center gap-1.5 font-semibold"><Bot size={14} aria-hidden />Scalpel checked your plan before it goes</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            <input className="input mt-2" placeholder="Send anyway? Say why (needed)" value={override} onChange={(e) => setOverride(e.target.value)} data-testid="override" />
          </div>
        )}
        <label className="block text-[13.5px]"><span className="font-semibold">Handover note to Vikram</span> <span className="muted">(drafted from your changes and notes; edit freely)</span>
          <textarea className="input mt-1 min-h-[90px] font-[inherit]" value={handover ?? drafted} onChange={(e) => setHandover(e.target.value)} data-testid="handover" /></label>
        <div className="flex flex-wrap items-center gap-3">
          <ActForm action={sendPlanAction} hidden={{ case: caseId, plan, extra: extraJson }} label="Send the plan to Vikram" testid="send-plan" disabled={left.length > 0 || (warnings.length > 0 && override.trim().length < 5)} pendingLabel="Sending…" />
          <p className="text-[13px] muted">{left.length ? `Check ${left.map((r) => r.name).join(", ")} first.` : warnings.length && override.trim().length < 5 ? "Answer Scalpel's check above first." : "Ready to send."}</p>
        </div>
      </div>
    </section>
  );
}

function BoxDetail({ r, a, set, typedOk, amountError, ok, next }: { r: DraftRow; a: Answer; set: (x: Partial<Answer>) => void; typedOk: boolean; amountError: string | null; ok: boolean; next: () => void }) {
  const [point, setPoint] = useState("");
  const money = r.evidence.filter((e) => e.kind === "victim" || e.kind === "move");
  const own = r.evidence.filter((e) => e.kind === "salary" || e.kind === "pension");
  return (
    <div className="mt-4 rounded-2xl border-2 border-[var(--fg)] bg-white p-4" data-testid="row-detail" data-account={r.account}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[19px] font-bold">{r.name}</h3>
        <p className="text-[13px] muted"><span className="mono">{r.account}</span> · {r.sub}</p>
      </div>
      <div className="mt-3 grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-4">
          <div data-testid="evidence">
            <p className="label">The money path, in plain words</p>
            <ol className="mt-1.5 space-y-1.5 text-[14px]">
              {money.map((e) => <li key={e.id} data-kind={e.kind}><b className="money">{inr(e.amount)}</b> {e.kind === "victim" ? <>paid in by victim <b>{e.from.replace(/ \(.*\)$/, "")}</b></> : <>passed on from <b>{e.from}</b></>} on {when(e.at)} <span className="mono text-[12px] muted">({e.id})</span></li>)}
              {own.map((e) => <li key={e.id} data-kind={e.kind} className="muted">{inr(e.amount)} {KIND[e.kind]} {e.from} on {when(e.at)}: the holder&apos;s own money</li>)}
            </ol>
          </div>
          <div className="rounded-xl bg-[var(--surface-2,#f7f8fa)] p-3" data-testid="hold-sum">
            <p className="label">The hold as a sum</p>
            <p className="mt-1 text-[14.5px]"><span className="money">{inr(r.sum.inn)}</span> victims&apos; money came in − <span className="money">{inr(r.sum.moved)}</span> moved on = <b className="money">{inr(r.sum.here)}</b> still here{r.sum.other >= 100 ? <> (+ <span className="money">{inr(r.sum.other)}</span> of victims on other cases)</> : null}.</p>
            <p className="mt-1 text-[13px] muted">Police asked to freeze {r.asked}. Scalpel drafts: <b className="text-[var(--fg)]">{r.choice === "HOLD" ? `hold ${inr(r.amount)}` : CHOICE[r.choice].toLowerCase()}</b>.</p>
          </div>
          {r.doubt && <p className="text-[14px]" data-testid="doubt"><b>Scalpel&apos;s doubt:</b> {r.doubt}</p>}
          {r.rules.length > 0 && <ul className="list-disc pl-5 text-[13px] text-[var(--warn)]">{r.rules.map((x) => <li key={x}>{x}</li>)}</ul>}
        </div>
        <div className="space-y-3" data-testid="row-review">
          {r.model && <ModelCard m={r.model} />}
          {r.must && (
            <label className="block text-[13.5px]"><span className="font-semibold">Victims&apos; money still here, from the evidence (₹)</span>
              <input className="input mono mt-1" inputMode="numeric" value={a.typed} onChange={(e) => set({ typed: e.target.value })} placeholder="Type the figure" data-testid="typed" aria-invalid={a.typed !== "" && !typedOk} />
              {a.typed !== "" && !typedOk && <span className="mt-1 block text-[12.5px] text-[var(--bad)]" data-testid="typed-error">That isn&apos;t what the sum shows. Read it again.</span>}</label>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={`btn ${a.verdict === "agree" ? "btn-primary" : ""} py-3`} disabled={!typedOk} onClick={() => { set({ verdict: "agree", choice: r.choice }); next(); }} data-testid="agree">{a.verdict === "agree" ? "Agreed" : r.must && !typedOk ? "Type the figure first" : "Agree"}</button>
            <button type="button" className={`btn ${a.verdict === "change" ? "btn-primary" : ""} py-3`} onClick={() => {
              if (a.verdict === "change") return;
              // Start from the victims' money still here (within what the police asked), not Scalpel's figure.
              const here = Math.min(r.cap, r.proof);
              set({ verdict: "change", reason: "", ...(r.choice === "HOLD" && here > r.amount ? { amount: String(Math.floor(here / 100)) } : {}) });
            }} data-testid="change">Change</button>
          </div>
          <p className="text-[12px] muted"><b>Agree:</b> the payments back Scalpel&apos;s draft. <b>Change:</b> you decide differently and say why. Both go on the record under your name.</p>
          {a.verdict === "change" && (
            <div className="space-y-2 rounded-xl border border-[var(--line-strong)] p-3" data-testid="change-form">
              {(["HOLD", "NO_HOLD", "SEND_BACK"] as Choice[]).map((c) => (
                <label key={c} className="flex items-center gap-2 text-[14px]"><input type="radio" checked={a.choice === c} onChange={() => set({ choice: c, amount: c === "HOLD" && !a.amount ? String(Math.floor(Math.min(r.cap, r.fix || r.cap) / 100)) : a.amount })} data-testid={`change-${c}`} />{CHOICE[c]}</label>
              ))}
              {a.choice === "HOLD" && <label className="block text-[13.5px]">Hold amount (₹, whole rupees)<input className="input mono mt-1" inputMode="numeric" value={a.amount} onChange={(e) => set({ amount: e.target.value })} aria-invalid={amountError !== null} data-testid="change-amount" />
                {amountError && <span className="mt-1 block text-[12.5px] text-[var(--bad)]" data-testid="amount-error">{amountError}</span>}</label>}
              <select className="input" value={a.reason} onChange={(e) => set({ reason: e.target.value })} data-testid="change-reason">
                <option value="" disabled>Why?</option>
                {CHANGE.map((x) => <option key={x}>{x}</option>)}
              </select>
              <input className="input" placeholder="Your note (needed when you change)" value={a.note} onChange={(e) => set({ note: e.target.value })} data-testid="change-note" />
            </div>
          )}
          <div data-testid="notes">
            <p className="text-[13.5px] font-semibold">Your notes</p>
            <ul className="mt-1 space-y-1 text-[13.5px]">{a.notes.map((n, i) => <li key={i} className="flex items-start gap-2"><span>•</span><span className="flex-1">{n}</span><button type="button" aria-label="Remove" onClick={() => set({ notes: a.notes.filter((_, j) => j !== i) })}><X size={13} aria-hidden /></button></li>)}</ul>
            <div className="mt-1 flex gap-2">
              <input className="input" value={point} onChange={(e) => setPoint(e.target.value)} placeholder="e.g. Second payment came 4 min after the first" data-testid="note-input" onKeyDown={(e) => { if (e.key === "Enter" && point.trim()) { e.preventDefault(); set({ notes: [...a.notes, point.trim()] }); setPoint(""); } }} />
              <button type="button" className="btn btn-sm" disabled={!point.trim()} onClick={() => { set({ notes: [...a.notes, point.trim()] }); setPoint(""); }} data-testid="add-point"><Plus size={14} aria-hidden />Add a point</button>
            </div>
          </div>
          {ok && <p className="text-[12.5px] text-[var(--good,#1f8a4c)]">Done for this account.</p>}
        </div>
      </div>
    </div>
  );
}
