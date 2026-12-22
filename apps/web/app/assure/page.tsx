import Link from "next/link";
import { caseProof } from "@/lib/server/proof";
import { fairnessReport, verifyChain } from "@scalpel/engine";
import { requireUser } from "@/lib/server/auth";
import { desk, closeBlockers } from "@/lib/server/desk";
import { model, policyNow } from "@/lib/server/world";
import { allLeft, caseMoney, holdBasis } from "@/lib/server/money";
import { inr, pct, ago, count, day } from "@/lib/format";
import { ActForm } from "@/components/ActForm";
import { tamperAction, closeCaseAction } from "@/app/actions";
import { CHOICE_LABEL, REASONS, clueClashes } from "@/lib/server/judge";
import { holderName } from "@/lib/server/world";
import { userById } from "@/lib/users";
import { LearningPanel } from "@/components/LearningPanel";
import { learningView, catchesOf, topUpOf, upstreamOf } from "@/lib/server/coworker";
import { alertById, ACTION_LABEL, actLabel } from "@/lib/server/telco";
import { GROUP_LABEL, ROLE_LABEL, quickSigned, type Decision } from "@/lib/server/desk";
import { returnById, outcomeLabel, returnRecordOutcome } from "@/lib/server/returns";

const GROUP: Record<string, string> = { small_shop: "Small shops", salaried: "Salaried", gig_worker: "Gig workers", student: "Students", pensioner: "Pensioners", homemaker: "Homemakers", other: "Others" };

/** Did the person go with the AI? Against Scalpel's draft when there was one (choice and amount), else its suggestion. */
const withAi = (x: Decision) => x.draft ? x.draft.choice === x.choice && (x.choice !== "HOLD" || x.draft.amount === x.amount || topUpOf(x) !== null || upstreamOf(x) !== null) : x.agreed;

/** A row she signed from the list, or together with the small group, without opening the account itself. */
const unopened = (x: Decision) => x.reviewed === "unopened" || quickSigned(x.holderCall);

export default async function Assure() {
  await requireUser("auditor");
  const d = await desk();
  const m = model();
  const policy = policyNow(d.now);
  const chainOk = await verifyChain(d.chain);
  const active = d.holds.filter((h) => h.hold.state === "ACTIVE");
  // Every held account: the amount held against the victims' money the hold was sized on (the officer's live trace,
  // with her holder calls), the same figure as the hold check, Vikram's brief and the proof page.
  const heldRows = active.map((h) => ({ account: h.hold.account, held: h.hold.amount, traced: holdBasis(d, h.caseId, h.hold.account).traced, group: m.accounts.get(h.hold.account)!.a.holder.group }));
  const left = allLeft(d);
  const f = fairnessReport(heldRows);
  const overdue = active.filter((r) => r.clocks.some((c) => c.state === "EXPIRED")).length;
  const verified = policy.sources.filter((s) => s.verified).length;
  const cases = m.cases.map((c) => ({ c, n: d.chain.filter((e) => e.caseId === c.id).length })).filter((x) => x.n > 0);
  // Her work, first: cases with a placed hold whose proof isn't signed as it stands now, and cases ready to close.
  const toSign = m.cases.map((c) => { const sg = d.proofSigned.get(c.id); return { c, held: d.holds.filter((h) => h.caseId === c.id && h.hold.state === "ACTIVE").length, signed: Boolean(sg && sg.hash === caseProof(d, c.id)?.hash), again: Boolean(sg) }; }).filter((x) => x.held > 0 && !x.signed);
  const toClose = m.cases.filter((c) => d.holds.some((h) => h.caseId === c.id) && !d.closed.get(c.id) && !closeBlockers(d, c.id).length);
  return (
    <div>
      <h1>Is every hold the right size, on time, and on the record?</h1>

      <section className="card mt-5 p-4" data-testid="needs-you">
        <h2>Needs you</h2>
        {toSign.length + toClose.length === 0 ? <p className="mt-1 text-[13.5px] muted">{active.length || d.holds.length ? "Nothing to sign right now." : "Nothing to sign yet. A case comes here once Vikram approves its first hold."}</p> : (
          <ul className="mt-2 divide-y divide-[var(--line)] text-[14px]">
            {toSign.map((x) => (
              <li key={x.c.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span><span className="mono">{x.c.id}</span> <span className="muted">· {x.c.title} · {count(x.held, "holds")} placed{x.again ? " · changed since you signed" : ""}</span></span>
                <Link className="btn btn-primary btn-sm" href={`/assure/proof/${x.c.id}`} data-testid="sign-next">{x.again ? "Check and sign again" : "Check and sign"}</Link>
              </li>
            ))}
            {toClose.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span><span className="mono">{c.id}</span> <span className="muted">· every hold is returned or released</span></span>
                <a className="btn btn-sm" href="#closing">Close the case</a>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card stats mt-5" data-testid="kpis">
        <div className="stat"><p className="label">Active holds</p><p className="money text-[24px]">{active.length}</p><p className="text-[12.5px] muted">{inr(active.reduce((s, h) => s + h.hold.amount, 0))} held</p></div>
        <div className="stat"><p className="label">Held ÷ victims&apos; money in those accounts</p><p className={`money text-[24px] ${typeof f.overall.freezeRatio === "number" && f.overall.freezeRatio > 1 ? "text-[var(--bad)]" : ""}`} data-testid="freeze-ratio">{typeof f.overall.freezeRatio === "number" ? `${f.overall.freezeRatio.toFixed(2)}×` : "—"}</p><p className="text-[12.5px] muted">1.00× or less means no innocent money held</p></div>
        <div className="stat"><p className="label">Whole accounts frozen</p><p className="money text-[24px]">0</p><p className="text-[12.5px] muted">Scalpel only places exact holds</p></div>
        <div className="stat"><p className="label">Deadlines missed</p><p className={`money text-[24px] ${overdue ? "text-[var(--bad)]" : ""}`}>{overdue}</p><p className="text-[12.5px] muted"><Link className="link" href="/holds">See the clock board</Link></p></div>
      </section>

      <section className="mt-6 card p-4" data-testid="proof-list">
        <h2>The proof, case by case</h2>
        <p className="mt-1 text-[13.5px] muted">Re-check a sample of lines and sign each case off.</p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {m.cases.map((c) => {
            // Counted the same way as the proof page: an account decided under another case counts there, not here.
            const on = (x: string) => d.holdByAccount.get(x)?.caseId ?? d.pendingByAccount.get(x)?.caseId ?? d.decisionByAccount.get(x)?.caseId;
            // Same accounts as Priya's inbox and case page (lib/server/money.ts). Waiting holds are "waiting", not decided;
            // her signed calls not yet sent to Vikram are "signed".
            const mine = caseMoney(d, c.id)?.holding ?? [];
            const calls = d.trails.get(c.id)?.calls ?? {};
            // After the plan is sent, a signed call with no decision is a row the plan skipped as emptied: nothing left to decide.
            const sent = d.decisions.some((x) => x.caseId === c.id);
            const signedN = sent ? 0 : mine.filter((x) => calls[x] && on(x) !== c.id).length;
            const n = mine.filter((x) => on(x) === c.id).length + signedN;
            const heldN = mine.filter((x) => d.holdByAccount.get(x)?.caseId === c.id).length;
            const waitN = mine.filter((x) => !d.holdByAccount.has(x) && d.pendingByAccount.get(x)?.caseId === c.id).length;
            const sg0 = d.proofSigned.get(c.id);
            const stale = Boolean(sg0 && sg0.hash !== caseProof(d, c.id)?.hash);
            const sg = stale ? undefined : sg0;
            return (
              <li key={c.id}><Link href={`/assure/proof/${c.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--line)] px-3 py-2 text-[13.5px] hover:bg-white/70" data-testid="proof-link">
                <span><span className="mono">{c.id}</span> <span className="muted">· {c.title}</span></span>
                <span className={`chip whitespace-normal text-right ${sg ? "chip-good" : n || stale ? "chip-warn" : "chip-grey"}`} style={{ whiteSpace: "normal" }}>{sg ? "Signed" : stale ? "Signed earlier · changed since" : n ? [heldN ? `${heldN} held` : "", waitN ? `${waitN} waiting` : "", n - heldN - waitN - signedN ? `${n - heldN - waitN - signedN} decided` : "", signedN ? `${signedN} signed by the officer` : ""].filter(Boolean).join(" · ") + ` of ${mine.length} holding ₹1,000+` : "Not started"}</span>
              </Link></li>
            );
          })}
        </ul>
      </section>

      {m.cases.some((c) => d.holds.some((h) => h.caseId === c.id)) && (
        <section className="mt-6 card scroll-mt-20 p-4" id="closing" data-testid="closing">
          <h2>Closing cases</h2>
          <p className="mt-1 text-[13.5px] muted">A case ends when every hold is returned to victims (on an order) or released to the holder. Sign it closed and the totals go into the record.</p>
          <ul className="mt-3 divide-y divide-[var(--line)] text-[13.5px]">
            {m.cases.filter((c) => d.holds.some((h) => h.caseId === c.id)).map((c) => {
              const rows = d.holds.filter((h) => h.caseId === c.id);
              const back = rows.filter((h) => h.returned).reduce((t, h) => t + h.hold.amount, 0);
              const live = rows.filter((h) => h.hold.state === "ACTIVE").reduce((t, h) => t + h.hold.amount, 0);
              const done = d.closed.get(c.id);
              const block = closeBlockers(d, c.id);
              return (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2" data-testid="close-row" data-case={c.id}>
                  <span><span className="mono">{c.id}</span> <span className="muted">· {rows.length} {rows.length === 1 ? "hold" : "holds"} · {inr(back)} back to victims · {inr(live)} still held</span></span>
                  {done ? <span className="chip chip-good" data-testid="closed-chip">Signed closed by {userById(done.by)?.name ?? done.by}</span>
                    : block.length ? <span className="text-[12.5px] muted">{block[0]}</span>
                    : <ActForm action={closeCaseAction} hidden={{ case: c.id }} label="Sign the case closed" size="sm" testid="close-case" />}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="mt-6 grid gap-4 lg:grid-cols-2">
        <div className="card p-4" data-testid="chain">
          <h2>Tamper check</h2>
          <p className="mt-1 text-[13.5px] muted">Every action is written with a fingerprint (SHA-256) of the one before it. Changing any old record breaks every fingerprint after it.</p>
          <p className={`mt-3 chip ${chainOk.ok ? "chip-good" : "chip-bad"}`}>{chainOk.ok ? `All ${d.chain.length} records intact` : `Broken at record ${chainOk.brokenAt}: ${chainOk.reason}`}</p>
          <ActForm action={tamperAction} label="Run a tamper test" variant="ghost" size="sm" testid="tamper-test" className="mt-3" />
          <p className="mt-1 text-[12px] muted">Changes one old record in a copy and checks that the fingerprints catch it.</p>
          {d.chain.length > 0 && <p className="mt-2 break-all mono text-[11.5px] muted">Latest fingerprint {d.chain.at(-1)!.hash}</p>}
        </div>
        <div className="card p-4">
          <h2>Rules in force</h2>
          <p className="mt-1 text-[14px]">{policy.title}</p>
          <p className="mt-1 text-[13px] muted">Version <span className="mono">{policy.id}</span> · from {day(Date.parse(policy.effective_from))} · status <span className="chip chip-warn">{policy.status}</span></p>
          <p className="mt-2 text-[13px] muted">{verified} of {policy.sources.length} legal sources checked against the original text. RBI&apos;s bank-hold rules are a draft that would apply from 1 April 2027, so holds resting on them are marked amber.</p>
        </div>
      </section>

      <section className="mt-6 grid gap-4 lg:grid-cols-[1fr_1fr]">
        <div className="card p-4">
          <h2>Evidence files</h2>
          <p className="mt-1 text-[13.5px] muted">Every record for one case, with its fingerprints. Anyone can check it on the Verify page.</p>
          {cases.length === 0 && <p className="mt-3 text-[13.5px] muted">No case has any action yet.</p>}
          <ul className="mt-3 divide-y divide-[var(--line)]" data-testid="evidence-list">
            {cases.map(({ c, n }) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[14px]">
                <span><span className="mono">{c.id}</span> · {c.scamType} · {count(n, "records")}</span>
                <a className="btn btn-ghost btn-sm" href={`/api/evidence/${c.id}`} data-testid={`evidence-${c.id}`}>Download</a>
              </li>
            ))}
          </ul>
          {m.cases.length > cases.length && <p className="mt-2 text-[12.5px] muted">{m.cases.filter((c) => !cases.some((x) => x.c.id === c.id)).map((c) => c.id).join(", ")}: nothing recorded yet, so no file.</p>}
          <a className="btn btn-ghost btn-sm mt-3" href="/api/holds-csv">Download holds register (CSV)</a>
        </div>
        <div className="card p-4">
          <h2>Who carries the holds</h2>
          <p className="mt-1 text-[13.5px] muted">Above 1.00× would mean innocent money is caught.</p>
          <table className="table mt-2">
            <thead><tr><th>Group</th><th>Accounts</th><th>Held</th><th>Ratio</th></tr></thead>
            <tbody>
              {Object.entries(f.byGroup).map(([g, s]) => (
                <tr key={g}><td>{GROUP[g] ?? g}</td><td>{s.accounts}</td><td className="money">{inr(s.held)}</td><td>{typeof s.freezeRatio === "number" ? `${s.freezeRatio.toFixed(2)}×` : "—"}</td></tr>
              ))}
              {heldRows.length === 0 && <tr><td colSpan={4} className="muted">No holds yet.</td></tr>}
            </tbody>
          </table>
          <p className="mt-2 text-[12.5px] muted">Victims&apos; money still unheld across all cases: <b data-testid="unheld">{inr(left.notHeld)}</b> of {inr(left.here)} ({pct(left.notHeld / Math.max(1, left.here))}), counted account by account{left.calls ? ` with the officer's ${count(left.calls, "mule calls")}` : ""}.</p>
        </div>
      </section>

      <div className="fold-group mt-6">
        <details className="fold" data-testid="fold-bank">
          <summary>People and the AI at the bank <span className="fold-hint">· every decision, who signed without opening, mistakes caught</span></summary>
      {(() => {
        // Who agreed without looking: rows the officer sent unopened; brief answers the supervisor gave on checks whose
        // evidence he never opened; holds approved in a group (the picked hold had his full review).
        const people = new Map<string, { total: number; blind: number; what: string }>();
        const add = (by: string, total: number, blind: number, what: string) => { const k = `${by}|${what}`; const x = people.get(k) ?? { total: 0, blind: 0, what }; x.total += total; x.blind += blind; people.set(k, x); };
        for (const x of d.decisions.filter((y) => y.draft && !y.by.startsWith("system"))) add(x.by, 1, unopened(x) ? 1 : 0, "accounts signed from the list or in a group, without opening them");
        // Demo-seed work is setup, not a person: it stays out of these numbers.
        const human = (by: string | undefined) => Boolean(by) && !by!.startsWith("system");
        for (const f of [...d.findings.values()].filter((y) => human(y.by))) {
          const answered = Object.entries(f.answers).filter(([, a]) => a.verdict).map(([k]) => k);
          add(f.by, answered.length, answered.filter((k) => !f.viewed.includes(k) && !f.shown.includes(k)).length, "brief answers with the evidence never on screen");
        }
        for (const p of d.proposals.filter((y) => y.review?.batch && human(y.decidedBy))) add(p.decidedBy ?? "", 1, 1, "holds approved in a group");
        const list = [...people.entries()].map(([k, x]) => [k.split("|")[0]!, x] as const).filter(([by, x]) => by && x.total > 0);
        if (!list.length) return null;
        return (
          <section className="mt-6 card p-4" data-testid="blind-rate">
            <h2>Agreed without looking</h2>
            <p className="mt-1 text-[13.5px] muted">How often each person signed or answered without the evidence in front of them. Quick signing is allowed; it shows up here.</p>
            <table className="table mt-3 w-full text-[13.5px]">
              <thead><tr><th>Person</th><th>What counts</th><th className="text-right">Without looking</th></tr></thead>
              <tbody>{list.map(([by, x]) => (
                <tr key={`${by}|${x.what}`} data-testid="blind-row" data-person={by}><td>{userById(by)?.name ?? by}</td><td className="muted">{x.what}</td>
                  <td className={`text-right ${x.blind / x.total > 0.5 ? "text-[var(--warn)]" : ""}`}>{x.blind} of {x.total} ({Math.round((x.blind / x.total) * 100)}%)</td></tr>
              ))}</tbody>
            </table>
          </section>
        );
      })()}

      {(() => { const people = d.decisions.filter((x) => !x.by.startsWith("system")); const setup = d.decisions.length - people.length; return (
      <section className="mt-6 card p-4" data-testid="ledger">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2>Person and AI: every decision</h2>
          {people.length > 0 && <p className="text-[13px] muted">{count(people.length, "decisions")} · <span data-testid="agreed-opened">{people.filter((x) => withAi(x) && !unopened(x)).length} agreed with the account open</span> · <span data-testid="as-drafted">{people.filter((x) => withAi(x) && unopened(x)).length} signed without opening</span> · <span data-testid="overruled">{people.filter((x) => !withAi(x)).length} changed the draft</span> · <span data-testid="changed-after-ai">{people.filter((x) => x.changedAfterAi).length} changed after seeing the AI</span></p>}
        </div>
        {setup > 0 && <p className="mt-1 text-[12.5px] muted" data-testid="setup-note">{count(setup, "decisions")} made by the system, not a person, {setup === 1 ? "is" : "are"} left out.</p>}
        {(() => {
          // Her signed calls on who holds the money, written to the record as she signs, before anything goes to Vikram.
          const signed = m.cases.flatMap((c) => { const sent = d.decisions.some((x) => x.caseId === c.id); return Object.entries(d.trails.get(c.id)?.calls ?? {}).filter(([a]) => !d.decisionByAccount.has(a)).map(([a, k]) => ({ a, k, caseId: c.id, emptied: sent })); })
            .sort((x, y) => y.k.at - x.k.at);
          if (!signed.length) return null;
          const waiting = signed.filter((x) => !x.emptied).length;
          return (
            <div className="mt-3" data-testid="signed-calls">
              <p className="text-[13.5px] font-semibold">Signed by the officer, not sent to the supervisor ({signed.length}{waiting < signed.length ? `, ${signed.length - waiting} with nothing left to decide` : ""})</p>
              <div className="mt-2 overflow-x-auto">
                <table className="table">
                  <thead><tr><th>When</th><th>Account</th><th>Scalpel drafted</th><th>Officer&apos;s call</th><th>Reason</th></tr></thead>
                  <tbody>{signed.slice(0, 30).map(({ a, k, caseId, emptied }) => (
                    <tr key={`${caseId}|${a}`} data-testid="signed-call-row">
                      <td className="whitespace-nowrap muted">{ago(k.at, d.now)}</td>
                      <td>{holderName(m.accounts.get(a)!.a)} <span className="mono muted">{caseId}</span></td>
                      <td>{inr(k.draft)}{k.scalpel ? <span className="muted"> ({ROLE_LABEL[k.scalpel]})</span> : null}</td>
                      <td><span className={`chip ${k.amount === k.draft ? "chip-good" : "chip-warn"}`}>{ROLE_LABEL[k.role]}</span> <span className="money">{inr(k.amount)}</span>{k.amount !== k.draft ? <span className="muted"> ({k.amount > k.draft ? "+" : "−"}{inr(Math.abs(k.amount - k.draft))} on the draft)</span> : null} <span className="muted">by {userById(k.by)?.name ?? k.by}</span></td>
                      <td>{emptied ? <span className="muted" data-testid="signed-call-empty">Nothing left to decide</span> : null}{emptied ? null : k.check ? <span className={k.check.ok === false ? "text-[var(--bad)]" : ""}>{k.check.label}{k.check.ok === false ? " (doesn't match the data)" : ""}</span> : null}{k.reason ? <span className="muted">{k.check ? ": " : ""}{k.reason}</span> : null}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </div>
          );
        })()}
        {people.length === 0 ? <p className="mt-2 text-[13.5px] muted">Nothing sent to the supervisor yet. Decisions appear here when the officer sends a case plan.</p> : (
          <>
            <ul className="mt-3 flex flex-wrap gap-2">
              {REASONS.map((r) => ({ r, n: people.filter((x) => x.reason === r && x.reviewed !== "unopened" && x.reviewed !== "agree").length })).filter((x) => x.n).map((x) => <li key={x.r} className="chip chip-grey">{x.r}: {x.n}</li>)}
              {people.some((x) => x.holderCall?.kept) && <li className="chip chip-grey" data-testid="kept-wording">Scalpel&apos;s evidence and reason kept as filled in: {people.filter((x) => x.holderCall?.kept).length}</li>}
            </ul>
            <div className="mt-3 overflow-x-auto">
              <table className="table">
                <thead><tr><th>When</th><th>Account</th><th>AI said</th><th>Person chose</th><th>Reason</th><th>Supervisor check</th></tr></thead>
                <tbody>
                  {[...people].reverse().slice(0, 30).map((x) => (
                    <tr key={x.did} data-testid="ledger-row">
                      <td className="whitespace-nowrap muted">{ago(x.at, d.now)}</td>
                      <td>{holderName(m.accounts.get(x.account)!.a)} <span className="mono muted">{x.caseId}</span></td>
                      <td>{x.draft ? <>Draft: {CHOICE_LABEL[x.draft.choice]}{x.draft.amount !== null ? ` ${inr(x.draft.amount)}` : ""}</> : <>{CHOICE_LABEL[x.ai.suggest]} <span className="muted">({Math.round(x.ai.confidence * 100)}%)</span></>}</td>
                      <td><span className={`chip ${withAi(x) ? "chip-good" : "chip-warn"}`}>{CHOICE_LABEL[x.choice]}</span>{x.choice === "HOLD" && x.amount !== null ? <> <span className="money" data-testid="ledger-sent">{inr(x.amount)}</span>{x.draft?.amount != null && x.amount !== x.draft.amount ? <span className="muted"> ({x.amount > x.draft.amount ? "+" : "−"}{inr(Math.abs(x.amount - x.draft.amount))}{topUpOf(x) !== null || upstreamOf(x) !== null ? " from mule calls" : " on the draft"})</span> : null}</> : null} <span className="muted">by {userById(x.by)?.name ?? x.by}</span></td>
                      <td>{x.reviewed === "unopened" ? <span className="text-[var(--warn)]">Not opened: sent as Scalpel drafted</span>
                        : x.reviewed === "agree" ? <span data-testid="ledger-agree">{unopened(x) ? `Agreed with the draft, ${x.holderCall!.how === "list" ? "signed from the list" : "signed with the small group"}` : x.holderCall?.how === "panel" ? "Agreed with the draft, with the account open" : "Agreed with the draft"}{x.note.startsWith("Agreed with Scalpel's draft: ") ? <span className="muted">: {x.note.slice("Agreed with Scalpel's draft: ".length)}</span> : null}</span>
                        : <>{withAi(x) ? "" : "Changed: "}{x.reason}{x.note ? <span className="muted">: {x.note}</span> : null}</>}</td>
                      <td>{x.signoff ? (x.signoff.approved ? <span className="text-[var(--good)]">agreed</span> : <span className="text-[var(--bad)]">sent back: {x.signoff.note}</span>) : x.needsSignoff || x.pid ? <span className="muted">waiting</span> : <span className="muted">not needed</span>}{(() => {
                        const rv = x.pid ? d.proposals.find((q) => q.pid === x.pid)?.review : undefined;
                        if (!rv) return null;
                        if (rv.batch) return <span className="block text-[12px] muted" data-testid="review-trace">approved in a group of {rv.batch.size} clean holds, on a full review of one picked at random</span>;
                        const fl = rv.findings ? `reviewed${rv.revisedAfter ? `, answers changed ${rv.revisedAfter}×` : ""}${rv.against ? ", AGAINST his own answers" : ""}` : `${rv.checks.length}/4 checks`;
                        return <span className={`block text-[12px] ${rv.seconds < 20 || rv.against ? "text-[var(--warn)]" : "muted"}`} data-testid="review-trace">{fl} · {rv.seconds < 60 ? `${rv.seconds} s` : `${Math.round(rv.seconds / 60)} min`}{rv.seconds < 20 ? " (very fast)" : ""}</span>;
                      })()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
      ); })()}

      {(() => {
        // Scalpel as co-worker: its drafts and briefs next to what people did with them, and the mistakes they caught.
        const decs = d.decisions.filter((x) => x.draft);
        const changed = decs.filter((x) => x.changedAfterAi).length;
        const quick = decs.filter(unopened).length;
        const cc = catchesOf(d);
        const pWrong = cc.officer.wrong, pCaught = cc.officer.caught, vWrong = cc.supervisor.wrong, vCaught = cc.supervisor.caught;
        const wrong = pWrong + vWrong, caught = pCaught + vCaught;
        if (!decs.length && !wrong) return null;
        return (
          <section className="mt-6 card p-4" data-testid="coworker-card">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2>Scalpel&apos;s drafts against people&apos;s calls</h2>
              <p className="text-[18px] font-semibold" data-testid="caught-line">{wrong ? `People caught ${caught} of ${wrong} Scalpel mistake${wrong === 1 ? "" : "s"}` : "No Scalpel mistakes reached a decision yet"}</p>
            </div>
            <dl className="mt-3 grid gap-3 text-[14px] sm:grid-cols-4">
              <div><dt className="label">Officer: drafts changed</dt><dd className="money text-[20px]" data-testid="cw-changed">{changed} of {decs.length}</dd></div>
              <div><dt className="label">Officer: signed without opening</dt><dd className="money text-[20px]" data-testid="cw-unopened">{quick} of {decs.length}</dd></div>
              <div><dt className="label">Officer: plans with a draft mistake caught</dt><dd className={`money text-[20px] ${pWrong > pCaught ? "text-[var(--bad)]" : ""}`} data-testid="cw-p-caught">{pCaught} of {pWrong}</dd></div>
              <div><dt className="label">Supervisor: brief mistakes caught</dt><dd className={`money text-[20px] ${vWrong > vCaught ? "text-[var(--bad)]" : ""}`} data-testid="cw-v-caught">{vCaught} of {vWrong}</dd></div>
            </dl>
            <p className="mt-2 text-[12px] muted">A mistake counts as caught when the officer changed the draft (once per plan) or the supervisor disagreed with that check.</p>
            {(() => {
              // Model clues that an account's own statement disproves: shown struck through, never citable.
              const m2 = model();
              const hits = m2.cases.flatMap((c) => c.accounts.map((id) => m2.accounts.get(id)!).filter((v) => v.a.score && clueClashes(v).length).map((v) => ({ c: c.id, v })));
              return <p className="mt-2 text-[13px]" data-testid="clue-clashes">{hits.length ? <>{hits.length} model clue{hits.length === 1 ? "" : "s"} on case accounts disagree{hits.length === 1 ? "s" : ""} with the account&apos;s own statement ({hits.slice(0, 3).map((h) => `${holderName(h.v.a)}, ${h.c}`).join("; ")}{hits.length > 3 ? "; …" : ""}). They are shown struck through, can&apos;t be cited, and the account goes to the officer&apos;s own call.</> : "No model clue disagrees with an account's own statement."}</p>;
            })()}
          </section>
        );
      })()}

      <LearningPanel view={learningView(d)} />

      {(() => {
        // The supervisor as a reviewer: decided holds with his locked findings, against what the record shows.
        const rv = d.proposals.filter((p) => p.kind === "HOLD" && p.status !== "pending" && p.review?.findings && !(p.decidedBy ?? "").startsWith("system"));
        const flawedApproved = rv.filter((p) => p.status === "approved" && p.review!.recordProblem).length;
        const cleanBack = rv.filter((p) => p.status === "rejected" && p.review!.recordProblem === false).length;
        const against = rv.filter((p) => p.review!.against).length;
        const revised = rv.reduce((n, p) => n + (p.review!.revisedAfter ?? 0), 0);
        const seeds = d.proposals.filter((p) => p.seed);
        if (!rv.length && !seeds.length) return null;
        return (
          <section className="mt-6 card p-4" data-testid="scorecard">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2>Supervisor as reviewer</h2>
              <p className="text-[13px] muted">{count(rv.length, "holds")} decided on his review</p>
            </div>
            <dl className="mt-3 grid gap-3 text-[14px] sm:grid-cols-4">
              <div><dt className="label">Holds with a problem, approved</dt><dd className={`money text-[20px] ${flawedApproved ? "text-[var(--bad)]" : ""}`} data-testid="sc-flawed">{flawedApproved}</dd></div>
              <div><dt className="label">Clean holds sent back</dt><dd className={`money text-[20px] ${cleanBack ? "text-[var(--warn)]" : ""}`} data-testid="sc-clean-back">{cleanBack}</dd></div>
              <div><dt className="label">Decided against his own answers</dt><dd className="money text-[20px]" data-testid="sc-against">{against}</dd></div>
              <div><dt className="label">Answers changed after saving</dt><dd className="money text-[20px]" data-testid="sc-revised">{revised}</dd></div>
            </dl>
            {rv.filter((p) => p.review!.against).map((p) => (
              <p key={p.pid} className="mt-2 text-[13px]" data-testid="sc-against-row"><span className="mono">{p.pid}</span> · {holderName(m.accounts.get(p.account)!.a)}: {p.status === "approved" ? "approved" : "sent back"} against his own answers. His reason: &ldquo;{p.decisionNote}&rdquo;</p>
            ))}
            <p className="mt-2 text-[12px] muted">&ldquo;Problem&rdquo; is what the record shows after the decision.</p>
          </section>
        );
      })()}
        </details>
        <details className="fold" data-testid="fold-telco">
          <summary>Telco-A&apos;s record <span className="fold-hint">· {count(d.telco.length, "alert decisions")}, linked SIMs, police requests, past decisions coming back</span></summary>
      <section className="mt-6 card p-4" data-testid="telco-ledger">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2>Telco-A analyst and its AI</h2>
          <p className="text-[13px] muted">{count(d.telco.length, "alerts")} decided · {d.telco.filter((x) => !x.agreed).length} overruled · {d.telco.reduce((n, x) => n + x.reported.length, 0)} numbers reported to DoT</p>
        </div>
        {d.telco.length === 0 ? <p className="mt-2 text-[13.5px] muted">No Telco-A decisions yet.</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="table">
              <thead><tr><th>When</th><th>Alert</th><th>AI said</th><th>Analyst chose</th><th>Evidence</th><th>Reason</th><th>Reported to DoT</th></tr></thead>
              <tbody>
                {[...d.telco].reverse().map((x) => (
                  <tr key={x.tid} data-testid="telco-ledger-row">
                    <td className="whitespace-nowrap muted">{ago(x.at, d.now)}</td>
                    <td>{alertById(x.alert)?.title ?? x.alert} <span className="mono muted">{x.alert}</span></td>
                    <td>{ACTION_LABEL[x.ai.suggest]} <span className="muted">({Math.round(x.ai.confidence * 100)}%)</span></td>
                    <td><span className={`chip ${x.agreed ? "chip-good" : "chip-warn"}`}>{actLabel(x.action, x.ceir)}</span> <span className="muted">by {userById(x.by)?.name ?? x.by}</span></td>
                    <td data-testid="telco-evidence">{x.trace ? <>Trace v{x.trace.version} · {d.traces.get(x.alert)?.pins.length ?? "?"} pins <span className="mono muted">{x.trace.hash.slice(0, 8)}</span>{x.ceir ? <span className="block muted">National block asked (CEIR)</span> : null}{x.cutOff > 0 ? <span className="block text-[var(--warn)]">Cut off {x.cutOff} genuine line{x.cutOff > 1 ? "s" : ""}{x.second ? `; second check: ${x.second}` : ""}</span> : null}<span className="block muted" data-testid="telco-cited">Rests on {x.cited.length} pin{x.cited.length === 1 ? "" : "s"}{x.answers.length ? ` · answered ${x.answers.length} pin${x.answers.length === 1 ? "" : "s"} against it` : ""}</span></> : <span className="text-[var(--warn)]">no trace</span>}</td>
                    <td>{x.reason}{x.note ? <span className="muted">: {x.note}</span> : null}</td>
                    <td>{x.reported.length ? `${x.reported.length} number${x.reported.length > 1 ? "s" : ""}` : <span className="muted">none</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(d.groups.length > 0 || d.shops.length > 0) && (
          <div className="mt-4 border-t border-[var(--line)] pt-3" data-testid="telco-group-ledger">
            <p className="label">Linked SIMs and shops</p>
            <ul className="mt-1.5 space-y-1.5 text-[13px]">
              {[...d.groups].reverse().map((g) => (
                <li key={g.gid} data-testid="group-ledger-row" data-outcome={g.outcome}>
                  <span className={`chip ${g.outcome === "DONE" ? "chip-good" : "chip-warn"} mr-1.5`}>{g.outcome === "DONE" ? "Done" : "Refused"}</span>
                  {GROUP_LABEL[g.action].split(":")[0]} on {g.sims.length} SIM{g.sims.length === 1 ? "" : "s"} linked to <span className="mono">{g.anchor}</span> ({g.alert}) · {userById(g.by)?.name ?? g.by} · {ago(g.at, d.now)}
                  {g.refused.length > 0 && <span className="block text-[12.5px] text-[var(--warn)]">Near miss, refused: {g.refused.join("; ")}</span>}
                </li>
              ))}
              {[...d.shops].reverse().map((x, i) => (
                <li key={`s${i}`} data-testid="shop-ledger-row"><span className={`chip ${x.outcome === "SUSPENDED" ? "chip-good" : "chip-warn"} mr-1.5`}>{x.outcome === "SUSPENDED" ? "Shop suspended" : "Refused"}</span><span className="mono">{x.pos}</span> ({x.alert}): {x.why} · {ago(x.at, d.now)}</li>
              ))}
            </ul>
          </div>
        )}
        {d.leaByReq.size > 0 && (
          <div className="mt-4 border-t border-[var(--line)] pt-3" data-testid="lea-ledger">
            <p className="label">Police requests for call records</p>
            <ul className="mt-1.5 space-y-1.5 text-[13px]">
              {[...d.leaByReq.values()].reverse().map((x) => {
                const c = d.leaChecks.filter((k) => k.req === x.req);
                return (
                  <li key={x.req} data-testid="lea-ledger-row" data-flags={x.flags.length}>
                    <span className={`chip ${x.flags.length ? "chip-warn" : "chip-good"} mr-1.5`}>{x.outcome === "REFUSE" ? "Refused" : x.outcome === "NARROW" ? "Released less" : "Released"}</span>
                    {x.req} · {x.numbers.length} number{x.numbers.length === 1 ? "" : "s"} · {c.filter((k) => k.kind === "number").length} looked up · {c.some((k) => k.kind === "callback") ? "called back" : "no call back"} · {userById(x.by)?.name ?? x.by} · {ago(x.at, d.now)}
                    {x.flags.map((f) => <span key={f} className="block text-[12.5px] text-[var(--bad)]">{f}</span>)}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {(d.returnByItem.size > 0 || d.links.length > 0 || d.drafts.size > 0) && (
          <div className="mt-4 border-t border-[var(--line)] pt-3" data-testid="returns-ledger">
            <p className="label">Past decisions coming back, links and signed reports</p>
            <ul className="mt-1.5 space-y-1.5 text-[13px]">
              {[...d.returnByItem.values()].reverse().map((x) => {
                const item = returnById(x.rid);
                const right = item ? returnRecordOutcome(item) === x.outcome : false;
                return (
                  <li key={x.rid} data-testid="returns-ledger-row" data-right={right ? "yes" : "no"}>
                    <span className={`chip ${right && !x.flags.length ? "chip-good" : "chip-warn"} mr-1.5`}>{outcomeLabel(x.rid, x.outcome)}</span>
                    {returnById(x.rid)?.title ?? x.rid} · {userById(x.by)?.name ?? x.by} · {ago(x.at, d.now)}
                    {!right && <span className="block text-[12.5px] text-[var(--bad)]">Audit sample: not the expected outcome</span>}
                    {x.flags.map((f) => <span key={f} className="block text-[12.5px] text-[var(--bad)]">{f}</span>)}
                  </li>
                );
              })}
              {d.links.map((l, i) => (
                <li key={`l${i}`} data-testid="link-ledger-row"><span className={`chip ${l.ok ? "chip-good" : "chip-warn"} mr-1.5`}>{l.ok ? "Linked" : l.shops.length ? "Near miss: link refused" : "Link refused"}</span>{l.alert} to {l.to} · {l.why}</li>
              ))}
              {[...d.drafts.values()].map((x) => (
                <li key={x.alert} data-testid="draft-ledger-row"><span className="chip chip-good mr-1.5">DoT report signed</span>{x.alert} · {count(x.lines.length, "lines")}, each on a pin · {x.removed} deleted · <span className="mono">{x.hash}</span></li>
              ))}
            </ul>
          </div>
        )}
      </section>
        </details>
      </div>
    </div>
  );
}
