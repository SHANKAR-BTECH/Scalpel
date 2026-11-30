import demo from "@/data/demo.json";
import type { User } from "@/lib/users";

export const steps = ["Complaint filed", "Money traced", "Hold placed", "Police review", "Refund ordered", "Money returned"] as const;

export function victimStatus(user: User) {
  const record = demo.victimStatus;
  if (user.role !== "victim" || user.id !== "victim" || record.complaint !== "DSC1") return null;
  const current = record.heldPaise > 0 ? 2 : record.tracedPaise > 0 ? 1 : 0;
  const next = [
    "The bank will check where your money went.",
    "The bank will check whether it can place a hold.",
    "The police will review your complaint.",
  ][current];
  return { ...record, current, next };
}
