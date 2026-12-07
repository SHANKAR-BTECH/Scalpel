"use client";
/** Step 1 on a case: the tickets. Complaints from the 1930 helpline and cybercrime.gov.in reach the bank on their own
 *  from the National Cybercrime Reporting Portal (NCRP); nobody has to fetch them. Scalpel matched each one to the
 *  bank's records as it arrived. The police hold requests came with them. She can ask for more, and look up a
 *  payment reference from a new complaint. */
import { ActForm } from "./ActForm";
import { lookupRefAction, askPoliceAction } from "@/app/actions";
import { Inbox as InboxIcon } from "lucide-react";
import { inr, when } from "@/lib/format";

export interface PacketView {
  rows: { victim: string; channel: string; ack: string; at: number; said: number; ref: string }[];
  requests: { holder: string; issuer: string; station: string; ref: string; at: number }[];
}
export interface PoliceAskView { what: string; to: string; by: string; ago: string }

export function LookupRef({ caseId }: { caseId: string }) {
  return (
    <ActForm action={lookupRefAction} hidden={{ case: caseId }} label="Look it up" variant="ghost" size="sm" className="flex flex-wrap items-center gap-2" testid="lookup-ref">
      <label className="text-[13px]" htmlFor={`ref-${caseId}`}>Got a payment reference from a new complaint or a police letter?</label>
      <input id={`ref-${caseId}`} name="ref" className="input" style={{ width: 200 }} placeholder="e.g. TP0002794" data-testid="lookup-input" />
    </ActForm>
  );
}

export function EvidenceStep({ caseId, packet, canDecide, open, asks }: { caseId: string; packet: PacketView; canDecide: boolean; open: boolean; asks: PoliceAskView[] }) {
  const channels = [...new Set(packet.rows.map((r) => r.channel))];
  const first = Math.min(...packet.rows.map((r) => r.at)), last = Math.max(...packet.rows.map((r) => r.at));
  const station = packet.requests[0];
  return (
    <details className="card p-5" id="step-evidence" data-testid="evidence" open={open}>
      <summary className="cursor-pointer list-none">
        <p className="label">Step 1 of 5 · Tickets in</p>
        <h2 className="mt-1 flex items-center gap-2"><InboxIcon size={18} aria-hidden />{packet.rows.length} tickets from the cybercrime portal, with {packet.requests.length} police hold requests</h2>
        <p className="mt-1 max-w-[900px] text-[14px]">Victims reported on the {channels.join(" and on the ").toLowerCase()}. The portal pushed each ticket to the bank between {when(first)} and {when(last)}, and Scalpel matched it to the bank&apos;s records as it arrived. The police sent a hold request for each account the victims paid.</p>
      </summary>
      <div className="mt-3 grid gap-4 lg:grid-cols-[3fr_2fr]">
        <div className="overflow-x-auto">
          <p className="label">Tickets</p>
          <table className="mt-1 w-full text-[13px]" data-testid="packet-complaints">
            <thead><tr className="text-left muted"><th className="py-1 pr-3 font-normal">Victim</th><th className="pr-3 font-normal">Reported on</th><th className="pr-3 font-normal">Acknowledgement</th><th className="pr-3 font-normal">Says they paid</th><th className="font-normal">Payment ref they gave</th></tr></thead>
            <tbody>{packet.rows.map((r) => (
              <tr key={r.ack} className="border-t border-[var(--line)]"><td className="py-1.5 pr-3 font-medium">{r.victim}</td><td className="pr-3">{r.channel}, {when(r.at)}</td><td className="mono pr-3 text-[12px]">{r.ack}</td><td className="money pr-3">{inr(r.said)}</td><td className="mono text-[12px]">{r.ref}</td></tr>
            ))}</tbody>
          </table>
        </div>
        <div className="space-y-3">
          <div>
            <p className="label">Police hold requests</p>
            <ul className="mt-1 space-y-1 text-[13px]" data-testid="packet-requests">
              {packet.requests.map((q) => <li key={q.ref} className="border-t border-[var(--line)] pt-1">On <b>{q.holder}</b>&apos;s account · {q.issuer}, {q.station} <span className="mono text-[12px] muted">{q.ref}</span></li>)}
            </ul>
          </div>
          <div className="rounded-xl bg-[var(--surface-2,#f7f8fa)] p-3" data-testid="ask-more">
            <p className="label">Need more?</p>
            {asks.length > 0 && <ul className="mt-1 space-y-1 text-[13px]" data-testid="police-asks">{asks.map((a, i) => <li key={i}>{a.by} asked {a.to} for the {a.what} {a.ago} · <span className="muted">waiting for the reply</span></li>)}</ul>}
            {canDecide && station && (
              <div className="mt-2 flex flex-wrap gap-2">
                {!asks.some((a) => a.what === "FIR copy") && <ActForm action={askPoliceAction} hidden={{ case: caseId, what: "fir" }} label="Ask police for the FIR copy" variant="ghost" size="sm" testid="ask-fir" />}
                {!asks.some((a) => a.what === "court hold order") && <ActForm action={askPoliceAction} hidden={{ case: caseId, what: "order" }} label="Ask police for a court hold order" variant="ghost" size="sm" testid="ask-order" />}
                <a href="#phone-panel" className="btn btn-ghost btn-sm" data-testid="ask-telco">Ask Telco-A about these numbers</a>
              </div>
            )}
          </div>
        </div>
      </div>
    </details>
  );
}
