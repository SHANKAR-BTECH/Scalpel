import { DeadlinesDue, holdsDue } from "@/components/DeadlinesDue";
import Link from "next/link";
import { requireUser } from "@/lib/server/auth";
import { holdBasis } from "@/lib/server/money";
import { desk, briefFor, cleanGroup, quickSigned, sentBackBefore, ROLE_LABEL } from "@/lib/server/desk";
import { answersFor } from "@/lib/server/ask";
import { lessonsOf, LEARN_AFTER, topUpOf, upstreamOf } from "@/lib/server/coworker";
import { OfficerWork } from "@/components/OfficerWork";
import { model, holderName } from "@/lib/server/world";
import { ApprovalBoard, type ApprovalItem } from "@/components/ApprovalBoard";
import { suggestion } from "@/components/AccountRow";
import { CHOICE_LABEL, muleClues, aiView } from "@/lib/server/judge";
import { ago, inr, when } from "@/lib/format";
import { userById } from "@/lib/users";
import { holdReview } from "@/lib/server/review";
import { findsProblem } from "@/lib/server/findings";
import type { SavedReview, PriyaWork } from "@/components/HoldReview";
import type { BriefCheck } from "@/lib/server/coworker";

export default async function Approvals() {
  const u = await requireUser("supervisor");
  const d = await desk();
  const m = model();
  const pending = d.proposals.filter((p) => p.status === "pending").sort((a, b) => a.at - b.at);
  const overrules = d.decisions.filter((x) => x.open && x.needsSignoff && !x.signoff && !x.pid).sort((a, b) => a.at - b.at);
  const decOf = (pid: string) => d.decisions.find((x) => x.pid === pid);
  // Scalpel's brief for a hold, and his saved answers on it. What Scalpel got wrong stays on the server.
  const briefOf = (pid: string): BriefCheck[] | null => briefFor(d, pid)?.checks ?? null;
  const savedOf = (pid: string): SavedReview | null => {
    const lf = d.findings.get(pid);
    if (!lf || lf.by !== u.id) return null;
    return { answers: lf.answers, problem: findsProblem(lf.findings), findings: lf.findings, revised: lf.revisedAfter, passAt: lf.passAt };
  };
  const priyaOf = (pid: string): PriyaWork | null => {
    const x = decOf(pid);
    if (!x) return null;
    const say = (c: string, a: number | null) => c === "HOLD" ? `hold ${a === null ? "" : inr(a)}`.trim() : CHOICE_LABEL[c as "HOLD"].toLowerCase();
    const own = topUpOf(x);
    const up = upstreamOf(x);
    const topUp = own ?? (up !== null && up > 0 ? up : null);
    return { by: userById(x.by)?.name ?? x.by, draft: x.draft ? say(x.draft.choice, x.draft.amount) : null, final: say(x.choice, x.amount), topUp, upstream: own === null && topUp !== null,
      changed: own === null && up === null && (x.changedAfterAi || Boolean(x.draft && (x.draft.choice !== x.choice || x.draft.amount !== x.amount))),
      reviewed: x.reviewed === "agree" && quickSigned(x.holderCall) ? "unopened" : x.reviewed, reason: x.reason, note: x.note || null,
      call: x.holderCall ? { role: ROLE_LABEL[x.holderCall.role], scalpel: x.holderCall.scalpel ? ROLE_LABEL[x.holderCall.scalpel as "mule"] : null, cited: x.holderCall.cited.map((c) => c.startsWith("fact:clue:") ? c.slice(10) : c.startsWith("fact:") ? c.slice(5) : c),
        why: x.holderCall.reason || null, review: x.holderCall.review ? when(x.holderCall.review) : null, overdue: Boolean(x.holderCall.review && x.holderCall.review < d.now), fair: x.holderCall.draft, how: x.holderCall.how === "list" ? "Signed from the list, without opening the account." : quickSigned(x.holderCall) ? "Signed with the small group, without opening the account." : null,
        mismatch: x.holderCall.check?.ok === false ? x.holderCall.check.fact : null } : null };
  };
  // What the officer did with Scalpel's draft, as one more answer for Vikram's Ask Scalpel (first, so it wins ties).
  const officerAnswer = (w: PriyaWork | null) => ({ id: "officer", q: "What did the officer change?", keys: ["priya", "officer", "change", "changed", "overrule", "overruled", "edit", "edited", "agreed", "differ"],
    a: !w ? "The officer's review isn't on record for this hold."
      : w.call ? `${w.by} called the holder "${w.call.role.toLowerCase()}"${w.call.scalpel && w.call.scalpel !== w.call.role ? `, against Scalpel's read (${w.call.scalpel.toLowerCase()})` : ""}, citing ${w.call.cited.join(", ")}. Scalpel's fair share was ${inr(w.call.fair)}; the plan is ${w.final}.${w.call.why ? ` Why: ${w.call.why}.` : ""}${w.call.mismatch ? ` Her reason doesn't match the data: ${w.call.mismatch}.` : ""} Check the cited rows.`
      : !w.draft ? `${w.by} proposed ${w.final} without a Scalpel draft.`
      : w.topUp ? `Scalpel's fair share ${w.draft.replace(/^hold /, "")} + ${inr(w.topUp)} ${w.upstream ? "from mule calls upstream" : `from the mule call ${w.by} signed`}.`
      : w.changed ? `Scalpel drafted ${w.draft}; ${w.by} changed it to ${w.final}. Their reason: ${w.reason || "none given"}${w.note ? ` (${w.note})` : ""}. Check that the payments back the change.`
      : w.reviewed === "unopened" ? `${w.by} sent Scalpel's draft (${w.draft}) as it was, without opening the row. Nothing on record says the payments were checked: that is yours to do.`
      : `${w.by} opened the row and agreed with Scalpel's draft (${w.draft})${w.note ? `: ${w.note.replace(/^Agreed with Scalpel's draft: /, "")}` : ""}.` });
  const done = d.proposals.filter((p) => p.status !== "pending").sort((a, b) => (b.decidedAt ?? 0) - (a.decidedAt ?? 0)).slice(0, 8);
  const items: ApprovalItem[] = [
    ...overrules.map((x): ApprovalItem => {
      const v = m.accounts.get(x.account)!;
      return {
        key: x.did, did: x.did, kind: "OVERRULE", asDrafted: x.agreed, name: holderName(v.a), account: x.account, caseId: x.caseId, amount: null, amountText: null,
        by: userById(x.by)?.name ?? x.by, ago: ago(x.at, d.now), mine: false, agreed: false,
        aiText: `${CHOICE_LABEL[x.ai.suggest]}`, clash: x.ai.clash, traced: inr(v.traced), withinTraced: null,
        rules: null, score: v.a.score ? `${Math.round(v.a.score.muleScore * 100)}/100: ${muleClues(v, d.now).join(" · ")}` : null,
        officerChoice: CHOICE_LABEL[x.choice], reason: x.reason, note: x.note || null,
      };
    }),
    ...pending.map((p): ApprovalItem => {
      const v = m.accounts.get(p.account)!;
      const x = decOf(p.pid);
      // The trace the hold was sized on (with the officer's mule calls), so a right return never reads as too big.
      const traced = holdBasis(d, p.caseId, p.account).traced;
      return {
        key: p.pid, pid: p.pid, kind: p.kind, name: holderName(v.a), account: p.account, caseId: p.caseId, amount: p.amount, amountText: inr(p.amount),
        by: userById(p.by)?.name ?? p.by, ago: ago(p.at, d.now), mine: p.by === u.id,
        agreed: x ? x.agreed : null, aiText: x ? `${CHOICE_LABEL[x.ai.suggest]} · ${Math.round(x.ai.confidence * 100)}% sure` : null, clash: x?.ai.clash ?? null,
        traced: inr(traced), withinTraced: p.kind === "RELEASE" ? null : p.amount <= traced, rules: p.kind === "HOLD" ? suggestion(v).text : null,
        score: v.a.score ? `${Math.round(v.a.score.muleScore * 100)}/100: ${muleClues(v, d.now).join(" · ")}` : null,
        officerChoice: null, reason: x?.reason ?? null, note: (x ? x.note : p.note) || null,
        backBefore: p.kind === "HOLD" && sentBackBefore(d, p), review: p.kind === "HOLD" ? hideTrap(holdReview(d, p.pid)) : null, seed: Boolean(p.seed),
        split: p.kind === "RETURN" ? (p.split ?? []).map((l) => ({ name: l.name, complaint: l.complaint, amount: inr(l.amount) })) : null, order: p.order ? p.order.ref : null,
        brief: p.kind === "HOLD" ? briefOf(p.pid) : null, ask: p.kind === "HOLD" ? [officerAnswer(priyaOf(p.pid)), ...answersFor(v, p.caseId, { choice: "HOLD", amount: p.amount }, { now: d.now, lessons: { ...lessonsOf(d), after: LEARN_AFTER }, brief: true, ...(() => { const ai = aiView(v, d.now, d.fri.get(v.phone?.msisdn ?? "")?.band); return { network: (ai.network ?? []).map((x) => x.label), clues: ai.clues, clash: ai.clash, sure: ai.confidence, unsure: ai.clash ? [ai.clash] : [] }; })() })] : null, saved: p.kind === "HOLD" ? savedOf(p.pid) : null, priya: p.kind === "HOLD" ? priyaOf(p.pid) : null,
      };
    }),
  ];
  const g = cleanGroup(d, u.id);
  const nameOf = (pid: string) => holderName(m.accounts.get(d.proposals.find((p) => p.pid === pid)!.account)!.a);
  const clean = g.spot ? {
    pids: g.pids, spot: g.spot, spotName: nameOf(g.spot),
    total: inr(g.pids.reduce((t, pid) => t + d.proposals.find((p) => p.pid === pid)!.amount, 0)),
  } : null;
  // What needs him most comes first: a flag, a reason the data doesn't back, or a hold he sent back before. Then the
  // other holds by amount, then releases, returns, overrules and the sample holds, and the clean group last.
  const rank = (i: ApprovalItem) => i.pid && g.pids.includes(i.pid) ? (i.pid === g.spot ? 3 : 4)
    : i.kind !== "HOLD" || i.seed ? 2
    : i.backBefore || i.priya?.call?.mismatch || i.brief?.some((c) => !c.pass) ? 0 : 1;
  items.sort((a, b) => rank(a) - rank(b) || (b.amount ?? 0) - (a.amount ?? 0));
  return (
    <div>
      <h1>{items.length ? `${items.length} waiting for you` : holdsDue(d).length ? "Nothing to approve" : "Nothing waiting"}</h1>
      <p className="mt-1 max-w-[760px] muted">Nothing is held until you approve it. Answer the checks that need you, then approve or send back.</p>
      <DeadlinesDue d={d} />
      {(() => {
        const cs = [...new Set(items.map((x) => x.caseId).filter(Boolean))] as string[];
        const show = cs.filter((c) => d.intakes.has(c) || d.handovers.has(c));
        return show.length ? <div className="mt-4 space-y-2">{show.map((c) => <OfficerWork key={c} d={d} caseId={c} open={false} />)}</div> : null;
      })()}
      <div className="mt-5" data-testid="pending-list">{items.length > 0 ? <ApprovalBoard items={items} clean={clean} /> : <p className="sheet p-4 text-[14px] muted">Priya acts next: when she sends a plan or a release, it lands here.</p>}</div>
      {done.length > 0 && (
        <section className="mt-10 max-w-[760px]">
          <h2>Recently decided</h2>
          <ul className="mt-2 divide-y divide-[var(--line)] text-[14px]">
            {done.map((p) => (
              <li key={p.pid} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
                <span>{p.kind === "HOLD" ? "Hold" : p.kind === "RETURN" ? "Return to victims" : "Release"} {inr(p.amount)} on {holderName(m.accounts.get(p.account)!.a)}</span>
                <span className={p.status === "approved" ? "text-[var(--good)]" : "text-[var(--bad)]"}>{p.status} {ago(p.decidedAt!, d.now)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** The page never learns which trap a demo seed is: only that it is one. */
function hideTrap<T extends { seed: string | null }>(r: T | null): T | null {
  return r ? { ...r, seed: r.seed ? "demo" : null } : null;
}
