"use client";
/**
 * Step 1 on an alert: the evidence. What the alert claims next to what Telco-A's records show, the things that don't
 * fit the alert first, then the records in pieces he opens one by one. Opening a piece is logged. Before he can
 * agree with the AI he counts one figure himself from a piece he opened; the server checks it against the records.
 */
import { useState } from "react";
import { AlertTriangle, Check, FileSearch } from "lucide-react";
import { ActForm } from "./ActForm";
import { openAllEvidenceAction, openEvidenceAction, telcoCountAction } from "@/app/actions";
import type { Evidence, PieceKey } from "@/lib/server/telcoevidence";

export interface TelcoEvidenceProps {
  alert: string; ev: Evidence;
  /** Pieces this person opened (when, from the record). Only one's own opens count. */
  opened: Record<string, string>;
  /** Everyone's opens on this alert, one line each ("Imran 5 of 5", "Ravi 0 of 5"). */
  strip: string[];
  count: { ok: boolean; typed: number | null; wrong: number; locked: boolean; left: number };
  /** The count is no longer a gate: the blind sample is the cross-check. */
  hideCount?: boolean;
  locked: boolean;
  /** Offer "Open all the evidence": every piece laid out below, one press (the shift lead's page). */
  openAll?: boolean;
  /** The shift lead reads; the count is the analyst's own check, so he sees its result instead. */
  lead?: { analyst: string; result: string } | null;
  /** The analyst's page shows what doesn't fit as cards above, not here. */
  hideExceptions?: boolean;
}

const TONE: Record<string, string> = { bad: "text-[var(--bad)]", warn: "text-[var(--warn)]", good: "text-[var(--good,#1a7f4b)]" };

export function TelcoEvidence(p: TelcoEvidenceProps) {
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [show, setShow] = useState<PieceKey | null>(null);
  const isOpen = (k: string) => Boolean(p.opened[k]) || mine.has(k);
  const open = (k: PieceKey) => {
    setShow(k);
    if (!isOpen(k)) { setMine((m) => new Set(m).add(k)); void openEvidenceAction(p.alert, k).then(() => window.dispatchEvent(new Event("scalpel-evidence"))); }
    requestAnimationFrame(() => document.getElementById(`piece-${k}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };
  const [laid, setLaid] = useState(false);
  const openEverything = () => {
    setLaid(true);
    setMine(new Set(p.ev.pieces.map((x) => x.key)));
    void openAllEvidenceAction(p.alert).then(() => window.dispatchEvent(new Event("scalpel-evidence")));
  };
  const n = p.ev.pieces.filter((x) => isOpen(x.key)).length;
  // The pieces that hold something that doesn't fit the alert come first when all are laid out.
  const odd = new Set<string>(p.ev.exceptions.map((x) => x.piece));
  const laidOut = laid ? [...p.ev.pieces].sort((a, b) => Number(odd.has(b.key)) - Number(odd.has(a.key))) : p.ev.pieces.filter((x) => x.key === show);
  const titleOf = (k: string) => p.ev.pieces.find((x) => x.key === k)?.title ?? "the checks";
  const lower = (k: string) => titleOf(k).toLowerCase().replace(/\bsim\b/, "SIM");
  const countPiece = p.ev.count.piece;
  return (
    <section className="card p-4" data-testid="telco-evidence" data-flat>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2"><FileSearch size={17} aria-hidden />The records</h2>
        <p className="text-[12.5px] muted" data-testid="evidence-progress"><b className={n === p.ev.pieces.length ? "text-[var(--good,#1a7f4b)]" : ""}>{n} of {p.ev.pieces.length}</b> opened{p.strip.length ? <> · <span data-testid="evidence-strip">{p.strip.join(" · ")}</span></> : null}</p>
      </div>

      {p.ev.exceptions.length > 0 && !p.hideExceptions && (
        <div className="mt-3 rounded-xl border border-[var(--line)] border-l-[3px] border-l-[#e6cf6a] px-3 py-2.5" data-testid="evidence-exceptions">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--warn)]"><AlertTriangle size={14} aria-hidden />Doesn&apos;t fit the alert ({p.ev.exceptions.length}): read these first</p>
          <ul className="mt-1.5 space-y-1 text-[13px]">
            {p.ev.exceptions.map((x) => (
              <li key={x.text} className="flex flex-wrap items-baseline gap-x-2" data-testid="evidence-exception">
                <span>{x.text}</span>
                {x.piece !== "checks" && <button type="button" className="link text-[12.5px]" onClick={() => open(x.piece as PieceKey)}>Open the {lower(x.piece)}</button>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-[13px]" data-testid="evidence-claims">
          <thead><tr className="text-left"><th className="label py-1 pr-3">The alert says</th><th className="label py-1 pr-3">Telco-A&apos;s records show</th><th className="label py-1">Where</th></tr></thead>
          <tbody>
            {p.ev.claims.map((c) => (
              <tr key={c.label} className={`border-t border-[var(--line)] ${c.exception ? "bg-[var(--warn-tint)]" : ""}`} data-testid="evidence-claim" data-exception={c.exception ? "yes" : "no"}>
                <td className="py-1.5 pr-3"><span className="muted">{c.label}:</span> <b>{c.claim}</b></td>
                <td className="py-1.5 pr-3">{c.shows}</td>
                <td className="py-1.5"><button type="button" className="link whitespace-nowrap text-[12.5px]" onClick={() => open(c.piece)}>{titleOf(c.piece)}{isOpen(c.piece) && <Check size={11} className="ml-0.5 inline" aria-hidden />}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {p.openAll && !laid && <button type="button" className="btn btn-sm mt-4" onClick={openEverything} data-testid="open-all-evidence">Open all the evidence ({p.ev.pieces.length})</button>}
      <div className="tool-tabs mt-4 !gap-5" role="tablist" data-testid="evidence-pieces">
        {p.ev.pieces.map((x) => (
          <button key={x.key} type="button" role="tab" aria-selected={show === x.key} onClick={() => open(x.key)} data-testid={`piece-${x.key}`} data-opened={isOpen(x.key) ? "yes" : "no"}
            className={`tool-tab inline-flex items-center gap-1.5 ${show === x.key ? "tool-tab-on tool-tab-bar" : ""}`}>
            {isOpen(x.key) ? <Check size={12} aria-hidden /> : <span className="inline-block h-2 w-2 rounded-full bg-[var(--warn)]" aria-hidden />}{x.title}
          </button>
        ))}
      </div>

      {laidOut.map((piece) => (
        <div key={piece.key} id={`piece-${piece.key}`} className="mt-3 rounded-xl border border-[var(--line)] p-3" data-testid="evidence-piece" data-piece={piece.key}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-semibold">{piece.title}</p>
            <p className="text-[12px] muted">{piece.source}{p.opened[piece.key] ? ` · you opened it ${p.opened[piece.key]}` : " · opened now"}</p>
          </div>
          <p className="mt-1 text-[13px]">{piece.summary}</p>
          {piece.flags.length > 0 && <ul className="mt-1.5 space-y-0.5 text-[12.5px]">{piece.flags.map((f) => <li key={f.text} className={TONE[f.tone]}>{f.text}</li>)}</ul>}
          {piece.rows.length > 0 && (
            <div className="mt-2 max-h-[320px] overflow-auto">
              <table className="w-full text-[12.5px]" data-testid="piece-rows">
                <thead className="sticky top-0 bg-[var(--surface,#fff)]"><tr className="text-left">{piece.cols.map((c) => <th key={c} className="label py-1 pr-3">{c}</th>)}</tr></thead>
                <tbody>{piece.rows.map((r, i) => <tr key={i} className="border-t border-[var(--line)]" data-testid="piece-row">{r.map((v, j) => <td key={j} className={`py-1 pr-3 ${j === 0 ? "mono" : ""}`}>{v}</td>)}</tr>)}</tbody>
              </table>
            </div>
          )}
        </div>
      ))}

      <div className="mt-4 rounded-xl bg-[var(--surface-2,#f7f8fa)] p-3" data-testid="evidence-count" hidden={p.hideCount}>
        <p className="label">{p.lead ? `${p.lead.analyst}'s count` : "Count it yourself"}</p>
        {p.lead ? <p className="mt-1 text-[13px]" data-testid="count-lead">{p.ev.count.q} <span className="muted">(from the {lower(countPiece)}).</span> {p.lead.result}</p> : p.count.ok ? (
          <p className="mt-1 text-[13.5px] text-[var(--good,#1a7f4b)]" data-testid="count-ok"><Check size={13} className="mr-1 inline" aria-hidden />{p.ev.count.q} You counted <b>{p.count.typed}</b>: it matches the records.{p.count.wrong ? <span className="muted"> ({p.count.wrong} wrong tr{p.count.wrong === 1 ? "y" : "ies"} before, kept in the record.)</span> : null}</p>
        ) : p.locked ? <p className="mt-1 text-[13px] muted">The alert is decided.</p> : p.count.locked ? (
          <p className="mt-1 text-[13px] text-[var(--warn)]" data-testid="count-locked">{p.ev.count.q} Your count missed {p.count.wrong} times, so it is locked. Your call now goes to the shift lead, who checks the {lower(countPiece)} himself.</p>
        ) : (
          <ActForm action={telcoCountAction} hidden={{ alert: p.alert }} label="Check my count" variant="phone" size="sm" testid="count-check" className="mt-1 flex flex-wrap items-center gap-2"
            blocked={isOpen(countPiece) ? null : `Open the ${lower(countPiece)} first: the figure is in there.`} onBlocked={() => open(countPiece)}>
            <label className="text-[13.5px]" htmlFor={`count-${p.alert}`}>{p.ev.count.q} <span className="muted">(from the {lower(countPiece)})</span></label>
            <input id={`count-${p.alert}`} name="count" inputMode="numeric" className="input mono" style={{ width: 90 }} data-testid="count-input" />
            {p.count.wrong > 0 && <span className="text-[12px] text-[var(--warn)]" data-testid="count-left">{p.count.left} tr{p.count.left === 1 ? "y" : "ies"} left</span>}
          </ActForm>
        )}
      </div>
    </section>
  );
}
