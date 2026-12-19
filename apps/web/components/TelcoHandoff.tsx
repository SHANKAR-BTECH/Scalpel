/**
 * The handoff between Telco-A and the bank after a line is cut: Telco-A names which of the bank's case payments
 * followed calls on that line (money links only, never call records), and the bank has two hours to say whether it
 * held the money. Both sides see the same clock.
 */
import { Clock } from "lucide-react";
import { ActForm } from "./ActForm";
import { handoffReplyAction } from "@/app/actions";
import { HANDOFF_LABEL, HANDOFF_REPLIES, handoffSaid, type HandoffReply } from "@/lib/server/desk";
import { ago, inr, when } from "@/lib/format";

const left = (due: number, now: number) => {
  const m = Math.round((due - now) / 60_000);
  return m >= 0 ? `${m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`} left` : `late by ${-m >= 60 ? `${Math.floor(-m / 60)} h ${-m % 60} min` : `${-m} min`}`;
};

/** Imran's side: which bank cases were told, and what each answered. */
export function TelcoHandoffStatus({ items, now }: { now: number; items: { caseId: string; people: number; due: number; at: number; reply: { reply: HandoffReply; at: number; amount?: number } | null }[] }) {
  return (
    <section className="card p-4" data-testid="handoff-status">
      <h2>Told the bank</h2>
      <ul className="mt-2 space-y-1.5 text-[13.5px]">
        {items.map((x) => (
          <li key={x.caseId} data-testid="handoff-case" data-case={x.caseId}>
            <span className="mono">{x.caseId}</span>: {x.people} paid link{x.people === 1 ? "" : "s"}, sent {ago(x.at, now)}.{" "}
            {x.reply
              ? <span className={`chip ${x.reply.reply === "HELD" ? "chip-good" : "chip-warn"}`} data-testid="handoff-reply">{handoffSaid(x.reply)}{x.reply.at > x.due ? " · answered late" : ""}</span>
              : <span className={`chip ${now > x.due ? "chip-bad" : "chip-grey"}`} data-testid="handoff-waiting"><Clock size={11} aria-hidden />Waiting for the bank · {left(x.due, now)}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Priya's side, on the case: the money links Telco-A sent, the clock, and her answer. */
export function BankHandoff({ items, now, canAnswer }: { now: number; canAnswer: boolean; items: { hid: string; caseId: string; alert: string; action: string; cuts: boolean; restored?: string | null; at: number; due: number; links: { who: string; paid: number; paidAt: number; stillHere: number }[]; reply: { reply: HandoffReply; by: string; at: number; amount?: number } | null }[] }) {
  return (
    <section id="telco-handoff" className="card border-[var(--phone)] p-4" data-testid="bank-handoff">
      {items.map((h) => (
        <div key={h.hid} className="first:mt-0 mt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2>Telco-A {h.cuts ? "cut" : "limited"} the line that called {h.links.length} of this case&apos;s victims</h2>
            {h.reply
              ? <span className={`chip ${h.reply.reply === "HELD" ? "chip-good" : "chip-warn"}`}>{handoffSaid(h.reply)} · {h.reply.by}{h.reply.at > h.due ? " · late" : ""}</span>
              : <span className={`chip ${now > h.due ? "chip-bad" : "chip-warn"}`} data-testid="handoff-clock"><Clock size={11} aria-hidden />Answer within 2 hours · {left(h.due, now)}</span>}
          </div>
          <p className="mt-1 text-[13px] muted">{h.action}, {when(h.at)}. Telco-A sends only who paid after a call on that line; the call records stay with Telco-A.</p>
          {h.restored && <p className="mt-1 text-[13px]" data-testid="handoff-restored"><span className="chip chip-warn">Line restored</span> {h.restored}</p>}
          <ul className="mt-2 space-y-1 text-[13.5px]">
            {h.links.map((l) => <li key={l.who + l.paidAt}><b>{l.who}</b> paid {inr(l.paid)} at {when(l.paidAt)}: {l.stillHere > 0 ? <>still at the bank: <b>{inr(l.stillHere)}</b> of it</> : <span className="text-[var(--bad)]">all of it has left the bank</span>}</li>)}
          </ul>
          {!h.reply && canAnswer && (
            <div className="mt-3 flex flex-wrap gap-2" data-testid="handoff-answer">
              {HANDOFF_REPLIES.map((r) => <ActForm key={r} action={handoffReplyAction} hidden={{ hid: h.hid, case: h.caseId, reply: r }} label={HANDOFF_LABEL[r]} variant={r === "HELD" ? "primary" : "ghost"} size="sm" testid={`handoff-${r}`} />)}
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
