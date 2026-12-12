"use client";
/** The supervisor's queue: short items on the left, everything about the chosen one on the right. */
import { useEffect, useState } from "react";
import { useStill } from "./useStill";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { Check, ChevronRight, TriangleAlert, X } from "lucide-react";
import { ActForm } from "./ActForm";
import { decideAction, signoffAction, approveCleanAction } from "@/app/actions";
import { HoldReview, type SavedReview, type PriyaWork } from "./HoldReview";
import type { AskAnswer } from "./AskScalpel";
import type { HoldReview as Review } from "@/lib/server/review";
import type { BriefCheck } from "@/lib/server/coworker";

export interface ApprovalItem {
  key: string; kind: "HOLD" | "RELEASE" | "RETURN" | "OVERRULE";
  /** An OVERRULE-kind item where the officer sent Scalpel's draft as it was: the draft, not a person, differs from the trace. */
  asDrafted?: boolean;
  name: string; account: string; caseId: string; amount: number | null; amountText: string | null;
  by: string; ago: string; mine: boolean;
  agreed: boolean | null; aiText: string | null; clash: string | null;
  traced: string; withinTraced: boolean | null; rules: string | null; score: string | null;
  officerChoice: string | null; reason: string | null; note: string | null;
  split?: { name: string; complaint: string; amount: string }[] | null; order?: string | null;
  pid?: string; did?: string; review?: Review | null; seed?: boolean; brief?: BriefCheck[] | null; saved?: SavedReview | null; priya?: PriyaWork | null; ask?: AskAnswer[] | null;
}

const KIND: Record<ApprovalItem["kind"], string> = { HOLD: "Hold", RELEASE: "Release", RETURN: "Return to victims", OVERRULE: "Overrule" };

export interface CleanGroup { pids: string[]; spot: string; spotName: string; state: "todo" | "ok" | "problem"; total: string; unopened: number }

export function ApprovalBoard({ items, clean = null }: { items: ApprovalItem[]; clean?: CleanGroup | null }) {
  const still = useStill();
  const [open, setOpen] = useState<string | null>(items[0]?.key ?? null);
  const inGroup = new Set(clean?.pids ?? []);
  // When the chosen item is decided it leaves the list: move on to the next one.
  useEffect(() => { if (!items.some((i) => i.key === open)) setOpen(items[0]?.key ?? null); }, [items, open]);
  const cur = items.find((i) => i.key === open) ?? null;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(320px,440px)_1fr]">
      <div className="space-y-3">
      {clean && (
        <section className="card p-4 text-[13.5px]" data-testid="clean-group">
          <h2 className="text-[16px]">Clean holds: {clean.pids.length}, {clean.total}</h2>
          <p className="mt-1 muted">Scalpel&apos;s brief flags nothing on these, and the officer sent its draft unchanged{clean.unopened ? ` (${clean.unopened} without opening the row)` : ""}. You can approve them together once you have fully reviewed one Scalpel picked at random.</p>
          {clean.state === "todo" && (
            <button type="button" className="btn btn-sm mt-2" data-testid="clean-spot" onClick={() => setOpen(clean.spot)}>Review {clean.spotName} in full first</button>
          )}
          {clean.state === "problem" && <p className="mt-2 text-[var(--bad)]" data-testid="clean-problem">Your review of {clean.spotName} found a problem, so the group can&apos;t be trusted as a whole. Decide them one by one.</p>}
          {clean.state === "ok" && (
            <ActForm action={approveCleanAction} hidden={{ pids: clean.pids.join(",") }} label={`Approve all ${clean.pids.length}`} testid="clean-approve" pendingLabel="Approving…" className="mt-2 space-y-2">
              <p className="text-[var(--good)]">Your review of {clean.spotName} found nothing wrong.</p>
              <label className="block">One note for all of them (Meera sees it)<input className="input mt-1" name="note" data-testid="clean-note" placeholder="e.g. Checked one in full; briefs and drafts agree" /></label>
            </ActForm>
          )}
        </section>
      )}
      <ul className="space-y-2" data-testid="queue">
        {items.map((i) => {
          const on = i.key === open;
          return (
            <li key={i.key}>
              <button type="button" onClick={() => setOpen(i.key)} aria-pressed={on} data-testid={i.kind === "OVERRULE" ? "overrule-item" : "pending-item"} data-account={i.account} data-seed={i.seed ? "yes" : "no"}
                className={`queue-item ${on ? "queue-item-on" : ""}`}>
                <span className="min-w-0 flex-1 text-left">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="truncate font-semibold">{i.kind === "OVERRULE" && i.asDrafted ? "Differs from the trace" : KIND[i.kind]} {i.amountText ? <span className="money">{i.amountText}</span> : null} · {i.name}</span>
                    <span className="shrink-0 text-[12px] muted">{i.ago}</span>
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px]">
                    <span className="muted">{i.caseId}{i.seed ? "" : ` · ${i.by}`}</span>
                    {i.mine && <span className="chip chip-grey">Yours</span>}
                    {i.seed && <span className="chip chip-grey">Demo seed</span>}
                    {i.saved && <span className="chip chip-blue">Reviewed</span>}
                    {i.priya?.call?.mismatch && <span className="chip chip-warn" data-testid="mismatch-chip">Reason doesn&apos;t match the data</span>}
                    {i.pid && inGroup.has(i.pid) && <span className="chip chip-good" data-testid="clean-chip">{i.pid === clean?.spot ? "Clean · picked for full review" : "Clean"}</span>}
                  </span>
                </span>
                <ChevronRight size={16} className={`shrink-0 transition-transform duration-300 ${on ? "translate-x-0.5 text-[var(--accent)]" : "text-[var(--muted)]"}`} aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
      </div>

      <AnimatePresence mode="wait">
      {cur && (
        <motion.section key={cur.key} initial={still ? false : { opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={still ? undefined : { opacity: 0, x: -8 }} transition={{ duration: 0.2 }}
          className="card sticky top-20 p-5" data-testid="detail" aria-live="polite">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-[21px]">{cur.kind === "OVERRULE" && cur.asDrafted ? "Differs from the trace" : KIND[cur.kind]} {cur.amountText ? <span className="money">{cur.amountText}</span> : null} on {cur.name}</h2>
              <p className="mt-0.5 text-[13px] muted">{cur.seed ? <span className="chip chip-grey mr-1" data-testid="seed-chip">Demo seed</span> : `${cur.by} · `}{cur.seed ? " " : ""}{cur.ago} · <Link className="link" href={`/case/${cur.caseId}#acct-${cur.account}`}>{cur.caseId}</Link> · <span className="mono">{cur.account}</span></p>
            </div>
            {!cur.review && <div className="text-right"><p className="label">Victims&apos; money in it (record)</p><p className="money text-[20px]">{cur.traced}</p></div>}
          </div>

          <dl className="mt-5 grid gap-x-8 gap-y-4 text-[14px] md:grid-cols-2">
            {cur.withinTraced !== null && !cur.review && (
              <Row k="Right size">
                {cur.withinTraced ? <span className="inline-flex items-center gap-1.5 text-[var(--good)]"><Check size={15} aria-hidden />Not more than the victims&apos; money</span>
                  : <span className="inline-flex items-center gap-1.5 text-[var(--bad)]"><X size={15} aria-hidden />More than the victims&apos; money</span>}
              </Row>
            )}
            {cur.aiText && !cur.review && <Row k="AI suggested">{cur.aiText}</Row>}
            {cur.officerChoice && !cur.review && <Row k="Officer chose">{cur.officerChoice}</Row>}
            {cur.reason && !cur.review && <Row k="Officer's reason">{cur.reason}{cur.note ? <span className="block text-[13px] muted">&ldquo;{cur.note}&rdquo;</span> : null}</Row>}
            {cur.score && !cur.review && <Row k="Mule score">{cur.score}</Row>}
            {cur.rules && !cur.review && <Row k="Rules">{cur.rules}</Row>}
          </dl>
          {cur.kind === "RETURN" && cur.split && (
            <div className="mt-4 rounded-xl border border-[var(--line)] p-3" data-testid="return-split">
              <p className="text-[13.5px]"><b>Order:</b> {cur.order}</p>
              <p className="mt-2 label">Scalpel&apos;s split, by each victim&apos;s money here</p>
              <ul className="mt-1 divide-y divide-[var(--line)] text-[13.5px]">
                {cur.split.map((l) => <li key={l.complaint} className="flex justify-between gap-3 py-1"><span>{l.name} <span className="mono text-[12px] muted">{l.complaint}</span></span><span className="money">{l.amount}</span></li>)}
              </ul>
              <p className="mt-2 text-[12.5px] muted">Check the order covers this account and amount before you approve. The holder is told when it is done.</p>
            </div>
          )}
          {cur.clash && !cur.review && <p className="mt-4 rounded-xl bg-[var(--warn-tint)] px-3 py-2 text-[13.5px] text-[var(--warn)]"><b>Evidence clashes:</b> {cur.clash}</p>}

          <div className="mt-5 border-t border-[var(--line)] pt-4">
            {cur.mine ? <p className="chip chip-warn">You proposed this. Another supervisor must decide.</p>
              : cur.kind === "OVERRULE" ? (
                <div className="flex flex-wrap items-start gap-3">
                  <p className="w-full text-[13.5px]" data-testid="signoff-why">{cur.asDrafted
                    ? "Sent as Scalpel drafted, but the trace says otherwise. Nobody went against the draft; the draft itself may be wrong. Check the payments."
                    : "The officer went against Scalpel's draft. Check their reason against the payments."}</p>
                  <ActForm action={signoffAction} hidden={{ did: cur.did!, approve: "yes", note: "" }} label="Agree with the officer" testid="signoff-approve" />
                  <ActForm action={signoffAction} hidden={{ did: cur.did!, approve: "no" }} label="Send back" variant="danger" testid="signoff-back" className="flex min-w-[320px] flex-1 items-center gap-2">
                    <input name="note" placeholder="Why (the officer sees this)" className="input flex-1 py-2" />
                  </ActForm>
                </div>
              ) : cur.review && cur.brief ? <HoldReview key={cur.key} pid={cur.pid!} r={cur.review} brief={cur.brief} saved={cur.saved ?? null} priya={cur.priya ?? null} ask={cur.ask ?? null} /> : (
                <div className="flex flex-wrap items-start gap-3">
                  <ActForm action={decideAction} hidden={{ pid: cur.pid!, approve: "yes", note: "" }} label="Approve" testid="approve" />
                  <ActForm action={decideAction} hidden={{ pid: cur.pid!, approve: "no" }} label="Reject" variant="danger" testid="reject" className="flex min-w-[320px] flex-1 items-center gap-2">
                    <input name="note" placeholder="Why (sent to the officer)" className="input flex-1 py-2" />
                  </ActForm>
                </div>
              )}
          </div>
        </motion.section>
      )}
      </AnimatePresence>
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return <div><dt className="label">{k}</dt><dd className="mt-0.5">{children}</dd></div>;
}
