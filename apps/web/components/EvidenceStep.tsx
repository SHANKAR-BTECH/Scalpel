"use client";
/** Step 1 on a case: the evidence that arrived. Complaints from the 1930 helpline and the cyber crime portal, and the
 *  police hold requests for the accounts the victims paid. She takes it in; Scalpel then checks every line against
 *  the bank's own records. She can also look up a payment reference from a new complaint or letter. */
import { ActForm } from "./ActForm";
import { takeInEvidenceAction, lookupRefAction } from "@/app/actions";
import { Inbox as InboxIcon } from "lucide-react";
import { inr, when } from "@/lib/format";

export interface PacketView {
  rows: { victim: string; channel: string; ack: string; at: number; said: number; ref: string }[];
  requests: { holder: string; issuer: string; station: string; ref: string; at: number }[];
}

export function LookupRef({ caseId }: { caseId: string }) {
  return (
    <ActForm action={lookupRefAction} hidden={{ case: caseId }} label="Look it up" variant="ghost" size="sm" className="flex flex-wrap items-center gap-2" testid="lookup-ref">
      <label className="text-[13px]" htmlFor={`ref-${caseId}`}>Got a payment reference from a new complaint or a police letter?</label>
      <input id={`ref-${caseId}`} name="ref" className="input" style={{ width: 200 }} placeholder="e.g. TP0002794" data-testid="lookup-input" />
    </ActForm>
  );
}

export function EvidenceStep({ caseId, packet, canDecide, taken }: { caseId: string; packet: PacketView; canDecide: boolean; taken: { by: string; at: string } | null }) {
  const channels = [...new Set(packet.rows.map((r) => r.channel))];
  if (taken) {
    return (
      <details className="panel p-4" id="step-evidence" data-testid="evidence-done">
        <summary className="cursor-pointer text-[14px] font-semibold">Step 1 · Evidence taken in by {[taken.by, taken.at].filter(Boolean).join(" ")}: {packet.rows.length} complaints, {packet.requests.length} police requests</summary>
        <Packet packet={packet} />
      </details>
    );
  }
  return (
    <section className="card p-5" id="step-evidence" data-testid="evidence">
      <p className="label">Step 1 of 5 · Take in the evidence</p>
      <h2 className="mt-1 flex items-center gap-2"><InboxIcon size={18} aria-hidden />New evidence: {packet.rows.length} complaints and {packet.requests.length} police hold requests</h2>
      <p className="mt-1 max-w-[860px] text-[14px]">Complaints came in through the {channels.join(" and the ").toLowerCase()}. The police sent a hold request for each account the victims paid. Read what arrived, then take it in: Scalpel checks every line against the bank&apos;s own records, and shows you only what doesn&apos;t fit.</p>
      <Packet packet={packet} />
      <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-[var(--line)] pt-4">
        {canDecide
          ? <ActForm action={takeInEvidenceAction} hidden={{ case: caseId }} label="Take in the evidence" pendingLabel="Scalpel is checking…" testid="take-in" />
          : <span className="chip chip-grey">The fraud officer takes in the evidence</span>}
        <p className="text-[13px] muted">Taking it in is recorded under your name.</p>
      </div>
    </section>
  );
}

function Packet({ packet }: { packet: PacketView }) {
  return (
    <div className="mt-3 grid gap-4 lg:grid-cols-[3fr_2fr]">
      <div className="overflow-x-auto">
        <p className="label">Complaints</p>
        <table className="mt-1 w-full text-[13px]" data-testid="packet-complaints">
          <thead><tr className="text-left muted"><th className="py-1 pr-3 font-normal">Victim</th><th className="pr-3 font-normal">Reported on</th><th className="pr-3 font-normal">Acknowledgement</th><th className="pr-3 font-normal">Says they paid</th><th className="font-normal">Payment ref they gave</th></tr></thead>
          <tbody>{packet.rows.map((r) => (
            <tr key={r.ack} className="border-t border-[var(--line)]"><td className="py-1.5 pr-3 font-medium">{r.victim}</td><td className="pr-3">{r.channel}, {when(r.at)}</td><td className="mono pr-3 text-[12px]">{r.ack}</td><td className="money pr-3">{inr(r.said)}</td><td className="mono text-[12px]">{r.ref}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <div>
        <p className="label">Police hold requests</p>
        <ul className="mt-1 space-y-1 text-[13px]" data-testid="packet-requests">
          {packet.requests.map((q) => <li key={q.ref} className="border-t border-[var(--line)] pt-1">On <b>{q.holder}</b>&apos;s account · {q.issuer}, {q.station} <span className="mono text-[12px] muted">{q.ref}</span></li>)}
        </ul>
      </div>
    </div>
  );
}
