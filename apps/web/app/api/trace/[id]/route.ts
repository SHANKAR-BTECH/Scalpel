/** Runs the rules engine's money trace for one case right now, on the payments the officer confirmed and minus
 *  any money move she ruled "not scam money", and reports what it found, hop by hop. `ms` is the engine's real time. */
import { NextResponse } from "next/server";
import { currentUser } from "@/lib/server/auth";
import { caseById } from "@/lib/server/world";
import { desk } from "@/lib/server/desk";
import { liveCase } from "@/lib/server/live";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  if (!u || !["officer", "supervisor"].includes(u.role)) return NextResponse.json({ error: "Sign in as the fraud officer." }, { status: 401 });
  const c = caseById((await params).id);
  if (!c) return NextResponse.json({ error: "No such case." }, { status: 404 });
  const d = await desk();
  const t = d.trails.get(c.id);
  const intake = d.intakes.get(c.id);
  const lv = liveCase(c.id, t?.leftOut ?? intake?.leftOut ?? [], t?.cuts ?? []);
  if (!lv) return NextResponse.json({ error: "No such case." }, { status: 404 });
  const hops = new Map<number, { accounts: number; money: number }>();
  for (const id of lv.view.accounts) {
    const money = lv.view.shareOf[id] ?? 0;
    if (money <= 0) continue;
    const h = Math.min(4, Math.max(1, lv.views.get(id)?.hop ?? 1));
    const x = hops.get(h) ?? { accounts: 0, money: 0 };
    x.accounts++; x.money += money;
    hops.set(h, x);
  }
  return NextResponse.json({
    ms: lv.stats.ms, txnsRead: lv.stats.txnsRead, flows: lv.stats.moves, payments: lv.stats.payments, cleared: lv.stats.cleared,
    hops: [...hops.entries()].sort((a, b) => a[0] - b[0]).map(([h, x]) => ({ hop: h, ...x })),
    movedOut: lv.view.movedOut, catchable: lv.view.catchable,
  });
}
