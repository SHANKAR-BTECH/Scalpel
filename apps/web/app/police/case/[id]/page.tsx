import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/server/auth";
import { desk } from "@/lib/server/desk";
import { caseById, holderName, model } from "@/lib/server/world";
import { caseGraph } from "@/lib/server/graph";
import { TrailGraph } from "@/components/TrailGraph";
import { complaintLines } from "@/lib/server/policework";
import { alerts } from "@/lib/server/telco";
import { userById } from "@/lib/users";
import { count, inr, when } from "@/lib/format";

/** The police case file: one page per complaint group with where each victim's money is, the holds, and Telco-A's call records. */
export default async function PoliceCase({ params }: { params: Promise<{ id: string }> }) {
  await requireUser("police", "sp");
  const { id } = await params;
  const c = caseById(id);
  if (!c) notFound();
  const d = await desk();
  const m = model();
  const lines = complaintLines(c, d);
  const sum = (k: "lost" | "held" | "gone" | "returned") => lines.reduce((s, l) => s + l[k], 0);
  const holds = d.holds.filter((h) => h.caseId === c.id);
  const name = (x: string) => userById(x)?.name ?? x;
  // Call records reach the police only through a packet Telco-A prepared; the bank never sees them.
  const packets = alerts().filter((a) => a.cases.includes(c.id) && d.packets.has(a.id));
  const calls = packets.flatMap((a) => a.calls.filter((k) => k.caseId === c.id).map((k) => ({ ...k, alert: a.title })))
    .sort((a, b) => a.at - b.at);
  const status = (holdId: string, state: string) => {
    const o = d.policeByHold.get(holdId);
    if (state !== "ACTIVE") return <span className="chip chip-good">Refunded</span>;
    if (!o) return <span className="chip chip-warn">Not decided yet</span>;
    if (o.kind === "KEEP") return <span className="chip chip-wrap chip-grey">Kept: {o.note}</span>;
    if (o.status === "pending") return <span className="chip chip-warn">Refund with the SP</span>;
    if (o.status === "approved") return <span className="chip chip-blue">Refund approved, with the bank</span>;
    return <span className="chip chip-bad">Refund sent back by the SP</span>;
  };

  return (
    <div>
      <Link href="/police" className="inline-flex items-center gap-1 text-[13px] muted hover:text-[var(--fg)]"><ChevronLeft size={15} aria-hidden />Police desk</Link>
      <p className="label mt-2"><span className="mono">{c.id}</span> · {count(c.complaints.length, "complaints")} · first {when(c.firstAt)}</p>
      <h1 className="mt-1">Case file: {c.scamType}</h1>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="case-totals">
        {([["Lost", sum("lost")], ["Held at the bank", sum("held")], ["Gone out", sum("gone")], ["Refunded", sum("returned")]] as const).map(([k, v]) => (
          <div key={k} className="card p-3"><p className="label">{k}</p><p className="mt-1 text-[18px] font-semibold">{inr(v)}</p></div>
        ))}
      </div>

      <section className="card mt-5 p-4" data-testid="case-complaints">
        <h2>Each victim&apos;s money</h2>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-[13.5px]">
            <thead><tr className="label text-left"><th className="py-1 pr-3">Victim</th><th className="pr-3">Complaint</th><th className="pr-3 text-right">Lost</th><th className="pr-3 text-right">Held</th><th className="pr-3 text-right">Refunded</th><th className="text-right">Gone out</th></tr></thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.complaint} className="border-t border-[var(--line)]" data-testid="complaint-line">
                  <td className="py-1.5 pr-3">{l.name}<span className="muted">, {l.city}</span></td>
                  <td className="pr-3 mono">{l.ack}</td>
                  <td className="pr-3 text-right">{inr(l.lost)}</td>
                  <td className="pr-3 text-right">{inr(l.held)}</td>
                  <td className="pr-3 text-right">{inr(l.returned)}</td>
                  <td className="text-right">{l.gone > 0 ? <span title={l.goneTo.map((g) => `${g.label}: ${inr(g.amount)}`).join("\n")}>{inr(l.gone)}{l.goneTo[0] ? <span className="muted"> · {l.goneTo[0].label}</span> : null}</span> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card mt-5 p-4">
        <h2>Where the money went</h2>
        <div className="mt-2 min-w-0 overflow-x-auto"><TrailGraph g={caseGraph(c, d)} /></div>
      </section>

      <section className="card mt-5 p-4" data-testid="case-holds">
        <h2>Holds on this case</h2>
        {holds.length === 0 ? <p className="mt-2 muted text-[13.5px]">The bank hasn&apos;t placed a hold on this case yet.</p> : (
          <ul className="mt-2 space-y-1.5 text-[13.5px]">
            {holds.map((h) => {
              const a = m.accounts.get(h.hold.account)?.a;
              return <li key={h.hold.id} className="flex flex-wrap items-center gap-2"><span className="mono">{h.ref}</span><span>{a ? holderName(a) : h.hold.account}</span><span className="font-semibold">{inr(h.hold.amount)}</span><span className="muted">placed by {name(h.placedBy)}</span>{status(h.hold.id, h.hold.state)}</li>;
            })}
          </ul>
        )}
      </section>

      <section className="card mt-5 p-4" data-testid="case-calls">
        <h2>Telco-A call records</h2>
        {calls.length === 0 ? <p className="mt-2 muted text-[13.5px]">Telco-A hasn&apos;t sent a call-record packet for this case yet.</p> : (
          <ul className="mt-2 space-y-1 text-[13.5px]">
            {calls.slice(0, 20).map((k) => (
              <li key={k.id}>{when(k.at)} · <span className="mono">{k.sim}</span> called {k.toName ?? k.to} for {Math.round(k.seconds / 60)} min, showing <span className="mono">{k.shown}</span>{k.shownKind === "spoofed" ? <span className="chip chip-bad ml-1">fake number</span> : null}{k.paid ? <span className="muted"> · paid {inr(k.paid)} {k.paidAt ? `${Math.max(1, Math.round((k.paidAt - k.at) / 60000))} min later` : ""}</span> : null}</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
