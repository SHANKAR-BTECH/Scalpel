"use client";
/**
 * The trace, first thing on an alert: the device, the SIMs, every person they called, what each paid and where that
 * money is now at the bank. Telco-A's AI draws it from the call records; Imran keeps each link or rules it out in his
 * own words (a struck-through row, signed and kept in the record). The counts and the AI's note follow what he kept.
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bot, Check, ChevronDown, Undo2, X } from "lucide-react";
import { ActForm } from "./ActForm";
import { openLinkAction, reviewLinkAction } from "@/app/actions";
import { inr, when } from "@/lib/format";
import { CountUp } from "./CountUp";
import type { TraceView } from "@/lib/server/telco";

export interface TraceRow {
  key: string; who: string; phone: string; sims: string[]; calls: number; firstAt: number | null; callEnd?: number; seconds: number; shown: string[];
  paid: number | null; paidAt: number | null; mins: number | null; caseId: string | null; stillHere: number | null; opened: boolean;
  review: { verdict: "kept" | "ruled-out"; reason: string; by: string; at: string; code?: string | null;
    /** For an "Other" rule-out of a paid link: what the records say for each reason they can test. */
    recordsDisagree?: boolean; facts?: string[]; refused?: string[]; putBack?: boolean; was?: string | null } | null;
  /** This payment is counted on another alert (that line called last before it). */
  alsoOn: string | null;
}
type Sum = { people: number; calls: number; paid: number; paidLinks: number; here: number };
export interface TelcoTraceProps {
  alert: string; device: { label: string; sub: string }; simCount: number;
  /** The drawn network: device, SIMs, people called, bank cases. */
  view: TraceView;
  links: TraceRow[]; all: Sum; kept: Sum; ruledOut: number; aiNote: string; smallest: string | null;
  pins: { label: string; source: string }[];
  /** Why links can't change now (decided, or waiting for the shift lead), or null. */
  locked: string | null;
  /** The shift lead reads the analyst's trace (and opens its evidence) but never keeps or rules out a link. */
  lead?: { analyst: string } | null;
  /** The reasons a paid link can be ruled out for, which the server checks against the link's records. */
  codes?: Record<string, string>;
  /** Links the shift lead must open before he signs: the table shows every row when one is off the first 8. */
  must?: string[];
}

const mmss = (s: number) => (s >= 120 ? `${Math.round(s / 60)} min` : `${s} s`);

export function TelcoTrace(p: TelcoTraceProps) {
  const [all, setAll] = useState(false);
  const [ruling, setRuling] = useState<string | null>(null);
  // Links whose evidence is open on screen, and links he opened this visit (the record has the rest).
  const [ev, setEv] = useState<Set<string>>(new Set());
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const read = (l: TraceRow) => l.opened || seen.has(l.key);
  const router = useRouter();
  const openLink = (l: TraceRow, on = true) => {
    setEv((x) => { const y = new Set(x); if (on) y.add(l.key); else y.delete(l.key); return y; });
    // Once the open is on the record, the page reads again, so "Before you sign" shrinks as he opens rows.
    if (on && !read(l)) { setSeen((x) => new Set(x).add(l.key)); void openLinkAction(p.alert, l.key).then(() => router.refresh()).catch(() => {}); }
  };
  // Links counted on another alert go last: nothing to judge on them here.
  const sorted = [...p.links.filter((l) => !l.alsoOn), ...p.links.filter((l) => l.alsoOn)];
  const offFirst = (p.must ?? []).some((k) => !sorted.slice(0, 8).some((l) => l.key === k));
  const rows = all || offFirst ? sorted : sorted.slice(0, 8);
  // A name in "Before you sign" opens its row here.
  useEffect(() => {
    const on = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      const l = p.links.find((x) => x.key === key);
      if (!l) return;
      setAll(true);
      const box = document.querySelector<HTMLDetailsElement>("[data-testid=full-record]");
      if (box) box.open = true;
      openLink(l);
      setTimeout(() => document.querySelector(`[data-testid=trace-link][data-link="${CSS.escape(key)}"]`)?.scrollIntoView({ block: "center" }), 60);
    };
    window.addEventListener("scalpel-open-link", on);
    return () => window.removeEventListener("scalpel-open-link", on);
  });
  const k = p.kept;
  const edit = !p.locked && !p.lead;
  const [code, setCode] = useState("");
  const paidHere = p.links.filter((l) => l.paid && !l.alsoOn);
  const reviewedPaid = paidHere.filter((l) => l.review).length;
  return (
    <section className="card p-4" data-testid="telco-trace">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3>Every link the AI drew</h3>
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex items-center gap-1.5 text-[12.5px] muted"><Bot size={13} aria-hidden />Drawn by Telco-A&apos;s AI from the call records. {p.lead ? `${p.lead.analyst} keeps or rules out each link; you read them.` : "You keep or rule out each link."}</p>
        </div>
      </div>

      <ol className="mt-3 grid gap-2 text-[13px] sm:grid-cols-5" data-testid="trace-chain">
        <li className="rounded-xl bg-[var(--phone-tint,#eef4ff)] px-3 py-2"><span className="label block">Device</span><b className="block">{p.device.label}</b><span className="block mono text-[11.5px] muted">{p.device.sub}</span></li>
        <li className="rounded-xl bg-white/70 px-3 py-2"><span className="label block">SIMs</span><b className="block">{p.simCount || "one line"}</b></li>
        <li className="rounded-xl bg-white/70 px-3 py-2" data-testid="trace-people"><span className="label block">{p.all.paidLinks ? "People called" : "Called most often"}</span><b className="block">{p.all.people}</b>{p.ruledOut > 0 && <span className="block text-[11.5px] muted">{p.ruledOut} ruled out</span>}</li>
        <li className="rounded-xl bg-white/70 px-3 py-2" data-testid="trace-paid"><span className="label block">Paid after a call</span><b className="block">{k.paidLinks ? <><CountUp value={k.paid} format="inr" /> · {k.paidLinks} people</> : "nobody"}</b></li>
        <li className="rounded-xl bg-[var(--good-tint,#eaf7ef)] px-3 py-2" data-testid="trace-here"><span className="label block">Bank can still hold</span><b className="block">{k.paidLinks ? <CountUp value={k.here} format="inr" /> : "–"}</b>{k.paidLinks > 0 && <span className="block text-[11.5px] muted">{inr(Math.max(0, k.paid - k.here))} already gone</span>}</li>
      </ol>

      <p className="mt-3 text-[13px]" data-testid="trace-ai-note"><b>AI:</b> {p.aiNote}{p.smallest && <> {p.smallest}</>}</p>
      {p.locked && <p className="mt-1 text-[12.5px] text-[var(--warn)]" data-testid="trace-locked">{p.locked}</p>}
      {p.lead && <p className="mt-1 text-[12.5px]" data-testid="trace-read-only"><b>{p.lead.analyst}&apos;s trace, read only.</b> Open any link&apos;s evidence to check it yourself; your opens are in the record.</p>}
      {paidHere.length > 0 && !p.lead && (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-[13px]" data-testid="trace-reviewed">
          <span className={reviewedPaid === paidHere.length ? "text-[var(--good,#1a7f4b)]" : ""}><b>{reviewedPaid} of {paidHere.length}</b> paid links have a verdict.</span>
        </div>
      )}

      <ul className="mt-3 divide-y divide-[var(--line)] border-y border-[var(--line)]">
        {rows.map((l) => {
          const out = l.review?.verdict === "ruled-out";
          const mine = edit && !l.alsoOn;
          return (
            <li key={l.key} className={`py-2.5 ${l.alsoOn ? "opacity-60" : ""}`} data-testid="trace-link" data-link={l.key} data-out={out ? "yes" : "no"} data-paid={l.paid ? "yes" : "no"}>
              <div className="grid items-start gap-x-4 gap-y-1 text-[13px] md:grid-cols-[minmax(140px,0.9fr)_minmax(170px,1.1fr)_minmax(150px,1fr)_minmax(160px,1fr)_190px]">
                <span className={`mono text-[12px] ${out ? "line-through muted" : ""}`}>{l.sims.length ? l.sims.slice(0, 2).join(", ") : "–"}{l.sims.length > 2 ? ` +${l.sims.length - 2}` : ""}</span>
                <span className={out ? "line-through muted" : ""}><b>{l.who}</b>{l.calls > 0 && <span className="block text-[12px] muted">{l.calls} call{l.calls === 1 ? "" : "s"}, {mmss(l.seconds)} total{l.callEnd ? ` · Call ended ${when(l.callEnd)}` : ""}{l.firstAt ? ` · first ${when(l.firstAt)}` : ""}</span>}{!l.calls && <span className="block text-[12px] muted">{l.phone}</span>}</span>
                <span className={out || l.alsoOn ? "muted" : ""}><span className={out ? "line-through" : ""}>{l.paid ? <><b>{inr(l.paid)}</b> paid<span className="block text-[12px] muted">{l.mins === 0 ? "while the call was on" : `${l.mins} min after the call`}</span></> : <span className="muted">no payment</span>}</span>{l.alsoOn && <span className="chip chip-grey mt-0.5" data-testid="link-also-on" title="Another line called this person last before the payment, so the payment is counted there.">counted on {l.alsoOn}</span>}</span>
                <span className={out ? "line-through muted" : ""}>{l.caseId ? <><span className="mono">{l.caseId}</span>{l.stillHere !== null && <span className="block text-[12px]">{l.stillHere > 0 ? <>still at the bank <b>{inr(l.stillHere)}</b></> : <span className="text-[var(--bad)]">all gone</span>}</span>}</> : <span className="muted">no bank case</span>}</span>
                <span className="flex flex-wrap items-center gap-1.5 md:justify-end">
                  {l.review?.verdict === "kept" && <span className="chip chip-good" data-testid="link-kept"><Check size={11} aria-hidden />{l.review.putBack ? `Put back by ${l.review.by}` : "Kept"}</span>}
                  {mine && !out && l.review?.verdict !== "kept" && <ActForm action={reviewLinkAction} hidden={{ alert: p.alert, link: l.key, verdict: "kept" }} label="Keep" variant="ghost" size="sm" testid="link-keep"
                    blocked={l.calls > 0 && !read(l) ? "Open the evidence first: the calls, the number shown, the payment." : null} onBlocked={() => openLink(l)} />}
                  {mine && !out && ruling !== l.key && <button type="button" className="btn btn-ghost btn-sm" data-testid="link-rule-out" onClick={() => { setRuling(l.key); setCode(""); }}><X size={12} aria-hidden />Rule out</button>}
                  {mine && out && <ActForm action={reviewLinkAction} hidden={{ alert: p.alert, link: l.key, verdict: "kept" }} label={<><Undo2 size={12} aria-hidden />Put back</>} variant="ghost" size="sm" testid="link-put-back" />}
                </span>
              </div>
              {l.review?.putBack && <p className="mt-1 text-[12.5px]" data-testid="link-putback">{l.review.was ? <>{l.review.was} </> : null}{l.review.by.charAt(0).toUpperCase() + l.review.by.slice(1)} put it back, {l.review.at}: &ldquo;{l.review.reason.replace(/^Put back by the shift lead: /, "")}&rdquo;</p>}
              {(out || l.review?.putBack) && (l.review!.refused?.length ?? 0) > 0 && <p className="mt-1 text-[12.5px] text-[var(--warn)]" data-testid="link-refused">Tried first, refused by the records: {l.review!.refused!.join("; ")}.</p>}
              {out && (l.review!.facts?.length ?? 0) > 0 && <ul className="mt-1 list-disc pl-5 text-[12px] muted" data-testid="link-facts"><li className="list-none -ml-5 font-medium">{l.review!.recordsDisagree ? "Records disagree. " : ""}What the records say:</li>{l.review!.facts!.map((f) => <li key={f}>{f}</li>)}</ul>}
              {out && <p className="mt-1 text-[12.5px] text-[var(--warn)]" data-testid="link-ruled">Ruled out by {l.review!.by}, {l.review!.at}{l.review!.code && p.codes?.[l.review!.code] ? <> · <b>{(p.codes[l.review!.code] ?? "").replace(/ \(.*\)$/, "")}</b></> : null}: &ldquo;{l.review!.reason}&rdquo;</p>}
              {ruling === l.key && (
                <ActForm action={reviewLinkAction} hidden={{ alert: p.alert, link: l.key, verdict: "ruled-out" }} label="Rule it out" variant="danger" size="sm" testid="link-rule-confirm" className="mt-2 flex flex-wrap items-start gap-2" onDone={() => setRuling(null)}
                  blocked={l.paid && p.codes && !code ? "Pick the reason the records can check." : null}>
                  {l.paid && p.codes && <select name="code" value={code} onChange={(e) => setCode(e.target.value)} className="input py-1.5" data-testid="link-code">
                    <option value="">Why? The records check it</option>
                    {Object.entries(p.codes).map(([k, v]) => <option key={k} value={k}>{k === "OTHER" ? "Other (the shift lead checks it before the cut)" : v}</option>)}
                  </select>}
                  <input name="reason" placeholder="Why this person doesn't belong to this line (your words)" className="input min-w-[260px] flex-1 py-1.5" data-testid="link-reason" />
                </ActForm>
              )}
              {l.calls > 0 && (
                <details className="mt-1 text-[12.5px]" open={ev.has(l.key)} onToggle={(e) => { const on = (e.target as HTMLDetailsElement).open; if (on !== ev.has(l.key)) openLink(l, on); }} data-testid="link-evidence" data-read={read(l) ? "yes" : "no"}>
                  <summary className="cursor-pointer"><span className={read(l) ? "muted" : "font-medium text-[var(--warn)]"}>{read(l) ? "Evidence (read)" : p.lead ? "Evidence: open to check it" : "Evidence: open before you keep it"}</span></summary>
                  <p className="mt-1" data-testid="link-evidence-line">
                    {l.phone} · {l.calls} call{l.calls === 1 ? "" : "s"} from {l.sims.slice(0, 2).join(", ")}{l.sims.length > 2 ? ` +${l.sims.length - 2}` : ""}, {mmss(l.seconds)} total{l.callEnd ? ` · Call ended ${when(l.callEnd)}` : ""}
                    {" · "}{l.shown.length ? <>showed <b>{l.shown.join(", ")}</b> (someone else&apos;s number)</> : "showed the line's own number"}
                    {l.paid && l.paidAt ? <> · paid <b>{inr(l.paid)}</b> {when(l.paidAt)}, {l.mins === 0 ? "while the call was on" : `${l.mins} min after`}</> : " · no payment"}
                  </p>
                </details>
              )}
            </li>
          );
        })}
      </ul>
      {p.links.length > 8 && !offFirst && (
        <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={() => setAll((x) => !x)} data-testid="trace-show-all">
          <ChevronDown size={13} aria-hidden className={all ? "rotate-180" : ""} />{all ? "Show fewer" : `Show all ${p.links.length} people`}
        </button>
      )}

      {p.pins.length > 0 && (() => {
        const by = new Map<string, number>();
        for (const x of p.pins) by.set(x.source, (by.get(x.source) ?? 0) + 1);
        return (
          <details className="mt-3" data-testid="trace-pins">
            <summary className="cursor-pointer text-[13px]"><span className="label">Records pinned to this trace ({p.pins.length})</span> <span className="muted">· {[...by.entries()].map(([k, n]) => `${n} ${k === "AI" ? "by the AI" : k === "Automatic" ? "from the automatic checks" : `by ${k}`}`).join(", ")}</span></summary>
            <ul className="mt-1.5 flex flex-wrap gap-1.5 text-[12px]">
              {p.pins.map((x, i) => <li key={i} className="chip chip-grey chip-wrap" data-testid="trace-pin" data-source={x.source}><b>{x.source}</b>&nbsp;{x.label}</li>)}
            </ul>
          </details>
        );
      })()}
    </section>
  );
}
