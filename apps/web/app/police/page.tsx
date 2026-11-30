import Link from "next/link";
import { requireUser } from "@/lib/server/auth";
import { desk } from "@/lib/server/desk";
import { model, holderName } from "@/lib/server/world";
import { returnSplit, POLICE_RESTORE_BELOW, type PoliceOrder } from "@/lib/server/closing";
import { KEEP_REASONS } from "@/lib/server/police";
import { userById } from "@/lib/users";
import { ActForm } from "@/components/ActForm";
import { policeKeepAction, policeRefundAction, spDecideAction } from "@/app/actions";
import { ago, count, inr } from "@/lib/format";

/** The police desk: money held on police requests, and what the police decide about it. */
export default async function Police() {
  const u = await requireUser("police", "sp");
  const d = await desk();
  const m = model();
  const name = (id: string) => userById(id)?.name ?? id;
  const active = d.holds.filter((h) => h.hold.state === "ACTIVE");
  const pending = d.police.filter((o) => o.status === "pending");
  const recent = [...d.police].filter((o) => o.status !== "pending").sort((a, b) => (b.sp?.at ?? b.at) - (a.sp?.at ?? a.at)).slice(0, 8);
  const holdOf = (o: PoliceOrder) => d.holds.find((h) => h.hold.id === o.holdId);
  const status = (o: PoliceOrder | undefined) => {
    if (!o) return <span className="muted">No decision yet</span>;
    if (o.kind === "KEEP") return <span className="chip chip-grey">Kept: {o.note}</span>;
    if (o.status === "pending") return <span className="chip chip-warn">Refund waiting for the SP</span>;
    if (o.status === "approved") return <span className="chip chip-blue">Refund approved, with the bank</span>;
    if (o.status === "done") return <span className="chip chip-good">Refunded</span>;
    return <span className="chip chip-bad">Sent back by the SP{o.sp?.note ? `: ${o.sp.note}` : ""}</span>;
  };
  return (
    <div>
      <p className="label">Cyber Police (demo) · {u.title}</p>
      <h1 className="mt-1">Money held on police requests</h1>
      <p className="mt-2 max-w-[820px] text-[13.5px] muted">
        For each hold, the investigating officer decides: order the money back to the victims, or keep the hold and say why.
        A refund needs the SP&apos;s approval (MHA SOP Para 11). Below {inr(POLICE_RESTORE_BELOW)} a police restoration order is enough;
        from {inr(POLICE_RESTORE_BELOW)} up the officer quotes the court&apos;s order. The bank then carries it out and checks it.
      </p>

      <section className="card board mt-5" data-testid="sp-queue">
        <div className="border-b border-[var(--line-strong)] px-4 py-3"><h2>{count(pending.length, "refund orders")} waiting for the SP</h2></div>
        {pending.length === 0 && <p className="px-4 py-3 text-[14px] muted">Nothing waiting.</p>}
        <ul className="divide-y divide-[var(--line)]">
          {pending.map((o) => {
            const h = holdOf(o)!;
            const split = returnSplit(h.hold.account, h.caseId, h.hold.amount);
            return (
              <li key={o.oid} className="px-4 py-3 text-[14px]" data-testid="sp-row">
                <p><b>{inr(h.hold.amount)}</b> on <span className="mono">{h.ref}</span> ({holderName(m.accounts.get(h.hold.account)!.a)}, <Link className="link" href={`/case/${h.caseId}`}>{h.caseId}</Link>) back to {count(split.length, "victims")}</p>
                <p className="mt-0.5 text-[13px] muted">Ordered by {name(o.by)} {ago(o.at, d.now)} · {o.note} <span className="mono">{o.ref}</span> · FIR/NCRP <span className="mono">{o.fir}</span></p>
                <ul className="mt-1 text-[13px]">{split.map((l) => <li key={l.victim}>{l.name} ({l.complaint}): {inr(l.amount)}</li>)}</ul>
                {u.role === "sp" && (
                  <div className="mt-2 flex flex-wrap items-start gap-2">
                    <ActForm action={spDecideAction} hidden={{ oid: o.oid, approved: "yes" }} label="Approve refund" size="sm" testid="sp-approve" />
                    <ActForm action={spDecideAction} hidden={{ oid: o.oid, approved: "no" }} label="Send back" variant="ghost" size="sm" testid="sp-reject" className="flex gap-2">
                      <input name="note" className="input py-1.5" placeholder="Why (needed to send back)" data-testid="sp-note" />
                    </ActForm>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <div className="mt-5 overflow-x-auto">
        <table className="table min-w-[900px]" data-testid="police-holds">
          <thead><tr><th>Hold</th><th>Account</th><th>Held</th><th>Victims</th><th>Holder&apos;s explanation</th><th>Police decision</th>{u.role === "police" && <th></th>}</tr></thead>
          <tbody>
            {active.length === 0 && <tr><td colSpan={7} className="muted">No active holds.</td></tr>}
            {active.map((h) => {
              const v = m.accounts.get(h.hold.account)!;
              const split = returnSplit(h.hold.account, h.caseId, h.hold.amount);
              const o = d.policeByHold.get(h.hold.id);
              const busy = o && ["pending", "approved"].includes(o.status);
              const big = h.hold.amount >= POLICE_RESTORE_BELOW;
              return (
                <tr key={h.hold.id} data-testid="police-row">
                  <td><span className="mono">{h.ref}</span><br /><Link className="text-[12px] link" href={`/case/${h.caseId}`}>{h.caseId}</Link></td>
                  <td>{holderName(v.a)}<br /><span className="mono text-[12px] muted">{v.a.id}</span></td>
                  <td className="money">{inr(h.hold.amount)}</td>
                  <td className="text-[13px]">{split.length ? split.map((l) => <span key={l.victim} className="block">{l.name}: {inr(l.amount)}</span>) : <span className="muted">None traced</span>}</td>
                  <td className="max-w-[240px] text-[13px]">{h.reply && h.grmUploaded ? <>&ldquo;{h.reply.text.slice(0, 120)}{h.reply.text.length > 120 ? "…" : ""}&rdquo;</> : h.reply ? <span className="muted">Sent to the bank; not uploaded to you yet</span> : <span className="muted">None</span>}</td>
                  <td className="text-[13px]">{status(o)}</td>
                  {u.role === "police" && (
                    <td className="space-y-2 text-[13px]">
                      {!busy && split.length > 0 && (
                        <details data-testid="refund-box">
                          <summary className="cursor-pointer link">Order refund…</summary>
                          <ActForm action={policeRefundAction} hidden={{ hold: h.hold.id }} label="Order refund to victims" size="sm" testid="police-refund" className="mt-2 grid gap-2">
                            <input name="fir" className="input py-1.5" placeholder="FIR or NCRP acknowledgement no." data-testid="police-fir" />
                            {big && <input name="court" className="input py-1.5" placeholder="Court order no. (needed from ₹50,000)" data-testid="police-court" />}
                          </ActForm>
                        </details>
                      )}
                      {!busy && (
                        <details data-testid="keep-box">
                          <summary className="cursor-pointer link">Keep the hold…</summary>
                          <ActForm action={policeKeepAction} hidden={{ hold: h.hold.id }} label="Keep the hold" variant="ghost" size="sm" testid="police-keep" className="mt-2 grid gap-2">
                            <select name="reason" className="input py-1.5" defaultValue={KEEP_REASONS[0]} data-testid="keep-reason">{KEEP_REASONS.map((r) => <option key={r}>{r}</option>)}</select>
                            <input name="note" className="input py-1.5" placeholder="Note (needed for Other)" />
                          </ActForm>
                        </details>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {recent.length > 0 && (
        <section className="card mt-5 p-4" data-testid="police-log">
          <h2>Recent decisions</h2>
          <ul className="mt-2 space-y-1 text-[13.5px]">
            {recent.map((o) => {
              const h = holdOf(o);
              return <li key={o.oid}><span className="mono">{h?.ref ?? o.holdId}</span> · {o.kind === "KEEP" ? `kept by ${name(o.by)}: ${o.note}` : `refund ${o.ref} by ${name(o.by)}${o.sp ? `, ${o.sp.approved ? "approved" : "sent back"} by ${name(o.sp.by)}` : ""}`} · {status(o)}</li>;
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
