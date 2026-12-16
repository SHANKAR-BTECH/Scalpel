/**
 * The assistant's draft of Telco-A's report to DoT on a decided alert. Every sentence is tied to one of his pins
 * (or to the decision itself). The assistant also offers sentences it cannot back from his pins: those are marked,
 * and the report can't be signed until he ties each one to a pin of the right kind or deletes it. It drafts; it
 * never sends and never decides what is true.
 */
import { alertById, actLabel, type TAction } from "./telco";
import { checkTrace, pinKey, type PinRef } from "./tracecheck";
import type { PinKind } from "@/lib/pins";

export interface DraftLine {
  id: string; text: string;
  /** The pin key it rests on, "decision" for the decision itself, or null for a claim he must back or delete. */
  pin: string | null;
  /** For an unbacked claim: the pin kinds that could back it. */
  needs: PinKind[];
}

/** The decisions that send a report to DoT: the ones that cut a handset or a line. */
export const REPORTED: TAction[] = ["BAR_IMEI", "BLOCK_ROUTE", "SUSPEND_TRUNK", "DISCONNECT"];

const day = (t: number) => new Date(t + 19_800_000).toISOString().slice(0, 10);

/** Built on the server from the decision and his saved trace; the browser only chooses a pin or deletes a line. */
export function dotDraft(alertId: string, dec: { action: TAction; at: number; cited: string[]; linkedTo?: string | null; ceir?: boolean }, pins: PinRef[]): DraftLine[] {
  const a = alertById(alertId);
  if (!a) return [];
  const meanings = new Map(checkTrace(a.id, pins).pins.map((m) => [m.key, m]));
  const lines: DraftLine[] = [
    { id: "L0", text: `On ${day(dec.at)} Telco-A's fraud desk decided on ${a.kind === "IMEI" ? `handset ${a.value}` : `number ${a.value}`}: ${actLabel(dec.action, dec.ceir).charAt(0).toLowerCase() + actLabel(dec.action, dec.ceir).slice(1)}.`, pin: "decision", needs: [] },
  ];
  // Built from what he cited (his picks), and only from pins that show something: "our records show no …" says nothing to DoT.
  const cited = dec.cited.map((k) => meanings.get(k)).filter((m): m is NonNullable<typeof m> => Boolean(m && m.positive));
  cited.forEach((m, i) => lines.push({ id: `C${i}`, text: `Our records show ${m.says} (${m.label}).`, pin: m.key, needs: [] }));
  // A claim one of his cited pins already backs is not offered again as an unbacked line.
  const backed = (needs: PinKind[]) => cited.some((m) => needs.includes(m.kind as PinKind));
  if (dec.linkedTo) lines.push({ id: "LK", text: `It is linked to ${dec.linkedTo}, which Telco-A barred earlier, by shared evidence the analyst pinned.`, pin: "decision", needs: [] });
  // Claims the assistant would like to make but his cited pins don't back.
  const unbacked = (l: DraftLine) => { if (!backed(l.needs)) lines.push(l); };
  if (a.kind === "IMEI") {
    unbacked({ id: "U1", text: "The SIMs were bought on reused ID documents at one shop.", pin: null, needs: ["doc", "group", "shop"] });
    unbacked({ id: "U2", text: "The handset was used only to call strangers, with almost no calls coming in.", pin: null, needs: ["stats"] });
  } else {
    const spoof = [...meanings.values()].find(m => m.kind === "spoof" && m.positive);
    if (spoof) {
      if (!dec.cited.includes(spoof.key)) lines.push({ id: "U1", text: spoof.says, pin: spoof.key, needs: [] });
    } else {
      unbacked({ id: "U1", text: "The line was used to deceive people into sharing OTPs or paying money.", pin: null, needs: ["chakshu", "forwarding"] });
    }
  }
  unbacked({ id: "U3", text: "The point of sale should be inspected for KYC violations.", pin: null, needs: ["shop"] });
  return lines;
}

/** His edits checked against the draft: every kept line rests on a pin of a kind that can back it. */
export function checkDraft(lines: DraftLine[], pins: PinRef[], choice: Record<string, string>): { ok: boolean; kept: { text: string; pin: string }[]; removed: number; problems: string[] } {
  const keys = new Map(pins.map((p) => [pinKey(p), p.kind]));
  const kept: { text: string; pin: string }[] = [];
  const problems: string[] = [];
  let removed = 0;
  for (const l of lines) {
    const c = choice[l.id] ?? (l.pin ? "keep" : "");
    if (c === "delete") { removed++; continue; }
    if (l.pin) { kept.push({ text: l.text, pin: l.pin }); continue; }
    const kind = keys.get(c);
    if (!c) problems.push(`"${l.text}" has no pin. Tie it to one of your pins or delete it.`);
    else if (!kind || !l.needs.includes(kind)) problems.push(`"${l.text}" can't rest on that pin. It needs a ${l.needs.join(" or ")} pin.`);
    else kept.push({ text: l.text, pin: c });
  }
  if (kept.length < 2) problems.push("A report needs more than the decision line.");
  return { ok: problems.length === 0, kept, removed, problems };
}
