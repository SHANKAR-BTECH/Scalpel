"use client";
/**
 * The analyst's work on an alert: the AI's network map, the links the AI itself doubts, and the AI's links he checks
 * himself. Once his checks pass and every doubt is settled, he accepts the AI's other links in one logged act.
 * Every verdict changes the money figure and the map (the page reloads from the server after each action).
 */
import { useState } from "react";
import { AlertTriangle, Check, Search, X } from "lucide-react";
import { ActForm } from "./ActForm";
import { Graph } from "./NumberTrace";
import { GraphButton } from "./GraphPanel";
import { acceptAiLinksAction, openEvidenceAction, openLinkAction, reviewLinkAction } from "@/app/actions";
import { inr } from "@/lib/format";
import type { TraceView } from "@/lib/server/telco";

export interface WorkLink {
  key: string; who: string; paid: number; mins: number | null; line: string; opened: boolean;
  /** For a doubt: why the AI doubts it. */
  fails?: string[];
  review: { verdict: "kept" | "ruled-out"; reason: string; by: string } | null;
}
export interface TelcoWorkProps {
  alert: string; view: TraceView; title: string; out: string[];
  doubts: WorkLink[]; spots: WorkLink[];
  /** The AI's other paid links: how many still wait for a verdict, and the money they lock. */
  rest: { left: number; locks: number; accepted: number };
  /** Spot-checks he ruled out: the AI got these wrong. */
  failed: string[];
  codes: Record<string, string>;
  /** Why nothing can change now (decided, waiting for the shift lead, or the shift lead reading), or null. */
  locked: string | null;
  /** The shift lead sees the map only. */
  readOnly?: boolean;
  /** What in the evidence doesn't fit the alert, the record it is in, and the call it bears on. */
  exceptions?: { text: string; piece: string; pieceTitle: string; affects: string | null }[];
}

export function TelcoWork(p: TelcoWorkProps) {
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [ruling, setRuling] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const read = (l: WorkLink) => l.opened || seen.has(l.key);
  const open = (l: WorkLink) => { if (!read(l)) { setSeen((x) => new Set(x).add(l.key)); void openLinkAction(p.alert, l.key); } };
  const mark: Record<string, "doubt" | "spot" | "done"> = {};
  for (const l of p.doubts) mark[l.key] = l.review ? "done" : "doubt";
  for (const l of p.spots) mark[l.key] = l.review ? "done" : "spot";
  const pick = (id: string) => { const el = document.querySelector(`[data-work="${CSS.escape(id)}"]`); if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); (el.querySelector("details") as HTMLDetailsElement | null)?.setAttribute("open", ""); } };
  const edit = !p.locked && !p.readOnly;
  const nextL = p.locked ? undefined : [...p.doubts, ...p.spots].find((l) => !l.review);
  const spotsDone = p.spots.every((l) => l.review?.verdict === "kept");
  const doubtsDone = p.doubts.every((l) => l.review);

  const card = (l: WorkLink, kind: "doubt" | "spot") => {
    const out = l.review?.verdict === "ruled-out";
    return (
      <li key={l.key} className={`card-flat border px-3 py-2.5 ${kind === "doubt" && !l.review ? "border-[var(--hi)] bg-[var(--hi-tint,#fff8d6)]" : "border-[var(--line)]"}`} data-testid={kind === "doubt" ? "doubt" : "spot-check"} data-work={l.key} data-link={l.key} data-done={l.review ? "yes" : "no"}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className={out ? "line-through muted" : ""}><b>{l.who}</b> · {inr(l.paid)} · {l.mins === 0 ? "paid during the call" : `paid ${l.mins} min after`}</span>
          {l.review && <span className={`chip ${out ? "chip-bad" : "chip-good"}`} data-testid={out ? "work-out" : "work-kept"}>{out ? <><X size={11} aria-hidden />Ruled out</> : <><Check size={11} aria-hidden />{kind === "spot" ? "Matches" : "Tied to the line"}</>}</span>}
        </div>
        {kind === "doubt" && l.fails?.map((f) => <p key={f} className="mt-0.5 text-[12.5px] text-[var(--warn)]" data-testid="doubt-reason">The AI&apos;s tie rule: {f}</p>)}
        {l.review?.reason && <p className="mt-0.5 text-[12.5px] muted">{l.review.by}: &ldquo;{l.review.reason}&rdquo;</p>}
        <details className="mt-1 text-[12.5px]" data-testid="link-evidence" data-read={read(l) ? "yes" : "no"} onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) open(l); }}>
          <summary className="cursor-pointer"><span className={read(l) ? "muted" : "font-medium"}>{read(l) ? "Call and payment rows (read)" : "Open the call and payment rows"}</span></summary>
          <p className="mt-1 mono text-[12px]">{l.line}</p>
        </details>
        {edit && !l.review && ruling !== l.key && (
          <div className="mt-2 flex flex-wrap items-start gap-2">
            {kind === "spot"
              ? <ActForm action={reviewLinkAction} hidden={{ alert: p.alert, link: l.key, verdict: "kept" }} label={<><Check size={12} aria-hidden />Matches</>} size="sm" testid="link-keep"
                  blocked={read(l) ? null : "Open the call and payment rows first."} onBlocked={() => pick(l.key)} />
              : <>
                  <ActForm action={reviewLinkAction} hidden={{ alert: p.alert, link: l.key, verdict: "kept" }} label={<><Check size={12} aria-hidden />Tie it to the line</>} size="sm" testid="doubt-fits" className="flex flex-1 flex-wrap items-start gap-2"
                    blocked={read(l) ? null : "Open the call and payment rows first."} onBlocked={() => pick(l.key)}>
                    <input name="reason" placeholder="Why it belongs to this line anyway (your words; the shift lead reads them)" className="input min-w-[260px] flex-1 py-1.5" data-testid="link-reason" />
                  </ActForm>
                  <ActForm action={reviewLinkAction} hidden={{ alert: p.alert, link: l.key, verdict: "ruled-out", code: "NO_TIE" }} label={<><X size={12} aria-hidden />No tie</>} variant="ghost" size="sm" testid="doubt-notie" className="flex flex-wrap items-start gap-2"
                    blocked={read(l) ? null : "Open the call and payment rows first."} onBlocked={() => pick(l.key)}>
                    <input type="hidden" name="reason" value={`Paid ${l.mins} min after the call: no tie to this line under the AI's own rule.`} />
                  </ActForm>
                </>}
            {kind === "spot" && <button type="button" className="btn btn-ghost btn-sm" data-testid="link-rule-out" onClick={() => { setRuling(l.key); setCode(""); }}><X size={12} aria-hidden />Doesn&apos;t match</button>}
          </div>
        )}
        {ruling === l.key && (
          <ActForm action={reviewLinkAction} hidden={{ alert: p.alert, link: l.key, verdict: "ruled-out" }} label="Rule it out" variant="danger" size="sm" testid="link-rule-confirm" className="mt-2 flex flex-wrap items-start gap-2" onDone={() => setRuling(null)}
            blocked={!code ? "Pick the reason the records can check." : null}>
            <select name="code" value={code} onChange={(e) => setCode(e.target.value)} className="input py-1.5" data-testid="link-code">
              <option value="">Why? The records check it</option>
              {Object.entries(p.codes).map(([k, v]) => <option key={k} value={k}>{k === "OTHER" ? "Other (the shift lead checks it)" : v}</option>)}
            </select>
            <input name="reason" placeholder="Why this person doesn't belong to this line (your words)" className="input min-w-[260px] flex-1 py-1.5" data-testid="link-reason" />
          </ActForm>
        )}
      </li>
    );
  };

  return (
    <section className="card p-4" data-testid="telco-work">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2>The network</h2>
        <GraphButton view={p.view} title={p.title} out={new Set(p.out)} />
      </div>
      {!p.readOnly && (p.doubts.length > 0 || p.spots.length > 0) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]" data-testid="map-legend">
          {nextL ? <span><b>Next:</b> {nextL.who} · <button type="button" className="link" onClick={() => pick(nextL.key)} data-testid="map-next">work it</button></span> : <span><b>All marked links are done.</b></span>}
          <span className="inline-flex items-center gap-1.5"><span className="mono border border-[var(--fg)] bg-[var(--hi)] px-1 text-[10px]">DOUBT</span>the AI isn&apos;t sure: tie it or not</span>
          <span className="inline-flex items-center gap-1.5"><span className="mono border border-[var(--fg)] bg-[var(--hi)] px-1 text-[10px]">CHECK</span>check the AI yourself</span>
          <span className="inline-flex items-center gap-1.5"><span className="mono px-1 text-[10px] text-[var(--good)]">✓ DONE</span>your verdict is in</span>
          <span className="muted">Click a marked person to work it.</span>
        </div>
      )}
      <Graph view={p.view} step={7} out={new Set(p.out)} mark={p.readOnly ? undefined : mark} onPick={p.readOnly ? undefined : pick} calm next={p.readOnly ? null : nextL?.key ?? null} />
      {p.locked && <p className="mt-2 text-[12.5px] text-[var(--warn)]" data-testid="trace-locked">{p.locked}</p>}

      {!p.readOnly && (p.exceptions?.length ?? 0) > 0 && (
        <div className="mt-4" data-testid="evidence-exceptions">
          <h3 className="flex items-center gap-1.5"><AlertTriangle size={15} aria-hidden />Doesn&apos;t fit the alert</h3>
          <ul className="mt-2 grid gap-2">{p.exceptions!.map((x) => (
            <li key={x.text} className="card-flat border border-[var(--hi)] bg-[var(--hi-tint,#fff8d6)] px-3 py-2.5 text-[13px]" data-testid="exception">
              <p>{x.text}</p>
              {x.affects && <p className="mt-0.5 text-[12.5px] text-[var(--warn)]">Bears on: {x.affects}</p>}
              <button type="button" className="btn btn-ghost btn-sm mt-1.5" data-testid="open-piece" onClick={() => { if (x.piece !== "checks") void openEvidenceAction(p.alert, x.piece); const t = document.querySelector(x.piece === "checks" ? "#decide" : `[data-testid=piece-${x.piece}]`) as HTMLElement | null; t?.scrollIntoView({ behavior: "smooth", block: "center" }); if (x.piece !== "checks") t?.click(); }}>{x.piece === "checks" ? "See the checks" : `Open the ${x.pieceTitle.toLowerCase()}`}</button>
            </li>))}</ul>
        </div>
      )}
      {!p.readOnly && p.doubts.length > 0 && (
        <div className="mt-4" id="doubts">
          <h3 className="flex items-center gap-1.5"><AlertTriangle size={15} aria-hidden />The AI doubts {p.doubts.length === 1 ? "this link" : `these ${p.doubts.length} links`}</h3>
          <ul className="mt-2 grid gap-2">{p.doubts.map((l) => card(l, "doubt"))}</ul>
        </div>
      )}
      {!p.readOnly && p.spots.length > 0 && (
        <div className="mt-4" id="spots">
          <h3 className="flex items-center gap-1.5"><Search size={15} aria-hidden />Check the AI on {p.spots.length === 1 ? "this link" : `these ${p.spots.length} links`}</h3>
          <ul className="mt-2 grid gap-2">{p.spots.map((l) => card(l, "spot"))}</ul>
          {p.failed.length > 0
            ? <p className="mt-2 text-[13px] text-[var(--bad)]" data-testid="ai-missed">The AI got {p.failed.join(", ")} wrong. Give every other paid link your own verdict in the full record below.</p>
            : edit && p.rest.left > 0 && (
              <ActForm action={acceptAiLinksAction} hidden={{ alert: p.alert }} label={`Accept the AI's other ${p.rest.left} link${p.rest.left === 1 ? "" : "s"} · holds ${inr(p.rest.locks)}`} size="sm" testid="accept-ai-links" className="mt-3"
                blocked={!spotsDone ? "Check each link above first: open its rows, then Matches or Doesn't match." : !doubtsDone ? "Settle the AI's doubts first." : null}
                onBlocked={() => { const l = [...p.doubts, ...p.spots].find((x) => !x.review); if (l) pick(l.key); }} />
            )}
          {p.rest.accepted > 0 && <p className="mt-2 text-[12.5px] muted" data-testid="accepted-line">{p.rest.accepted} link{p.rest.accepted === 1 ? "" : "s"} accepted on the AI&apos;s rules after your checks.</p>}
        </div>
      )}
    </section>
  );
}
