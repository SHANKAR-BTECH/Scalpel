import { NextResponse } from "next/server";
import { buildEvidencePack } from "@scalpel/engine";
import { currentUser } from "@/lib/server/auth";
import { desk } from "@/lib/server/desk";
import { W } from "@/lib/server/world";

export const dynamic = "force-dynamic";

/** A sample evidence file for the Verify page: a case as it stands in this (fictional) demo. Read only. */
export async function GET() {
  if ((await currentUser())?.role === "victim") return new Response(null, { status: 403 });
  const d = await desk();
  // CASE-001, or the busiest case while CASE-001 has too few records to show a removed one being caught.
  const n = (c: string) => d.chain.filter((e) => e.caseId === c).length;
  const cases = [...new Set(d.chain.map((e) => e.caseId))].filter((c) => c.startsWith("CASE-"));
  const pick = n("CASE-001") >= 3 ? "CASE-001" : cases.sort((a, b) => n(b) - n(a))[0] ?? "CASE-001";
  const pack = await buildEvidencePack(pick, d.chain, d.now, { name: W.bank.name, system: "Scalpel demo (simulation)" });
  return NextResponse.json(pack, { headers: { "cache-control": "no-store" } });
}
