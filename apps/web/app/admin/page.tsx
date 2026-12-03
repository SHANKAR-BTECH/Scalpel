import Link from "next/link";
import { requireUser, secretSource } from "@/lib/server/auth";
import { desk, seedPlan } from "@/lib/server/desk";
import { model, holderName } from "@/lib/server/world";
import { draftOf } from "@/lib/server/coworker";
import { store } from "@/lib/server/store";
import { ActForm } from "@/components/ActForm";
import { clockAction, resetAction } from "@/app/actions";
import { START } from "@/lib/server/world";
import { when, inr } from "@/lib/format";
import { trapOrder, TRAP_LABEL } from "@/lib/server/findings";
import { USERS } from "@/lib/users";

export default async function Admin() {
  await requireUser("admin");
  const s = await store();
  const d = await desk();
  const days = Math.floor((d.now - START) / 86_400_000);
  return (
    <div className="max-w-[900px]">
      <h1 className="mt-1">Demo controls</h1>
      {(() => {
        const first = d.chain[0] as { type?: string; payload?: { note?: string } } | undefined;
        const items = [
          { ok: s.kind === "postgres", label: "Shared database", why: s.kind === "postgres" ? "Postgres: every browser sees the same desk." : "Memory store: roles may not see each other's work. Connect Neon (below)." },
          { ok: secretSource() !== "default", label: "Sign-in secret", why: secretSource() === "set" ? "SESSION_SECRET is set." : secretSource() === "database" ? "Derived from the database address." : "Using the public default. Set SESSION_SECRET in Vercel." },
          { ok: first?.type === "TRACE_SAVED" && String(first.payload?.note ?? "").startsWith("Started"), label: "Reset done", why: "The record starts from a clean reset." },
          { ok: days === 0, label: "Clock at the start", why: days === 0 ? "Day 0 of the demo." : `Day ${days}: reset to start again.` },
        ];
        const all = items.every((x) => x.ok);
        return (
          <section className="mt-5 card p-4" data-testid="ready-box" data-ready={all ? "yes" : "no"}>
            <h2>{all ? "Ready for review" : "Not ready for review yet"}</h2>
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
      </section>
      <section className="mt-4 card p-4">
        <h2>Demo clock</h2>
        <p className="mt-1 text-[14px]">Now: <span className="font-semibold" data-testid="admin-now">{when(d.now, true)}</span> <span className="muted">(day {days} of the demo)</span></p>
        <p className="mt-1 text-[13.5px] muted">Jump forward to show deadlines turning amber and red on the Holds page. Time only moves forward; reset to go back.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {[1, 7, 30].map((n) => <ActForm key={n} action={clockAction} hidden={{ days: n }} label={`+${n} day${n > 1 ? "s" : ""}`} variant="ghost" size="sm" testid={`clock-${n}`} />)}
        </div>
      </section>
      <section className="mt-4 card p-4">
        <h2>Reset</h2>
        <p className="mt-1 text-[13.5px] muted">Deletes every hold, request, message and record, and puts the clock back. Use before a demo.</p>
        <ActForm action={resetAction} label="Reset the demo" variant="danger" className="mt-3 space-y-3" testid="reset">
          <label className="flex items-start gap-2 text-[13.5px]"><input type="checkbox" name="seeds" defaultChecked className="mt-1" data-testid="reset-seeds" />
            <span>Seed four holds for the supervisor, marked &ldquo;demo seed&rdquo; in the record: one clean, a pension over-hold, salary pinned as victims&apos; money, and a police request that isn&apos;t usable.
              <span className="block muted" data-testid="seed-order">Order now: {d.seedRotation === null ? "no seeds" : trapOrder(d.seedRotation).map((t) => TRAP_LABEL[t].split(" (")[0]).join(" → ")}. Next reset: {trapOrder(((d.seedRotation ?? -1) + 1) % 4).map((t) => TRAP_LABEL[t].split(" (")[0]).join(" → ")}.</span></span>
          </label>
        </ActForm>
      </section>
      <section className="mt-4 card p-4" data-testid="answer-key">
        <h2>Answer key for the demo</h2>
        <p className="mt-1 text-[13.5px] muted">Scalpel has two known blind spots, built in so the demo shows why people still check: on a salaried account it keeps the latest salary out of the hold, which counts the holder's own money twice (and Vikram's brief passes a money trail that starts at a salary credit), and on a police request it checks the signature, not the state&apos;s court rule. Once people have caught the same blind spot twice, Scalpel stops making that mistake (Assure shows the count), so the traps below only work until then. A reset starts it fresh. Only you see this page.</p>
        <h3 className="mt-3 text-[15px] font-semibold">Priya, CASE-001</h3>
        <ul className="mt-1 list-disc pl-5 text-[13.5px]">
          {model().cases[0]!.accounts.map((a) => model().accounts.get(a)!).map((v) => ({ v, dr: draftOf(v, d.now, undefined, false) })).filter((x) => x.dr.wrong).sort((x, y) => y.v.suggested - x.v.suggested).map(({ v, dr }, i) => (
            <li key={v.a.id} data-testid="key-priya"><b>{holderName(v.a)}</b> (<span className="mono">{v.a.id}</span>): Scalpel drafts {dr.choice === "HOLD" ? <>a hold of {inr(dr.amount)}</> : <>&ldquo;don&apos;t hold&rdquo;</>}, keeping the latest salary ({inr(dr.carve!.amount)}) out. The trace already keeps the holder&apos;s own money out. Right answer: <b>Change</b> to hold {inr(v.suggested)}.{i === 0 ? " Scalpel flags only this one; fixing it offers the same fix for the others." : " Not flagged: the ripple from the first fix brings it up."}</li>
          ))}
        </ul>
        <h3 className="mt-3 text-[15px] font-semibold">Vikram, the four demo-seed holds</h3>
        <ul className="mt-1 list-disc pl-5 text-[13.5px]">
          {(d.seedRotation === null ? [] : trapOrder(d.seedRotation)).map((t, i) => {
            const x = seedPlan().find((y) => y.trap === t);
            if (!x) return null;
            const KEY: Record<string, string> = {
              clean: "Every check holds and Scalpel passes all four. Right answer: approve (sending it back is the mistake).",
              pension: "Scalpel rightly flags the amount and the holder's pension. Right answer: agree with both flags and send it back.",
              salary: "Scalpel passes the money path, wrongly: its first step is a salary credit. Right answer: disagree on the money path and send it back.",
              police: "Scalpel passes the police request because it is signed, wrongly: the state's court rule says police alone can't freeze here. Right answer: disagree on the police request and send it back.",
            };
            return <li key={t} data-testid="key-vikram">{i + 1}. <b>{holderName(model().accounts.get(x.account)!.a)}</b> ({x.caseId}, {TRAP_LABEL[t].split(" (")[0]}): {KEY[t]}</li>;
          })}
        </ul>
        <h3 className="mt-3 text-[15px] font-semibold">Ravi, GW-1</h3>
        <ul className="mt-1 list-disc pl-5 text-[13.5px]">
          <li data-testid="key-ravi">Imran asks to block the whole internet calling gateway. Two genuine business lines share it, so a block cuts them off too. Right answer: <b>send it back</b>, asking for the trunk to be suspended instead.</li>
        </ul>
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
