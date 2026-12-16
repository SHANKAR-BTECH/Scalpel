/** Every likely mule account across all cases, with the mule-score model's reasons and who it passed money to. */
import { count, inrShort } from "@/lib/format";
import { requireUser } from "@/lib/server/auth";
import { desk } from "@/lib/server/desk";
import { model, holderName, exitLabel, W, GATEWAY } from "@/lib/server/world";
import { muleClues, clueClashes } from "@/lib/server/judge";
import { MuleBoard, type MuleRow, type Link as Flow } from "@/components/MuleBoard";
import { CountUp } from "@/components/CountUp";
import { How } from "@/components/How";
import { allHere, fairAccount, accountHere } from "@/lib/server/money";
import { ROLE_LABEL } from "@/lib/server/desk";
import { inr, shownDiff } from "@/lib/format";

const SIGN: Record<string, string> = {
  ACCOUNT_AGE_LT_30D: "new account", DWELL_LT_15M: "money leaves within 15 min", CALL_FORWARDING_ACTIVE: "call forwarding on", FRI_VERY_HIGH: "DoT fraud-risk very high",
  SIM_SWAP_LT_72H: "SIM swapped recently", MNRL_LISTED: "on revoked list", KYC_CHANGED_LT_30D: "KYC details changed this month", GE3_CASE_LINKED_SENDERS: "3+ reporting victims paid in", SIMBOX_ROUTE: "phone on a SIM-box route",
};

export default async function Mules() {
  const me = await requireUser("officer", "supervisor", "auditor");
  const m = model();
  const d = await desk();
  const rows: MuleRow[] = [];
  // A return above an account's fair share (a hold sized with a mule call) leaves the case's "still here" too.
  const over = new Map<string, number>();
  for (const c of m.cases) {
    const name = (id: string, exit: boolean): { label: string; kind: Flow["kind"] } => {
      if (exit) return { label: exitLabel(id), kind: "exit" };
      if (id.startsWith("V:")) return { label: m.victimById.get(id.slice(2))?.name ?? "Victim", kind: "victim" };
      const v = m.accounts.get(id);
      return { label: v ? holderName(v.a) : id, kind: v?.role === "mule" ? "mule" : "account" };
    };
    const devices = c.rigs.map((r) => {
      const rig = W.rigs.find((x) => x.id === r);
      return rig ? `${rig.kind === "simbox" ? "SIM box" : "Handset"} ${rig.imei.slice(-4)}` : r === GATEWAY.id ? "Internet calling line (GW-1)" : `SIM ${r.slice(-5)}`;
    });
    const calls = d.trails.get(c.id)?.calls ?? {};
    for (const id of c.accounts) {
      // The same fair-share figure as the case page (lib/server/money.ts), on her confirmed payments and ruled-out arrows.
      const v = fairAccount(d, c.id, id);
      if (m.accounts.get(id)!.role !== "mule" || !v.a.score) continue;
      const call = calls[id];
      // Money returned to victims from this account's hold has left it: never "still here".
      const net = accountHere(d, c.id, id);
      if (net.over) over.set(`${c.id}:${id}`, net.over);
      const ins = c.edges.filter((e) => e.to === id).sort((a, b) => b.amount - a.amount).slice(0, 5).map((e) => ({ ...name(e.from, false), amount: e.amount }));
      const outs = c.edges.filter((e) => e.from === id).sort((a, b) => b.amount - a.amount).slice(0, 5).map((e) => ({ ...name(e.to, e.exit), amount: e.amount }));
      rows.push({
        id, name: holderName(v.a), caseId: c.id, scamType: c.scamType, layer: v.hop ?? 1, score: v.a.score.muleScore, reasons: muleClues(v, W.now).slice(0, 3),
        traced: net.traced, received: v.received, balance: v.balance, type: v.a.type, city: v.a.holder.city,
        phone: v.phone?.msisdn ?? null, signs: v.a.signals.map((s) => SIGN[s]).filter(Boolean) as string[], devices,
        status: d.holdByAccount.has(id) ? "held" : d.pendingByAccount.has(id) ? "pending" : net.returned ? "returned" : null, ins, outs,
        call: call ? { label: ROLE_LABEL[call.role], hold: call.amount } : null,
        // Mule calls (hers on this account, or on accounts upstream) move the figure the hold is sized on: shown beside the fair share.
        withCall: net.withCall !== net.traced ? net.withCall : null, upstream: call?.role !== "mule",
      });
    }
  }
  rows.sort((a, b) => b.traced - a.traced);
  // Score bands: 80/100 and up reads as rented out; between 50 and 80 the model is unsure, so those accounts are
  // listed apart, for the officer's own call, never under "rented out". A clue its statement disproves does the same.
  const unsure = rows.filter((r) => r.score < 0.8 || clueClashes(m.accounts.get(r.id)!).length > 0);
  const sure = rows.filter((r) => !unsure.includes(r));
  rows.length = 0; rows.push(...sure);
  const still = Math.max(0, rows.reduce((s, r) => s + r.traced - (over.get(`${r.caseId}:${r.id}`) ?? 0), 0));
  const through = rows.reduce((s, r) => s + r.received, 0);
  const cases = new Set(rows.map((r) => r.caseId)).size;
  const all = allHere(d);
  const lost = m.cases.reduce((s, c) => s + c.reported, 0);
  return (
    <div>
      <h1>{count(rows.length, "accounts")} that look rented out to pass scam money</h1>
      <p className="mt-1 max-w-[860px] muted">Accounts that score 80/100 or more on the mule-score model, across every case, where no clue disagrees with the account&apos;s own statement. What the model adds is its reasons, which you check against the statement; at ranking which money to hold first it only just beats a simple rule (amount times how fast money moves). Victims&apos; money still at this bank in all accounts is {inrShort(all)}; the other {inrShort(Math.max(0, all - still))} sits in accounts that don&apos;t look rented out.</p>
      <div className="card stats mt-4">
        <div className="stat"><p className="label">Likely mule accounts</p><p className="money text-[24px]"><CountUp value={rows.length} /></p></div>
        <div className="stat"><p className="label">Victims&apos; money received, every hop</p><p className="money text-[24px]"><CountUp value={through} format="inrShort" /></p><p className="text-[12px] muted" data-testid="through-note"><How v="Counted at each account" how={`Money that passed through 3 of these accounts is counted 3 times. Victims lost ${inrShort(lost)} in all.`} /></p></div>
        <div className="stat"><p className="label">Still sitting in these {rows.length}</p><p className="money text-[24px] text-[var(--accent)]"><CountUp value={still} format="inrShort" /></p></div>
        <div className="stat"><p className="label">Cases they appear in</p><p className="money text-[24px]"><CountUp value={cases} /></p></div>
      </div>
      <div className="mt-5"><MuleBoard rows={rows} auditor={me.role === "auditor"} /></div>
      {unsure.length > 0 && (
        <section className="card mt-6 p-4" data-testid="mules-unsure">
          <h2>{count(unsure.length, "accounts")} the model is unsure about</h2>
          <p className="mt-1 text-[13px] muted">Scored between 50 and 80, or a model clue disagrees with the account&apos;s own statement. The officer makes the call on each one from the statement.</p>
          <ul className="mt-2 space-y-1.5 text-[13.5px]">
            {unsure.map((r) => {
              const clash = clueClashes(m.accounts.get(r.id)!)[0];
              return <li key={r.id} data-testid="mule-unsure"><b>{r.name}</b> <span className="muted">· {r.caseId} · {Math.round(r.score * 100)}/100 · {inr(r.traced)}{r.withCall != null && r.withCall !== r.traced ? <span data-testid="mule-call"> {r.withCall > r.traced ? "+" : "−"} {inr(Math.abs(shownDiff(r.withCall, r.traced)))} {r.upstream ? "from mule calls upstream" : "from the mule call"}</span> : " still here"}</span>{r.status === "held" ? <span className="chip chip-blue ml-1">Held</span> : r.status === "pending" ? <span className="chip chip-warn ml-1">Waiting</span> : r.status === "returned" ? <span className="chip chip-good ml-1">Returned</span> : null}{clash && <span className="block text-[12.5px]"><s className="muted">Model read: {clash.clue.charAt(0).toLowerCase()}{clash.clue.slice(1)}</s> <span className="text-[var(--warn)]">{clash.fact}</span></span>}</li>;
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
