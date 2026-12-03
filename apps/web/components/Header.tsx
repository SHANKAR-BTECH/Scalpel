/** Top bar: the Scalpel mark, the pages this person can use, the demo clock, the bell and who is signed in. */
import Link from "next/link";
import { currentUser, holderRef } from "@/lib/server/auth";
import { desk } from "@/lib/server/desk";
import { store } from "@/lib/server/store";
import { alerts, alertShown } from "@/lib/server/telco";
import { returnItems, returnShown } from "@/lib/server/returns";
import { leaRequests } from "@/lib/server/lea";
import { logout } from "@/app/actions";
import { LiveBell } from "./Live";
import { NavLinks } from "./NavLinks";
import { StaffSignIn } from "./StaffSignIn";
import { when } from "@/lib/format";
import type { Role } from "@/lib/users";

const LINKS: Record<Role | "public", { href: string; label: string }[]> = {
  officer: [{ href: "/inbox", label: "Inbox" }, { href: "/mules", label: "Mules" }, { href: "/holds", label: "Holds" }],
  supervisor: [{ href: "/approvals", label: "Approvals" }, { href: "/holds", label: "Holds" }, { href: "/inbox", label: "Inbox" }, { href: "/mules", label: "Mules" }],
  auditor: [{ href: "/assure", label: "Assure" }, { href: "/mules", label: "Mules" }, { href: "/holds", label: "Holds" }],
  telco: [{ href: "/telco", label: "Alerts" }, { href: "/telco/work", label: "Workbench" }, { href: "/telco/police", label: "Police requests" }],
  admin: [{ href: "/admin", label: "Admin" }],
  victim: [{ href: "/victim", label: "My complaint" }],
  public: [{ href: "/portal", label: "Account holder" }, { href: "/verify", label: "Verify a file" }],
};

export async function Header() {
  const u = await currentUser();
  const ref = await holderRef();
  const d = u && u.role !== "victim" ? await desk() : null;
  const s = await store();
  const badge: Record<string, number> = {};
  if (d && u?.role === "supervisor") badge["/approvals"] = d.proposals.filter((p) => p.status === "pending").length + d.decisions.filter((x) => x.open && x.needsSignoff && !x.signoff && !x.pid).length;
  if (d && u?.role === "telco") {
    // The same count as the "need you" line on /telco: alerts not yet decided or waiting on a sign-off, open bank
    // requests, numbers coming back, and calls another analyst asked this person to sign.
    const waiting = new Set(d.telcoPending.filter((x) => x.status === "pending").map((x) => x.alert));
    badge["/telco"] = d.asks.filter((a) => !a.done).length + alerts().filter((a) => alertShown(a, d.telcoByAlert) && !d.telcoByAlert.has(a.id) && !waiting.has(a.id)).length
      + returnItems().filter((r) => returnShown(r, d.telcoByAlert) && !d.returnByItem.has(r.id)).length + d.telcoPending.filter((x) => x.status === "pending" && x.by !== u.id).length;
  }
  if (d && u?.role === "telco") badge["/telco/police"] = leaRequests().filter((r) => !d.leaByReq.has(r.id)).length;
  // The shift lead's desk is his sign-offs: the badge counts only what waits for his signature.
  const lead = u?.id === "ravi";
  if (d && lead) badge["/telco"] = d.telcoPending.filter((x) => x.status === "pending" && x.by !== u!.id).length;
  const links = (u ? (lead ? [{ href: "/telco", label: "Sign-offs" }, ...LINKS.telco.filter((l) => l.href !== "/telco")] : LINKS[u.role]) : LINKS.public).map((l) => ({ ...l, badge: badge[l.href] ?? 0 }));
  return (
    <header className="topbar sticky top-0 z-40 no-print">
      <div className="mx-auto flex w-full max-w-[1760px] flex-wrap items-center gap-x-8 gap-y-1 px-4 py-2.5 sm:px-6 lg:px-10">
        <Link href={u ? u.home : "/"} className="flex items-center gap-2" aria-label="Scalpel home">
          <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden><rect width="32" height="32" fill="#0d0d0d" /><path d="M8 22 L22 8 L24 10 L12 22 Z" fill="var(--hi)" /></svg>
          <span className="title text-[15px]">Scalpel</span>
        </Link>
        <span className="demo-tag -ml-5" title="Fictional people, banks and numbers. Not legal advice." data-testid="demo-tag">Demo</span>
        <NavLinks links={links} />
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2.5">
          {d && <span className="hidden items-center gap-1.5 text-[12.5px] muted md:flex" title="Demo clock" data-testid="demo-clock"><span className="live-dot" />{when(d.now)}</span>}
          {s.kind === "memory" && u?.role === "admin" && <span className="chip chip-warn">Memory store</span>}
          {(u || !ref) && <LiveBell signedIn={Boolean(u)} />}
          {u ? (
            <form action={logout} className="flex items-center gap-2">
              <span className="hidden text-right leading-tight sm:block"><span className="block text-[13px] font-semibold">{u.name}</span><span className="block text-[11.5px] muted">{u.title} · {u.org}</span></span>
              <button className="btn btn-ghost btn-sm" data-testid="sign-out">Sign out</button>
            </form>
          ) : ref ? (
            <div className="flex items-center gap-2" data-testid="holder-bar">
              <LiveBell signedIn />
              <Link href="/portal/status" className="btn btn-sm whitespace-nowrap" data-testid="my-hold">My hold<span className="mono hidden sm:inline"> {ref}</span></Link>
              <form action={logout}><button className="btn btn-ghost btn-sm whitespace-nowrap" data-testid="holder-logout">Log out</button></form>
            </div>
          ) : (
            <StaffSignIn />
          )}
        </div>
      </div>
    </header>
  );
}
