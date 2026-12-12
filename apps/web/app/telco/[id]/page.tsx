import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/server/auth";
import { desk } from "@/lib/server/desk";
import { W } from "@/lib/server/world";
import { alertById, alertShown, traceView, ACTION_LABEL, TREASONS, TELCO_PEERS } from "@/lib/server/telco";
import { WatchLink, DraftPanel } from "@/components/Slice3Panels";
import { dotDraft, REPORTED } from "@/lib/server/drafts";
import { NumberTrace } from "@/components/NumberTrace";
import { userById } from "@/lib/users";
import { checkTrace, autoChecks, aiDraftTrace, pinKey } from "@/lib/server/tracecheck";
import { TelcoTrace } from "@/components/TelcoTrace";
import { TelcoEvidence } from "@/components/TelcoEvidence";
import { TelcoAfter } from "@/components/TelcoAfter";
import { alertEvidence } from "@/lib/server/telcoevidence";
import { alerts } from "@/lib/server/telco";
import { I, norm as tnorm } from "@/lib/server/telcodata";
import { callRecords } from "@/lib/server/lookup";
import { alertTrace } from "@/lib/server/telcotrace";
import { TelcoHandoffStatus } from "@/components/TelcoHandoff";
import { AlertDesk } from "@/components/AlertDesk";
import { highImpact } from "@/lib/server/desk";
import { ago, inr, when } from "@/lib/format";
import { blast, sisters, shopDocCount } from "@/lib/server/telcogroup";
import { GROUP_LABEL } from "@/lib/server/desk";
import { T, norm } from "@/lib/server/telcodata";

export default async function TelcoAlert({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ more?: string }> }) {
  const me = await requireUser("telco");
  const { id } = await params;
  const { more } = await searchParams;
  const a = alertById(id);
  if (!a) notFound();
  const d = await desk();
  const t = d.telcoByAlert.get(a.id);
  if (!alertShown(a, d.telcoByAlert)) notFound();
  const band = (msisdn: string) => d.fri.get(msisdn)?.band ?? W.phones.find((p) => p.msisdn === msisdn)?.fri ?? "LOW";
  const tr = d.traces.get(a.id);
  const chk = tr ? checkTrace(a.id, tr.pins) : null;
  const trace = tr && chk ? (({ pins: meanings, ...rest }) => ({ version: tr.version, by: userById(tr.by)?.name ?? tr.by, at: tr.at, pins: tr.pins.length, meanings, ...rest }))(chk) : null;
  const blasts = Object.fromEntries(a.options.map((o) => [o, blast(a, o)]));
  const actedOn = new Map<string, string>();
  for (const g of d.groups) if (g.outcome === "DONE" && g.action !== "LEAVE") for (const n of g.sims) actedOn.set(norm(n), g.action === "BLOCK" ? "Blocked" : "Re-verify");
  const groups = (tr?.pins ?? []).filter((p) => p.kind === "group").map((p) => sisters(p.ref)).filter((r) => r.found).map((r) => ({
    anchor: r.anchor!, note: r.note, overLimit: r.overLimit, docCount: r.docCount,
    rows: r.rows.map((x) => ({ msisdn: x.msisdn, kycName: x.kycName, why: x.why, pos: x.pos, activatedAt: x.activatedAt, ownerYears: x.ownerYears, callsOut: x.callsOut, callsIn: x.callsIn, acted: actedOn.get(norm(x.msisdn)) ?? null })),
  }));
  const groupLog = d.groups.filter((g) => g.alert === a.id).map((g) => ({ action: GROUP_LABEL[g.action].split(":")[0]!, sims: g.sims.length, outcome: g.outcome, refused: g.refused, by: userById(g.by)?.name ?? g.by, at: g.at }));
  const docPins = (tr?.pins ?? []).filter((p) => p.kind === "doc").map((p) => p.ref);
  const shops = (tr?.pins ?? []).filter((p) => p.kind === "shop").map((p) => T.shops.find((x) => x.pos === p.ref)).filter((x) => x !== undefined).map((sh) => {
    const last = [...d.shops].reverse().find((x) => x.pos === sh.pos);
    return { pos: sh.pos, name: sh.name, verified: sh.verified, docs: docPins.map((doc) => ({ doc, sims: shopDocCount(sh.pos, doc) })).filter((x) => x.sims > 0), status: last ? { outcome: last.outcome, why: last.why, at: last.at } : null };
  });
  const BAND: Record<string, string> = { HIGH: "High", MEDIUM: "Medium", LOW: "Low" };
  return (
    <div>
      <Link href="/telco" className="link inline-flex items-center gap-1 text-[13.5px]"><ChevronLeft size={15} aria-hidden />All alerts</Link>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1>{a.title}</h1>
          <p className="mt-1 mono text-[13px] muted">{a.sub}</p>
        </div>
        <span className="chip chip-phone chip-wrap" title="The rule that raised this alert">{a.rule}</span>
      </div>
      {a.after && (() => {
        const e = d.telcoByAlert.get(a.after.alert);
        const lk = d.linkOf.get(a.id);
        return <div className="mt-5"><WatchLink alert={a.id} to={a.after.alert} saved={Boolean(tr)}
          earlier={e ? { action: ACTION_LABEL[e.action], reason: e.reason, by: userById(e.by)?.name ?? e.by, at: e.at, cited: e.cited.length } : null}
          tries={d.links.filter((x) => x.alert === a.id).map((x) => ({ ok: x.ok, why: x.why, at: x.at }))}
          linked={lk ? { why: lk.why, docs: lk.docs.length, towers: lk.towers.length, shops: lk.shops.length } : null} /></div>;
      })()}
      {(() => {
        const opened = d.evidenceOpened.get(a.id);
        const counts = d.telcoCounts.get(a.id) ?? [];
        const ok = counts.find((c) => c.ok && c.by === me.id) ?? counts.find((c) => c.ok);
        return <div className="mt-5"><TelcoEvidence alert={a.id} ev={alertEvidence(a)} locked={Boolean(t)}
          opened={Object.fromEntries([...(opened?.entries() ?? [])].map(([k, v]) => [k, `${userById(v.by)?.name.split(" ")[0] ?? v.by}, ${when(v.at)}`]))}
          count={{ ok: Boolean(ok), typed: ok?.typed ?? null, wrong: counts.filter((c) => !c.ok && (!ok || c.at < ok.at)).length }} /></div>;
      })()}
      {(() => {
        const at = alertTrace(d, a);
        const pend = d.telcoPending.find((x) => x.alert === a.id && x.status === "pending");
        const ai = new Set((aiDraftTrace(a.id)?.pins ?? []).map(pinKey)), auto = new Set(autoChecks(a.id).pins.map(pinKey));
        const who = (uid: string) => userById(uid)?.name.split(" ")[0] ?? uid;
        const view = traceView(a);
        // The graph's people show what the bank can still hold from each one's payment.
        const here = new Map(at.links.map((l) => [l.key, l]));
        const drawn = { ...view, people: view.people.map((n) => { const l = here.get(n.id); return l?.paid ? { ...n, sub: `paid ${inr(l.paid)} · ${l.stillHere ? `bank holds ${inr(l.stillHere)}` : "all gone"}` } : n; }) };
        return <div className="mt-5"><TelcoTrace alert={a.id} device={view.device} simCount={a.sims.length} view={drawn}
          links={at.links.map((l) => ({ ...l, review: l.review ? { verdict: l.review.verdict, reason: l.review.reason, by: who(l.review.by), at: when(l.review.at) } : null }))}
          all={at.all} kept={at.kept} ruledOut={at.ruledOut} aiNote={at.aiNote} smallest={a.ai.smallest ?? null}
          pins={(tr?.pins ?? []).map((x) => ({ label: x.label, source: ai.has(pinKey(x)) ? "AI" : auto.has(pinKey(x)) ? "Automatic" : who(tr!.by) }))}
          locked={t ? "Decided: the trace is locked as the evidence on file." : pend ? "Waiting for the shift lead's sign-off: the trace is frozen until he signs or sends it back." : null} /></div>;
      })()}
      {(() => {
        const hs = d.handoffs.filter((h) => h.alert === a.id);
        return hs.length ? <div className="mt-5"><TelcoHandoffStatus now={d.now} items={hs.flatMap((h) => [...new Set(h.links.map((l) => l.caseId))].map((cid) => ({ caseId: cid, people: h.links.filter((l) => l.caseId === cid).length, due: h.due, at: h.at, reply: h.replies[cid] ? { reply: h.replies[cid]!.reply, at: h.replies[cid]!.at } : null })))} /></div> : null;
      })()}
      <div className="mt-5">
        {(() => {
          const pend = [...d.telcoPending].reverse().find((x) => x.alert === a.id);
          const ran = Boolean(tr?.pins.some((x) => x.kind === "police"));
          const opts = (chk ?? checkTrace(a.id, [])).actions.filter((x) => a.options.includes(x.action));
          return <AlertDesk alert={a.id} title={a.title} labels={ACTION_LABEL} reasons={TREASONS}
            ai={{ suggest: a.ai.suggest, confidence: a.ai.confidence, drivers: a.ai.drivers }}
            hurt={a.options.map((o) => ({ action: o, genuine: blasts[o]!.genuine, line: blasts[o]!.lines[0] ?? "", second: blasts[o]!.second, high: highImpact(a, o) }))}
            checks={ran ? autoChecks(a.id).checks : null}
            options={opts.map((x) => ({ action: x.action, ready: x.ready, missing: x.missing }))}
            meanings={chk?.pins ?? []} reportable={a.reportable} linked={a.linked.map((l) => l.msisdn)}
            pending={pend && pend.status === "pending" ? (() => {
              // Before the shift lead records his own call, the analyst's call is not sent to his screen at all.
              const hide = pend.by !== me.id && !pend.blind;
              return { sid: pend.sid, by: userById(pend.by)?.name ?? pend.by, mine: pend.by === me.id, action: hide ? "" : ACTION_LABEL[pend.action], why: hide ? [] : pend.why, at: when(pend.at), overrules: pend.why.some((w) => w.startsWith("Overrules")),
                blind: pend.blind ? { action: ACTION_LABEL[pend.blind.action], note: pend.blind.note, same: pend.blind.action === pend.action } : null };
            })() : null}
            sentBack={pend && pend.status === "sent-back" ? { by: userById(pend.signedBy ?? "")?.name ?? "", note: pend.signNote ?? "", to: userById(pend.by)?.name ?? pend.by, mine: pend.by === me.id } : null}
            decided={t ? ACTION_LABEL[t.action] : null} />;
        })()}
      </div>
      {t && (() => {
        const { byImei, byNumber } = I();
        const mine = (a.kind === "IMEI" ? byImei.get(a.value) : byNumber.get(tnorm(a.value))) ?? [];
        const after = mine.filter((c) => c.at > t.at && c.at <= d.now);
        const st = callRecords(a.value, null, null).stats;
        const cut = ["BAR_IMEI", "BLOCK_ROUTE", "SUSPEND_TRUNK", "DISCONNECT"].includes(t.action);
        const follow = alerts().filter((x) => x.after?.alert === a.id && alertShown(x, d.telcoByAlert)).map((x) => ({ id: x.id, title: x.title, rule: x.rule, decided: d.telcoByAlert.get(x.id) ? ACTION_LABEL[d.telcoByAlert.get(x.id)!.action] : null }));
        return <div className="mt-5"><TelcoAfter action={ACTION_LABEL[t.action]} cut={cut} ago={ago(t.at, d.now)} since={{ calls: after.length, last: after.length ? ago(after.at(-1)!.at, d.now) : null }}
          before={{ calls: mine.filter((c) => c.at <= t.at).length, perDay: st.perDay }} follow={follow} /></div>;
      })()}
      <details className="mt-5" open={Boolean(more) || Boolean(t)} data-testid="investigate">
        <summary className="cursor-pointer text-[14px] font-medium">More tools: the workbench, the call-by-call replay, numbers shown on screens, and the police packet</summary>
      <div className="mt-3">
        <NumberTrace
          a={a} view={traceView(a)} labels={ACTION_LABEL} reasons={TREASONS} now={d.now} trace={trace} needs={checkTrace(a.id, []).actions} packetAt={d.packets.get(a.id) ?? null}
          blasts={blasts} peers={TELCO_PEERS} groups={groups} groupLog={groupLog} shops={shops} groupLabels={GROUP_LABEL}
          linked={a.linked.map((l) => ({ ...l, band: BAND[band(l.msisdn)] ?? band(l.msisdn) }))}
          done={t ? { action: ACTION_LABEL[t.action], agreed: t.agreed, reason: t.reason, note: t.note, by: userById(t.by)?.name ?? t.by, at: t.at, reported: t.reported, second: t.second } : null}
        />
      </div>
      </details>
      {t && tr && chk && REPORTED.includes(t.action) && (() => {
        const sd = d.drafts.get(a.id);
        return <div className="mt-5"><DraftPanel alert={a.id} lines={dotDraft(a.id, t, tr.pins)} pins={chk.pins.map((m) => ({ key: m.key, kind: m.kind, label: m.label }))}
          signed={sd ? { ...sd, by: userById(sd.by)?.name ?? sd.by } : null} /></div>;
      })()}
    </div>
  );
}
