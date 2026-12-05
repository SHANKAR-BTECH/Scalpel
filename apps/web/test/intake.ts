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
