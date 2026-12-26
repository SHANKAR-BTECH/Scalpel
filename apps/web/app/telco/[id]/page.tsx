import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/server/auth";
import { desk, returnsAfter } from "@/lib/server/desk";
import { outcomeLabel } from "@/lib/server/returns";
import { W } from "@/lib/server/world";
import { alertById, alertShown, traceView, byLadder, ACTION_LABEL, actLabel, TREASONS, TREASONS_FOR, TELCO_PEERS, LIGHT_STEPS } from "@/lib/server/telco";
import { WatchLink, DraftPanel } from "@/components/Slice3Panels";
import { dotDraft, REPORTED } from "@/lib/server/drafts";
import { NumberTrace } from "@/components/NumberTrace";
import { userById } from "@/lib/users";
import { checkTrace, checkCall, autoChecks, aiDraftTrace, pinKey } from "@/lib/server/tracecheck";
import { TelcoTrace } from "@/components/TelcoTrace";
import { TelcoWork } from "@/components/TelcoWork";
import { TelcoEvidence } from "@/components/TelcoEvidence";
import { TelcoAfter } from "@/components/TelcoAfter";
import { alertEvidence } from "@/lib/server/telcoevidence";
import { alerts, traceLinks } from "@/lib/server/telco";
import { I, norm as tnorm } from "@/lib/server/telcodata";
import { callRecords } from "@/lib/server/lookup";
import { alertTrace } from "@/lib/server/telcotrace";
import { TelcoHandoffStatus } from "@/components/TelcoHandoff";
import { AlertDesk } from "@/components/AlertDesk";
import { RuleoutPanel } from "@/components/RuleoutPanel";
import { reportableLinks, reviewsHash, needsLinkReason, highImpact, rechecksDue, RULEOUT_CODES, signoffNeeds, ruleoutFacts, fastKeeps, myPieces, myLinks, countLocked, COUNT_TRIES, evidenceGaps, FAST_BULK_MS, aiRuleCheck, crossSample, paidHereOf, rowsLeft, signsOnOwnReason } from "@/lib/server/desk";
import { isLead, USERS } from "@/lib/users";
import { alertHere } from "@/lib/server/telcotrace";
import { pieceKeys, PIECE_TITLE } from "@/lib/server/telcoevidence";
import { ago, inr, when } from "@/lib/format";
import { blast, sisters, shopDocCount, genuineInBar } from "@/lib/server/telcogroup";
import { GROUP_LABEL, blindSame, blindDiff } from "@/lib/server/desk";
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
    rows: r.rows.map((x) => ({ msisdn: x.msisdn, kycName: x.kycName, why: x.why, pos: x.pos, activatedAt: x.activatedAt, ownerYears: x.ownerYears, callsOut: x.callsOut, callsIn: x.callsIn, acted: actedOn.get(norm(x.msisdn)) ?? null,
      alsoIn: alerts().find((o) => o.id !== a.id && o.kind === "IMEI" && x.handsets.includes(o.value))?.id ?? null })),
  }));
  const groupLog = d.groups.filter((g) => g.alert === a.id).map((g) => ({ action: GROUP_LABEL[g.action].split(":")[0]!, sims: g.sims.length, outcome: g.outcome, refused: g.refused, by: userById(g.by)?.name ?? g.by, at: g.at }));
  const docPins = (tr?.pins ?? []).filter((p) => p.kind === "doc").map((p) => p.ref);
  const shops = (tr?.pins ?? []).filter((p) => p.kind === "shop").map((p) => T.shops.find((x) => x.pos === p.ref)).filter((x) => x !== undefined).map((sh) => {
    const last = [...d.shops].reverse().find((x) => x.pos === sh.pos);
    return { pos: sh.pos, name: sh.name, verified: sh.verified, docs: docPins.map((doc) => ({ doc, sims: shopDocCount(sh.pos, doc) })).filter((x) => x.sims > 0), status: last ? { outcome: last.outcome, why: last.why, at: last.at } : null };
  });
  const BAND: Record<string, string> = { HIGH: "High", MEDIUM: "Medium", LOW: "Low" };
  const lead = isLead(me);
  const pendNow = d.telcoPending.find((x) => x.alert === a.id && x.status === "pending");
  // The shift lead sees no AI suggestion (and not the analyst's verdicts) on an ask until he has recorded his own call.
  // On any undecided alert: before an ask exists too, so his later call can't lean on what he saw.
  const hideAi = lead && !t && pendNow?.blind?.by !== me.id;
  const analystId = pendNow?.by ?? t?.by ?? USERS.find((u) => u.role === "telco" && !u.lead)!.id;
  const first = (uid: string) => userById(uid)?.name.split(" ")[0] ?? uid;
  const keys = pieceKeys(a);
  const atMe = alertTrace(d, a, me.id);
  // Before his own call the shift lead sees every link's figure: the kept one would give away what Imran ruled out.
  const shown = hideAi ? atMe.all : atMe.kept;
  const requirements = lead && pendNow?.blind ? await signoffNeeds(d, pendNow, me.id) : null;
  const needs = requirements?.missing ?? [];
  const ownReason = lead && pendNow?.blind ? await signsOnOwnReason(d, pendNow) : false;
  // The one next step, from the same gates the server checks.
  const next = (() => {
    if (t) return null;
    if (lead) {
      if (!pendNow) return "Nothing waits for your signature here. Spot-check calls from your desk.";
      const mp = myPieces(d, a.id, me.id);
      if (pendNow.blind?.by !== me.id) return mp.size ? "Record your own call below, naming the piece of evidence it rests on." : "Open the evidence below, then record your own call.";
      return needs.length ? `Before you sign: ${needs[0]}` : "Read what the analyst did, then sign or send it back.";
    }
    if (pendNow) return "Waiting for the shift lead. Nothing changes on the network until he signs.";
    const gaps = evidenceGaps(d, a.id, me.id);
    if (gaps.length) return gaps[0]!;
    const unrev = atMe.links.filter((l) => l.paid && !l.alsoOn && !l.review).length;
    if (unrev) return `Give every paid link a verdict in the trace: ${unrev} left. Open each one, then keep it or rule it out.`;
    if (!tr?.pins.some((x) => x.kind === "police")) return "Run the checks in step 3.";
    return "Pick your call in step 3 and read it back before it goes out.";
  })();
  const nextAlert = t || (pendNow && !lead) ? alerts().filter((x) => alertShown(x, d.telcoByAlert) && !d.telcoByAlert.has(x.id) && x.id !== a.id && !d.telcoPending.some((y) => y.alert === x.id && y.status === "pending"))
    .sort((x, y) => alertHere(d, y) - alertHere(d, x))[0] : undefined;
  // What the analyst did, for the shift lead's ask (and on the record once decided).
  const did = (() => {
    const uid = analystId;
    const mp = myPieces(d, a.id, uid);
    const revs = [...(d.linkReviews.get(a.id)?.values() ?? [])].filter((r) => r.by === uid);
    const counts = (d.telcoCounts.get(a.id) ?? []).filter((c) => c.by === uid);
    const paidN = atMe.links.filter((l) => l.paid && !l.alsoOn).length;
    const ruled = revs.filter((r) => r.verdict === "ruled-out");
    const bulk = revs.filter((r) => r.bulk);
    const fast = fastKeeps(d, a, uid).length >= 2;
    const okc = counts.find((c) => c.ok);
    const flags = [...(fast ? ["kept paid links within seconds of opening them"] : []), ...(countLocked(d, a.id, uid) ? [`count missed ${COUNT_TRIES} times`] : counts.some((c) => !c.ok) ? [`${counts.filter((c) => !c.ok).length} wrong count tr${counts.filter((c) => !c.ok).length === 1 ? "y" : "ies"}`] : []), ...(pendNow?.why.some((w) => w.startsWith("Overrules")) ? ["overruled a red check"] : [])];
    const paidHere = atMe.links.filter((l) => l.paid && !l.alsoOn);
    const pk = paidHere.filter((l) => l.review?.verdict === "kept").length, pr = paidHere.filter((l) => l.review?.verdict === "ruled-out").length;
    const onRule = paidHere.filter((l) => l.review?.verdict === "kept" && l.review.basis === "ai-rules").length;
    const spotN = revs.filter((r) => r.basis === "spot").length;
    const noTie = paidHere.filter((l) => l.review?.verdict === "ruled-out" && l.review.code === "NO_TIE").length;
    const citing = /^Citing: (.*?)\./.exec(pendNow?.note ?? "")?.[1];
    const other = atMe.links.filter((l) => l.paid && l.alsoOn).length;
    return { line: `opened ${mp.size} of ${keys.length} evidence pieces; of ${paidN} paid links here: ${pk - onRule} linked by hand${onRule ? `, ${onRule} on the AI's rule after ${spotN} check${spotN === 1 ? "" : "s"} (all matched)` : ""}, ${pr} ruled out${noTie ? ` (${noTie} not linked)` : ""}${paidN - pk - pr ? `, ${paidN - pk - pr} open` : ""}${citing ? `; agreed, citing ${citing}` : ""}${other ? ` (${other} more counted on other alerts)` : ""}; count ${okc ? `right (${okc.typed})` : countLocked(d, a.id, uid) ? "locked" : "not done"}.`,
      rows: [
        `Evidence opened: ${keys.filter((k) => mp.has(k)).map((k) => PIECE_TITLE[k]).join(", ") || "none"}.`,
        ...d.ruleoutRefused.filter((x) => x.alert === a.id && x.by === uid).map((x) => `Tried to rule out ${atMe.links.find((l) => l.key === x.link)?.who ?? x.link} as "${RULEOUT_CODES[x.code as keyof typeof RULEOUT_CODES] ?? x.code}": the records refused it (${x.clash})`),
        ...revs.filter((r) => r.basis === "analyst-fits" && r.verdict === "kept").map((r) => `Linked ${atMe.links.find((l) => l.key === r.link)?.who ?? r.link} against the AI's one-hour rule: "${r.reason}"`),
        ...ruled.map((r) => `Ruled out ${atMe.links.find((l) => l.key === r.link)?.who ?? r.link}${r.code ? ` (${RULEOUT_CODES[r.code as keyof typeof RULEOUT_CODES] ?? r.code})` : ""}: "${r.reason}"`),
        ...(pendNow?.reply ? [`His answer to your last send-back: "${pendNow.reply}"`] : []),
        ...(pendNow ? pendNow.why : []),
      ], flags };
  })();
  const CODE = RULEOUT_CODES as Record<string, string>;
  const factsOf = (key: string) => { const l = traceLinks(a).find((x) => x.key === key); return l ? ruleoutFacts(a, l).map((f) => `${f.label}: ${f.fits ? "the records allow it" : f.says}`) : []; };
  const refusedOf = (key: string) => d.ruleoutRefused.filter((x) => x.alert === a.id && x.link === key).map((x) => CODE[x.code] ?? x.code);
  const outs = lead && pendNow?.blind ? atMe.links.filter((l) => l.paid && !l.alsoOn && l.review?.verdict === "ruled-out")
    .map((l) => ({ key: l.key, who: l.who, paid: inr(l.paid!), conflict: requirements?.conflicts.includes(l.key), explain: needsLinkReason(a, l, l.review!), reason: l.review!.reason, code: CODE[l.review!.code ?? "OTHER"] ?? "Other", facts: factsOf(l.key), refused: refusedOf(l.key) })) : [];
  // The analyst's work: a blind sample of the AI's links and the AI's doubts, in one table; the rest kept on its rule.
  const work = (() => {
    const revs = d.linkReviews.get(a.id);
    const byKey = new Map(atMe.links.map((l) => [l.key, l]));
    const paid = paidHereOf(a);
    const x = crossSample(a, analystId, revs);
    const asWork = (l: (typeof paid)[number]) => {
      const r = revs?.get(l.key);
      const during = Boolean(l.callEnd && l.paidAt && l.paidAt < l.callEnd);
      return { key: l.key, who: l.who, paid: l.paid!, during, mins: l.mins,
        why: aiRuleCheck(a, l).fails.filter((x) => !x.startsWith("Paid ")).map((x) => x.replace(": the records allow it.", ".")), callEnd: l.callEnd ? when(l.callEnd) : "–", paidAt: l.paidAt ? when(l.paidAt) : "–",
        review: r && !hideAi ? { verdict: r.verdict, reason: r.basis === "ai-rules" ? "" : r.reason, by: r.by === me.id ? "You" : first(r.by), blind: r.blind ?? null } : null };
    };
    const doubts = paid.filter((l) => !aiRuleCheck(a, l).pass).map(asWork);
    const sample = x.keys.map((k) => paid.find((l) => l.key === k)).filter((l): l is (typeof paid)[number] => Boolean(l)).map(asWork);
    const restL = paid.filter((l) => aiRuleCheck(a, l).pass && !x.keys.includes(l.key) && !revs?.get(l.key));
    return { doubts, sample, state: { redrawn: x.redrawn, misses: x.misses.map((k) => paid.find((l) => l.key === k)?.who ?? k), passed: x.passed },
      rest: { left: restL.length, locks: restL.reduce((s, l) => s + (byKey.get(l.key)?.stillHere ?? 0), 0), accepted: [...(revs?.values() ?? [])].filter((r) => r.basis === "ai-rules").length } };
  })();
  const workView = (() => {
    const focus = [...work.doubts, ...work.sample].map((l) => l.key);
    const v = traceView(a, focus);
    const here = new Map(atMe.links.map((l) => [l.key, l]));
    // A small map: the SIMs that reached a marked person first, at most 6.
    const hot = new Set(v.edges.filter(([, t]) => focus.includes(t)).map(([f]) => f));
    const sims = [...v.sims].sort((p1, p2) => Number(hot.has(p2.id)) - Number(hot.has(p1.id))).slice(0, 6);
    const paidSub = (n: (typeof v.people)[number]) => { const l = here.get(n.id); return l?.paid ? { ...n, sub: `paid ${inr(l.paid)} · ${l.stillHere ? `still at SDB Bank ${inr(l.stillHere)}` : "all gone"}` } : n; };
    const f = traceView(a, [], true);
    return { full: { ...f, people: f.people.map(paidSub) }, small: { ...v, sims, simsMore: v.simsMore + v.sims.length - sims.length, people: v.people.map(paidSub) } };
  })();
  const ev = alertEvidence(a);
  const unitOf = (x: (typeof ev.sources)[number]) => { const u = x.unit === "entries" ? "switch log entries" : x.unit; return x.total === 1 ? u.replace(/s$/, "") : u; };
  const sourceLine = `${ev.sources.map((x) => x.read === x.total ? `${x.total.toLocaleString("en-IN")} ${unitOf(x)}` : `${x.read} of ${x.total} ${unitOf(x)}`).join(" · ")}${ev.window ? ` (${ev.window.replace(/ \d{4}/g, "")})` : ""}`;
  const notRead = [...ev.sources.filter((x) => x.read < x.total).map((x) => `${x.total - x.read} ${unitOf(x)}`), "other operators' records"].join(" · ");
  const minePieces = myPieces(d, a.id, me.id);
  const problems = t || lead ? [] : ev.exceptions.filter((x) => x.piece !== "checks").map((x) => {
    const pc = ev.pieces.find((q) => q.key === x.piece)!;
    const src = ev.sources.find((q) => q.piece === x.piece);
    return { text: x.text, piece: x.piece, title: pc.title, cols: pc.cols, rows: pc.rows, total: src?.total ?? pc.rows.length, opened: minePieces.has(x.piece) };
  });
  // One table per record: two findings from the call records share it.
  const byPiece = [...new Map(problems.map((x) => [x.piece, { ...x, texts: problems.filter((y) => y.piece === x.piece).map((y) => y.text) }])).values()];
  // When the analyst's count is locked, the shift lead counts it himself.
  const leadCounts = lead && Boolean(pendNow) && countLocked(d, a.id, analystId);
  // Every record behind the alert. The shift lead reads them before his call; the analyst has what he needs above, so
  // they come after his call (unless the AI missed two rows: then he judges the links here first).
  const records = () => <>
      {(() => {
        const mine = myPieces(d, a.id, me.id);
        const people = [...new Set([analystId, ...[...(d.evidenceBy.get(a.id)?.keys() ?? [])]])];
        const counts = (d.telcoCounts.get(a.id) ?? []).filter((c) => c.by === (lead && !leadCounts ? analystId : me.id));
        const ok = counts.find((c) => c.ok);
        const wrong = counts.filter((c) => !c.ok && (!ok || c.at < ok.at)).length;
        return <details className="fold mt-5" id="records" data-testid="all-records" open={(lead && Boolean(pendNow)) || undefined}><summary className="cursor-pointer"><h2 className="inline">The records behind the alert</h2> <span className="fold-hint">· calls, payments, switch log, SIM papers</span></summary><TelcoEvidence alert={a.id} ev={alertEvidence(a)} locked={Boolean(t)} hideExceptions={!lead && !t}
          openAll={lead && !t} opened={Object.fromEntries([...mine.entries()].map(([k, v]) => [k, when(v)]))}
          strip={people.filter((uid) => uid !== me.id).map((uid) => `${first(uid)} ${myPieces(d, a.id, uid).size} of ${keys.length}`)}
          count={{ ok: Boolean(ok), typed: ok?.typed ?? null, wrong, locked: countLocked(d, a.id, me.id), left: Math.max(0, COUNT_TRIES - wrong) }}
          lead={lead && !leadCounts ? { analyst: first(analystId), result: hideAi ? (pendNow ? `${first(analystId)}'s count shows after you record your own call.` : `${first(analystId)}'s count shows when he asks you to sign and you have recorded your own call.`) : ok ? `${first(analystId)} counted ${ok.typed}: it matches the records${wrong ? ` (after ${wrong} wrong tr${wrong === 1 ? "y" : "ies"})` : ""}.` : countLocked(d, a.id, analystId) ? `${first(analystId)}'s count missed ${COUNT_TRIES} times and is locked: check this piece yourself.` : `${first(analystId)} has not counted it yet.` } : null} hideCount /></details>;
      })()}
      {(() => {
        const at = atMe;
        const pend = pendNow;
        const ai = new Set((aiDraftTrace(a.id)?.pins ?? []).map(pinKey)), auto = new Set(autoChecks(a.id).pins.map(pinKey));
        const who = (uid: string) => (uid === me.id ? "you" : userById(uid)?.name.split(" ")[0] ?? uid);
        const view = traceView(a);
        // The graph's people show what the bank can still hold from each one's payment.
        const here = new Map(at.links.map((l) => [l.key, l]));
        const drawn = { ...view, people: view.people.map((n) => { const l = here.get(n.id); return l?.paid ? { ...n, sub: `paid ${inr(l.paid)} · ${l.stillHere ? `still at SDB Bank ${inr(l.stillHere)}` : "all gone"}` } : n; }) };
        return <details className="fold mt-5" id="full-record" data-testid="full-record" open={(lead && Boolean(pendNow)) || work.state.misses.length >= 2 || undefined}><summary className="cursor-pointer"><h2 className="inline">Every link the AI drew</h2> <span className="fold-hint">· to keep or rule out one by one</span></summary><div className="mt-3"><TelcoTrace alert={a.id} device={view.device} simCount={a.sims.length} view={drawn}
          links={at.links.map((l) => ({ ...l, review: l.review && !hideAi ? { verdict: l.review.verdict, reason: l.review.reason, by: who(l.review.by), at: when(l.review.at), code: l.review.code ?? null, recordsDisagree: l.review.recordsDisagree,
            facts: l.paid && l.review.verdict === "ruled-out" && (l.review.code ?? "OTHER") === "OTHER" ? factsOf(l.key) : [], refused: l.review.verdict === "ruled-out" || l.review.putBack ? refusedOf(l.key) : [],
            putBack: Boolean(l.review.putBack), was: l.review.putBack ? (() => { const w = [...d.reviewLog].reverse().find((r) => r.alert === a.id && r.link === l.key && r.verdict === "ruled-out"); return w ? `${who(w.by)} had ruled it out (${CODE[w.code ?? "OTHER"] ?? "Other"}): "${w.reason}".` : null; })() : null } : null }))}
          lead={lead ? { analyst: first(analystId) } : null} codes={RULEOUT_CODES} must={requirements?.links ?? []}
          all={at.all} kept={hideAi ? at.all : at.kept} ruledOut={hideAi ? 0 : at.ruledOut} smallest={hideAi ? null : a.ai.smallest ?? null}
          aiNote={hideAi ? `${at.all.paidLinks} of ${at.all.people} people paid after a call. ${pendNow ? "The AI's view and the analyst's verdicts show after you record your own call." : "The AI's view and the analyst's verdicts show when he asks you to sign and you have recorded your own call."}` : at.aiNote}
          pins={hideAi ? [] : (tr?.pins ?? []).map((x) => ({ label: x.label, source: ai.has(pinKey(x)) ? "AI" : auto.has(pinKey(x)) ? "Automatic" : who(tr!.by) }))}
          locked={t ? "Decided: the trace is locked as the evidence on file." : pend ? (lead ? `Waiting for your sign-off: the trace is frozen as ${first(analystId)} sent it.` : "Waiting for the shift lead's sign-off: the trace is frozen until he signs or sends it back.") : null} /></div></details>;
      })()}
  </>;
  return (
    <div>
      <Link href="/telco" className="link inline-flex items-center gap-1 text-[13.5px]"><ChevronLeft size={15} aria-hidden />All alerts</Link>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3 lg:flex-nowrap">
        <div className="min-w-0">
          <h1>{a.title}</h1>
          <p className="mt-1 mono text-[13px] muted">{a.sub}</p>
        </div>
        <div className="text-left lg:max-w-[420px] lg:shrink-0 lg:text-right">
          <span className="chip chip-phone chip-wrap" title="The rule that raised this alert">{a.rule}</span>
          {shown.paidLinks > 0 && <p className="mt-2" data-testid="holdable-figure"><b className="block text-[30px] leading-none tabular-nums">{inr(shown.here)}</b><span className="text-[12.5px] muted">the bank can still hold for {shown.paidLinks} {shown.paidLinks === 1 ? "person" : "people"}</span></p>}
        </div>
      </div>
      {!hideAi && <p className="mt-2 text-[14px]" data-testid="ai-line"><b>AI suggests:</b> {ACTION_LABEL[a.ai.suggest]}.</p>}
      {a.after && (() => {
        const e = d.telcoByAlert.get(a.after.alert);
        const lk = d.linkOf.get(a.id);
        return <div className="mt-5"><WatchLink alert={a.id} to={a.after.alert} saved={Boolean(tr)}
          earlier={e ? { action: actLabel(e.action, e.ceir), reason: e.reason, by: userById(e.by)?.name ?? e.by, at: e.at, cited: e.cited.length } : null}
          tries={d.links.filter((x) => x.alert === a.id).map((x) => ({ ok: x.ok, why: x.why, at: x.at }))}
          linked={lk ? { why: lk.why, docs: lk.docs.length, towers: lk.towers.length, shops: lk.shops.length } : null} /></div>;
      })()}
      {(() => {
        if (t) return null;
        if (lead) return next ? <p className="mt-4 border-l-[3px] border-[var(--hi)] bg-[var(--surface-2,#f7f8fa)] px-3 py-2 text-[14px]" data-testid="next-step"><b>Next step:</b> {next}</p> : null;
        if (pendNow) return <p className="mt-4 border-l-[3px] border-[var(--hi)] bg-[var(--surface-2,#f7f8fa)] px-3 py-2 text-[14px]" data-testid="waiting-lead">Waiting for the shift lead. Nothing changes on the network until he signs.</p>;
        return null;
      })()}
      <div className="mt-5"><TelcoWork alert={a.id} title={a.title} view={workView.small} full={workView.full} out={hideAi ? [] : atMe.links.filter((l) => l.review?.verdict === "ruled-out").map((l) => l.key)}
        sourceLine={sourceLine} unavailable={notRead} problems={byPiece}
        sample={work.sample} doubts={work.doubts} sampleState={work.state} rest={work.rest} ran={Boolean(tr?.pins.some((x) => x.kind === "police"))} codes={Object.fromEntries(Object.entries(RULEOUT_CODES).filter(([k]) => k !== "NO_TIE"))} readOnly={lead}
        locked={t ? "Decided: the trace is locked as the evidence on file." : pendNow && !lead ? "Waiting for the shift lead's sign-off: the trace is frozen until he signs or sends it back." : null} /></div>
      {(lead || work.state.misses.length >= 2) && records()}
      {(() => {
        const hs = d.handoffs.filter((h) => h.alert === a.id);
        const since = t ? returnsAfter(d, a.id) : [];
        return <>
          {since.map((x) => <p key={x.rid} className="mt-4 text-[14px]" data-testid="since-then"><b>Since then:</b> {outcomeLabel(x.rid, x.outcome)} on <Link className="link" href={`/telco/returns/${x.rid}`}>{x.rid}</Link>, {userById(x.by)?.name ?? x.by}, {when(x.at)}: {x.reason.toLowerCase()}.</p>)}
          {hs.length ? <div className="mt-5"><TelcoHandoffStatus now={d.now} items={hs.flatMap((h) => [...new Set(h.links.map((l) => l.caseId))].map((cid) => ({ caseId: cid, people: h.links.filter((l) => l.caseId === cid).length, due: h.due, at: h.at, reply: h.replies[cid] ?? null })))} /></div> : null}
        </>;
      })()}
      <div className="mt-5" id="decide">
        {(() => {
          const pend = [...d.telcoPending].reverse().find((x) => x.alert === a.id);
          const ran = Boolean(tr?.pins.some((x) => x.kind === "police"));
          const opts = byLadder((chk ?? checkTrace(a.id, [])).actions.filter((x) => a.options.includes(x.action)));
          return <AlertDesk alert={a.id} title={a.title} labels={ACTION_LABEL} barLocal={actLabel("BAR_IMEI", false)} reasons={TREASONS} reasonsFor={TREASONS_FOR}
            ai={hideAi ? { suggest: a.options[0]!, confidence: 0, drivers: [] } : { suggest: a.ai.suggest, confidence: a.ai.confidence, drivers: a.ai.drivers }}
            hurt={a.options.map((o) => ({ action: o, genuine: blasts[o]!.genuine, line: LIGHT_STEPS.includes(o) ? (blasts[o]!.lines[0] ?? "").split(". ")[0]!.replace(/\.$/, "") + "." : blasts[o]!.lines[1] ?? blasts[o]!.lines[0] ?? "", second: blasts[o]!.second, high: highImpact(a, o) }))}
            checks={ran ? autoChecks(a.id).checks : null} rowsLeft={lead || t ? 0 : rowsLeft(d, a, me.id)}
            shown={byPiece.filter((x) => !x.opened).map((x) => x.piece)}
            options={opts.map((x) => {
              if (hideAi) return { action: x.action, ready: true, missing: [] };
              // "Find it" opens the very look-up that is missing.
              const s0 = x.steps[0];
              const find = s0 ? `/telco/work?alert=${a.id}&tool=${s0.tool}&q=${encodeURIComponent(s0.q)}` : undefined;
              if (!ran || !chk) return { action: x.action, ready: x.ready, missing: x.missing, find };
              // The same check the server makes when he records, read before he picks: what rules the step out, what argues against it.
              const c = checkCall(a.id, tr!.pins, x.action, chk.pins.filter((m) => !m.against.includes(x.action)).map((m) => m.key), {});
              const stop = c.problems.find((y) => y.startsWith("The records don't support"));
              return { action: x.action, ready: x.ready, missing: x.missing, find, stops: stop ? stop.replace(/^The records don't support ".*?": /, "") : null, reds: c.against.length };
            })}
            meanings={hideAi ? [] : chk?.pins ?? []} reportable={a.reportable} linked={reportableLinks(d, a).map((l) => ({ msisdn: l.msisdn, name: l.name, caseId: l.caseId }))}
            pending={pend && pend.status === "pending" ? (() => {
              // Before the shift lead records his own call, the analyst's call is not sent to his screen at all.
              const hide = pend.by !== me.id && !pend.blind;
              return { sid: pend.sid, by: userById(pend.by)?.name ?? pend.by, mine: pend.by === me.id, gatewayCalls: !hide && pend.action === "BLOCK_ROUTE" && a.ai.suggest === "SUSPEND_TRUNK" ? a.calls.length : null, action: hide ? "" : actLabel(pend.action, pend.ceir), why: hide ? [] : pend.why, at: when(pend.at), overrules: !hide && pend.why.some((w) => w.startsWith("Overrules")),
                blind: pend.blind ? { action: actLabel(pend.blind.action, pend.blind.ceir ?? pend.ceir), note: pend.blind.note, same: blindSame(pend), differs: blindDiff(pend) } : null, ownReason: lead && Boolean(pend.blind) && ownReason, needs: lead && pend.blind ? needs : [], needLinks: lead && pend.blind ? (requirements?.links ?? []).map((k) => ({ key: k, who: atMe.links.find((l) => l.key === k)?.who ?? k })) : [], outs,
                genuine: lead && pend.blind && pend.action === "BAR_IMEI" && a.kind === "IMEI" ? genuineInBar(a.value).map((g) => g.msisdn) : [] };
            })() : null}
            sentBack={pend && pend.status === "sent-back" ? { by: userById(pend.signedBy ?? "")?.name ?? "", note: pend.signNote ?? "", to: userById(pend.by)?.name ?? pend.by, mine: pend.by === me.id } : null}
            next={nextAlert && !t ? { href: `/telco/${nextAlert.id}`, title: nextAlert.title } : null}
            decided={t ? actLabel(t.action, t.ceir) : null}
            lead={lead} hideAi={hideAi} did={lead && pendNow && !hideAi ? did : null}
            pieces={keys.map((k) => ({ key: k, title: PIECE_TITLE[k], opened: myPieces(d, a.id, me.id).has(k) }))} />;
        })()}
      </div>
      {t && (
        <section className="card mt-5 p-4" data-testid="decision-record">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2>What this call rests on</h2>
            {lead ? <Link className="btn btn-sm" href="/telco">Back to your desk</Link> : nextAlert && <Link href={`/telco/${nextAlert.id}`} className="btn btn-phone btn-sm" data-testid="next-alert">Next alert: {nextAlert.title}</Link>}
          </div>
          {t.record ? (
            <ul className="mt-2 list-disc pl-5 text-[13px]">
              {(() => {
                const rec = t.record!;
                const nm = (uid: string) => (uid === me.id ? "You" : first(uid));
                const A = nm(t.by), L = rec.lead ? nm(rec.lead.by) : "";
                const putBack = Object.values(rec.lead?.verdicts ?? {}).filter((v) => v === "putback").length;
                return <>
                  <li>{A} opened {rec.pieces.length} of {keys.length} evidence pieces and {rec.linksOpened} trace links.</li>
                  <li data-testid="record-links">{rec.paidKept !== undefined ? <>Of {(rec.paidKept ?? 0) + (rec.paidRuledOut ?? 0)} paid links counted here, {A === "You" ? "you" : A} linked {rec.paidKeptOnAiRules ? `${rec.paidKeptByHand} by hand and ${rec.paidKeptOnAiRules} on the AI's rule after ${rec.spotChecked ?? 0} checks` : rec.paidKept} and ruled out {rec.paidRuledOut}{rec.noTie ? ` (${rec.noTie} no tie)` : ""}{putBack ? `; ${L === "You" ? "you" : L} put ${putBack} back` : ""}{rec.otherAlert ? `. ${rec.otherAlert} more are counted on other alerts` : ""}.</> : <>Links judged: {rec.kept} kept, {rec.ruledOut} ruled out.</>}{rec.fastBulk ? " Paid links kept within seconds of opening (flagged to the shift lead)." : ""}</li>
                  {rec.spotChecked ? <li data-testid="record-sample">Blind sample: {rec.spotChecked} link{rec.spotChecked === 1 ? "" : "s"} checked against the raw times before seeing the AI&apos;s answer.</li> : null}
                  {rec.counts.length > 0 && <li>{A === "You" ? "Your" : `${A}'s`} count: {rec.counts.some((c) => c.ok) ? `right${rec.counts.length > 1 ? ` after ${rec.counts.length - 1} wrong tr${rec.counts.length === 2 ? "y" : "ies"}` : " first time"}` : rec.countLocked ? `locked after ${COUNT_TRIES} wrong tries` : "not done"}.</li>}
                  <li data-testid="review-fingerprint">Review fingerprint <code>{rec.reviews}</code> · {reviewsHash(d, a.id) === rec.reviews ? "Fingerprint matches" : "Fingerprint differs from current reviews"}</li>
                  {rec.lead && <li>Signed by {userById(rec.lead.by)?.name} at {when(d.telcoPending.find(x => x.alert === a.id && x.status === "signed")?.signedAt ?? t.at)}. {rec.lead.opened?.map(o =>
                    <span key={o.piece} className="block">{PIECE_TITLE[o.piece as keyof typeof PIECE_TITLE]} · {when(o.at)} · {o.before ? "before" : "after"} the blind call</span>)}</li>}
                  {rec.reply && <li>Answer to the shift lead&apos;s send-back: &ldquo;{rec.reply}&rdquo;</li>}
                  {rec.lead ? <li data-testid="record-lead">{L} made {L === "You" ? "your" : "his"} own call first: {rec.lead.action in ACTION_LABEL ? actLabel(rec.lead.action as keyof typeof ACTION_LABEL, rec.lead.ceir ?? (rec.lead.same ? t.ceir : undefined)) : rec.lead.action} ({rec.lead.same ? `same as ${A === "You" ? "yours" : `${A}'s`}` : `different from ${A === "You" ? "yours" : `${A}'s`}`}), resting on {rec.lead.piece ? PIECE_TITLE[rec.lead.piece as keyof typeof PIECE_TITLE] ?? rec.lead.piece : "no piece"}: &ldquo;{rec.lead.note}&rdquo;. {L} opened {rec.lead.pieces.length} pieces and {rec.lead.linksOpened} links, then signed{rec.lead.countLocked ? `; ${L === "You" ? "your" : "his"} own count also missed ${COUNT_TRIES} times (compliance was told)` : rec.lead.counted ? ` after counting it ${L === "You" ? "yourself" : "himself"}` : ""}.</li>
                    : <li>{t.second ? `Signed by ${t.second}.` : "Made alone: the shift lead may spot-check it."}</li>}
                  {rec.lead?.verdicts && Object.keys(rec.lead.verdicts).length > 0 && <li data-testid="record-verdicts">{L === "You" ? "Your" : `${L}'s`} verdict on the links {A === "You" ? "you" : A} ruled out: {Object.entries(rec.lead.verdicts).map(([k, v]) => `${atMe.links.find((l) => l.key === k)?.who ?? k} ${v === "putback" ? "put back (the bank was told)" : "agreed"}${rec.linkReasons?.[k] ? ` — ${rec.linkReasons[k]}` : ""}`).join("; ")}.</li>}
                  {rec.leadNote && <li>{L} signed it with: &ldquo;{rec.leadNote}&rdquo;</li>}
                  {(rec.refused?.length ?? 0) > 0 && <li data-testid="record-refused">Rule-out reasons the records refused first: {rec.refused!.map((r) => `${atMe.links.find((l) => l.key === r.link)?.who ?? r.link} (${(CODE[r.code] ?? r.code).replace(/ \(.*\)$/, "")})`).join("; ")}.</li>}
                </>;
              })()}
              <li>The record keeps a fingerprint of every link verdict, the shift lead&apos;s included.</li>
            </ul>
          ) : <p className="mt-2 text-[13px] muted">Decided before the record kept this detail.</p>}
        </section>
      )}
      {!(lead || work.state.misses.length >= 2) && records()}
      {d.ruleoutReviews.filter((r) => r.alert === a.id).map((r) => (
        <div className="mt-5" key={r.rid}><RuleoutPanel rid={r.rid} lead={lead} by={first(r.by)} at={when(r.at)}
          links={r.links.map((k) => { const l = atMe.links.find((x) => x.key === k); const rv = d.linkReviews.get(a.id)?.get(k);
            return { key: k, who: l?.who ?? k, paid: l?.paid ?? 0, opened: Boolean(l?.opened), explain: !!l && needsLinkReason(a, l, rv), reason: rv?.reason ?? "", code: rv?.code ? RULEOUT_CODES[rv.code as keyof typeof RULEOUT_CODES] ?? rv.code : "" }; })}
          done={r.done ? { verdict: r.done.verdict, note: r.done.note, by: first(r.done.by), at: when(r.done.at) } : null} /></div>
      ))}
      {t && (() => {
        const { byImei, byNumber } = I();
        const mine = (a.kind === "IMEI" ? byImei.get(a.value) : byNumber.get(tnorm(a.value))) ?? [];
        const after = mine.filter((c) => c.at > t.at && c.at <= d.now);
        const st = callRecords(a.value, null, null).stats;
        const cut = ["BAR_IMEI", "BLOCK_ROUTE", "SUSPEND_TRUNK", "DISCONNECT"].includes(t.action);
        const follow = alerts().filter((x) => x.after?.alert === a.id && alertShown(x, d.telcoByAlert)).map((x) => ({ id: x.id, title: x.title, rule: x.rule, decided: d.telcoByAlert.get(x.id) ? actLabel(d.telcoByAlert.get(x.id)!.action, d.telcoByAlert.get(x.id)!.ceir) : null }));
        return <div className="mt-5"><TelcoAfter lead={lead} action={actLabel(t.action, t.ceir)} cut={cut} reverify={t.action === "REVERIFY"} ago={when(t.at)} since={{ calls: after.length, last: after.length ? ago(after.at(-1)!.at, d.now) : null }}
          before={{ calls: mine.filter((c) => c.at <= t.at).length, perDay: st.perDay }} follow={follow}
          recheck={cut ? (() => {
            const due = rechecksDue(d).find((x) => x.t.tid === t.tid);
            const done = [...d.rechecks].reverse().find((x) => x.tid === t.tid && x.outcome !== "extended");
            return { tid: t.tid, due: due ? when(due.due) : "", overdue: Boolean(due && due.due < d.now), canAct: !lead,
              done: done ? `${done.outcome === "stopped" ? "the calls stopped" : "they came back"}, recorded by ${first(done.by)} ${ago(done.at, d.now)}.${done.note ? ` ${done.note}` : ""}` : null };
          })() : null} /></div>;
      })()}
      <details className="fold mt-5" open={Boolean(more) || Boolean(t)} data-testid="investigate">
        <summary>More tools <span className="fold-hint">· look up any number, handset or shop yourself</span></summary>
      <div className="mt-3">
        {hideAi ? <p className="text-[13px] muted" data-testid="tools-hidden">The workbench shows the AI&apos;s suggestion and the analyst&apos;s pins: it opens {pendNow ? "after you record your own call" : "when the analyst asks you to sign and you have recorded your own call"}.</p> : <NumberTrace lead={lead}
          a={a} view={traceView(a)} labels={ACTION_LABEL} now={d.now} trace={trace} packetAt={d.packets.get(a.id) ?? null}
          groups={groups} groupLog={groupLog} shops={shops} groupLabels={GROUP_LABEL}
          done={t ? { action: actLabel(t.action, t.ceir), agreed: t.agreed, lighter: Boolean(t.lighter), reason: t.reason, note: t.note, by: userById(t.by)?.name ?? t.by, at: t.at, reported: t.reported, second: t.second } : null}
        />}
      </div>
      </details>
      {t && tr && chk && REPORTED.includes(t.action) && (() => {
        const sd = d.drafts.get(a.id);
        if (lead && !sd) return <section className="card mt-5 p-4"><h2>DoT report</h2><p>Imran signs this report.</p></section>;
        return <div className="mt-5"><DraftPanel alert={a.id} lines={dotDraft(a.id, t, tr.pins)} pins={chk.pins.map((m) => ({ key: m.key, kind: m.kind, label: m.label }))}
          signed={sd ? { ...sd, by: userById(sd.by)?.name ?? sd.by } : null} /></div>;
      })()}
    </div>
  );
}
