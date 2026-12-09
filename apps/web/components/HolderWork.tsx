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
import { holderCallAction, cutArrowAction, sendPlanAction } from "@/app/actions";
import { inr, when } from "@/lib/format";
import { ArrowDown, ArrowUp, Bot, Check, Shuffle, X } from "lucide-react";

type Role = "mule" | "innocent" | "takeover" | "unsure";
const ROLES: { id: Role; label: string; help: string }[] = [
  { id: "mule", label: "Acting as a mule (suspected)", help: "Their own money is counted as spent first, so more of the victims' money is still here." },
  { id: "innocent", label: "Innocent receiver", help: "A shop paid for goods, or someone paid on. Only the victims' fair share is held; the account stays usable." },
  { id: "takeover", label: "Account taken over", help: "Someone else used the account. The victims' fair share is held; ask Telco-A for a SIM-swap check." },
  { id: "unsure", label: "Can't tell yet", help: "The victims' fair share is held for now. Pick a date to look again." },
];
const LABEL: Record<Role, string> = Object.fromEntries(ROLES.map((r) => [r.id, r.label])) as Record<Role, string>;
const READ: Record<Read, string> = { mule: "acting as a mule", innocent: "an innocent receiver", takeover: "account taken over", unsure: "can't tell" };
const day = (ms: number) => new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10);

interface Draft { role: Role | ""; cited: string[]; reason: string; review: string; finding: string | null }

export function HolderWork({ caseId, rows, cuts, now, open, setOpen }: { caseId: string; rows: DraftRow[]; cuts: CutView[]; now: number; open: string | null; setOpen: (id: string | null) => void }) {
  // Which accounts she opened (the random check must be one), kept in this browser until the plan goes.
  const key = `scalpel-opened:${caseId}`;
  const [opened, setOpened] = useState<string[]>([]);
  useEffect(() => { try { setOpened(JSON.parse(localStorage.getItem(key) ?? "[]")); } catch { /* storage blocked */ } }, [key]);
  useEffect(() => {
    if (!open || opened.includes(open)) return;
    const next = [...opened, open];
    setOpened(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage blocked */ }
  }, [open, opened, key]);
  const [override, setOverride] = useState("");
  const [handover, setHandover] = useState<string | null>(null);

  const mules = rows.filter((r) => r.group === "mule");
  const ordinary = rows.filter((r) => r.group === "ordinary");
  const signed = rows.filter((r) => r.call && !r.stale);
  const holds = rows.reduce((t, r) => t + (r.choice === "HOLD" ? r.amount : 0), 0);
  const unsigned = rows.filter((r) => !r.call);
  const stale = rows.filter((r) => r.stale);
  const spot = rows.find((r) => r.spot) ?? null;
  const spotLeft = spot && !opened.includes(spot.account) ? spot : null;
  const warnings = useMemo(() => {
    const w: string[] = [];
    const out = rows.filter((r) => r.choice !== "HOLD" && r.traced >= 10_000_00);
    if (out.length) w.push(`${inr(out.reduce((t, r) => t + r.traced, 0))} of victims' money in ${out.map((r) => r.name).join(", ")} is not held (the police request goes back, or too little is left).`);
    const later = rows.filter((r) => r.call?.role === "unsure");
    if (later.length) w.push(`You left ${later.length === 1 ? later[0]!.name : `${later.length} accounts`} as "can't tell yet": Vikram will see the review date${later.length === 1 ? "" : "s"}.`);
    return w;
  }, [rows]);
  const drafted = useMemo(() => [
    `${rows.length} accounts, holds of ${inr(holds)}.`,
    ...rows.filter((r) => r.call).map((r) => `${r.name}: ${LABEL[r.call!.role as Role].toLowerCase()}, ${r.choice === "HOLD" ? `hold ${inr(r.amount)}` : r.choice === "SEND_BACK" ? "request back to the police" : "no hold"}${r.amount !== r.draft ? ` (Scalpel's fair share ${inr(r.draft)})` : ""}.${r.call!.reason ? ` ${r.call!.reason}` : ""}${r.call!.review ? ` Review by ${when(r.call!.review)}.` : ""}`),
    ...cuts.map((c) => `Ruled out ${c.fromName} → ${c.toName}: ${c.reason}`),
  ].join("\n"), [rows, holds, cuts]);
  const blockers = [
    unsigned.length > 0 && { text: `${unsigned.length} to sign`, items: unsigned },
    stale.length > 0 && { text: `${stale.length} to sign again (figure changed)`, items: stale },
    spotLeft && { text: "1 to open (random check)", items: [spotLeft] },
  ].filter(Boolean) as { text: string; items: DraftRow[] }[];
  const needOverride = warnings.length > 0 && override.trim().length < 5;
  const cur = rows.find((r) => r.account === open) ?? null;
  const [sendFlag, setSendFlag] = useState(false);
  const firstBlock = blockers[0]?.items[0] ?? null;
  const sendMissing = firstBlock ? `${blockers.map((b) => b.text).join(", ")}. Opened ${firstBlock.name} for you.`
    : needOverride ? "Write your note to Vikram on Scalpel's check (the red box)." : null;
  const onSendBlocked = () => {
    setSendFlag(true);
    if (firstBlock) { setOpen(firstBlock.account); setTimeout(() => document.querySelector("[data-testid=box-detail]")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); }
    else document.querySelector<HTMLInputElement>("[data-testid=override]")?.focus();
  };

  return (
    <section className="card p-5" id="step-board" data-testid="plan">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 label"><Bot size={13} aria-hidden />Who holds the money?</p>
          <h2 className="mt-0.5">{rows.length} accounts: holds of <span className="money" data-testid="plan-total">{inr(holds)}</span></h2>
          <p className="mt-0.5 text-[13px] muted">Scalpel traced the money and drafted a fair share for each account. You decide who the holder is; a mule call changes how the money is counted.</p>
        </div>
        <p className="chip chip-blue" data-testid="reviews-left">{signed.length} of {rows.length} signed</p>
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-2" data-testid="groups">
        <Group title="Model and trace agree: acting as a mule" help="New accounts that passed the victims' money on fast. Check Scalpel's cited row and sign." rows={mules} kind="mule" open={open} setOpen={setOpen} caseId={caseId} opened={opened} />
        <Group title="Victim money reached an ordinary-looking holder: your call" help="Shops, salaried people and old accounts the money reached. Decide who each holder is." rows={ordinary} kind="ordinary" open={open} setOpen={setOpen} caseId={caseId} opened={opened} />
      </div>

      {cur && <Panel key={`${cur.account}:${cur.call?.at ?? 0}`} r={cur} caseId={caseId} now={now} close={() => setOpen(null)}
        next={() => { const nx = rows.find((x) => x.account !== cur.account && (!x.call || x.stale)); setOpen(nx?.account ?? null); }} />}

      <div className="mt-5 space-y-3 border-t border-[var(--line)] pt-4" id="step-send" data-testid="presend">
        {warnings.length > 0 && (
          <div className="rounded-xl border-2 border-[var(--warn)] bg-[var(--warn-tint)] p-3 text-[13.5px]" data-testid="presend-warnings">
            <p className="flex items-center gap-1.5 font-semibold"><Bot size={14} aria-hidden />Scalpel checked your plan before it goes</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            <input className={`input mt-2 ${sendFlag && needOverride ? "ring-2 ring-[var(--bad)]" : ""}`} placeholder="Your note to Vikram on this (at least 5 letters)" value={override} onChange={(e) => setOverride(e.target.value)} data-testid="override" />
          </div>
        )}
        <label className="block text-[13.5px]"><span className="font-semibold">Handover note to Vikram</span> <span className="muted">(drafted from your calls; edit freely)</span>
          <textarea className="input mt-1 min-h-[90px] font-[inherit]" value={handover ?? drafted} onChange={(e) => setHandover(e.target.value)} data-testid="handover" /></label>
        <p className="text-[13.5px]" data-testid="send-blockers">
          {blockers.length === 0 && !needOverride ? <span className="text-[var(--good)]">Ready to send.</span> : <>
            <b>Before this can go: </b>
            {blockers.map((b, i) => <span key={b.text}>{i > 0 && " · "}{b.text}: {b.items.slice(0, 4).map((x, j) => <span key={x.account}>{j > 0 && ", "}<button type="button" className="link underline underline-offset-2" onClick={() => setOpen(x.account)} data-testid="blocker-link">{x.name}</button></span>)}{b.items.length > 4 && ` and ${b.items.length - 4} more`}</span>)}
            {needOverride && <span>{blockers.length > 0 && " · "}write your note on Scalpel&apos;s check above</span>}
          </>}
        </p>
        <ActForm action={sendPlanAction} hidden={{ case: caseId, plan: "[]", extra: JSON.stringify({ handover: handover ?? drafted, warnings, override, opened }) }}
          label="Send the plan to Vikram" testid="send-plan" blocked={sendMissing} onBlocked={onSendBlocked} pendingLabel="Sending…"
          onDone={() => { try { localStorage.removeItem(key); } catch { /* storage blocked */ } }} />
      </div>
    </section>
  );
}

function score(r: DraftRow) {
  if (!r.model) return "no score";
  const s = Math.round(r.model.score * 100);
  return s < 1 ? "<1/100" : `${s}/100`;
}

function Group({ title, help, rows, kind, open, setOpen, caseId, opened }: { title: string; help: string; rows: DraftRow[]; kind: "mule" | "ordinary"; open: string | null; setOpen: (id: string) => void; caseId: string; opened: string[] }) {
  return (
    <div className="rounded-2xl border border-[var(--line-strong)] p-3" data-testid={`group-${kind}`}>
      <p className="text-[14.5px] font-bold">{title} <span className="muted">({rows.length})</span></p>
      <p className="text-[12px] muted">{help}</p>
      <ul className="mt-2 divide-y divide-[var(--line)]">
        {rows.map((r) => {
          const down = r.facts.find((f) => f.dir === "down" && f.id.startsWith("fact:clue"))?.label ?? r.facts.find((f) => f.dir === "down")?.label;
          const up = r.facts.find((f) => f.dir === "up" && f.id.startsWith("fact:clue"))?.label;
          return (
            <li key={r.account} className={`flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[13.5px] ${open === r.account ? "bg-[var(--surface-2,#f7f8fa)]" : ""}`} data-testid="plan-row" data-account={r.account} data-group={kind} data-spot={r.spot ? "yes" : "no"} data-signed={r.call && !r.stale ? "yes" : "no"} data-draft={r.choice}>
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(r.account)} data-testid="open-row">
                <span className="font-semibold">{r.name}</span>
                <span className="ml-2 mono text-[12px] muted">{score(r)}</span>
                <span className="block truncate text-[12.5px] muted">{kind === "mule" ? (up ? `▲ ${up}` : r.why1) : down ? `▼ ${down}` : r.why1}</span>
              </button>
              <span className="money" data-testid="draft-chip">{r.choice === "HOLD" ? inr(r.amount) : r.choice === "SEND_BACK" ? "Send back" : "No hold"}</span>
              {r.call && !r.stale ? <span className="chip chip-good" data-testid="row-status"><Check size={11} aria-hidden />{r.call.role === "mule" ? "Mule" : r.call.role === "innocent" ? "Innocent" : r.call.role === "takeover" ? "Taken over" : "Can't tell"}</span>
                : r.stale ? <span className="chip chip-warn" data-testid="row-stale">Sign again</span>
                : r.spot && !opened.includes(r.account) ? <span className="chip chip-blue inline-flex items-center gap-1" data-testid="spot-chip"><Shuffle size={11} aria-hidden />Random check: open it</span>
                : kind === "mule" && r.cite ? <ActForm action={holderCallAction} hidden={{ case: caseId, account: r.account, role: "mule", cited: r.cite, reason: "", review: "", finding: "" }} label="Sign" size="sm" variant="ghost" testid="quick-sign" pendingLabel="…" />
                : <span className="chip chip-grey">Your call</span>}
            </li>
          );
        })}
        {rows.length === 0 && <li className="py-2 text-[13px] muted">None.</li>}
      </ul>
    </div>
  );
}

function rowText(e: Evidence) {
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
  const [d, setD] = useState<Draft>(() => ({ role: (r.call?.role as Role) ?? "", cited: r.call?.cited ?? [], reason: r.call?.reason ?? "", review: r.call?.review ? day(r.call.review) : "", finding: null }));
  const [cutting, setCutting] = useState<string | null>(null);
  const cite = (id: string) => setD((x) => ({ ...x, cited: x.cited.includes(id) ? x.cited.filter((y) => y !== id) : [...x.cited, id].slice(-6) }));
  const isMuleNow = r.call?.role === "mule" && !r.stale;
  const fair = isMuleNow ? r.draft : r.amount;
  const figure = (role: Role | "") => r.choice !== "HOLD" ? (r.choice === "SEND_BACK" ? "Send back" : "No hold") : inr(role === "mule" ? r.ifMule : fair);
  const rowsCited = d.cited.filter((c) => r.ledger.some((e) => e.id === c));
  const against = Boolean(r.read && d.role && r.read !== d.role);
  const gap: [Part, string] | null = !d.role ? ["roles", "Pick who holds the money (marked in red)."]
    : d.cited.length === 0 ? ["cite", "Click the payment or fact on the left that convinced you (marked in red)."]
    : d.role === "mule" && rowsCited.length === 0 ? ["rows", "A mule call raises the hold: click the payment row on the left that shows it (marked in red)."]
    : (d.role !== "mule" || against) && d.reason.trim().length < 5 ? ["reason", against ? "You are going against Scalpel's read: say why in the red box." : "Say why in a few words, in the red box."]
    : d.role === "unsure" && !d.review ? ["review", "Pick a date to look again (marked in red)."] : null;
  const missing = gap?.[1] ?? null;
  // The part a click on Sign found missing; it goes red until it is filled in.
  const [flag, setFlag] = useState(false);
  const red = (p: Part | Part[]) => flag && gap && ([] as Part[]).concat(p).includes(gap[0]) ? "ring-2 ring-[var(--bad)] rounded-lg" : "";
  const label = (id: string) => r.ledger.find((e) => e.id === id)?.id ?? r.facts.find((f) => f.id === id)?.label ?? id;
  const finding = d.finding ?? (d.role ? `${LABEL[d.role]}: ${r.choice === "HOLD" ? `hold ${figure(d.role)}` : r.choice === "SEND_BACK" ? "send the police request back" : "no hold"}. Cited: ${d.cited.map(label).join(", ") || "nothing yet"}.` : "");
  const minDay = day(now + 86_400_000), maxDay = day(now + 30 * 86_400_000);

  return (
    <div className="mt-4 rounded-2xl border-2 border-[var(--fg)] bg-white p-4" data-testid="box-detail" data-account={r.account}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[17px] font-bold">{r.name}</h3>
          <p className="text-[12.5px] muted">{r.sub} · victims&apos; money here {inr(r.traced)}{r.call?.at ? ` · signed ${when(r.call.at)}` : ""}</p>
        </div>
        <button type="button" aria-label="Close" onClick={close} data-testid="close-box"><X size={16} aria-hidden /></button>
      </div>
      {r.stale && r.call && <p className="mt-2 rounded-lg bg-[var(--warn-tint)] px-3 py-2 text-[13px]" data-testid="stale-note">You signed {inr(r.call.amount)}; another call has moved it to {inr(r.amount)}. Sign again.</p>}
      {r.returned && <p className="mt-2 rounded-lg bg-[var(--warn-tint)] px-3 py-2 text-[13px]">Sent back by {r.returned.by}: &ldquo;{r.returned.note}&rdquo;</p>}

      <div className="mt-3 grid gap-4 lg:grid-cols-[1.25fr_1fr]">
        <div>
          <p className="label flex items-center gap-1.5"><Bot size={12} aria-hidden />Scalpel&apos;s working: click what convinces you</p>
          <table className={`mt-1.5 w-full text-[13px] ${red(["cite", "rows"])}`} data-testid="ledger" data-missing={red(["cite", "rows"]) ? "yes" : "no"}>
            <tbody>
              {r.ledger.map((e) => {
                const on = d.cited.includes(e.id);
                return (
                  <tr key={e.id} className={`cursor-pointer border-b border-[var(--line)] ${on ? "bg-[var(--hi)]" : "hover:bg-[var(--surface-2,#f7f8fa)]"}`} onClick={() => cite(e.id)} data-testid="ledger-row" data-id={e.id} data-cited={on ? "yes" : "no"}>
                    <td className="py-1.5 pr-2 whitespace-nowrap muted">{when(e.at)}</td>
                    <td className="py-1.5 pr-2">{rowText(e)} <span className="mono text-[11px] muted">{e.id}</span>
                      {e.kind === "move" && e.other && <button type="button" className="ml-2 text-[12px] underline underline-offset-2" onClick={(x) => { x.stopPropagation(); setCutting(cutting === e.id ? null : e.id); }} data-testid="ledger-cut">Not scam money?</button>}
                    </td>
                    <td className={`py-1.5 text-right whitespace-nowrap money ${e.kind === "out" ? "muted" : ""}`}>{e.kind === "out" ? "−" : "+"}{inr(e.victims ?? e.amount)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {cutting && (() => { const e = r.ledger.find((x) => x.id === cutting)!; return (
            <ActForm action={cutArrowAction} hidden={{ case: caseId, from: e.other!, to: r.account }} label="Rule it out: not scam money" variant="ghost" size="sm" className="mt-2 space-y-2" testid="ledger-cut-go" onDone={() => setCutting(null)}>
              <input name="reason" className="input" placeholder={`Why is the money from ${e.from} not scam money?`} />
            </ActForm>); })()}
          <div className={`mt-3 flex flex-wrap gap-1.5 ${red("cite")}`} data-testid="facts">
            {r.facts.map((f) => {
              const on = d.cited.includes(f.id);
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
              <label key={o.id} className={`flex cursor-pointer items-start gap-2 rounded-xl border p-2 text-[13.5px] ${d.role === o.id ? "border-[var(--fg)] bg-[var(--surface-2,#f7f8fa)]" : "border-[var(--line-strong)]"}`}>
                <input type="radio" name={`role-${r.account}`} className="mt-1" checked={d.role === o.id} onChange={() => setD((x) => ({ ...x, role: o.id, finding: null }))} data-testid={`role-${o.id}`} />
                <span className="min-w-0 flex-1"><span className="flex items-baseline justify-between gap-2"><b>{o.label}</b><span className="money" data-testid={`figure-${o.id}`}>{figure(o.id)}</span></span>
                  <span className="block text-[12px] muted">{o.help}</span></span>
              </label>
            ))}
          </div>
          {d.role && (d.role !== "mule" || against) && <input className={`input mt-2 ${red("reason")}`} placeholder={against ? "Why you differ from Scalpel's read" : "Why, in a few words (e.g. shop with regular trade)"} value={d.reason} onChange={(e) => setD((x) => ({ ...x, reason: e.target.value }))} data-testid="call-reason" />}
          {d.role === "unsure" && <label className="mt-2 block text-[13px]">Look again by <input type="date" className={`input mt-1 ${red("review")}`} min={minDay} max={maxDay} value={d.review} onChange={(e) => setD((x) => ({ ...x, review: e.target.value }))} data-testid="call-review" /></label>}
          {d.role && (
            <div className="mt-3 rounded-xl bg-[var(--surface-2,#f7f8fa)] p-3 text-[13.5px]" data-testid="call-sum">
              <p>Scalpel&apos;s fair share <b className="money">{r.choice === "HOLD" ? inr(r.draft) : figure("")}</b> → your figure <b className="money" data-testid="call-figure">{figure(d.role)}</b></p>
              <textarea className="input mt-2 min-h-[60px] font-[inherit] text-[13px]" value={finding} onChange={(e) => setD((x) => ({ ...x, finding: e.target.value }))} data-testid="call-finding" />
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <ActForm action={holderCallAction} hidden={{ case: caseId, account: r.account, role: d.role, cited: d.cited.join(","), reason: d.reason, review: d.review, finding }}
              label={r.call ? "Sign again" : "Sign"} testid="sign-call" blocked={missing} onBlocked={() => setFlag(true)} pendingLabel="Re-tracing…" onDone={next} />
            {r.call && <ActForm action={holderCallAction} hidden={{ case: caseId, account: r.account, role: "", cited: "", reason: "", review: "", finding: "" }} label="Take back" variant="ghost" size="sm" testid="take-back" />}
          </div>
        </div>
      </div>
    </div>
  );
}
