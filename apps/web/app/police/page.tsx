import Link from "next/link";
import { Bot, Shuffle } from "lucide-react";
import { requireUser } from "@/lib/server/auth";
import { desk } from "@/lib/server/desk";
import { model, holderName } from "@/lib/server/world";
import { returnSplit, type PoliceOrder } from "@/lib/server/closing";
import { KEEP_REASONS } from "@/lib/server/police";
import { sentBack, storyCheck, policeDraft, spBrief, spOverview, type StoryVerdict } from "@/lib/server/policework";
import { userById } from "@/lib/users";
import { ActForm } from "@/components/ActForm";
import { policeKeepAction, policeRefundAction, policeReviseAction, spDecideAction } from "@/app/actions";
import { ago, count, inr } from "@/lib/format";

const STORY: Record<StoryVerdict, { text: string; tone: string }> = {
  fits: { text: "Fits the payments", tone: "chip-good" },
  "does-not-fit": { text: "Doesn't fit the payments", tone: "chip-bad" },
  unclear: { text: "Can't tell from the payments", tone: "chip-warn" },
  none: { text: "No explanation yet", tone: "chip-grey" },
  "not-yet": { text: "With the bank, not sent to you yet", tone: "chip-grey" },
};

/** The police desk: the officer works what comes back from the bank and each hold with Scalpel's draft; the SP answers
 *  Scalpel's brief on each refund order. */
export default async function Police() {
  const u = await requireUser("police", "sp");
  const d = await desk();
  const m = model();
  const name = (id: string) => userById(id)?.name ?? id;
  const holdOf = (o: PoliceOrder) => d.holds.find((h) => h.hold.id === o.holdId);
  const status = (o: PoliceOrder | undefined) => {
    if (!o) return null;
    if (o.kind === "KEEP") return <span className="chip chip-wrap chip-grey">Kept: {o.note}</span>;
    if (o.status === "pending") return <span className="chip chip-warn">Refund waiting for the SP</span>;
    if (o.status === "approved") return <span className="chip chip-blue">Refund approved, with the bank</span>;
    if (o.status === "done") return <span className="chip chip-good">Refunded</span>;
    return <span className="chip chip-wrap chip-bad">Sent back by the SP{o.sp?.note ? `: ${o.sp.note}` : ""}</span>;
  };
  const recent = [...d.police].filter((o) => o.status !== "pending").sort((a, b) => (b.sp?.at ?? b.at) - (a.sp?.at ?? a.at)).slice(0, 8);
  const cases = m.cases.filter((c) => d.holds.some((h) => h.caseId === c.id) || d.decisions.some((x) => x.caseId === c.id));

  return (
    <div>
      <p className="label">Cyber Police (demo) · {u.title}</p>
      <h1 className="mt-1">{u.role === "sp" ? "Refund orders and the desk" : "Your cases at Bharat Demo Bank"}</h1>
      <p className="mt-2 max-w-[820px] text-[13.5px] muted">{u.role === "sp"
        ? "Scalpel checks each refund order against the record. Answer what it flags, then approve or send it back."
        : "Scalpel drafts what to do with each hold and checks the holder's explanation. You decide. Refunds go to the SP."}</p>

      <nav className="mt-4 flex flex-wrap gap-2" data-testid="case-files">
        {(cases.length ? cases : m.cases.slice(0, 3)).map((c) => <Link key={c.id} href={`/police/case/${c.id}`} className="chip chip-grey">Case file {c.id} · {c.scamType}</Link>)}
      </nav>

      {u.role === "sp" ? <SpDesk /> : <IoDesk />}

      {recent.length > 0 && (
        <section className="card mt-5 p-4" data-testid="police-log">
          <h2>Recent decisions</h2>
          <ul className="mt-2 space-y-1 text-[13.5px]">
            {recent.map((o) => {
              const h = holdOf(o);
              return <li key={o.oid}><span className="mono">{h?.ref ?? o.holdId}</span> · {o.kind === "KEEP" ? `kept by ${name(o.by)}: ${o.note}` : `refund ${o.ref} by ${name(o.by)}${o.sp ? `, ${o.sp.approved ? "approved" : "sent back"} by ${name(o.sp.by)}` : ""}`}{o.draft && o.draft !== o.kind ? <span className="muted"> (against Scalpel&apos;s draft)</span> : null} {status(o)}</li>;
            })}
          </ul>
        </section>
      )}
    </div>
  );

  function IoDesk() {
    const back = sentBack(d);
    const open = back.filter((x) => !x.revised);
    const active = d.holds.filter((h) => h.hold.state === "ACTIVE");
    const todo = active.filter((h) => { const o = d.policeByHold.get(h.hold.id); return !o || o.status === "rejected"; });
    const done = active.filter((h) => !todo.includes(h));
    return (
      <>
        <section className="card board mt-5" data-testid="sent-back">
          <div className="border-b border-[var(--line-strong)] px-4 py-3"><h2>Sent back by the bank ({open.length})</h2></div>
          {back.length === 0 && <p className="px-4 py-3 text-[14px] muted">Nothing sent back.</p>}
          <ul className="divide-y divide-[var(--line)]">
            {back.map((x) => (
              <li key={x.account} className="px-4 py-3 text-[14px]" data-testid="sent-back-row" data-account={x.account}>
                <p><b>{x.name}</b> <span className="mono text-[12px] muted">{x.account}</span> · <Link className="link" href={`/police/case/${x.caseId}`}>{x.caseId}</Link> · victims&apos; money there {inr(x.traced)}</p>
                <p className="mt-1 text-[13px]"><span className="muted">Why the bank sent it back ({name(x.by)}, {ago(x.at, d.now)}): </span>{x.reasons.join(" ")}</p>
                {x.revised ? <p className="mt-2 chip chip-good" data-testid="revised">Corrected request sent {ago(x.revised.at, d.now)}</p> : (
                  <div className="mt-2 rounded-xl border border-[var(--line)] p-3">
                    <p className="flex items-center gap-1.5 label"><Bot size={13} aria-hidden />Scalpel&apos;s fix</p>
                    <p className="mt-1 text-[13.5px]">{x.fixText}</p>
                    <ActForm action={policeReviseAction} hidden={{ account: x.account }} label="Send corrected request" size="sm" testid="police-revise" className="mt-2 flex flex-wrap items-start gap-2">
                      {x.fix === "ORDER" && <input name="order" className="input py-1.5" placeholder="Magistrate's order no." data-testid="police-order" />}
                    </ActForm>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-5" data-testid="hold-cards">
          <h2>Holds to decide ({todo.length})</h2>
          {todo.length === 0 && <p className="mt-2 text-[14px] muted">No holds waiting for you.</p>}
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            {todo.map((h) => {
              const v = m.accounts.get(h.hold.account)!;
              const story = storyCheck(h);
              const dr = policeDraft(h, story);
              const o = d.policeByHold.get(h.hold.id);
              return (
                <article key={h.hold.id} className="card p-4 text-[14px]" data-testid="police-row" data-hold={h.hold.id}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p><span className="mono">{h.ref}</span> · {holderName(v.a)} · <Link className="link" href={`/police/case/${h.caseId}`}>{h.caseId}</Link></p>
                    <p className="money text-[18px]">{inr(h.hold.amount)}</p>
                  </div>
                  {o?.status === "rejected" && <p className="mt-1">{status(o)}</p>}

                  <div className="mt-3">
                    <p className="label">Holder&apos;s explanation</p>
                    <p className="mt-1"><span className={`chip ${STORY[story.verdict].tone}`} data-testid="story-verdict">{STORY[story.verdict].text}</span></p>
                    {story.says && <p className="mt-1.5 text-[13.5px]">&ldquo;{story.says.slice(0, 220)}{story.says.length > 220 ? "…" : ""}&rdquo;</p>}
                    {story.findings.length > 0 && <ul className="mt-1.5 list-disc pl-5 text-[13px] muted" data-testid="story-findings">{story.findings.map((f) => <li key={f}>{f}</li>)}</ul>}
                    {story.ask.length > 0 && story.verdict !== "none" && <p className="mt-1.5 text-[13px]"><span className="muted">Ask the holder for: </span>{story.ask.join(" ")}</p>}
                  </div>

                  <div className="mt-3 rounded-xl border border-[var(--line)] p-3" data-testid="police-draft" data-kind={dr.kind}>
                    <p className="flex items-center gap-1.5 label"><Bot size={13} aria-hidden />Scalpel&apos;s draft</p>
                    <p className="mt-1 font-semibold">{dr.kind === "REFUND" ? `Refund ${inr(h.hold.amount)} to ${count(dr.split.length, "victims")}` : `Keep the hold: ${dr.reason}`}</p>
                    {dr.kind === "REFUND" && <ul className="mt-1 text-[13px]">{dr.split.map((l) => <li key={l.victim} className="flex justify-between gap-3"><span>{l.name} <span className="mono muted">{l.complaint}</span></span><span className="money">{inr(l.amount)}</span></li>)}</ul>}
                    <ul className="mt-1.5 list-disc pl-5 text-[13px] muted">{dr.why.map((w) => <li key={w}>{w}</li>)}</ul>
                    <div className="mt-2">
                      {dr.kind === "REFUND"
                        ? <ActForm action={policeRefundAction} hidden={{ hold: h.hold.id }} label="Agree: order the refund" size="sm" testid="police-agree" className="flex flex-wrap items-start gap-2">
                            <label className="text-[12.5px] muted">NCRP complaint no. (from the complaint)<input name="fir" defaultValue={dr.fir} className="input mt-1 py-1.5" placeholder="FIR or NCRP acknowledgement no." /></label>
                            {dr.court && <label className="text-[12.5px] muted">Court order no. (₹50,000 and up)<input name="court" className="input mt-1 py-1.5" placeholder="e.g. CMM/88/2026" data-testid="agree-court" /></label>}
                          </ActForm>
                        : <ActForm action={policeKeepAction} hidden={{ hold: h.hold.id, reason: dr.reason, note: "" }} label="Agree: keep the hold" size="sm" testid="police-agree" />}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-4 text-[13px]">
                    {dr.kind === "KEEP" && returnSplit(h.hold.account, h.caseId, h.hold.amount).length > 0 && (
                      <details data-testid="refund-box">
                        <summary className="cursor-pointer link">Change: order a refund…</summary>
                        <ActForm action={policeRefundAction} hidden={{ hold: h.hold.id }} label="Order refund to victims" size="sm" testid="police-refund" className="mt-2 grid gap-2">
                          <input name="fir" defaultValue={dr.fir} className="input py-1.5" placeholder="FIR or NCRP acknowledgement no." data-testid="police-fir" />
                          {dr.court && <input name="court" className="input py-1.5" placeholder="Court order no. (needed from ₹50,000)" data-testid="police-court" />}
                        </ActForm>
                      </details>
                    )}
                    {dr.kind === "REFUND" && (
                      <details data-testid="keep-box">
                        <summary className="cursor-pointer link">Change: keep the hold…</summary>
                        <ActForm action={policeKeepAction} hidden={{ hold: h.hold.id }} label="Keep the hold" variant="ghost" size="sm" testid="police-keep" className="mt-2 grid gap-2">
                          <select name="reason" className="input py-1.5" defaultValue={KEEP_REASONS[0]} data-testid="keep-reason">{KEEP_REASONS.map((r) => <option key={r}>{r}</option>)}</select>
                          <input name="note" className="input py-1.5" placeholder="Note (needed for Other)" />
                        </ActForm>
                      </details>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {done.length > 0 && (
          <section className="card mt-5 p-4" data-testid="police-holds">
            <h2>Decided, still held ({done.length})</h2>
            <ul className="mt-2 space-y-1 text-[13.5px]">
              {done.map((h) => <li key={h.hold.id}><span className="mono">{h.ref}</span> · {holderName(m.accounts.get(h.hold.account)!.a)} · {inr(h.hold.amount)} {status(d.policeByHold.get(h.hold.id))}</li>)}
            </ul>
          </section>
        )}
      </>
    );
  }

  function SpDesk() {
    const pending = d.police.filter((o) => o.status === "pending");
    const ov = spOverview(d);
    return (
      <>
        <section className="card board mt-5" data-testid="sp-queue">
          <div className="border-b border-[var(--line-strong)] px-4 py-3"><h2>{count(pending.length, "refund orders")} waiting for you</h2></div>
          {pending.length === 0 && <p className="px-4 py-3 text-[14px] muted">Nothing waiting.</p>}
          <ul className="divide-y divide-[var(--line)]">
            {pending.map((o) => {
              const h = holdOf(o)!;
              const brief = spBrief(d, o);
              return (
                <li key={o.oid} className="px-4 py-4 text-[14px]" data-testid="sp-row">
                  <p><b>{inr(h.hold.amount)}</b> on <span className="mono">{h.ref}</span> ({holderName(m.accounts.get(h.hold.account)!.a)}, <Link className="link" href={`/police/case/${h.caseId}`}>{h.caseId}</Link>)</p>
                  <p className="mt-0.5 text-[13px] muted">Ordered by {name(o.by)} {ago(o.at, d.now)} · {o.note} <span className="mono">{o.ref}</span>{o.draft && o.draft !== o.kind ? " · against Scalpel's draft (keep)" : ""}</p>
                  <ActForm action={spDecideAction} hidden={{ oid: o.oid, approved: "yes" }} label="Approve refund" size="sm" testid="sp-approve" className="mt-3">
                    <div className="mb-3 rounded-2xl border border-[var(--line)]" data-testid="sp-brief">
                      <p className="flex items-center gap-1.5 border-b border-[var(--line)] px-3 py-2 label"><Bot size={13} aria-hidden />Scalpel&apos;s brief: {brief.filter((c) => !c.pass).length ? `${brief.filter((c) => !c.pass).length} flagged` : "nothing flagged"}, {brief.filter((c) => c.must).length} for you to answer</p>
                      {brief.map((c) => (
                        <div key={c.key} className="border-b border-[var(--line)] px-3 py-2.5 last:border-b-0" data-testid={`sp-check-${c.key}`} data-pass={c.pass ? "yes" : "no"} data-must={c.must ? "yes" : "no"}>
                          <p className="text-[13.5px]"><span className={c.pass ? "text-[var(--good)]" : "text-[var(--bad)]"}>{c.pass ? "Passes" : "Flagged"}</span> · <b>{c.title}</b>
                            {c.spot && <span className="chip chip-blue ml-2 inline-flex items-center gap-1"><Shuffle size={11} aria-hidden />Random check</span>}</p>
                          <p className="mt-0.5 text-[13px]">{c.says}</p>
                          <p className="mt-0.5 text-[12.5px] muted">{c.fact}</p>
                          {c.must && (
                            <div className="mt-1.5 flex gap-4 text-[13px]">
                              <label className="flex items-center gap-1.5"><input type="radio" name={`a-${c.key}`} value="agree" data-testid={`sp-agree-${c.key}`} />Agree with Scalpel</label>
                              <label className="flex items-center gap-1.5"><input type="radio" name={`a-${c.key}`} value="disagree" data-testid={`sp-disagree-${c.key}`} />Disagree</label>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </ActForm>
                  <ActForm action={spDecideAction} hidden={{ oid: o.oid, approved: "no" }} label="Send back" variant="ghost" size="sm" testid="sp-reject" className="mt-2 flex flex-wrap gap-2">
                    <input name="note" className="input py-1.5" placeholder="Why (needed to send back)" data-testid="sp-note" />
                  </ActForm>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="card mt-5 p-4" data-testid="sp-overview">
          <h2>The desk</h2>
          <dl className="mt-3 grid gap-3 text-[14px] sm:grid-cols-3">
            <div><dt className="label">Refunds waiting for you</dt><dd className="money text-[20px]">{ov.waiting} · {inr(ov.waitingAmt)}</dd></div>
            <div><dt className="label">Holds with no police decision</dt><dd className="money text-[20px]" data-testid="sp-undecided">{ov.undecided.length}</dd></div>
            <div><dt className="label">Returned to victims</dt><dd className="money text-[20px]">{inr(ov.returned)}</dd></div>
          </dl>
          {ov.undecided.length > 0 && (
            <ul className="mt-3 space-y-1 text-[13.5px]">
              {ov.undecided.slice(0, 8).map(({ row, days }) => <li key={row.hold.id}><span className="mono">{row.ref}</span> · {holderName(m.accounts.get(row.hold.account)!.a)} · {inr(row.hold.amount)} · <span className={days > 15 ? "text-[var(--bad)]" : "muted"}>held {count(days, "days")}{days > 15 ? ", past the 15-day step" : ""}</span></li>)}
            </ul>
          )}
          {ov.people.length > 0 && (
            <table className="table mt-4 w-full text-[13.5px]">
              <thead><tr><th>Officer</th><th className="text-right">Decided</th><th className="text-right">Refunds</th><th className="text-right">Kept</th><th className="text-right">Against Scalpel&apos;s draft</th><th className="text-right">Sent back by you</th></tr></thead>
              <tbody>{ov.people.map(([by, x]) => <tr key={by}><td>{name(by)}</td><td className="text-right">{x.decided}</td><td className="text-right">{x.refunds}</td><td className="text-right">{x.keeps}</td><td className="text-right">{x.against}</td><td className="text-right">{x.sentBack}</td></tr>)}</tbody>
            </table>
          )}
        </section>
      </>
    );
  }
}
