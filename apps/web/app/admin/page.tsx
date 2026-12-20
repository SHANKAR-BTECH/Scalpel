import { createHash } from "node:crypto";
import Link from "next/link";
import { userById } from "@/lib/users";
import { requireUser, secretSource } from "@/lib/server/auth";
import { desk } from "@/lib/server/desk";
import { store } from "@/lib/server/store";
import { ActForm } from "@/components/ActForm";
import { clockAction, resetAction, clearHistoryAction } from "@/app/actions";
import { usage, LIMITS, mb } from "@/lib/server/history";
import { UsageMeter } from "@/components/UsageMeter";
import { START } from "@/lib/server/world";
import { when } from "@/lib/format";
import { USERS } from "@/lib/users";

const EVENT = { signin: "Signed in:", wrong: "Wrong guess on", pass: "Right answer on", slowed: "Slowed down:" } as const;
/** A short, non-secret tag for which database this deployment uses (a hash of its host name, never the address). */
function dbFingerprint(): string | null {
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (!url) return null;
  try { return createHash("sha256").update(new URL(url).host).digest("hex").slice(0, 8); } catch { return null; }
}

export default async function Admin() {
  await requireUser("admin");
  const s = await store();
  const d = await desk();
  const days = Math.floor((d.now - START) / 86_400_000);
  const { use, db } = await usage();
  const events = await s.secRecent(15);
  const fp = dbFingerprint();
  return (
    <div className="max-w-[900px]">
      <h1 className="mt-1">Environment and clock</h1>
      {(() => {
        const first = d.chain[0] as { type?: string; actor?: string; at?: number; payload?: { note?: string } } | undefined;
        const items = [
          { ok: s.kind === "postgres", label: "Shared database", why: s.kind === "postgres" ? "Postgres: every browser sees the same desk." : "Memory store: roles may not see each other's work. Connect Neon (below)." },
          { ok: secretSource() !== "default", label: "Sign-in secret", why: secretSource() === "set" ? "SESSION_SECRET is set." : secretSource() === "database" ? "Derived from the database address." : "Using the public default. Set SESSION_SECRET in Vercel." },
          { ok: first?.type === "RESET", label: "Reset done", why: first?.type === "RESET" ? `The record starts from a clean reset by ${userById(first.actor ?? "")?.name ?? first.actor}.` : "The record does not start from a reset." },
          { ok: days === 0, label: "Clock at the start", why: days === 0 ? "Day 0." : `Day ${days}: reset to start again.` },
        ];
        const all = items.every((x) => x.ok);
        return (
          <section className="mt-5 card p-4" data-testid="ready-box" data-ready={all ? "yes" : "no"}>
            <h2>{all ? "Environment ready" : "Environment not ready"}</h2>
            <ul className="mt-2 space-y-1 text-[13.5px]">
              {items.map((x) => <li key={x.label} data-testid="ready-item" data-ok={x.ok ? "yes" : "no"}><span className={`chip ${x.ok ? "chip-good" : "chip-warn"} mr-2`}>{x.ok ? "OK" : "Check"}</span><b>{x.label}</b> <span className="muted">{x.why}</span></li>)}
            </ul>
          </section>
        );
      })()}
      <section className="mt-5 card p-4" data-testid="db-status">
        <h2>Shared database</h2>
        {s.kind === "postgres"
          ? <p className="mt-2 chip chip-good">Connected to Postgres: everyone sees the same desk.</p>
          : <><p className="mt-2 chip chip-warn">Not connected: using this server&apos;s memory.</p>
            <p className="mt-2 text-[13.5px] muted">Fine on one computer. On the live site different visitors may see different copies and a restart wipes it. To share one desk: in Vercel open the project, Storage, add a Neon Postgres database and connect it to this project (it sets DATABASE_URL), then redeploy.</p></>}
        <p className="mt-2 text-[13px] muted">{d.chain.length} records in the audit log.</p>
        {fp && <p className="mt-1 text-[13px] muted">Database fingerprint <span className="mono" data-testid="db-fingerprint">{fp}</span>. If a preview shows the same fingerprint as the live site, previews are writing to the live database.</p>}
      </section>
      <section className="mt-4 card p-4" data-testid="backup">
        <h2>Backup</h2>
        <p className="mt-1 text-[13.5px] muted">Neon&apos;s free plan can only go back 6 hours. Download a copy weekly and before any reset you may regret; docs/RUNBOOK.md says how to put it back.</p>
        <a className="btn btn-sm mt-3 inline-flex" href="/api/backup" data-testid="backup-download">Download backup</a>
      </section>
      <section className="mt-4 card p-4" data-testid="security-events">
        <h2>Security events</h2>
        <p className="mt-1 text-[13.5px] muted">Sign-ins, wrong look-up guesses and visitors slowed down for sending too much. The newest 2,000 are kept; a reset keeps them.</p>
        {events.length
          ? <ul className="mt-2 divide-y divide-[var(--line)] text-[13.5px]">{events.map((e) => <li key={e.id} className="flex flex-wrap justify-between gap-2 py-1.5" data-testid="security-event"><span>{EVENT[e.kind]} <span className="mono">{e.kind === "signin" ? userById(e.who)?.name ?? e.who : e.key}</span></span><span className="muted">{new Date(e.at + 19_800_000).toISOString().slice(0, 16).replace("T", " ")} IST · {e.kind === "signin" ? e.key : e.who}</span></li>)}</ul>
          : <p className="mt-2 text-[13px] muted">None yet.</p>}
      </section>
      <section className="mt-4 card p-4 space-y-3" data-testid="admin-space">
        <h2>Storage (free plan)</h2>
        {db !== null
          ? <UsageMeter label="Whole database" used={db} of={LIMITS.planBytes} text={`${mb(db)} of ${mb(LIMITS.planBytes)}`} testid="admin-meter-db" />
          : <p className="text-[13px] muted">No database connected, so nothing counts against the free plan.</p>}
        <UsageMeter label="History" used={use.bytes} of={LIMITS.totalBytes} text={`${mb(use.bytes)} of ${mb(LIMITS.totalBytes)} · ${use.count} items`} testid="admin-meter-history" />
        <p className="text-[13px] muted">Neon&apos;s free plan gives 1 GB per project; when it is full every save on the site fails. History may use {mb(LIMITS.totalBytes)} ({LIMITS.perPerson} items a person, {mb(LIMITS.itemBytes)} each), and new History items pause once the database passes {mb(LIMITS.safetyBytes)}. A reset clears the audit log but keeps History.</p>
        <ActForm action={clearHistoryAction} label="Clear all History" variant="danger" size="sm" testid="clear-history" />
      </section>
      <section className="mt-4 card p-4">
        <h2>Clock</h2>
        <p className="mt-1 text-[14px]">Now: <span className="font-semibold" data-testid="admin-now">{when(d.now, true)}</span> <span className="muted">(day {days})</span></p>
        <p className="mt-1 text-[13.5px] muted">Moves the clock forward. Time only moves forward; reset to go back.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {[1, 7, 30].map((n) => <ActForm key={n} action={clockAction} hidden={{ days: n }} label={`+${n} day${n > 1 ? "s" : ""}`} variant="ghost" size="sm" testid={`clock-${n}`} />)}
        </div>
      </section>
      <section className="mt-4 card p-4">
        <h2>Reset</h2>
        <p className="mt-1 text-[13.5px] muted">Deletes every hold, request, message and record, and puts the clock back, for a fresh start.</p>
        <ActForm action={resetAction} label="Reset the environment" variant="danger" className="mt-3 space-y-3" testid="reset">
          <label className="flex items-start gap-2 text-[13.5px]"><input type="checkbox" name="seeds" defaultChecked className="mt-1" data-testid="reset-seeds" />
            <span>Start with four holds waiting for the supervisor.</span>
          </label>
        </ActForm>
      </section>
      <section className="mt-4 card p-4">
        <h2>People</h2>
        <ul className="mt-2 divide-y divide-[var(--line)] text-[14px]">
          {USERS.map((u) => <li key={u.id} className="flex justify-between py-2"><span>{u.name}</span><span className="muted">{u.title}, {u.org}</span></li>)}
        </ul>
        <p className="mt-2 text-[13px] muted">Sign out and <Link className="link" href="/login">sign in as someone else</Link>.</p>
      </section>
    </div>
  );
}
