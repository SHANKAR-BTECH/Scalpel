/** Test helper: settle a case's intake the way the officer would, then start the trace. */
import { saveIntake, runTrace } from "@/lib/server/desk";
import { intakeChecks } from "@/lib/server/live";
import type { User } from "@/lib/users";

export function intakeAnswers(caseId: string) {
  return Object.fromEntries(intakeChecks(caseId).filter((k) => !k.ok && k.choices.length)
    .map((k) => [k.id, { choice: k.kind === "repeat" ? "leave" : "bank", note: "Checked against the bank's record" }]));
}
export async function traceIt(u: User, caseId: string) {
  await saveIntake(u, caseId, intakeAnswers(caseId));
  return runTrace(u, caseId);
}

/** Test helper: sign every account the way the officer would (Scalpel's read where it has one, else "innocent
 *  receiver"), re-signing any figure another call moved. Returns the accounts to pass as "opened" when sending. */
export async function signAll(u: User, caseId: string, roleOf: (r: import("@/lib/server/coworker").DraftRow) => string = (r) => r.read ?? "innocent") {
  const { desk, callHolder } = await import("@/lib/server/desk");
  const { draftPlan } = await import("@/lib/server/coworker");
  for (let n = 0; n < 60; n++) {
    // Each call can re-trace the case, so read the draft again before every signature.
    const r = draftPlan(await desk(), caseId, (x) => x).find((x) => !x.call || x.stale);
    if (!r) break;
    {
      const role = roleOf(r);
      const cited = role === "mule" ? [r.cite ?? r.ledger[0]!.id] : [r.facts[0]!.id];
      await callHolder(u, caseId, r.account, role, cited, role === "mule" && r.read === "mule" ? "" : "Checked the statement and the holder's history", role === "unsure" ? Date.now() + 5 * 86_400_000 : null, "");
    }
  }
  return draftPlan(await desk(), caseId, (x) => x).map((r) => r.account);
}
