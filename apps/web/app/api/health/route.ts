/**
 * For uptime monitors: "is the site up?". By default it never touches the database, so a monitor pinging every few
 * minutes doesn't keep Neon awake and spend the free plan's compute hours. Add ?db=1 to also check the database
 * (one tiny query). Says nothing secret: no addresses, versions or settings.
 */
import { NextResponse } from "next/server";
import { store } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const withDb = new URL(req.url).searchParams.get("db") === "1";
  if (!withDb) return NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  const t0 = Date.now();
  try {
    const s = await store();
    await s.version();
    return NextResponse.json({ ok: true, db: s.kind === "postgres" ? "up" : "memory", ms: Date.now() - t0 }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false, db: "down" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
