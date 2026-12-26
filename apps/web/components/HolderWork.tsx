"use client";
/** "Who holds the money?": Priya's real calls on a traced case.
 *  Scalpel has done the detailed work: the trace, each account's statement rows, the facts about the holder, the
 *  mule-score model and a fair-share figure. Priya decides who holds the money in each account, citing the rows or
 *  facts that convinced her. A "mule" call makes the trace count that holder's own money as spent first, so the whole
 *  case re-traces and the holds change; the model never sets an amount. She signs every account, then sends. */
import { useEffect, useMemo, useState } from "react";
import type { DraftRow, Evidence, Read } from "@/lib/server/coworker";
import type { CutView } from "./CaseWork";
import { ActForm } from "./ActForm";
import { ClearPick } from "./ClearPick";
import { holderCallAction, resignHolderAction, cutArrowAction, sendPlanAction, openAccountAction, batchCallAction } from "@/app/actions";
import { inr, when, count, shownDiff, rowTopUp } from "@/lib/format";
import { ArrowDown, ArrowUp, Bot, Check, Shuffle, X } from "lucide-react";

type Role = "mule" | "innocent" | "takeover" | "unsure";
const ROLES: { id: Role; label: string; help: string }[] = [
  { id: "mule", label: "Acting as a mule (suspected)", help: "Their own money is counted as spent first, so more of the victims' money is still here." },
  { id: "innocent", label: "Innocent receiver", help: "A shop paid for goods, or someone paid on. Only the victims' fair share is held; the account stays usable." },
  { id: "takeover", label: "Account taken over", help: "Someone else used the account. The victims' fair share is held; ask Telco-A for a SIM-swap check." },
  { id: "unsure", label: "Can't tell yet", help: "The victims' fair share is held for now. Pick a date to look again." },
];
const LABEL: Record<Role, string> = Object.fromEntries(ROLES.map((r) => [r.id, r.label])) as Record<Role, string>;
/** The green chip says the account is signed, and as what. */
const SIGNED: Record<Role, string> = { mule: "Signed: mule", innocent: "Signed: innocent", takeover: "Signed: taken over", unsure: "Signed: can't tell" };
const READ: Record<Read, string> = { mule: "acting as a mule", innocent: "an innocent receiver", takeover: "account taken over", unsure: "can't tell" };
const day = (ms: number) => new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10);

interface Draft { role: Role | ""; pick: string; cited: string[]; reason: string; review: string; finding: string | null;
  /** What Scalpel filled in because her pick matched its own read (null: she is doing it herself). */
  fill: { cited: string[]; pick: string } | null }

/** Her pick matches Scalpel's read: the evidence and the reason behind that read. Anything else is hers to show. */
function fillFor(r: DraftRow, role: Role): Draft["fill"] {
  if (!r.read || r.read !== role) return null;
  const ok = r.facts.filter((f) => !f.disproved);
  const c = role === "mule" ? r.cite : role === "takeover" ? ok.find((f) => f.id === "fact:swap")?.id : ok.find((f) => f.dir === "down")?.id;
  return { cited: c ? [c] : [], pick: r.reasons[role].find((x) => x.ok === true)?.id ?? "" };
}
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Bring the open account's panel into view, only if its top is off the screen (stacked layout, or a long panel). */
export function showPanel() {
  setTimeout(() => {
    const el = document.querySelector("[data-testid=box-detail]"), y = el?.getBoundingClientRect().top;
    if (el && y !== undefined && (y < 0 || y > window.innerHeight - 160)) el.scrollIntoView({ block: "start" });
  }, 60);
}

export function HolderWork({ caseId, rows, cuts, now, open, setOpen, last }: { caseId: string; rows: DraftRow[]; cuts: CutView[]; now: number; open: string | null; setOpen: (id: string | null) => void; last: Last | null }) {
  // Which accounts she opened (the random check must be one), kept in this browser until the plan goes.
  const key = `scalpel-opened:${caseId}`;
  const [opened, setOpened] = useState<string[]>([]);
  useEffect(() => { try { setOpened(JSON.parse(localStorage.getItem(key) ?? "[]")); } catch { /* storage blocked */ } }, [key]);
  useEffect(() => {
    if (!open || opened.includes(open)) return;
    const next = [...opened, open];
    setOpened(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage blocked */ }
    // The random check is proven from the record: opening the picked account is written on the server.
    if (rows.find((r) => r.account === open)?.spot) { const f = new FormData(); f.set("case", caseId); f.set("account", open); void openAccountAction(null, f); }
  }, [open, opened, key, rows, caseId]);
  const [override, setOverride] = useState("");
  const [handover, setHandover] = useState<string | null>(null);

  const mules = rows.filter((r) => r.group === "mule");
  const calls = rows.filter((r) => r.group === "call");
  const batch = rows.filter((r) => r.group === "batch");
  const police = rows.filter((r) => r.police && !r.emptied);
  // A row left under its fair share by calls elsewhere shows (and records) that lower figure, so it adds no "+".
  const fair = rows.reduce((t, r) => t + (r.choice === "HOLD" ? Math.min(r.draft, r.amount) : 0), 0);
  const signed = rows.filter((r) => r.call && !r.stale);
  const total = rows.filter((r) => !r.emptied || r.call).length;
  const holds = rows.reduce((t, r) => t + (r.choice === "HOLD" ? r.amount : 0), 0);
  const unsigned = rows.filter((r) => !r.call && !r.emptied);
  const stale = rows.filter((r) => r.stale);
  const spot = rows.find((r) => r.spot) ?? null;
  const spotLeft = spot && !spot.opened && !opened.includes(spot.account) ? spot : null;
  // The next account that needs her, in the order of the list. The random check is hers to open: it is never opened
  // for her, because "she opened it" is what the record says.
  const upNext = (after: string | null) => [...mules, ...calls].find((r) => r.account !== after && r.account !== spotLeft?.account && !r.emptied && (!r.call || r.stale)) ?? null;
  const show = (id: string) => { setOpen(id); showPanel(); };
  // The first one is open when she arrives; after that she decides what is open.
  useEffect(() => { if (!open) { const first = upNext(null); if (first) setOpen(first.account); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const warnings = useMemo(() => {
    const w: string[] = [];
    const out = rows.filter((r) => r.choice !== "HOLD" && r.traced >= 10_000_00);
    if (out.length) w.push(`${inr(out.reduce((t, r) => t + r.traced, 0))} of victims' money in ${out.map((r) => `${r.name} (${r.choice === "SEND_BACK" ? "police request goes back" : "too little left to hold"})`).join(", ")} is not held.`);
    const later = rows.filter((r) => r.call?.role === "unsure");
    if (later.length) w.push(`You left ${later.length === 1 ? later[0]!.name : `${later.length} accounts`} as "can't tell yet": Vikram will see the review date${later.length === 1 ? "" : "s"}.`);
    return w;
  }, [rows]);
  const drafted = useMemo(() => {
    const small = rows.filter((r) => r.group === "batch" && r.call && !r.emptied);
    // Accounts her mule calls emptied stay on the list but carry no decision, so they aren't counted (as on the server).
    const n = rows.filter((r) => !r.emptied || r.choice === "HOLD").length;
    return [
      `${n} account${n === 1 ? "" : "s"}, holds of ${inr(holds)}${holds !== fair ? ` (Scalpel's fair share ${inr(fair)}, ${holds >= fair ? "+" : "−"}${inr(Math.abs(holds - fair))} from mule calls)` : ""}.`,
      ...rows.filter((r) => r.call && !r.emptied && !(r.group === "batch" && r.call.cited[0] === "batch")).map((r) => `${r.name}: ${LABEL[r.call!.role as Role].toLowerCase()}, ${r.choice === "HOLD" ? `hold ${inr(r.amount)}` : r.choice === "SEND_BACK" ? "request back to the police" : "no hold"}${r.call!.role === "mule" && r.amount !== r.draft ? ` (fair share ${inr(r.draft)})` : ""}.${r.call!.reason ? ` ${r.call!.reason}` : ""}${r.call!.review ? ` Review by ${when(r.call!.review)}.` : ""}`),
      ...(small.filter((r) => r.call!.cited[0] === "batch").length ? [`${count(small.filter((r) => r.call!.cited[0] === "batch").length, "small holders")} signed together as innocent receivers: ${small.filter((r) => r.call!.cited[0] === "batch").map((r) => r.name).join(", ")}. ${small.find((r) => r.call!.cited[0] === "batch")!.call!.reason}`] : []),
      ...cuts.map((c) => `Ruled out ${c.fromName} → ${c.toName}: ${c.reason}`),
    ].join("\n");
  }, [rows, holds, fair, cuts]);
  const blockers = [
    unsigned.length > 0 && { text: `${unsigned.length} to sign`, items: unsigned },
    stale.length > 0 && { text: `${stale.length} to sign again (figure changed)`, items: stale },
    spotLeft && { text: "1 to open (random check)", items: [spotLeft] },
  ].filter(Boolean) as { text: string; items: DraftRow[] }[];
  const needOverride = warnings.length > 0 && override.trim().length < 5;
  const cur = rows.find((r) => r.account === open) ?? null;
  const [sendFlag, setSendFlag] = useState(false);
  const firstBlock = blockers.flatMap((b) => b.items).find((r) => r.account !== spotLeft?.account) ?? null;
  const sendMissing = firstBlock ? `${blockers.map((b) => b.text).join(", ")}. Opened ${firstBlock.name} for you.`
    : spotLeft ? `Open ${spotLeft.name} yourself: it is the random check.`
    : needOverride ? "Write your note to Vikram on Scalpel's check (the red box)." : null;
  const onSendBlocked = () => {
    setSendFlag(true);
    if (firstBlock) show(firstBlock.account);
    else if (spotLeft) document.querySelector<HTMLElement>("[data-testid=spot-chip]")?.focus();
    else document.querySelector<HTMLInputElement>("[data-testid=override]")?.focus();
  };

  return (
    <section className="card p-5" id="step-board" data-testid="plan">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 label"><Bot size={13} aria-hidden />Who holds the money?</p>
          <h2 className="mt-0.5">{count(total, "accounts")} · holds <span className="money" data-testid="plan-total">{inr(holds)}</span></h2>
          {holds !== fair && <p className="mt-0.5 text-[13px]" data-testid="plan-split">= Scalpel&apos;s fair share <b className="money">{inr(fair)}</b> {holds >= fair ? "+" : "−"} <b className="money">{inr(Math.abs(holds - fair))}</b> from your mule calls</p>}
        </div>
        <p className="chip chip-blue" data-testid="reviews-left">{signed.length} of {total} signed</p>
      </div>
      {last && <LastLine last={last} />}

      {police.length > 0 && <p className="mt-3 text-[13px] text-[var(--warn)]" data-testid="police-note">No proof yet that the magistrate was told within 24 hours, on the police requests for {police.length === 1 ? police[0]!.name : `${police.length} of these accounts`}. Vikram&apos;s brief flags it; ask the police for the proof.</p>}
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-3" data-testid="groups">
          {mules.length > 0 && <Group title="Sign these: model and trace agree on a mule" rows={mules} kind="mule" open={open} setOpen={show} caseId={caseId} opened={opened} />}
          {calls.length > 0 && <Group title="Your call" rows={calls} kind="call" open={open} setOpen={show} caseId={caseId} opened={opened} />}
          {batch.length > 0 && <Batch rows={batch} caseId={caseId} open={open} setOpen={show} />}
        </div>
        {cur ? <Panel key={`${cur.account}:${cur.call?.at ?? 0}`} r={cur} caseId={caseId} now={now} close={() => setOpen(null)}
          next={() => { setOpen(upNext(cur.account)?.account ?? null); showPanel(); }} />
          : <p className="panel p-4 text-[13.5px] muted" data-testid="no-box">{unsigned.length || stale.length ? "Click an account to see its statement and make your call." : spotLeft ? `One left: open ${spotLeft.name}, the random check.` : "Every account is signed. Send the plan below."}</p>}
      </div>

      <div className="mt-5 space-y-3 border-t border-[var(--line)] pt-4" id="step-send" data-testid="presend">
        {warnings.length > 0 && (
          <div className="border-l-2 border-[var(--warn)] pl-3 text-[13.5px]" data-testid="presend-warnings">
            <p className="flex items-center gap-1.5 font-semibold"><Bot size={14} aria-hidden />Scalpel checked your plan before it goes</p>
            <ul className="mt-0.5 space-y-0.5">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            <input className={`input mt-2 max-w-[640px] ${sendFlag && needOverride ? "ring-2 ring-[var(--bad)]" : ""}`} placeholder="Your note to Vikram on this (at least 5 letters)" value={override} onChange={(e) => setOverride(e.target.value)} data-testid="override" />
          </div>
        )}
        <details className="fold">
          <summary>Handover note to Vikram <span className="fold-hint">· Scalpel wrote it from your plan; open it to read or edit</span></summary>
          <textarea aria-label="Handover note to Vikram" className="input min-h-[110px] font-[inherit] text-[13.5px]" value={handover ?? drafted} onChange={(e) => setHandover(e.target.value)} data-testid="handover" />
        </details>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="min-w-0 flex-1 text-[13.5px]" data-testid="send-blockers">
            {blockers.length === 0 && !needOverride ? <span className="text-[var(--good)]">Ready to send.</span> : <>
              <b>Before this can go: </b>
              {blockers.map((b, i) => <span key={b.text}>{i > 0 && " · "}<button type="button" className="link underline underline-offset-2" onClick={() => show(b.items[0]!.account)} data-testid="blocker-link">{b.text}</button></span>)}
              {needOverride && <span>{blockers.length > 0 && " · "}write your note on Scalpel&apos;s check above</span>}
            </>}
          </p>
          <ActForm action={sendPlanAction} hidden={{ case: caseId, plan: "[]", extra: JSON.stringify({ handover: handover ?? drafted, warnings, override, opened }) }}
            label="Send the plan to Vikram" testid="send-plan" blocked={sendMissing} onBlocked={onSendBlocked} pendingLabel="Sending…"
            onDone={() => { try { localStorage.removeItem(key); } catch { /* storage blocked */ } }} />
        </div>
      </div>
    </section>
  );
}

/** Why a row needs her own call (not the routine "innocent holder, victims' money here" note). */
const hardFlag = (r: DraftRow) => r.flag && !r.police && !(r.model?.disagree && r.flag.startsWith(r.model.disagree)) ? r.flag : null;

export type Last = { ok: boolean; message: string };
/** The answer to her last action, in place (never a floating toast): what it did and what it moved elsewhere. */
export const LastLine = ({ last }: { last: Last }) => <p className={`mt-2 text-[13px] ${last.ok ? "" : "text-[var(--bad)]"}`} data-testid="last-change">{last.message}</p>;
export function useLast() {
  const [last, setLast] = useState<Last | null>(null);
  useEffect(() => {
    const on = (e: Event) => { const x = (e as CustomEvent).detail as Last; if (x?.message) setLast(x); };
    window.addEventListener("scalpel-flash", on);
    return () => window.removeEventListener("scalpel-flash", on);
  }, []);
  return last;
}

/** The figure a repeat of her own call would record now. */
const signFigure = (r: DraftRow) => (r.call?.role === "mule" ? r.ifMule : r.amount);

function score(r: DraftRow) {
  if (!r.model) return "no score";
  const s = Math.round(r.model.score * 100);
  return s < 1 ? "<1/100" : `${s}/100`;
}

function Group({ title, rows, kind, open, setOpen, caseId, opened }: { title: string; rows: DraftRow[]; kind: "mule" | "call"; open: string | null; setOpen: (id: string) => void; caseId: string; opened: string[] }) {
  return (
    <div className="rounded-2xl border border-[var(--line-strong)] p-3" data-testid={`group-${kind}`}>
      <p className="text-[14.5px] font-bold">{title} <span className="muted">({rows.length})</span></p>
      <ul className="mt-1 divide-y divide-[var(--line)]">
        {rows.map((r) => {
          const clash = r.facts.find((f) => f.disproved);
          const down = r.facts.find((f) => f.dir === "down" && f.id.startsWith("fact:clue"))?.label ?? r.facts.find((f) => f.dir === "down")?.label;
          const up = r.facts.find((f) => f.dir === "up" && f.id.startsWith("fact:clue"))?.label;
          const signedNow = r.call && !r.stale;
          // A hold row shows Scalpel's fair share and any top-up from mule calls (on an unsigned mule row, what a Sign
          // would record), so the per-row "+" figures add up to the plan's "+ from mule calls".
          const topUp = rowTopUp(r, kind === "mule" && !signedNow);
          return (
            <li key={r.account} className={`flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[13.5px] ${open === r.account ? "bg-[var(--surface-2,#f7f8fa)]" : ""}`} data-testid="plan-row" data-account={r.account} data-group={kind} data-emptied={r.emptied ? "yes" : "no"} data-spot={r.spot ? "yes" : "no"} data-signed={signedNow ? "yes" : "no"} data-draft={r.choice}>
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(r.account)} data-testid="open-row">
                <span className="font-semibold">{r.name}</span>
                <span className="ml-2 mono text-[12px] muted">{score(r)}</span>
                <span className="block text-[12.5px] muted">{kind === "call" && clash ? `A model clue doesn't match the statement: ${clash.disproved}` : kind === "call" && r.read === "takeover" ? "SIM swapped just before the money came: account may be taken over" : kind === "call" && hardFlag(r) ? hardFlag(r) : kind === "call" && r.read === null && r.score !== null ? `The mule-score model is unsure (${Math.round(r.score * 100)}/100). Check the payments.` : up && (kind === "mule" || r.read !== "innocent") ? `▲ ${up}` : down ? `▼ ${down}` : r.why1}</span>
              </button>
              <span className="money" data-testid="draft-chip">{r.emptied ? <span className="muted">Nothing left</span> : r.choice === "HOLD" ? (topUp >= 100 ? <>{inr(r.draft)}<span className="text-[var(--bad)]"> + {inr(topUp).replace("₹", "")}</span></> : inr(r.amount)) : r.choice === "SEND_BACK" ? "Send back" : "No hold"}</span>
              {signedNow ? <span className="chip chip-good" data-testid="row-status"><Check size={11} aria-hidden />{SIGNED[r.call!.role as Role]}</span>
                : r.stale ? <ActForm action={resignHolderAction} hidden={{ case: caseId, account: r.account, expect: signFigure(r) }} label={<span data-testid="row-stale">Sign again{r.choice === "HOLD" ? ` ${inr(signFigure(r))}` : ""}</span>} size="sm" variant="ghost" testid="resign" pendingLabel="…" />
                : r.emptied ? null
                : r.spot && !r.opened && !opened.includes(r.account) ? <button type="button" className="btn btn-sm inline-flex items-center gap-1" onClick={() => setOpen(r.account)} data-testid="spot-chip"><Shuffle size={11} aria-hidden />Random check: open it</button>
                : kind === "mule" && r.cite ? <ActForm action={holderCallAction} hidden={{ case: caseId, account: r.account, role: "mule", pick: r.reasons.mule.find((x) => x.ok)?.id ?? "", cited: r.cite, reason: "", review: "", finding: "", how: "list", kept: "yes", expect: r.ifMule }} label={`Sign ${inr(r.ifMule)}`} size="sm" variant="ghost" testid="quick-sign" pendingLabel="…" />
                : <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(r.account)} data-testid="review-row">{open === r.account ? "Open" : "Review"}</button>}
            </li>
          );
        })}
        {rows.length === 0 && <li className="py-2 text-[13px] muted">None.</li>}
      </ul>
    </div>
  );
}

/** The small, ordinary holders: one reason and one signature for all of them; each still gets its own call on the
 *  record. Any of them can be opened and called on its own instead. */
function Batch({ rows, caseId, open, setOpen }: { rows: DraftRow[]; caseId: string; open: string | null; setOpen: (id: string) => void }) {
  const left = rows.filter((r) => (!r.call || r.stale) && !r.emptied);
  const held = left.filter((r) => r.choice === "HOLD"), back = left.filter((r) => r.choice === "SEND_BACK");
  // Drafted from what is true of every row in this group (it is how a row gets in); hers to change.
  const [reason, setReason] = useState("Low mule score and small amount, or request goes back");
  // Mule calls upstream can move victims' money into a small holder too: shown the same way as the other groups.
  const topped = rows.some((r) => !r.emptied && rowTopUp(r) >= 100);
  return (
    <div className="mt-3 rounded-2xl border border-[var(--line-strong)] p-3" data-testid="group-batch">
      <p className="text-[14.5px] font-bold">Small, ordinary holders <span className="muted">({rows.length})</span></p>
      <ul className="mt-1">
        {rows.map((r) => (
          <li key={r.account} className={`flex items-center gap-2 border-b border-[var(--line)] py-1.5 text-[13px] ${open === r.account ? "bg-[var(--surface-2,#f7f8fa)]" : ""}`} data-testid="plan-row" data-account={r.account} data-group="batch" data-emptied={r.emptied ? "yes" : "no"} data-spot="no" data-signed={r.call && !r.stale ? "yes" : "no"} data-draft={r.choice}>
            <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => setOpen(r.account)} data-testid="open-row"><span className="font-semibold">{r.name}</span> <span className="mono text-[11.5px] muted">{score(r)}</span></button>
            <span className="money" data-testid="draft-chip">{r.emptied ? <span className="muted">Nothing left</span> : r.choice === "HOLD" ? (rowTopUp(r) >= 100 ? <>{inr(r.draft)}<span className="text-[var(--bad)]"> + {inr(rowTopUp(r)).replace("₹", "")}</span></> : inr(r.amount)) : r.choice === "SEND_BACK" ? "Send back" : "No hold"}</span>
            {r.call && !r.stale && <span className="chip chip-good"><Check size={11} aria-hidden />{SIGNED[r.call.role as Role]}</span>}
          </li>
        ))}
      </ul>
      {left.length > 0 && (
        <ActForm action={batchCallAction} hidden={{ case: caseId, accounts: left.map((r) => r.account).join(",") }} className="mt-3 flex flex-wrap items-start gap-2"
          label={`Sign ${left.length} as innocent receivers`} testid="batch-sign" pendingLabel="Signing…"
          blocked={reason.trim().length < 5 ? "Say in a few words why these holders look ordinary." : null}>
          <input name="reason" aria-label="Reason for these holders" className="input w-full" placeholder={`Why${held.length ? `: ${count(held.length, topped ? "holds" : "fair-share holds")}` : ""}${back.length ? `${held.length ? ", " : ": "}${back.length} back to the police` : ""}`} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="batch-reason" />
        </ActForm>
      )}
    </div>
  );
}

export function rowText(e: Evidence) {
  switch (e.kind) {
    case "victim": return <>Paid in by victim <b>{e.from}</b></>;
    case "move": return <>From <b>{e.from}</b></>;
    case "salary": return <>Salary</>;
    case "pension": return <>Pension</>;
    default: return <>{e.other ? "On to " : "Left the bank: "}<b>{e.from}</b></>;
  }
}

type Part = "roles" | "cite" | "rows" | "reason" | "review";

function Panel({ r, caseId, now, close, next }: { r: DraftRow; caseId: string; now: number; close: () => void; next: () => void }) {
  const [d, setD] = useState<Draft>(() => ({ role: (r.call?.role as Role) ?? "", pick: r.call?.pick ?? "", cited: r.call?.cited ?? [], reason: r.call?.pick && r.call.pick !== "other" ? (r.call.reason.split(": ").slice(1).join(": ")) : r.call?.reason ?? "", review: r.call?.review ? day(r.call.review) : "", finding: null, fill: null }));
  const setRole = (role: Role) => setD((x) => {
    if (x.role === role) return x;
    // Scalpel's own fills go when her pick changes; what she cited herself stays.
    const mine = x.fill && same(x.cited, x.fill.cited) ? [] : x.cited, fill = fillFor(r, role);
    return { ...x, role, cited: mine.length ? mine : fill?.cited ?? [], pick: fill?.pick ?? "", finding: null, fill };
  });
  // Back to no call picked; what she cited herself stays, Scalpel's own fills go.
  const clearRole = () => setD((x) => ({ ...x, role: "", pick: "", reason: "", review: "", finding: null, fill: null, cited: x.fill && same(x.cited, x.fill.cited) ? [] : x.cited }));
  const kept = Boolean(d.fill && d.fill.cited.length && d.fill.pick && same(d.cited, d.fill.cited) && d.pick === d.fill.pick && d.finding === null);
  const [cutting, setCutting] = useState<string | null>(null);
  const cite = (id: string) => setD((x) => ({ ...x, cited: x.cited.includes(id) ? x.cited.filter((y) => y !== id) : [...x.cited, id].slice(-6) }));
  const isMuleNow = r.call?.role === "mule" && !r.stale;
  const fair = isMuleNow ? r.draft : r.amount;
  const figure = (role: Role | "") => r.choice !== "HOLD" ? (r.choice === "SEND_BACK" ? "Send back" : "No hold") : inr(role === "mule" ? r.ifMule : fair);
  const rowsCited = d.cited.filter((c) => r.ledger.some((e) => e.id === c));
  const against = Boolean(r.read && d.role && r.read !== d.role);
  const std = d.role && d.pick && d.pick !== "other" ? r.reasons[d.role].find((x) => x.id === d.pick) ?? null : null;
  const needWords = d.pick === "other" || std?.ok === false || (against && std?.ok !== true);
  const gap: [Part, string] | null = !d.role ? ["roles", "Pick who holds the money (marked in red)."]
    : d.cited.length === 0 ? ["cite", "Click the payment or fact that convinced you (marked in red)."]
    : d.role === "mule" && rowsCited.length === 0 ? ["rows", "A mule call raises the hold: click the payment row that shows it (marked in red)."]
    : !d.pick ? ["reason", "Pick a reason (marked in red)."]
    : d.pick === "other" && d.reason.trim().length < 5 ? ["reason", "Say your reason in a few words, in the red box."]
    : std?.ok === false && d.reason.trim().length < 5 ? ["reason", `"${std.label}" doesn't match the data: say why in the red box.`]
    : against && std?.ok !== true && d.reason.trim().length < 5 ? ["reason", "You are going against Scalpel's read: pick a reason the data backs, or say why in the red box."]
    : d.role === "unsure" && !d.review ? ["review", "Pick a date to look again (marked in red)."] : null;
  const missing = gap?.[1] ?? null;
  // The part a click on Sign found missing; it goes red until it is filled in.
  const [flag, setFlag] = useState(false);
  const red = (p: Part | Part[]) => flag && gap && ([] as Part[]).concat(p).includes(gap[0]) ? "ring-2 ring-[var(--bad)] rounded-lg" : "";
  const label = (id: string) => r.ledger.find((e) => e.id === id)?.id ?? r.facts.find((f) => f.id === id)?.label ?? id;
  const finding = d.finding ?? (d.role ? `${LABEL[d.role]}: ${r.choice === "HOLD" ? `hold ${figure(d.role)}` : r.choice === "SEND_BACK" ? "send the police request back" : "no hold"}.${std ? ` Reason: ${std.label}${std.ok === false ? " (doesn't match the data)" : ""}.` : ""} Cited: ${d.cited.map(label).join(", ") || "nothing yet"}.` : "");
  const minDay = day(now + 86_400_000), maxDay = day(now + 30 * 86_400_000);

  if (r.emptied && !r.call) return (
    <div className="scroll-mt-4 rounded-2xl border-2 border-[var(--fg)] bg-white p-4" data-testid="box-detail" data-account={r.account}>
      <h3 className="text-[17px] font-bold">{r.name}</h3>
      <p className="mt-1 text-[13.5px] muted">Nothing is left here after your mule calls, so there is nothing to sign.</p>
      <button type="button" className="btn btn-sm mt-3" onClick={next} data-testid="next-account">Next account</button>
    </div>
  );
  return (
    <div className="scroll-mt-4 rounded-2xl border-2 border-[var(--fg)] bg-white p-4" data-testid="box-detail" data-account={r.account}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[17px] font-bold">{r.name}</h3>
          <p className="text-[12.5px] muted">{r.sub} · victims&apos; money here {inr(r.traced)}{r.call?.at ? ` · signed ${when(r.call.at)}` : ""}</p>
        </div>
        <button type="button" aria-label="Close" onClick={close} data-testid="close-box"><X size={16} aria-hidden /></button>
      </div>
      {r.stale && r.call && <p className="mt-2 rounded-lg bg-[var(--warn-tint)] px-3 py-2 text-[13px]" data-testid="stale-note">You signed {inr(r.call.amount)}; another call has moved it to {inr(r.amount)}. Sign again.</p>}
      {r.returned && <p className="mt-2 rounded-lg bg-[var(--warn-tint)] px-3 py-2 text-[13px]">{r.returned.own ? "You took this back." : <>Sent back by {r.returned.by}: &ldquo;{r.returned.note}&rdquo;</>}</p>}

      <div className="mt-3 grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <p className="label flex items-center gap-1.5"><Bot size={12} aria-hidden />Statement · click a row or fact to cite it</p>
          <table className={`mt-1.5 w-full text-[13px] ${red(["cite", "rows"])}`} data-testid="ledger" data-missing={red(["cite", "rows"]) ? "yes" : "no"}>
            <tbody>
              {[...r.ledger].sort((x, y) => x.at - y.at).map((e) => {
                const on = d.cited.includes(e.id);
                return (
                  <tr key={e.id} className={`cursor-pointer border-b border-[var(--line)] ${on ? "bg-[var(--hi)]" : "hover:bg-[var(--surface-2,#f7f8fa)]"}`} onClick={() => cite(e.id)} data-testid="ledger-row" data-id={e.id} data-cited={on ? "yes" : "no"}>
                    <td className="py-1.5 pr-2 whitespace-nowrap muted">{when(e.at)}</td>
                    <td className="py-1.5 pr-2"><span>{rowText(e)}</span> <span className="mono text-[11px] muted">{e.id}</span>
                      {e.kind === "move" && e.other && <button type="button" className="ml-1 whitespace-nowrap text-[12px] underline underline-offset-2" onClick={(x) => { x.stopPropagation(); setCutting(cutting === e.id ? null : e.id); }} data-testid="ledger-cut">Not scam money?</button>}
                    </td>
                    <td className={`py-1.5 text-right whitespace-nowrap money ${e.kind === "out" ? "muted" : ""}`}>{e.kind === "out" ? "−" : "+"}{inr(e.amount)}{e.victims != null && Math.abs(e.victims - e.amount) >= 100 && <span className="block text-[11px] muted" data-testid="ledger-share">victims&apos; share {inr(e.victims)}</span>}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="text-[12.5px]" data-testid="ledger-sum"><td className="pt-1.5 muted" colSpan={2}>This case&apos;s victims: in {inr(r.sum.inn)} − passed on or spent {inr(r.sum.moved)}{r.ledger.length >= 4 ? " (largest rows shown)" : ""}</td><td className="pt-1.5 text-right money font-semibold">= {inr(r.sum.here)}</td></tr>
            </tfoot>
          </table>
          {cutting && (() => { const e = r.ledger.find((x) => x.id === cutting)!; return (
            <ActForm action={cutArrowAction} hidden={{ case: caseId, from: e.other!, to: r.account }} label="Rule it out: not scam money" variant="ghost" size="sm" className="mt-2 space-y-2" testid="ledger-cut-go" onDone={() => setCutting(null)}>
              <input name="reason" className="input" placeholder={`Why is the money from ${e.from} not scam money?`} />
            </ActForm>); })()}
          <div className={`mt-3 flex flex-wrap gap-1.5 ${red("cite")}`} data-testid="facts">
            {r.facts.map((f) => {
              const on = d.cited.includes(f.id);
              if (f.disproved) return (
                <span key={f.id} className="inline-flex flex-wrap items-baseline gap-x-1.5 rounded border border-[var(--warn)] bg-[var(--warn-tint)] px-2 py-1 text-[12.5px]" data-testid="fact-disproved" title="Disproved by the account's own statement: it can't be cited">
                  <s className="muted">{f.label}</s><span className="text-[var(--warn)]">{f.disproved}</span>
                </span>
              );
              return (
                <button key={f.id} type="button" onClick={() => cite(f.id)} data-testid="fact" data-id={f.id} data-cited={on ? "yes" : "no"}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[12.5px] ${on ? "border-[var(--fg)] bg-[var(--hi)]" : "border-[var(--line-strong)] bg-white"}`}>
                  {f.dir === "up" ? <ArrowUp size={12} className="text-[var(--bad)]" aria-label="points to a mule" /> : f.dir === "down" ? <ArrowDown size={12} className="text-[var(--good)]" aria-label="points to an ordinary holder" /> : null}{f.label}
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-[13px]" data-testid="scalpel-read">
            <b>Scalpel&apos;s read:</b> {r.read ? READ[r.read] : "can't say"}{r.model ? ` (mule score ${score(r)}${r.model.sure ? "" : ", unsure"})` : ""}. {r.doubt && <span className="muted">{r.doubt}</span>}
          </p>
        </div>

        <div>
          <p className="label">Your call</p>
          <div className={`mt-1.5 space-y-1.5 ${red("roles")}`} role="radiogroup" data-testid="roles" data-missing={red("roles") ? "yes" : "no"}>
            {ROLES.map((o) => (
              <label key={o.id} className={`flex cursor-pointer items-start gap-2 rounded-xl border px-2 py-1.5 text-[13.5px] ${d.role === o.id ? "border-[var(--fg)] bg-[var(--surface-2,#f7f8fa)]" : "border-[var(--line-strong)]"}`}>
                <input type="radio" name={`role-${r.account}`} className="mt-1" checked={d.role === o.id} onChange={() => setRole(o.id)} data-testid={`role-${o.id}`} />
                <span className="min-w-0 flex-1"><span className="flex items-baseline justify-between gap-2"><b className="font-semibold">{o.label}</b><span className="money" data-testid={`figure-${o.id}`}>{figure(o.id)}</span></span>
                  {d.role === o.id && <span className="block text-[12px] muted">{o.help}</span>}</span>
              </label>
            ))}
            {!r.call && <ClearPick show={Boolean(d.role)} onClear={clearRole} testid="role-clear" />}
          </div>
          {d.role && (
            <div className={`mt-2 ${red("reason")}`} data-testid="reasons" data-missing={red("reason") ? "yes" : "no"}>
              <p className="text-[12px] muted" data-testid="reason-from">{kept ? "Same as Scalpel's read, so its evidence and reason are filled in. Change them if yours differ." : "Reason · checked against this account's record"}</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {[...r.reasons[d.role], { id: "other", label: "Other", ok: null, fact: "" }].map((x) => (
                  <button key={x.id} type="button" onClick={() => setD((y) => ({ ...y, pick: x.id }))} data-testid="reason" data-id={x.id} data-ok={x.ok === null ? "none" : x.ok ? "yes" : "no"} data-picked={d.pick === x.id ? "yes" : "no"}
                    className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[12.5px] ${d.pick === x.id ? "border-[var(--fg)] bg-[var(--hi)]" : "border-[var(--line-strong)] bg-white"}`}>
                    {x.ok === true ? <Check size={12} className="text-[var(--good)]" aria-label="the data backs it" /> : x.ok === false ? <X size={12} className="text-[var(--bad)]" aria-label="the data doesn't back it" /> : null}{x.label}
                  </button>
                ))}
              </div>
              {std?.fact && <p className={`mt-1 text-[12.5px] ${std.ok === false ? "text-[var(--bad)]" : "muted"}`} data-testid="reason-fact">{std.ok === false ? "Doesn't match: " : ""}{std.fact}</p>}
            </div>
          )}
          {d.role && needWords && <input className={`input mt-2 ${red("reason")}`} placeholder={d.pick === "other" ? "Your reason, in a few words" : std?.ok === false ? "Why, when the data says otherwise" : "Why you differ from Scalpel's read"} value={d.reason} onChange={(e) => setD((x) => ({ ...x, reason: e.target.value }))} data-testid="call-reason" />}
          {d.role === "unsure" && <label className="mt-2 block text-[13px]">Look again by <input type="date" className={`input mt-1 ${red("review")}`} min={minDay} max={maxDay} value={d.review} onChange={(e) => setD((x) => ({ ...x, review: e.target.value }))} data-testid="call-review" /></label>}
          {d.role && (
            <div className="mt-3 rounded-xl bg-[var(--surface-2,#f7f8fa)] p-3 text-[13.5px]" data-testid="call-sum">
              <p>{r.choice !== "HOLD" ? <>Scalpel&apos;s draft: <b data-testid="call-figure">{figure(d.role)}</b></>
                : d.role === "mule" && r.ifMule !== r.draft ? <>Fair share <b className="money">{inr(r.draft)}</b> + mule top-up <b className="money text-[var(--bad)]">{inr(r.ifMule - r.draft)}</b> = <b className="money" data-testid="call-figure">{inr(r.ifMule)}</b></>
                : <>Fair share <b className="money" data-testid="call-figure">{figure(d.role)}</b>{fair !== r.draft ? <span className="muted"> (Scalpel&apos;s draft {inr(r.draft)}; other calls moved it)</span> : null}</>}</p>
              <textarea className="input mt-2 min-h-[60px] font-[inherit] text-[13px]" value={finding} onChange={(e) => setD((x) => ({ ...x, finding: e.target.value }))} data-testid="call-finding" />
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <ActForm action={holderCallAction} hidden={{ case: caseId, account: r.account, role: d.role, pick: d.pick, cited: d.cited.join(","), reason: needWords ? d.reason : "", review: d.review, finding, how: "panel", kept: kept ? "yes" : "", expect: r.choice !== "HOLD" || !d.role || (isMuleNow && d.role !== "mule") ? "" : d.role === "mule" ? r.ifMule : fair }}
              label={d.role && r.choice === "HOLD" ? `${r.call ? "Sign again" : "Sign"} ${figure(d.role)}` : r.call ? "Sign again" : "Sign"} testid="sign-call" blocked={missing} onBlocked={() => setFlag(true)} pendingLabel="Re-tracing…" onDone={next} />
            {r.call && <ActForm action={holderCallAction} hidden={{ case: caseId, account: r.account, role: "", cited: "", reason: "", review: "", finding: "" }} label="Take back" variant="ghost" size="sm" testid="take-back" />}
          </div>
        </div>
      </div>
    </div>
  );
}
