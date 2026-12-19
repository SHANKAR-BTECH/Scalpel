import Link from "next/link";
import { redirect } from "next/navigation";
import { holderRef } from "@/lib/server/auth";
import { desk } from "@/lib/server/desk";
import { store } from "@/lib/server/store";
import { caseById, model, W } from "@/lib/server/world";
import { ActForm } from "@/components/ActForm";
import { holderReplyAction } from "@/app/actions";
import { day, inDays, inr, restIsFree, when } from "@/lib/format";

export default async function Status() {
  const ref = await holderRef();
  if (!ref) redirect("/portal");
  const d = await desk();
  const row = d.holds.find((h) => h.ref === ref);
  if (!row) redirect("/portal");
  const v = model().accounts.get(row.hold.account)!;
  const c = caseById(row.caseId);
  const notes = await (await store()).notes(`holder:${ref}`);
  const review = row.clocks.find((x) => x.clock.id === "release_90");
  const active = row.hold.state === "ACTIVE";
  // A returned hold: the money went to the fraud victims, so it is neither held nor free to use.
  const returned = row.returned ? row.hold.amount : 0;
  const window20 = row.clocks.find((x) => x.clock.id === "explanation" && x.dueAt);
  return (
    <div className="mx-auto max-w-[760px]">
      <p className="label">Hold <span className="mono">{ref}</span> · {W.bank.name}</p>
      <p className="sim-topline" data-testid="sim-topline">Simulation with fictional data. Not legal advice.</p>
      <div className="sim-watermark" aria-hidden data-testid="sim-watermark"><span>SIMULATION – NOT AN OFFICIAL ORDER</span></div>
      <h1 className="mt-1">{active ? `${inr(row.hold.amount)} of your money is on hold` : returned ? `${inr(returned)} was returned to the fraud victims` : "Your hold has been lifted"}</h1>
      <section className={`mt-5 grid gap-3 ${active ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
        <div className="card p-4"><p className="text-[13px] muted">{returned ? "Returned" : "On hold"}</p><p className="money text-[24px] text-[var(--accent)]" data-testid="held">{active ? inr(row.hold.amount) : returned ? inr(returned) : "₹0"}</p></div>
        <div className="card p-4"><p className="text-[13px] muted">Free to use</p><p className="money text-[24px]" data-testid="free">{inr(Math.max(0, v.balance - (active ? row.hold.amount : returned)))}</p></div>
        {active && <div className="card p-4"><p className="text-[13px] muted">Bank must review by</p><p className="text-[18px] font-semibold">{review?.dueAt ? day(review.dueAt) : "—"}</p>{review?.dueAt && <p className="text-[12px] muted">{inDays(review.dueAt, d.now)}</p>}</div>}
      </section>
      <section className="mt-5 card p-4">
        <h2>Why</h2>
        <p className="mt-1 text-[14.5px]">The police sent a request (Cyber Crime Police Station, {v.request.issuer.station.replace("Cyber Crime PS, ", "")}) about a {c?.scamType.replace(/^./, (x) => x.toLowerCase())} fraud complaint. Money from that fraud reached your account.{active ? ` Only that amount is held${restIsFree(v.balance, row.hold.amount) ? "; the rest of your balance is yours to use" : ""}.` : returned ? " That amount was returned to the victims." : ""}</p>
        <p className="mt-2 text-[13.5px] muted">This does not mean you did anything wrong. Many people receive scam money without knowing, for example as payment for goods.</p>
      </section>
      <section className="mt-4 card p-4" data-testid="explain">
        <h2>Explain the payment</h2>
        {window20 && active && !row.reply && <p className="mt-1 text-[13.5px]" data-testid="explain-window">Explain by <b>{day(window20.dueAt!)}</b> ({inDays(window20.dueAt!, d.now)}). <span className="muted">This 20-day window is proposed in the RBI&apos;s draft rules, not yet law.</span></p>}
        {row.reply ? (
          <div className="mt-2 text-[14px]">
            <p className="chip chip-good">Sent {when(row.reply.at)}</p>
            <p className="mt-2">&ldquo;{row.reply.text}&rdquo;</p>
            {row.reply.fileName && <p className="mt-1 muted">📎 {row.reply.fileName}</p>}
            <p className="mt-2 text-[13.5px] muted">{row.grmUploaded ? "The bank has sent it to the police officer, who has 15 days to decide." : "The bank will send it to the police within 7 days."}</p>
          </div>
        ) : active ? (
          <ActForm action={holderReplyAction} label="Send my explanation" className="mt-2 space-y-3" testid="reply">
            <textarea name="text" required minLength={10} rows={4} className="input" placeholder="For example: this was a customer's payment for a blouse order on 3 December. Order book photo attached." />
            <div><label className="text-[13px] font-medium" htmlFor="file">Attach a document (photo or PDF)</label><input id="file" type="file" name="file" accept="image/*,application/pdf" className="mt-1 block text-[13px]" /><p className="mt-1 text-[12px] muted">Only the file name is kept.</p></div>
          </ActForm>
        ) : <p className="mt-2 muted">Nothing more to do.</p>}
      </section>
      {active && (() => {
        const io = row.clocks.find((x) => x.clock.id === "io_decision");
        const grm = row.clocks.find((x) => x.clock.id === "grm_upload");
        const steps = [
          { t: "You explain the payment", done: Boolean(row.reply), when: row.reply ? `Sent ${day(row.reply.at)}` : "Any time" },
          { t: "The bank sends your explanation to the police", done: row.grmUploaded, when: row.grmUploaded ? "Sent" : grm?.dueAt ? (grm.state === "EXPIRED" ? `Late: was due ${day(grm.dueAt)}` : `By ${day(grm.dueAt)}`) : "Within 7 days of your explanation" },
          { t: "The police officer decides: release, or keep it with reasons", done: false, when: io?.dueAt ? (io.state === "EXPIRED" ? `Late: was due ${day(io.dueAt)}` : `By ${day(io.dueAt)}`) : "Within 15 days of receiving it" },
          { t: "The bank reviews the hold", done: false, when: review?.dueAt ? `By ${day(review.dueAt)}` : "At 90 days" },
        ];
        const next = steps.findIndex((x) => !x.done);
        return (
          <section className="mt-4 card p-4" data-testid="holder-next">
            <h2>What happens next</h2>
            <ol className="mt-2 space-y-2 text-[14px]">
              {steps.map((x, i) => (
                <li key={x.t} className="flex items-start gap-3">
                  <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[12px] font-semibold ${x.done ? "bg-[var(--good)] text-white" : i === next ? "bg-[var(--hi)]" : "border border-[var(--line-strong)] muted"}`}>{x.done ? "✓" : i + 1}</span>
                  <span><span className={i === next ? "font-semibold" : x.done ? "muted" : ""}>{x.t}</span><span className="block text-[12.5px] muted">{x.when}</span></span>
                </li>
              ))}
            </ol>
          </section>
        );
      })()}
      <section className="mt-4 card p-4">
        <h2>Messages</h2>
        <ul className="mt-2 space-y-2 text-[14px]" data-testid="holder-messages">
          {notes.map((n) => <li key={n.id} className="rounded-xl bg-[var(--panel)] p-3">{n.text}<span className="mt-1 block text-[12px] muted">{when(n.at)}</span></li>)}
        </ul>
      </section>
      <section className="mt-4 panel p-4 text-[13.5px]">
        <p className="font-semibold">Your rights</p>
        <ul className="mt-1 list-disc space-y-1 pl-5 muted">
          <li>Only the amount linked to the complaint may be held, not your whole account.</li>
          <li>You can explain at any time; the police officer must then decide within 15 days.</li>
          <li>If the bank holds money on its own (not on a police request), the RBI&apos;s draft rules propose 20 days for you to explain and a 60-day limit on the hold. These are proposed, not yet in force.</li>
          <li>Free legal help: your District Legal Services Authority (NALSA helpline 15100).</li>
        </ul>
        <p className="mt-2"><Link className="link" href="/portal">Look up another hold</Link></p>
      </section>
    </div>
  );
}
