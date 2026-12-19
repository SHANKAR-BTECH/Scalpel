"use client";
/**
 * The analyst's work on an alert, in one short path:
 * 1. What Telco-A's systems sent and what the AI read (one line), with only the rows that don't fit to open.
 * 2. The AI's network map, small.
 * 3. One cross-check table: a blind sample (he sees the raw call and payment times, never the AI's answer first)
 *    and the AI's doubts. One Save. One miss draws more rows; two switch the AI's shortcut off.
 * The AI's other links are kept on its rule when he records his call, only after the sample passed.
 */
import { useState } from "react";
import { Check, X } from "lucide-react";
import { ActForm } from "./ActForm";
import { Graph } from "./NumberTrace";
import { GraphButton } from "./GraphPanel";
import { crossCheckAction, openEvidenceAction } from "@/app/actions";
import { inr } from "@/lib/format";
import type { TraceView } from "@/lib/server/telco";

export interface WorkLink {
  key: string; who: string; paid: number; mins: number | null;
  /** Raw times from the records, as shown to him. */
  callEnd: string; paidAt: string;
  review: { verdict: "kept" | "ruled-out"; reason: string; by: string; blind: "match" | "nomatch" | null } | null;
}
export interface Problem { text: string; piece: string; title: string; cols: string[]; rows: string[][]; total: number; opened: boolean }
export interface TelcoWorkProps {
  alert: string; view: TraceView; title: string; out: string[];
  /** One line: each system's own count and what the AI read. */
  sourceLine: string; unavailable: string;
  problems: Problem[];
  sample: WorkLink[]; doubts: WorkLink[];
  sampleState: { redrawn: boolean; misses: string[]; passed: boolean };
  /** The AI's other paid links: how many still wait, the money they lock, how many were kept on its rule. */
  rest: { left: number; locks: number; accepted: number };
  codes: Record<string, string>;
  locked: string | null;
  readOnly?: boolean;
}

const Toggle = ({ on, onClick, children, testid }: { on: boolean; onClick: () => void; children: React.ReactNode; testid: string }) =>
  <button type="button" className={`btn btn-sm ${on ? "" : "btn-ghost"}`} aria-pressed={on} onClick={onClick} data-testid={testid}
    style={on ? { background: "var(--fg)", color: "#fff", borderColor: "var(--fg)" } : undefined}>{children}</button>;

export function TelcoWork(p: TelcoWorkProps) {
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const edit = !p.locked && !p.readOnly;
  const todo = [...p.sample, ...p.doubts].filter((l) => !l.review);
  const unset = todo.filter((l) => !picks[l.key]);
  const mark: Record<string, "doubt" | "spot" | "done"> = {};
  for (const l of p.doubts) mark[l.key] = l.review ? "done" : "doubt";
  for (const l of p.sample) mark[l.key] = l.review ? "done" : "spot";
  const go = (id: string) => document.querySelector(`[data-work="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  const agreed = p.sample.filter((l) => l.review?.verdict === "kept").length;
  const checked = p.sample.filter((l) => l.review).length;

  const row = (l: WorkLink, kind: "sample" | "doubt") => {
    const pk = picks[l.key];
    const r = l.review;
    return (
      <tr key={l.key} className="border-t border-[var(--line)] align-top" data-testid={kind === "doubt" ? "doubt" : "spot-check"} data-work={l.key} data-done={r ? "yes" : "no"}>
        <td className="py-2 pr-3"><b className={r?.verdict === "ruled-out" ? "line-through muted" : ""}>{l.who}</b>{kind === "doubt" && <span className="block text-[12px] muted">{l.mins} min after the call</span>}</td>
        <td className="py-2 pr-3 tabular-nums">{inr(l.paid)}</td>
        <td className="py-2 pr-3 mono text-[12px]">{l.callEnd}</td>
        <td className="py-2 pr-3 mono text-[12px]">{l.paidAt}</td>
        <td className="py-2">
          {r ? (kind === "sample"
            ? <span className={`chip ${r.verdict === "kept" ? "chip-good" : "chip-bad"}`} data-testid={r.verdict === "kept" ? "work-kept" : "work-out"}>{r.blind === "nomatch" || r.verdict === "ruled-out" ? "No match · AI said match" : "Match · AI agrees"}</span>
            : <span className={`chip ${r.verdict === "kept" ? "chip-good" : "chip-grey"}`} data-testid={r.verdict === "kept" ? "work-kept" : "work-out"}>{r.verdict === "kept" ? "Tied" : "No tie"}</span>)
            : edit ? (
              <div className="flex flex-wrap items-start gap-1.5">
                {kind === "sample"
                  ? <><Toggle on={pk === "match"} onClick={() => setPicks((x) => ({ ...x, [l.key]: "match" }))} testid="link-keep"><Check size={12} aria-hidden />Match</Toggle>
                      <Toggle on={pk === "nomatch"} onClick={() => setPicks((x) => ({ ...x, [l.key]: "nomatch" }))} testid="link-rule-out"><X size={12} aria-hidden />No match</Toggle></>
                  : <><Toggle on={pk === "tie"} onClick={() => setPicks((x) => ({ ...x, [l.key]: "tie" }))} testid="doubt-fits"><Check size={12} aria-hidden />Tie</Toggle>
                      <Toggle on={pk === "notie"} onClick={() => setPicks((x) => ({ ...x, [l.key]: "notie" }))} testid="doubt-notie"><X size={12} aria-hidden />No tie</Toggle></>}
                {pk && <input type="hidden" name={`pick:${l.key}`} value={pk} />}
                {pk === "nomatch" && <select name={`code:${l.key}`} className="input py-1 text-[12.5px]" data-testid="link-code" defaultValue="OTHER">
                  {Object.entries(p.codes).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}
                {(pk === "nomatch" || pk === "tie") && <input name={`why:${l.key}`} placeholder={pk === "tie" ? "Why it belongs (your words)" : "Why not (your words)"} className="input min-w-[220px] flex-1 py-1 text-[12.5px]" data-testid="link-reason" />}
              </div>
            ) : <span className="muted text-[12px]">open</span>}
        </td>
      </tr>
    );
  };

  return (
    <section className="card p-4" data-testid="telco-work">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2>The network</h2>
        <GraphButton view={p.view} title={p.title} out={new Set(p.out)} />
      </div>
      <p className="mt-1 text-[13px]" data-testid="source-line"><b>AI read:</b> {p.sourceLine}</p>
      <p className="text-[13px] muted"><b>Not read:</b> {p.unavailable}</p>

      {!p.readOnly && p.problems.length > 0 && (
        <ul className="mt-3 grid gap-1.5" data-testid="evidence-exceptions">{p.problems.map((x) => {
          const seen = x.opened || opened.has(x.piece);
          return (
            <li key={x.text} className="border border-[var(--line)] border-l-[3px] border-l-[#e6cf6a] px-3 py-2 text-[13px]" data-testid="exception">
              <details onToggle={(e) => { if ((e.target as HTMLDetailsElement).open && !seen) { setOpened((o) => new Set(o).add(x.piece)); void openEvidenceAction(p.alert, x.piece); } }}>
                <summary className="cursor-pointer" data-testid="open-piece"><b>Doesn&apos;t fit the alert:</b> {x.text} · <span className="link">{seen ? `${x.title} opened ✓` : `Open ${x.title}`}</span></summary>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-[12px]"><thead><tr>{x.cols.map((c) => <th key={c} className="label pr-3 text-left">{c}</th>)}</tr></thead>
                    <tbody>{x.rows.map((r, i) => <tr key={i} className="border-t border-[var(--line)]">{r.map((c, j) => <td key={j} className="py-1 pr-3">{c}</td>)}</tr>)}</tbody></table>
                  <p className="mt-1 text-[11.5px] muted">{x.rows.length} shown of {x.total}</p>
                </div>
              </details>
            </li>
          );
        })}</ul>
      )}

      <div className="mt-3 max-w-[1120px]">
        <Graph view={p.view} step={7} out={new Set(p.out)} mark={p.readOnly ? undefined : mark} onPick={p.readOnly ? undefined : go} calm next={null} />
      </div>
      {p.locked && <p className="mt-2 text-[12.5px] text-[var(--warn)]" data-testid="trace-locked">{p.locked}</p>}

      {!p.readOnly && (p.sample.length > 0 || p.doubts.length > 0) && (
        <div className="mt-4" id="crosscheck" data-testid="crosscheck">
          <h3>Check the AI yourself</h3>
          <p className="text-[13px] muted">Do the call and payment times match?{todo.length ? " The AI's answer shows after you save." : ""}{p.sampleState.redrawn ? " One miss, so more links were added." : ""}</p>
          <ActForm action={crossCheckAction} hidden={{ alert: p.alert }} label="Save" size="sm" testid="crosscheck-save" className="mt-2"
            noButton={!edit || !todo.length}
            blocked={unset.length ? `Set ${unset.length === todo.length ? "every row" : unset.map((l) => l.who).join(", ")}.` : null}
            onBlocked={() => unset[0] && go(unset[0].key)}>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead><tr className="text-left">{["Person", "Paid", "Call ended", "Paid at", "Your check"].map((h) => <th key={h} className="label pb-1 pr-3">{h}</th>)}</tr></thead>
                <tbody>
                  {p.sample.map((l) => row(l, "sample"))}
                  {p.doubts.length > 0 && <tr><td colSpan={5} className="label pt-3">The AI isn&apos;t sure: paid over an hour after the call</td></tr>}
                  {p.doubts.map((l) => row(l, "doubt"))}
                </tbody>
              </table>
            </div>
          </ActForm>
          {checked > 0 && <p className="mt-2 text-[13px]" data-testid="agreed-line">You and the AI agreed {agreed}/{checked}.</p>}
          {p.sampleState.misses.length >= 2
            ? <p className="mt-1 text-[13px] text-[var(--bad)]" data-testid="ai-missed">The AI missed {p.sampleState.misses.length}: judge the other links in the full record.</p>
            : p.rest.accepted > 0
              ? <p className="mt-1 text-[12.5px] muted" data-testid="accepted-line">{p.rest.accepted} kept on the AI&apos;s rule.</p>
              : p.rest.left > 0 && <p className="mt-1 text-[12.5px] muted" data-testid="rest-line">The other {p.rest.left} links ({inr(p.rest.locks)}) are kept on the AI&apos;s rule once your check passes.</p>}
        </div>
      )}
    </section>
  );
}
