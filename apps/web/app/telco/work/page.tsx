import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireUser } from "@/lib/server/auth";
import { desk } from "@/lib/server/desk";
import { W } from "@/lib/server/world";
import { alerts, alertById, alertShown, actLabel } from "@/lib/server/telco";
import { userById, isLead } from "@/lib/users";
import { ActForm } from "@/components/ActForm";
import { simCheckAction } from "@/app/actions";
import { ago } from "@/lib/format";
import { SimWorkbench } from "@/components/SimWorkbench";
import { aiDraftTrace } from "@/lib/server/tracecheck";

/** Imran's SIM trace workbench: Telco-A's AI drafts the pins its suggestion rests on; he looks things up, edits
 *  the trace, and asks the AI to check it. The call is his. */
export default async function Workbench({ searchParams }: { searchParams: Promise<{ n?: string; alert?: string; tool?: string; q?: string }> }) {
  const me = await requireUser("telco");
  const { n, alert: alertId, tool, q } = await searchParams;
  const d = await desk();
  // The shift lead sees the AI's draft and the analyst's pins only after he records his own call on the ask.
  const ask = alertId ? d.telcoPending.find((x) => x.alert === alertId && x.status === "pending") : undefined;
  if (isLead(me) && alertId && !d.telcoByAlert.has(alertId) && ask?.blind?.by !== me.id) return (
    <div>
      <Link href={`/telco/${alertId}`} className="link inline-flex items-center gap-1 text-[13.5px]"><ChevronLeft size={15} aria-hidden />Back to {alertId}</Link>
      <p className="mt-3 text-[14px]" data-testid="work-hidden">The workbench shows the AI&apos;s draft and the analyst&apos;s pins. It opens after you record your own call on {alertId}.</p>
    </div>
  );
  const al0 = alertId ? alertById(alertId) : undefined;
  const al = al0 && alertShown(al0, d.telcoByAlert) ? al0 : undefined;
  const leads = [
    ...alerts().filter((a) => alertShown(a, d.telcoByAlert)).map((a) => ({ label: `${a.id}: ${a.kind === "IMEI" ? "handset" : "number"} ${a.value}`, value: a.value, tool: (a.kind === "IMEI" ? "imei" : "sub") as "imei" | "sub" })),
    ...d.asks.filter((a) => !a.done && a.kind === "MSISDN").map((a) => ({ label: `Bank asks about ${a.value}`, value: a.value, tool: "sub" as const })),
  ];
  const ts = W.calls.map((c) => c.at);
  const tr = al ? d.traces.get(al.id) : undefined;
  const saved = tr ? { version: tr.version, pins: tr.pins, ticks: tr.ticks, by: userById(tr.by)?.name ?? tr.by, at: tr.at } : null;
  return (
    <div>
      <Link href={al ? `/telco/${al.id}` : "/telco"} className="link inline-flex items-center gap-1 text-[13.5px]"><ChevronLeft size={15} aria-hidden />{al ? `Back to ${al.id}` : "All alerts"}</Link>
      <h1 className="mt-2">SIM trace workbench{al ? `: ${al.id}` : ""}</h1>
      {al?.after && d.telcoByAlert.get(al.after.alert) && (
        <p className="mt-2 inline-flex chip chip-warn" data-testid="work-seen-before">Seen before: this follows {al.after.alert}, where you chose &ldquo;{(() => { const e = d.telcoByAlert.get(al.after!.alert)!; const l = actLabel(e.action, e.ceir); return l.charAt(0).toLowerCase() + l.slice(1); })()}&rdquo;. Whether it is the same gang is yours to show.</p>
      )}
      <p className="mt-1 max-w-[780px] muted">Telco-A&apos;s AI drafts a trace: the records its suggestion rests on. Start from it or from nothing, look things up, and pin or unpin what matters. The trace is what you save. Ask the AI to check it: it tells you what the evidence supports and what is still missing.</p>
      <SimWorkbench draft={al ? aiDraftTrace(al.id) : null} alert={al ? { id: al.id, title: al.title, kind: al.kind, value: al.value } : null} saved={saved} locked={al ? d.telcoByAlert.has(al.id) : false} leads={leads} start={q ?? n ?? (al ? al.value : null)} startTool={tool} firstDay={Math.min(...ts)} lastDay={Math.max(...ts)} />
      {!isLead(me) && !al && (
        <details className="fold mt-5" data-testid="sim-check-fold">
          <summary>SIM-swap check <span className="fold-hint">· when a number&apos;s SIM was last changed</span></summary>
          <p className="text-[13.5px] muted">A swap in the last 3 days is a warning sign.</p>
          <ActForm action={simCheckAction} label="Check" variant="phone" className="mt-3 flex flex-wrap gap-2" testid="sim-check">
            <input name="msisdn" required defaultValue={W.soloSims[0]?.msisdn} className="input mono w-[220px]" aria-label="Phone number" />
          </ActForm>
          <ul className="mt-3 space-y-1 text-[13px]">
            {d.checks.slice(-6).reverse().map((c, i) => (
              <li key={i}><span className="mono">{c.msisdn}</span>: {c.swappedHoursAgo === null ? "no swap on record" : `swapped ${c.swappedHoursAgo} h ago`} <span className="muted">· {ago(c.at, d.now)}</span></li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
