"use client";
import { AskScalpel } from "./AskScalpel";
import { WhyBars } from "./WhyBars";
/** Working a case with Scalpel as a co-worker. She presses "Trace it": the engine traces the money live and the
 *  network graph draws itself, layer by layer. Scalpel then drafts a call for every account, with the payments
 *  behind it, and asks for her eye on a few rows (plus one it was sure of, at random). She reviews those, changes
 *  anything she disagrees with, and sends the plan. The decision is hers; the record keeps the draft and her edits. */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Graph } from "@/lib/server/graph";
import type { Choice } from "@/lib/server/judge";
import type { DraftRow } from "@/lib/server/coworker";
import { TrailGraph } from "./TrailGraph";
import { ActForm } from "./ActForm";
import { runTraceAction, sendPlanAction } from "@/app/actions";
import { inr, inrShort, when, count } from "@/lib/format";
import { Bot, ChevronDown, Eye, Shuffle } from "lucide-react";
import Link from "next/link";

export interface DoneItem { id: string; name: string; choice: Choice; agreed: boolean; status: string; changed: boolean }
export interface PhoneHelp { device: string; victims: number; calls: number; band: string }
interface TraceInfo { ms: number; txnsRead: number; flows: number; hops: { hop: number; accounts: number; money: number }[]; movedOut: number; catchable: number }

const PACE = 1200;
const CHOICE: Record<Choice, string> = { HOLD: "Hold", NO_HOLD: "Don't hold, watch", SEND_BACK: "Send back to police" };
const AGREE = ["The payments match the draft", "Score and history fit the draft", "Police request checks out"];
const CHANGE = ["My trail shows victims' money here", "Long-standing account with normal history", "Looks like account takeover (SIM swap), not a mule", "Police request can't be used as it is", "Score unclear: hold now, check more", "Phone risk rating disagrees", "Other"];
const KIND: Record<string, string> = { victim: "victim's payment", move: "passed on", salary: "salary", pension: "pension" };

interface Answer { verdict: "agree" | "change" | ""; reason: string; choice: Choice; amount: string; note: string }

export function CaseWork({ caseId, graph, trail, rows, done, canDecide, phone }: {
  caseId: string; graph: Graph; trail: { version: number; source: string; by: string } | null; rows: DraftRow[]; done: DoneItem[]; canDecide: boolean; phone: PhoneHelp | null;
}) {
  const [info, setInfo] = useState<TraceInfo | null>(null);
  const [reveal, setReveal] = useState<number | undefined>(undefined);
  const [playing, setPlaying] = useState(false);
  const top = useRef<HTMLElement>(null);
  const key = trail ? `scalpel-traced:${caseId}:${trail.version}` : "";

  const play = async () => {
    setPlaying(true); setReveal(0); setInfo(null);
    try {
      const r = await fetch(`/api/trace/${caseId}`, { cache: "no-store" });
      if (r.ok) setInfo(await r.json());
      else setPlaying(false);
    } catch { setPlaying(false); setReveal(undefined); }
  };
  // The first time she sees Scalpel's trace, it plays; after that the graph is drawn in full (Replay plays it again).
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

  if (!trail) {
    return (
      <section className="card p-5" data-testid="casework">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-[640px]">
            <h2>Trace the money with Scalpel</h2>
            <p className="mt-1 text-[14px] muted">Scalpel follows every victim&apos;s payment through the accounts, draws the network, and drafts a call for each account with the payments behind it. You review the rows it flags, change what you disagree with, and send the plan.</p>
          </div>
          {canDecide ? (
            <ActForm action={runTraceAction} hidden={{ case: caseId }} label="Trace it" testid="trace-it" pendingLabel="Tracing…" />
          ) : <span className="chip chip-grey">The fraud officer works this case</span>}
        </div>
        <p className="mt-3 text-[13px] muted">Prefer to check by hand first? <Link className="link" href={`/case/${caseId}/work`}>Follow the money yourself</Link>; Scalpel then drafts only for the accounts your trail reaches.</p>
      </section>
    );
  }

  const shown = reveal !== undefined ? info ? reveal : 0 : undefined;
  const hopsShown = info && reveal !== undefined ? info.hops.filter((h) => h.hop + 1 <= reveal) : [];
  return (
    <div className="space-y-5">
      <section ref={top} className="card p-5 scroll-mt-24" data-testid="trace-graph">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="flex items-center gap-2">{playing && (info ? <span className="live-dot" /> : <span className="spinner" />)} Where the calls came from and where the money went</h2>
          <div className="flex items-center gap-3">
            <p className="text-[13px] muted">{trail.source === "scalpel" ? "Scalpel's trace" : "Your hand-built trail"} · version {trail.version}</p>
            {!playing && <button type="button" className="btn btn-sm" onClick={play} data-testid="replay-trace">Replay the trace</button>}
          </div>
        </div>
        <div className="mt-3 grid gap-4 xl:grid-cols-[1fr_300px]">
          <div className="min-w-0 overflow-x-auto"><TrailGraph g={graph} reveal={shown} /></div>
          <ol className="panel space-y-2 p-4 text-[13px]" data-testid="trace-log">
            {playing && !info && <li className="muted">Asking the rules engine…</li>}
            {!playing && <li>The engine follows each victim&apos;s payment, share by share, through every account it passed. Press <b>Replay</b> to watch it again.</li>}
            {info && <li className="pop-in">Read {info.txnsRead.toLocaleString("en-IN")} payments and followed {info.flows} money movements in <b>{info.ms} ms</b>.</li>}
            {info && (reveal ?? 99) >= 1 && <li className="pop-in">{phone ? <>Telco-A: one {phone.device} called {phone.victims} victims ({phone.calls} calls). Rating shared: <b className="text-[var(--phone)]">{phone.band}</b>.</> : <>{count(graph.nodes.filter((n) => n.col === 1).length, "victims")} called.</>}</li>}
            {hopsShown.map((h) => <li key={h.hop} className="pop-in">{h.hop === 4 ? "Layer 4+" : h.hop === 1 ? "First accounts" : `Layer ${h.hop}`}: {h.accounts} accounts, <b className="money">{inrShort(h.money)}</b> of victims&apos; money still there.</li>)}
            {info && !playing && <li className="pop-in">{inrShort(info.movedOut)} already left the bank. {inrShort(info.catchable)} is victims&apos; money here, which can be held.</li>}
          </ol>
        </div>
      </section>

      {rows.length > 0 && canDecide && <Plan caseId={caseId} version={trail.version} rows={rows} />}
      {rows.length > 0 && !canDecide && <p className="panel p-4 text-[14px] muted">The fraud officer is reviewing Scalpel&apos;s draft for {rows.length} account{rows.length === 1 ? "" : "s"}.</p>}

      {rows.length === 0 && done.length > 0 && (
        <div className="panel p-4" data-testid="case-done">
          <p className="font-semibold">Every account on this trail is decided.</p>
          <p className="mt-1 text-[13.5px] muted">Holds are with the supervisor. Compliance sees Scalpel&apos;s draft next to every final call.</p>
        </div>
      )}
      {rows.length === 0 && done.length === 0 && <p className="panel p-4 text-[14px] muted">This trail doesn&apos;t reach an account with ₹1,000 or more of victims&apos; money yet.</p>}

      {done.length > 0 && (
        <details className="panel p-3" open={rows.length === 0}>
          <summary className="text-[14px] font-medium">Decided so far ({done.length})</summary>
          <ul className="mt-2 grid gap-1 text-[13px] md:grid-cols-2">
            {done.map((x) => (
              <li key={x.id} className="flex items-center gap-2">
                <span className="font-medium">{x.name}</span>
                <span className="muted">{CHOICE[x.choice]}</span>
                <span className={`chip ${x.changed ? "chip-warn" : "chip-good"} ml-auto`}>{x.changed ? "changed Scalpel's draft" : "as drafted"}</span>
                <span className="chip chip-grey">{x.status}</span>
              </li>
            ))}
          </ul>
        </details>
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

function Plan({ caseId, version, rows }: { caseId: string; version: number; rows: DraftRow[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [ans, setAns] = useState<Record<string, Answer>>({});
  const [seen, setSeen] = useState<Set<string>>(new Set());
  // Rows she asked to review after correcting one assumption (the ripple), rows she edited herself, and the fixes
  // whose ripple she dismissed (a new fix can still ripple).
  const [extra, setExtra] = useState<Set<string>>(new Set());
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [quiet, setQuiet] = useState<string>("");
  const [undo, setUndo] = useState<Record<string, Answer | undefined> | null>(null);
  const [sure, setSure] = useState(false);
  // Her work survives a refresh: kept in this browser for this draft until the plan is sent.
  const key = `scalpel-plan:${caseId}:${version}:${rows.map((r) => `${r.account}.${r.choice}.${r.amount}`).join("|")}`;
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
  const busy = Object.keys(ans).length > 0;
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);
  const get = (r: DraftRow): Answer => ans[r.account] ?? { verdict: "", reason: "", choice: r.choice, amount: r.choice === "HOLD" ? String(Math.floor(r.amount / 100)) : "", note: "" };
  const set = (r: DraftRow, x: Partial<Answer>) => { setAns((a) => ({ ...a, [r.account]: { ...get(r), ...x } })); setMine((m) => new Set(m).add(r.account)); };
  // The hold amount, checked as she types: whole rupees, at least ₹1,000, at most the victims' money here.
  const amountError = (r: DraftRow, a: Answer): string | null => {
    if (a.verdict !== "change" || a.choice !== "HOLD") return null;
    const t = a.amount.replace(/[₹,\s]/g, "");
    if (!/^\d+$/.test(t)) return "Type whole rupees, digits only.";
    const p = Number(t) * 100;
    const max = r.fix > 0 ? r.fix : r.traced;
    if (max < 1000_00) return "There isn't ₹1,000 of victims' money here to hold.";
    if (p < 1000_00) return "A hold must be at least ₹1,000.";
    if (p > max) return `At most ${inr(Math.floor(max / 100) * 100)}: the victims' money here, within what the police asked.`;
    return null;
  };
  const ok = (r: DraftRow) => {
    const a = get(r);
    if (a.verdict === "agree") return a.reason !== "";
    if (a.verdict === "change") return a.reason !== "" && amountError(r, a) === null && (a.reason !== "Other" || a.note.trim().length >= 5);
    return false;
  };
  const needs = (r: DraftRow) => r.must || extra.has(r.account);
  const must = rows.filter(needs);
  const asked = rows.filter((r) => r.must);
  // The ripple: she held a salary row back up to the trace's figure, so Scalpel's carve-out was wrong there. Only her
  // own edits count (never the strip's own fix). The other rows with the same carve-out are named.
  const rupees = (x: string) => Math.round(Number(x.replace(/[₹,\s]/g, "")) * 100) || 0;
  const corrected = rows.filter((r) => { const a = ans[r.account]; return mine.has(r.account) && r.lean === "salary" && a?.verdict === "change" && a.choice === "HOLD" && rupees(a.amount) > (r.choice === "HOLD" ? r.amount : 0); });
  const alike = rows.filter((r) => r.lean === "salary" && !corrected.includes(r) && !mine.has(r.account));
  const fixOf = corrected[0] ? ans[corrected[0].account]! : null;
  const fixKey = corrected.map((r) => r.account).join(",");
  const left = must.filter((r) => !ok(r));
  // Agreeing closes the row and opens the next one Scalpel asked about.
  const nextAfter = (r: DraftRow) => must.find((x) => x.account !== r.account && !ok(x))?.account ?? null;
  const plan = useMemo(() => JSON.stringify(rows.map((r) => {
    const a = ans[r.account];
    if (!a || !a.verdict || !ok(r)) return { account: r.account, verdict: "" };
    return { account: r.account, verdict: a.verdict, reason: a.reason, note: a.note, choice: a.verdict === "change" ? a.choice : r.choice,
      amount: a.verdict === "change" && a.choice === "HOLD" ? Math.round(Number(a.amount.replace(/[₹,\s]/g, "")) * 100) : null };
  })), [ans, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const unopened = rows.filter((r) => !seen.has(r.account) && !ans[r.account]?.verdict);
  const holds = rows.reduce((s, r) => { const a = ans[r.account]; const c = a?.verdict === "change" ? a.choice : r.choice; return s + (c === "HOLD" ? (a?.verdict === "change" ? Math.round(Number(a.amount.replace(/[₹,\s]/g, "")) * 100) || 0 : r.amount) : 0); }, 0);

  return (
    <section className="card p-5" data-testid="plan">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 label"><Bot size={13} aria-hidden />Scalpel&apos;s draft · for your review</p>
          <h2 className="mt-0.5">A call for {rows.length} account{rows.length === 1 ? "" : "s"}: holds of {inr(holds)} in all</h2>
          <p className="mt-1 max-w-[720px] text-[13.5px] muted">Scalpel asks for your eye on {must.length} row{must.length === 1 ? "" : "s"}: the ones it is least sure of, and one it was sure of, picked at random. Open each, read the payments, then agree or change it. You can open and change any other row too.</p>
        </div>
        <p className="chip chip-blue" data-testid="reviews-left">{asked.filter((r) => ok(r)).length} of {asked.length} checked{extra.size ? ` · ${[...extra].filter((a) => !asked.some((r) => r.account === a)).length} more you added` : ""}</p>
      </div>

      {undo && (
        <p className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-[var(--surface-2,#f7f8fa)] px-3 py-2 text-[13px]" data-testid="ripple-done">Same fix applied to {Object.keys(undo).length} row{Object.keys(undo).length === 1 ? "" : "s"}.
          <button type="button" className="link" data-testid="ripple-undo" onClick={() => { setAns((cur) => { const n = { ...cur }; for (const [k, v] of Object.entries(undo)) { if (v) n[k] = v; else delete n[k]; } return n; }); setExtra((x) => { const y = new Set(x); Object.keys(undo).forEach((k) => y.delete(k)); return y; }); setUndo(null); }}>Undo</button></p>
      )}
      {corrected.length > 0 && alike.some((r) => ans[r.account]?.verdict !== "change") && quiet !== fixKey && (
        <div className="mt-4 rounded-xl border border-[var(--warn)] bg-[var(--warn-tint)] p-3 text-[13.5px]" data-testid="ripple">
          <p className="flex items-center gap-1.5 font-semibold"><Bot size={14} aria-hidden />You raised {corrected.map((r) => r.name).join(" and ")} past my salary carve-out.</p>
          <p className="mt-1">I made the same carve-out on {alike.map((r) => `${r.name} (draft: ${r.choice === "HOLD" ? `hold ${inr(r.amount)}` : "don't hold"}; trace: ${inr(r.fix)})`).join(", ")}. If you&apos;re right, they hold too little as well.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn btn-sm" data-testid="ripple-mark" onClick={() => setExtra((x) => { const y = new Set(x); alike.forEach((r) => y.add(r.account)); return y; })}>Mark them for my review</button>
            <button type="button" className="btn btn-sm btn-primary" data-testid="ripple-apply" onClick={() => {
              setExtra((x) => { const y = new Set(x); alike.forEach((r) => y.add(r.account)); return y; });
              setSeen((x) => { const y = new Set(x); alike.forEach((r) => y.add(r.account)); return y; });
              setUndo(Object.fromEntries(alike.map((r) => [r.account, ans[r.account]])));
              setAns((cur) => { const n = { ...cur }; for (const r of alike) n[r.account] = { verdict: "change", choice: "HOLD", amount: String(Math.floor(r.fix / 100)), reason: fixOf!.reason, note: `Same fix as ${corrected[0]!.name}: the trace already keeps the holder's own money out.` }; return n; });
            }}>Apply the same fix to {alike.length === 1 ? "it" : `all ${alike.length}`}</button>
            <button type="button" className="btn btn-sm btn-ghost" data-testid="ripple-dismiss" onClick={() => setQuiet(fixKey)}>Not the same case</button>
          </div>
          <p className="mt-1.5 text-[12px] muted">Applying fills in each row as a change you can still open and edit. Nothing is sent until you send the plan.</p>
        </div>
      )}

      <ul className="mt-4 space-y-2">
        {rows.map((r) => {
          const a = get(r), isOpen = open === r.account, answered = ok(r);
          return (
            <li key={r.account} className={`rounded-xl border ${needs(r) && !answered ? "border-[var(--accent)]" : "border-[var(--line)]"}`} data-testid="plan-row" data-account={r.account} data-must={r.must ? "yes" : "no"} data-draft={r.choice} data-lean={r.lean ?? ""} data-fix={r.fix}>
              <button type="button" className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left" aria-expanded={isOpen} data-testid="open-row"
                onClick={() => { setOpen(isOpen ? null : r.account); setSeen((s) => new Set(s).add(r.account)); }}>
                <span className="min-w-0 flex-1 basis-[180px]"><span className="font-semibold">{r.name}</span><span className="block text-[12px] muted"><span className="mono">{r.account}</span> · layer {r.hop ?? "?"} · {r.sub}</span></span>
                <span className="chip chip-grey" data-testid="draft-chip">Draft: {r.choice === "HOLD" ? `hold ${inr(r.amount)}` : CHOICE[r.choice].toLowerCase()}</span>
                <span className={`chip ${r.strong ? "chip-good" : "chip-warn"}`}>Evidence {r.strong ? "strong" : "thin"}</span>
                {r.must && !r.spot && <span className="chip chip-warn inline-flex items-center gap-1" data-testid="flag-chip"><Eye size={12} aria-hidden />Needs your eye</span>}
                {r.spot && <span className="chip chip-blue inline-flex items-center gap-1" data-testid="spot-chip"><Shuffle size={12} aria-hidden />Random check</span>}
                {a.verdict && answered && <span className={`chip ${a.verdict === "agree" ? "chip-good" : "chip-warn"}`} data-testid="row-status">{a.verdict === "agree" ? "Agreed" : `Changed: ${a.choice === "HOLD" ? `hold ₹${Number(a.amount.replace(/[₹,\s]/g, "")).toLocaleString("en-IN")}` : CHOICE[a.choice].toLowerCase()}`}</span>}
                {extra.has(r.account) && !r.must && <span className="chip chip-warn inline-flex items-center gap-1" data-testid="ripple-chip"><Eye size={12} aria-hidden />Same carve-out</span>}
                <ChevronDown size={16} className={`transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden />
              </button>
              {isOpen && (
                <div className="grid gap-4 border-t border-[var(--line)] px-3 py-3 text-[13.5px] lg:grid-cols-[1fr_340px]" data-testid="row-detail">
                  <div className="min-w-0 space-y-2">
                    <div className="rounded-xl border border-[var(--line)] p-2.5" data-testid="scalpel-view">
                      <p className="label">Scalpel&apos;s view</p>
                      <p className="mt-1 font-semibold">{r.headline}</p>
                      <p className="mt-1 text-[12.5px]"><b>How sure:</b> {r.sure >= 0.85 ? "sure" : r.sure >= 0.7 ? "fairly sure" : "unsure"} <span className="muted">({Math.round(r.sure * 100)}/100, from the trace)</span></p>
                      <p className="mt-0.5 text-[12.5px]" data-testid="scalpel-unsure"><b>Unsure of:</b> {r.unsure.length ? r.unsure.join("; ") : "nothing it can see. That is why a sure row can still be picked for a random check."}</p>
                    </div>
                    {r.flag && <p className="rounded-xl bg-[var(--warn-tint)] px-3 py-2 text-[var(--warn)]" data-testid="flag-text">{r.flag}</p>}
                    {r.spot && <p className="rounded-xl bg-[var(--accent-tint,#eef4ff)] px-3 py-2" data-testid="spot-text">Scalpel was sure of this one. It was picked at random so a sure row gets checked too.</p>}
                    <div className="overflow-x-auto"><table className="table w-full text-[12.5px]" data-testid="evidence">
                      <thead><tr><th>Payment</th><th>From</th><th>What</th><th className="text-right">Amount</th></tr></thead>
                      <tbody>{r.evidence.map((e) => (
                        <tr key={e.id} data-kind={e.kind}><td className="mono whitespace-nowrap">{e.id}<span className="block muted">{when(e.at)}</span></td><td>{e.from}</td>
                          <td><span className={`chip ${e.kind === "salary" || e.kind === "pension" ? "chip-blue" : "chip-grey"}`}>{KIND[e.kind]}</span></td><td className="money text-right">{inr(e.amount)}</td></tr>
                      ))}</tbody>
                    </table></div>
                    <dl className="grid grid-cols-3 gap-2">
                      <div><dt className="label">Victims&apos; money here</dt><dd className="money">{inr(r.traced)}</dd></div>
                      <div><dt className="label">Balance</dt><dd className="money">{inr(r.balance)}</dd></div>
                      <div><dt className="label">Police asked</dt><dd>{r.asked}</dd></div>
                    </dl>
                    {r.score !== null && (
                      <div className="rounded-xl border border-[var(--line)] p-2.5" data-testid="score-why">
                        <p className="label">Mule score {Math.round(r.score * 100)}/100: what moved it</p>
                        <div className="mt-1.5"><WhyBars why={r.whyBars} /></div>
                        {r.whatIf[0] && <p className="mt-1.5 text-[12.5px]" data-testid="what-if">{r.whatIf.find((w) => w.flips)
                          ? <>With &ldquo;{r.whatIf.find((w) => w.flips)!.clue}&rdquo; at its usual value the score would be about {Math.round(r.whatIf.find((w) => w.flips)!.without * 100)}/100: that clue tips it.</>
                          : <>No single clue tips it: with the biggest one at its usual value it is still about {Math.round(r.whatIf[0].without * 100)}/100.</>}</p>}
                      </div>
                    )}
                    {(r.network.length > 0 || r.why.length > 0) && (
                      <div data-testid="reasons">
                        <p className="label">Why Scalpel thinks so</p>
                        <ul className="mt-1 flex flex-wrap gap-1.5">
                          {r.network.map((x) => <li key={x} className={`chip chip-wrap ${x.startsWith("Early warning") ? "chip-warn" : "chip-blue"}`} data-testid={x.startsWith("Early warning") ? "early-chip" : "network-chip"}>{x}</li>)}
                          {r.why.map((x) => <li key={x} className="chip chip-wrap chip-grey" data-testid="clue-chip">{x}</li>)}
                        </ul>
                      </div>
                    )}
                    {r.clash && <p className="text-[var(--warn)]"><b>Evidence clashes:</b> {r.clash}</p>}
                    {r.rules.length > 0 && <ul className="list-disc pl-5 text-[var(--warn)]">{r.rules.map((x) => <li key={x}>{x}</li>)}</ul>}
                    <AskScalpel answers={r.answers} self={r.name} others={rows.filter((x) => x.account !== r.account).map((x) => x.name)} />
                  </div>
                  <div className="space-y-3 rounded-xl bg-[var(--surface-2,#f7f8fa)] p-3" data-testid="row-review">
                    <p className="label">Your review</p>
                    {!seen.has(r.account) ? null : (
                      <>
                        <div className="flex gap-2">
                          <button type="button" className={`btn btn-sm ${a.verdict === "agree" ? "btn-primary" : ""}`} onClick={() => { set(r, { verdict: "agree", reason: AGREE[0]!, choice: r.choice, note: "" }); { const nx = nextAfter(r); setOpen(nx); if (nx) setSeen((x) => new Set(x).add(nx)); } }} data-testid="agree">{a.verdict === "agree" ? "Agreed" : "Agree"}</button>
                          <button type="button" className={`btn btn-sm ${a.verdict === "change" ? "btn-primary" : ""}`} onClick={() => { if (a.verdict !== "change") set(r, { verdict: "change", reason: "" }); }} data-testid="change">Change</button>
                        </div>
                        <p className="text-[12px] muted">Agree means the payments back Scalpel&apos;s draft. It is recorded under your name.</p>
                        {a.verdict === "change" && (
                          <div className="space-y-2" data-testid="change-form">
                            {(["HOLD", "NO_HOLD", "SEND_BACK"] as Choice[]).map((c) => (
                              <label key={c} className="flex items-center gap-2"><input type="radio" checked={a.choice === c} onChange={() => set(r, { choice: c, amount: c === "HOLD" && !a.amount ? String(Math.floor(Math.min(r.traced, r.fix || r.traced) / 100)) : a.amount })} data-testid={`change-${c}`} />{CHOICE[c]}</label>
                            ))}
                            {a.choice === "HOLD" && <label className="block">Hold amount (₹, whole rupees)<input className="input mono mt-1" inputMode="numeric" value={a.amount} onChange={(e) => set(r, { amount: e.target.value })} aria-invalid={amountError(r, a) !== null} data-testid="change-amount" />
                              {amountError(r, a) && <span className="mt-1 block text-[12.5px] text-[var(--bad)]" data-testid="amount-error">{amountError(r, a)}</span>}</label>}
                            <select className="input" value={a.reason} onChange={(e) => set(r, { reason: e.target.value })} data-testid="change-reason">
                              <option value="" disabled>Why?</option>
                              {CHANGE.map((x) => <option key={x}>{x}</option>)}
                            </select>
                            <input className="input" placeholder="Note (needed for Other)" value={a.note} onChange={(e) => set(r, { note: e.target.value })} data-testid="change-note" />
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-[var(--line)] pt-4">
        <ActForm action={sendPlanAction} hidden={{ case: caseId, plan }} label="Send the plan to Vikram" testid="send-plan" disabled={left.length > 0 || (unopened.length > 0 && !sure)} pendingLabel="Sending…" />
        {left.length ? <p className="text-[13px] muted">Review {left.map((r) => r.name).join(", ")} first.</p>
          : unopened.length > 0 ? <label className="flex items-center gap-2 text-[13px]" data-testid="unopened-confirm"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} data-testid="unopened-ok" />
              {count(unopened.length, "rows")} go as Scalpel drafted, unopened ({inr(unopened.reduce((t, r) => t + (r.choice === "HOLD" ? r.amount : 0), 0))} of holds). Vikram and Meera will see &ldquo;not opened&rdquo;.</label>
          : <p className="text-[13px] muted">Every row was opened.</p>}
      </div>
    </section>
  );
}
