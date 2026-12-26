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
import { crossCheckAction, readShownAction } from "@/app/actions";
import { count, inr } from "@/lib/format";
import type { TraceView } from "@/lib/server/telco";

export interface WorkLink {
  key: string; who: string; paid: number; mins: number | null;
  /** Paid before the call ended. */
  during: boolean;
  /** Why the AI left it to him, when it is not the time alone. */
  why: string[];
  /** Raw times from the records, as shown to him. */
  callEnd: string; paidAt: string;
  review: { verdict: "kept" | "ruled-out"; reason: string; by: string; blind: "match" | "nomatch" | null } | null;
}
export interface Problem { texts: string[]; piece: string; title: string; cols: string[]; rows: string[][]; total: number; opened: boolean }
export interface TelcoWorkProps {
  alert: string; view: TraceView;
  /** Everyone and every SIM, for the full-size graph. */
  full: TraceView; title: string; out: string[];
  /** One line: each system's own count and what the AI read. */
  sourceLine: string; unavailable: string;
  problems: Problem[];
  sample: WorkLink[]; doubts: WorkLink[];
  sampleState: { redrawn: boolean; misses: string[]; passed: boolean };
  /** The AI's other paid links: how many still wait, the money they lock, how many were kept on its rule. */
  /** The checks have run (saving his check runs them). */
  ran?: boolean;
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
  // The doubts he set with the one "Not linked: all" press (changing any row by hand ends it).
  const [together, setTogether] = useState(false);
  const edit = !p.locked && !p.readOnly;
  const todo = [...p.sample, ...p.doubts].filter((l) => !l.review);
  const unset = todo.filter((l) => !picks[l.key]);
  const mark: Record<string, "doubt" | "spot" | "done"> = {};
  for (const l of p.doubts) mark[l.key] = l.review ? "done" : "doubt";
  for (const l of p.sample) mark[l.key] = l.review ? "done" : "spot";
  const doubtsOpen = p.doubts.filter((l) => !l.review);
  const unread = [...new Set(p.problems.filter((x) => !x.opened).map((x) => x.piece))];
  const shown = unread.map((k) => <input key={k} type="hidden" name="shown" value={k} />);
  const go = (id: string) => document.querySelector(`[data-work="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  const agreed = p.sample.filter((l) => l.review?.verdict === "kept").length;
  const checked = p.sample.filter((l) => l.review).length;

  const gap = (l: WorkLink) => l.during ? "during the call" : l.mins === null ? "–" : `${l.mins} min after`;
  const row = (l: WorkLink, kind: "sample" | "doubt") => {
    const pk = picks[l.key];
    const r = l.review;
    const linked = kind === "sample" ? "match" : "tie", not = kind === "sample" ? "nomatch" : "notie";
    const set = (v: string) => { if (kind === "doubt") setTogether(false); setPicks((x) => { const y = { ...x }; if (y[l.key] === v) delete y[l.key]; else y[l.key] = v; return y; }); };
    return (
      <tr key={l.key} className="border-t border-[var(--line)] align-top" data-testid={kind === "doubt" ? "doubt" : "spot-check"} data-work={l.key} data-done={r ? "yes" : "no"}>
        <td className="py-2 pr-3"><b className={r?.verdict === "ruled-out" ? "line-through muted" : ""}>{l.who}</b>{l.why.map((w) => <span key={w} className="block text-[12px] muted">{w}</span>)}</td>
        <td className="py-2 pr-3 tabular-nums">{inr(l.paid)}</td>
        <td className="py-2 pr-3 mono text-[12px]">{l.callEnd}</td>
        <td className="py-2 pr-3 mono text-[12px]">{l.paidAt}</td>
        <td className="py-2 pr-3" data-testid="link-gap">{gap(l)}</td>
        <td className="py-2">
          {r ? <span className={`chip ${r.verdict === "kept" ? "chip-good" : kind === "sample" ? "chip-bad" : "chip-grey"}`} data-testid={r.verdict === "kept" ? "work-kept" : "work-out"}>
              {r.verdict === "kept" ? "Linked" : "Not linked"}{kind === "sample" ? (r.verdict === "kept" ? " · AI agrees" : " · AI said linked") : ""}</span>
            : edit ? (
              <div className="flex flex-wrap items-start gap-1.5">
                <Toggle on={pk === linked} onClick={() => set(linked)} testid={kind === "sample" ? "link-keep" : "doubt-fits"}><Check size={12} aria-hidden />Linked</Toggle>
                <Toggle on={pk === not} onClick={() => set(not)} testid={kind === "sample" ? "link-rule-out" : "doubt-notie"}><X size={12} aria-hidden />Not linked</Toggle>
                {pk && <input type="hidden" name={`pick:${l.key}`} value={pk} />}
                {pk === "nomatch" && <select name={`code:${l.key}`} className="input py-1 text-[12.5px]" data-testid="link-code" defaultValue="OTHER">
                  {Object.entries(p.codes).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}
                {(pk === "nomatch" || pk === "tie") && <input name={`why:${l.key}`} placeholder={pk === "tie" ? "What else shows this call led to the payment?" : "Why not? (your words)"} className="input min-w-[220px] flex-1 py-1 text-[12.5px]" data-testid="link-reason" />}
              </div>
            ) : <span className="muted text-[12px]">open</span>}
        </td>
      </tr>
    );
  };
  const groupHead = (title: string, says: string, action?: React.ReactNode) => (
    <tr className="border-t-2 border-[var(--line-strong)]"><td colSpan={5} className="py-2 pr-3"><b>{title}</b> <span className="muted">{says}</span></td><td className="py-2">{action}</td></tr>
  );

  return (
    <section className="card p-4" data-testid="telco-work">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2>The network</h2>
        {p.view.simsMore + p.view.peopleMore > 0 && <GraphButton view={p.full} title={p.title} out={new Set(p.out)} />}
      </div>
      <p className="mt-1 text-[13px]" data-testid="source-line"><b>AI read:</b> {p.sourceLine}</p>
      <p className="text-[13px] muted"><b>Not read:</b> {p.unavailable}</p>

      <div>
        <Graph view={p.view} out={new Set(p.out)} mark={p.readOnly ? undefined : mark} onPick={p.readOnly ? undefined : go} />
      </div>
      {p.locked && <p className="mt-2 text-[12.5px] text-[var(--warn)]" data-testid="trace-locked">{p.locked}</p>}

      {!p.readOnly && p.problems.length > 0 && (
        <div className="mt-4" data-testid="evidence-exceptions">
          <h3>What speaks against the alert</h3>
          <p className="text-[13px] muted">These records look like an ordinary line, not a fraud line. Read them before you decide.</p>
          <ul className="mt-2 grid gap-2">{p.problems.map((x) => {
            const table = (rows: string[][], head: boolean) => <table className="w-full table-fixed text-[12px]">{head && <thead><tr>{x.cols.map((c) => <th key={c} className="label pr-3 text-left">{c}</th>)}</tr></thead>}
              <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-[var(--line)] align-top">{r.map((c, j) => <td key={j} className="break-words py-1 pr-3">{c}</td>)}</tr>)}</tbody></table>;
            return (
              <li key={x.piece} className="min-w-0 border border-[var(--line)] border-l-[3px] border-l-[#e6cf6a] px-3 py-2 text-[13px]" data-testid="exception" data-read={x.opened ? "yes" : "no"}>
                {x.texts.map((t) => <p key={t} className="font-semibold">{t}</p>)}
                <p className="muted">{x.title}: {x.rows.length < x.total ? `${x.rows.length} of ${x.total.toLocaleString("en-IN")} listed` : count(x.total, "records")}</p>
                <div className="mt-1.5 overflow-x-auto"><div className="min-w-[560px]">{table(x.rows.slice(0, 3), true)}
                  {x.rows.length > 3 && <details className="border-t border-[var(--line)] pt-1"><summary className="cursor-pointer text-[12px]" data-testid="exception-more"><span className="link">Show {x.rows.length - 3} more</span></summary>{table(x.rows.slice(3), false)}</details>}
                </div></div>
              </li>
            );
          })}</ul>
          {edit && p.ran && !todo.length && unread.length > 0 && <ActForm action={readShownAction} hidden={{ alert: p.alert }} label="I have read these" size="sm" testid="evidence-read" className="mt-2">{shown}</ActForm>}
        </div>
      )}

      {!p.readOnly && (p.sample.length > 0 || p.doubts.length > 0) && (
        <div className="mt-4" id="crosscheck" data-testid="crosscheck">
          <h3>Did this call lead to the payment?</h3>
          <dl className="mt-1.5 grid gap-x-6 gap-y-1 text-[13px] md:grid-cols-2" data-testid="link-meaning">
            <div><dt className="inline font-semibold">Linked:</dt> <dd className="inline">paid during the call, or within 60 minutes after it ended. The payment counts on this alert.</dd></div>
            <div><dt className="inline font-semibold">Not linked:</dt> <dd className="inline">the payment has nothing to do with this call. It stays off this alert.</dd></div>
          </dl>
          <ActForm action={crossCheckAction} hidden={{ alert: p.alert }} label={p.ran ? "Save" : "Save and run the checks"} testid="crosscheck-save" className="mt-2"
            onDone={() => setTimeout(() => document.getElementById("decide")?.scrollIntoView({ behavior: "smooth", block: "start" }), 400)}
            noButton={!edit || !todo.length}
            blocked={unset.length ? `Answer ${unset.length === todo.length ? "every row" : unset.map((l) => l.who).join(", ")}.` : null}
            onBlocked={() => unset[0] && go(unset[0].key)}>
            {shown}{together && <input type="hidden" name="together" value="yes" />}
            <div className="mb-3 overflow-x-auto">
              <table className="w-full min-w-[760px] text-[13px]">
                <thead><tr className="text-left">{["Person", "Paid", "Call ended", "Paid at", "Gap", "Your answer"].map((h) => <th key={h} className="label pb-1 pr-3">{h}</th>)}</tr></thead>
                <tbody>
                  {p.sample.length > 0 && groupHead(`Check the AI (${p.sample.length}).`, `It has answered these already${todo.length ? "; its answer shows after you save" : ""}.${p.sampleState.redrawn ? " One miss, so more rows were added." : ""}`)}
                  {p.sample.map((l) => row(l, "sample"))}
                  {p.doubts.length > 0 && groupHead(`You decide (${p.doubts.length}).`, "The AI left these to you, mostly because the payment came more than 60 minutes after the call. Pick Linked only if something else ties them together. Press a pick again to clear it.",
                    edit && doubtsOpen.length > 1 && <button type="button" className="btn btn-sm btn-ghost" data-testid="notie-all" aria-pressed={together}
                      onClick={() => { setTogether(!together); setPicks((x) => together ? Object.fromEntries(Object.entries(x).filter(([k]) => !doubtsOpen.some((l) => l.key === k))) : { ...x, ...Object.fromEntries(doubtsOpen.map((l) => [l.key, "notie"])) }); }}><X size={12} aria-hidden />Not linked: all {doubtsOpen.length}</button>)}
                  {p.doubts.map((l) => row(l, "doubt"))}
                </tbody>
              </table>
            </div>
          </ActForm>
          {checked > 0 && <p className="mt-2 text-[13px]" data-testid="agreed-line">You and the AI agreed {agreed}/{checked}.</p>}
          {p.sampleState.misses.length >= 2
            ? <p className="mt-1 text-[13px] text-[var(--bad)]" data-testid="ai-missed">The AI missed {p.sampleState.misses.length}: judge the rest under Every link the AI drew.</p>
            : p.rest.accepted > 0
              ? <p className="mt-1 text-[12.5px] muted" data-testid="accepted-line">{p.rest.accepted} kept on the AI&apos;s rule.</p>
              : p.rest.left > 0 && <p className="mt-1 text-[12.5px] muted" data-testid="rest-line">The other {p.rest.left} links ({inr(p.rest.locks)}) are kept on the AI&apos;s rule once your check passes.</p>}
        </div>
      )}
    </section>
  );
}
