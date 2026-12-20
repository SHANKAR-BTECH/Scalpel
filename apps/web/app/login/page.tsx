import { Stagger } from "@/components/Stagger";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { loginAs } from "@/app/actions";
import { USERS } from "@/lib/users";
import { redirect } from "next/navigation";
import { adminLocked, currentUser } from "@/lib/server/auth";

const ORGS = ["SDB Bank", "Telco-A", "Scalpel"];

export default async function Login({ searchParams }: { searchParams: Promise<{ denied?: string; code?: string }> }) {
  // A signed-in victim never sees the staff sign-in list.
  if ((await currentUser())?.role === "victim") redirect("/victim");
  const { denied, code } = await searchParams;
  const locked = adminLocked();
  return (
    <div className="mx-auto max-w-[880px]">
      <h1>Who are you today?</h1>
      <p className="mt-2 max-w-[640px] muted">Each person sees only their own work.</p>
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
                    {u.role === "admin" && locked && <input type="password" name="code" required autoComplete="off" aria-label="Admin passcode" placeholder="Admin passcode" className="input w-auto py-1.5" data-testid="admin-code" />}
                    <button className="btn btn-sm" data-testid={`login-${u.id}`}>Sign in as {u.name.split(" ")[0]}</button>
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
