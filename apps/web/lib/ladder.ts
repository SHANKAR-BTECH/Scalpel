/** Telco-A's steps from lightest to heaviest. Safe to import in the browser: every form lists the options an alert
 *  offers in this one order (keep live, close, ..., block the whole gateway). */
import type { TAction } from "@/lib/server/telco";

export const LADDER: TAction[] = ["KEEP_LIVE", "CLOSE", "GENUINE", "CLEAR_REPORT", "LABEL_SPAM", "REVERIFY", "DISCONNECT", "SUSPEND_TRUNK", "BAR_IMEI", "BLOCK_ROUTE"];
export const byLadder = <T extends { action: TAction }>(xs: T[]): T[] => [...xs].sort((x, y) => LADDER.indexOf(x.action) - LADDER.indexOf(y.action));
/** Steps that cut no one off: Imran takes them alone, on the record they rest on, without the cross-check. */
export const LIGHT_STEPS: TAction[] = ["KEEP_LIVE", "REVERIFY"];
