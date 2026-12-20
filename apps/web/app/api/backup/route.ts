/**
 * The admin's backup file: every table (the case record, the bell, the clock, History, security events) as one JSON
 * file. Restore it with `node scripts/restore.mjs <file>` (see docs/RUNBOOK.md). Admin only; all data is fictional.
 */
import { NextResponse } from "next/server";
import { currentUser } from "@/lib/server/auth";
import { store } from "@/lib/server/store";
import { log } from "@/lib/server/log";

export const dynamic = "force-dynamic";

export async function GET() {
  const u = await currentUser();
  if (!u || u.role !== "admin") return new NextResponse("Sign in as the admin.", { status: 403 });
  const b = await (await store()).exportAll();
  log("info", "backup_exported", { who: u.id, rows: b.audit.length });
  const day = new Date(b.at + 19_800_000).toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(b), {
    headers: { "content-type": "application/json", "content-disposition": `attachment; filename="scalpel-backup-${day}.json"`, "cache-control": "no-store" },
  });
}
