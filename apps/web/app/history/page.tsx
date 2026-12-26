import Link from "next/link";
import { requireUser } from "@/lib/server/auth";
import { store } from "@/lib/server/store";
import { LIMITS, myWork, usage, mb, refusal } from "@/lib/server/history";
import { describe } from "@/lib/server/describe";
import { ActForm } from "@/components/ActForm";
import { UsageMeter } from "@/components/UsageMeter";
import { keepWorkAction, dropKeptAction } from "@/app/actions";
import { userById } from "@/lib/users";
import { when, count } from "@/lib/format";

export default async function History({ searchParams }: { searchParams: Promise<{ who?: string }> }) {
  const u = await requireUser("officer", "supervisor", "auditor", "telco", "admin");
  const all = (await searchParams).who === "all";
  const s = await store();
  const [chain, kept, { use, db }] = await Promise.all([s.chain(), s.keptList(), usage()]);
  const work = myWork(u, chain, kept);
  const mine = use.byOwner[u.id] ?? 0;
  const full = refusal(u, 0, use, db);
  const shown = all ? kept : kept.filter((k) => k.owner === u.id);
  return (
    <div className="max-w-[960px]">
      <h1 className="mt-1">History</h1>
      <p className="mt-2 text-[13.5px] muted">Keep a copy of the work you finished. Kept work stays when the environment is reset, and the whole team can open it.</p>

      {full && <p className="mt-3 chip chip-warn chip-wrap" data-testid="history-full">{full}</p>}

      <section className="mt-5 card p-4">
        <h2>Your finished work</h2>
        {work.length === 0 && <p className="mt-2 text-[13.5px] muted empty" data-testid="work-empty">Nothing yet. Work you do on a case shows here, ready to keep.</p>}
        <ul className="mt-2 divide-y divide-[var(--line)]" data-testid="work-list">
          {work.map((g) => (
            <li key={g.caseId} className="py-3" data-testid="work-item" data-case={g.caseId}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <b>{g.title}</b>
                <span className="text-[12.5px] muted">{count(g.entries.length, "steps")} · last {when(g.last.at)}</span>
              </div>
              <ol className="mt-1 space-y-0.5 text-[13px]">
                {g.entries.slice(-3).reverse().map((e) => <li key={e.seq}><span className="muted">{when(e.at)}</span> {describe(e)}</li>)}
              </ol>
              {g.kept
                ? <p className="mt-2 chip chip-good" data-testid="work-kept">Kept</p>
                : <ActForm action={keepWorkAction} hidden={{ caseId: g.caseId }} label="Keep in history" size="sm" className="mt-2 flex flex-wrap items-start gap-2" testid={`keep-${g.caseId}`}>
                    <input name="note" maxLength={LIMITS.noteChars} placeholder="Note for later (optional)" className="input min-w-[260px] flex-1" aria-label="Note" />
                  </ActForm>}
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-5 card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2>Kept work</h2>
          <div className="tool-tabs" role="tablist">
            <Link href="/history" role="tab" aria-selected={!all} className={`tool-tab ${!all ? "tool-tab-on" : ""}`} data-testid="kept-mine">Mine</Link>
            <Link href="/history?who=all" role="tab" aria-selected={all} className={`tool-tab ${all ? "tool-tab-on" : ""}`} data-testid="kept-all">Everyone</Link>
          </div>
        </div>
        {shown.length === 0 && <p className="mt-2 text-[13.5px] muted empty">{all ? "No one has kept anything yet." : "You have not kept anything yet."}</p>}
        {shown.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="table min-w-[640px]" data-testid="kept-table">
              <thead><tr><th>Work</th><th>Kept by</th><th>When</th><th>Size</th><th></th></tr></thead>
              <tbody>
                {shown.map((k) => (
                  <tr key={k.id} data-testid="kept-row">
                    <td><Link className="link" href={`/history/${k.id}`}>{k.title}</Link>{k.note && <div className="text-[12.5px] muted">{k.note}</div>}</td>
                    <td>{userById(k.owner)?.name ?? k.owner}</td>
                    <td>{when(k.savedAt)}</td>
                    <td className="mono text-[12px]">{mb(k.bytes)}</td>
                    <td>{(k.owner === u.id || u.role === "admin") && <ActForm action={dropKeptAction} hidden={{ id: k.id }} label="Delete" variant="ghost" size="sm" testid={`drop-${k.id}`} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <details className="fold mt-5" data-testid="history-space">
        <summary>Storage used <span className="fold-hint">· {mine} of your {LIMITS.perPerson} items</span></summary>
        <div className="space-y-3">
        <UsageMeter label="Your items" used={mine} of={LIMITS.perPerson} text={`${mine} of ${LIMITS.perPerson}`} testid="meter-mine" />
        <UsageMeter label="History, whole team" used={use.bytes} of={LIMITS.totalBytes} text={`${mb(use.bytes)} of ${mb(LIMITS.totalBytes)} · ${count(use.count, "items")}`} testid="meter-history" />
        {db !== null && <UsageMeter label="Whole database (Neon free plan)" used={db} of={LIMITS.planBytes} text={`${mb(db)} of ${mb(LIMITS.planBytes)} · saving pauses at ${mb(LIMITS.safetyBytes)}`} testid="meter-db" />}
        <p className="text-[12.5px] muted">Each item holds up to {LIMITS.itemLines} steps ({mb(LIMITS.itemBytes)} at most). The site runs on a free database, so these limits keep it from filling up.</p>
        </div>
      </details>
    </div>
  );
}
