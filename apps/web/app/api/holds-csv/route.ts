import { NextResponse } from "next/server";
import { currentUser } from "@/lib/server/auth";
import { desk } from "@/lib/server/desk";
import { holdBasis } from "@/lib/server/money";

export const dynamic = "force-dynamic";

export async function GET() {
  const u = await currentUser();
  if (!u || !["auditor", "supervisor"].includes(u.role)) return new NextResponse("Sign in as compliance.", { status: 403 });
  const d = await desk();
  // traced_inr is the figure the hold was sized on (the same basis as the proof and Meera's ratio).
  const head = "hold_ref,case,account,amount_inr,traced_inr,placed_at_ist,state,deadline_missed";
  const lines = d.holds.map((h) => [h.ref, h.caseId, h.hold.account, (h.hold.amount / 100).toFixed(2), (holdBasis(d, h.caseId, h.hold.account).traced / 100).toFixed(2),
    new Date(h.hold.events[0]!.at + 19_800_000).toISOString().slice(0, 16).replace("T", " "), h.returned ? "RETURNED" : h.hold.state, h.clocks.some((c) => c.state === "EXPIRED" || c.state === "SATISFIED_LATE") ? "yes" : "no"].join(","));
  return new NextResponse(["# SIMULATION – NOT AN OFFICIAL ORDER", head, ...lines].join("\n") + "\n", { headers: { "content-type": "text/csv", "content-disposition": 'attachment; filename="scalpel-holds.csv"' } });
}
