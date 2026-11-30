import { NextResponse } from "next/server";
import { buildEvidencePack } from "@scalpel/engine";
import { desk } from "@/lib/server/desk";
import { W } from "@/lib/server/world";

export const dynamic = "force-dynamic";

/** A sample evidence file for the Verify page: CASE-001 as it stands in this (fictional) demo. Read only. */
export async function GET() {
  const d = await desk();
  const pack = await buildEvidencePack("CASE-001", d.chain, d.now, { name: W.bank.name, system: "Scalpel demo (simulation)" });
  return NextResponse.json(pack, { headers: { "cache-control": "no-store" } });
}
