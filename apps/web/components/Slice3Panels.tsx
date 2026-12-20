/** Two panels on a Telco-A alert page: linking a watch alert to the earlier alert it follows, and the assistant's
 *  DoT report draft on a decided alert. Server-rendered; the server checks every link and every signed line. */
import Link from "next/link";
import { Bot, Link2, FileSignature } from "lucide-react";
import { ActForm } from "./ActForm";
import { telcoLinkAction, draftSignAction } from "@/app/actions";
import type { DraftLine } from "@/lib/server/drafts";
import { when } from "@/lib/format";

export function WatchLink({ alert, to, earlier, tries, linked, saved }: {
  alert: string; to: string; saved: boolean;
  earlier: { action: string; reason: string; by: string; at: number; cited: number } | null;
  tries: { ok: boolean; why: string; at: number }[]; linked: { why: string; docs: number; towers: number; shops: number } | null;
}) {
  return (
    <section className="card p-5" data-testid="watch-link">
      <h2 className="flex items-center gap-2"><Link2 size={17} className="text-[var(--phone)]" aria-hidden />Is this {to} coming back?</h2>
      <p className="mt-1 text-[13.5px] muted">This alert came from the watch Telco-A set after {to} was cut off: its tower and its shop. A match on the watch is not a link. Pin in the workbench what this alert really shares with {to} (the same ID documents, or the same tower and shop together), save your trace, then link it.</p>
      {earlier && (
        <div className="mt-3 rounded-xl bg-[var(--phone-tint)] px-3.5 py-2.5 text-[13.5px]" data-testid="seen-before">
          <p className="flex items-center gap-1.5 label"><Bot size={13} aria-hidden />Seen before · Telco-A assistant (rule-based), from your own record</p>
          <p className="mt-1">{to}, {when(earlier.at)}: {earlier.by} chose &ldquo;{earlier.action.charAt(0).toLowerCase() + earlier.action.slice(1)}&rdquo; ({earlier.reason.toLowerCase()}), resting on {earlier.cited} pin{earlier.cited === 1 ? "" : "s"}.</p>
          {!linked && <p className="mt-1 muted">I show your earlier decision so you can compare. I have not compared the two alerts: that link is yours to show.</p>}
        </div>
      )}
      {linked ? (
        <p className="mt-3 rounded-xl bg-[var(--good-tint)] px-3.5 py-2.5 text-[13.5px] text-[var(--good)]" data-testid="link-ok">Linked to {to}. {linked.why} The overlap you pinned: {linked.docs} ID document{linked.docs === 1 ? "" : "s"}, {linked.towers} tower{linked.towers === 1 ? "" : "s"}, {linked.shops} shop{linked.shops === 1 ? "" : "s"}.</p>
      ) : (
        <ActForm action={telcoLinkAction} hidden={{ alert }} label={`Link to ${to}`} variant="phone" size="sm" testid="link" className="mt-3" blocked={saved ? null : "Save your trace first."} />
      )}
      {tries.filter((t) => !t.ok).length > 0 && (
        <ul className="mt-3 space-y-1 text-[12.5px] text-[var(--warn)]" data-testid="link-refused">
          {tries.filter((t) => !t.ok).map((t, i) => <li key={i}>Link refused {when(t.at)}: {t.why}</li>)}
        </ul>
      )}
      {!saved && <p className="mt-2 text-[12.5px] muted">Save a trace in the <Link className="link" href={`/telco/work?alert=${alert}`}>workbench</Link> first.</p>}
    </section>
  );
}

export function DraftPanel({ alert, lines, pins, signed }: {
  alert: string; lines: DraftLine[]; pins: { key: string; kind: string; label: string }[];
  signed: { lines: { text: string; pin: string }[]; removed: number; hash: string; by: string; at: number } | null;
}) {
  const label = (k: string) => k === "decision" ? "the decision in the record" : pins.find((p) => p.key === k)?.label ?? k;
  if (signed) return (
    <section className="card p-5" data-testid="draft-signed">
      <h2 className="flex items-center gap-2"><FileSignature size={17} className="text-[var(--phone)]" aria-hidden />Report to DoT, signed</h2>
      <ol className="mt-3 space-y-2 text-[14px]">
        {signed.lines.map((l, i) => <li key={i}>{l.text}<span className="block text-[12px] muted">Rests on: {label(l.pin)}</span></li>)}
      </ol>
      <p className="mt-3 text-[12.5px] muted">Signed by {signed.by}, {when(signed.at)} · {signed.removed} line{signed.removed === 1 ? "" : "s"} deleted · fingerprint <span className="mono">{signed.hash}</span></p>
    </section>
  );
  return (
    <section className="card p-5" data-testid="draft">
      <h2 className="flex items-center gap-2"><Bot size={17} className="text-[var(--phone)]" aria-hidden />Report to DoT: the assistant&apos;s draft</h2>
      <p className="mt-1 text-[13.5px] muted">Telco-A assistant (rule-based). Each line rests on one of your pins. Lines marked &ldquo;no pin&rdquo; are claims I would like to make but your cited pins don&apos;t back: tie each to a pin of the right kind, or delete it. Nothing is sent until you sign.</p>
      <ActForm action={draftSignAction} hidden={{ alert }} label="Sign the report" variant="phone" testid="draft-sign" className="mt-3 space-y-3">
        <ol className="space-y-3 text-[14px]">
          {lines.map((l) => (
            <li key={l.id} data-testid="draft-line" data-pinned={l.pin ? "yes" : "no"} className={l.pin ? "" : "rounded-xl bg-[var(--warn-tint)] px-3 py-2"}>
              <p>{l.text}</p>
              {l.pin ? (
                <label className="mt-1 flex flex-wrap items-center gap-2 text-[12.5px] muted">Rests on: {label(l.pin)}
                  <select name={`line:${l.id}`} aria-label="Keep or delete this line" defaultValue="keep" className="input w-auto py-1 text-[12.5px]"><option value="keep">Keep</option><option value="delete">Delete</option></select>
                </label>
              ) : (
                <label className="mt-1 block text-[12.5px] text-[var(--warn)]">No pin. Needs a {l.needs.join(" or ")} pin.
                  <select name={`line:${l.id}`} aria-label="What to do with this line" defaultValue="" className="input mt-1 text-[12.5px]" data-testid="draft-choice">
                    <option value="">Tie it to one of your pins…</option>
                    {pins.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                    <option value="delete">Delete this line</option>
                  </select>
                </label>
              )}
            </li>
          ))}
        </ol>
      </ActForm>
    </section>
  );
}
