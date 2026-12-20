/**
 * Structured logs: one JSON line per event, which Vercel's log view can search and filter by field.
 * Never log secrets, cookies or typed text: only ids, kinds and short error messages.
 */
type Level = "info" | "warn" | "error";
export function log(level: Level, event: string, fields: Record<string, string | number | boolean | null | undefined> = {}) {
  const line = JSON.stringify({ level, event, at: new Date().toISOString(), app: "scalpel-web", ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}
