import { Stagger } from "@/components/Stagger";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { loginAs } from "@/app/actions";
import { SignInButton } from "@/components/SignInButton";
import { USERS } from "@/lib/users";
import { redirect } from "next/navigation";
import { adminLocked, currentUser } from "@/lib/server/auth";
import { desk } from "@/lib/server/desk";
import { model } from "@/lib/server/world";
import { caseLeft } from "@/lib/server/money";
import { caseProof } from "@/lib/server/proof";
import { alerts, alertShown } from "@/lib/server/telco";
import { count } from "@/lib/format";

const ORGS = ["SDB Bank", "Telco-A", "Scalpel"];

/** What waits for each person right now, or who has to act first. */
async function waiting(): Promise<Record<string, string>> {
  const d = await desk();
  const cases = model().cases.filter((c) => (caseLeft(d, c.id)?.toDecide ?? 0) >= 100).length;
  const holds = d.proposals.filter((p) => p.status === "pending").length + d.decisions.filter((x) => x.open && x.needsSignoff && !x.signoff && !x.pid).length;
  const proofs = model().cases.filter((c) => d.holds.some((h) => h.caseId === c.id && h.hold.state === "ACTIVE") && d.proofSigned.get(c.id)?.hash !== caseProof(d, c.id)?.hash).length;
  const asked = d.telcoPending.filter((x) => x.status === "pending");
  const open = alerts().filter((a) => alertShown(a, d.telcoByAlert) && !d.telcoByAlert.has(a.id) && !asked.some((x) => x.alert === a.id)).length;
  return {
    priya: cases ? `${count(cases, "cases")} to work` : "Every case is decided",
    vikram: holds ? `${count(holds, "items")} waiting` : "Nothing until Priya sends a plan",
    meera: proofs ? `${count(proofs, "proofs")} to sign` : d.holds.length ? "Nothing to sign right now" : "Nothing until Vikram approves a hold",
    imran: open ? `${count(open, "alerts")} to decide` : "No open alerts",
    ravi: asked.length ? `${count(asked.length, "calls")} to sign` : "Nothing until Imran asks",
  };
}

export default async function Login({ searchParams }: { searchParams: Promise<{ denied?: string; code?: string }> }) {
  // A signed-in victim never sees the staff sign-in list.
  if ((await currentUser())?.role === "victim") redirect("/victim");
  const { denied, code } = await searchParams;
  const locked = adminLocked();
  const now = await waiting();
  return (
    <div className="mx-auto max-w-[880px]">
      <h1>Who are you today?</h1>
      <p className="mt-2 max-w-[640px] muted">Banks freeze whole accounts to stop stolen money. Scalpel helps this team hold only what was stolen, and block the scam phones behind it. Each person sees only their own work, in this order.</p>
      {denied && <p className="mt-3 chip chip-warn">That page is for another role. Sign in as the right person.</p>}
      {code && <p className="mt-3 chip chip-bad" data-testid="admin-code-wrong">Wrong admin passcode.</p>}
      <div className="mt-6 space-y-6">
        {ORGS.map((org) => (
          <section key={org}>
            <h2 className="label">{org}</h2>
            <Stagger as="ul" className="card board mt-2">
              {USERS.filter((u) => u.org === org).map((u) => (
                <li key={u.id} className="board-row">
                  <form action={loginAs} className="flex flex-wrap items-center gap-4 px-4 py-3.5">
                    <input type="hidden" name="user" value={u.id} />
                    <span className="mono grid h-10 w-10 shrink-0 place-items-center border border-[#0d0d0d] text-[13px] font-medium">{u.name.split(" ").map((x) => x[0]).join("")}</span>
                    <span className="min-w-[220px] flex-1 leading-snug">
                      <span className="block font-semibold">{u.name} <span className="font-normal muted">· {u.title}</span></span>
                      <span className="block text-[13.5px] muted">{u.can.join(". ")}.</span>
                    </span>
                    {now[u.id] && <span className={`chip ${/^\d/.test(now[u.id]!) ? "chip-warn" : "chip-grey"} whitespace-normal`} data-testid={`waiting-${u.id}`}>{now[u.id]}</span>}
                    {u.role === "admin" && locked && <input type="password" name="code" required autoComplete="off" aria-label="Admin passcode" placeholder="Admin passcode" className="input w-auto py-1.5" data-testid="admin-code" />}
                    <SignInButton id={u.id} first={u.name.split(" ")[0]!} />
                  </form>
                </li>
              ))}
            </Stagger>
          </section>
        ))}
        <Link href="/portal" className="sheet flex items-center gap-4 px-4 py-3.5 transition-colors hover:bg-white/80">
          <span className="flex-1"><span className="block font-semibold">Account holder</span><span className="block text-[13.5px] muted">Money on hold? Sign in with the reference from your SMS and the last 4 digits of your phone.</span></span>
          <ArrowRight size={18} className="text-[var(--muted)]" aria-hidden />
        </Link>
        <Link href="/victim" className="sheet flex items-center gap-4 px-4 py-3.5 transition-colors hover:bg-white/80" data-testid="victim-entry">
          <span className="flex-1"><span className="block font-semibold">Fraud victim</span><span className="block text-[13.5px] muted">Follow your complaint with its complaint and acknowledgement numbers.</span></span>
          <ArrowRight size={18} className="text-[var(--muted)]" aria-hidden />
        </Link>
      </div>
    </div>
  );
}
