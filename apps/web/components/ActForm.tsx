"use client";
/** A form that runs a server action and shows its answer right under the button. */
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import type { Result } from "@/app/actions";

type Act = (prev: Result | null, f: FormData) => Promise<Result>;

export function ActForm({ action, children, label, variant = "primary", size, className = "", hidden, testid, pendingLabel, disabled = false, blocked = null, waiting = false, onBlocked, onDone, noButton = false }: {
  action: Act; children?: React.ReactNode; label: React.ReactNode; variant?: "primary" | "ghost" | "danger" | "phone"; size?: "sm";
  className?: string; hidden?: Record<string, string | number>; testid?: string; pendingLabel?: string; disabled?: boolean;
  /** When set, the button stays clickable but a click shows this (in red) instead of running the action. */
  blocked?: string | null;
  /** Blocked only because an answer is still on its way: a press now is kept, and sent as soon as nothing blocks it. */
  waiting?: boolean;
  /** Called when the button is clicked while blocked (e.g. to highlight the missing part). */
  onBlocked?: () => void;
  /** Called after a successful answer (e.g. to close a panel). */
  onDone?: () => void;
  /** Leave the button off (nothing greyed out: the form says what is missing until it can be sent). */
  noButton?: boolean;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [state, run, pending] = useActionState(async (prev: Result | null, f: FormData) => {
    const r = await action(prev, f);
    // Clear what was typed once it is saved, so it can never ride along to the next item.
    if (r?.ok) form.current?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input[type=text], input:not([type]), textarea").forEach((el) => { el.value = ""; });
    // Also shown at the corner of the screen: the button may disappear once the page refreshes (e.g. an approved item).
    if (r) window.dispatchEvent(new CustomEvent("scalpel-flash", { detail: { ...r, inline: testid === "count-check" || testid === "blind-record" || testid === "link-rule-confirm" || (testid?.startsWith("signoff-") && !r.ok) } }));
    if (r?.ok && onDone) onDone();
    return r;
  }, null);
  const [shown, setShown] = useState<Result | null>(null);
  // What a click found missing; it updates as she fixes things and goes once nothing is missing.
  const [miss, setMiss] = useState<string | null>(null);
  useEffect(() => { setMiss((m) => (m && blocked ? blocked : null)); }, [blocked]);
  useEffect(() => { if (state) { setShown(state); const t = setTimeout(() => setShown(null), 7000); return () => clearTimeout(t); } }, [state]);
  const [queued, setQueued] = useState(false);
  useEffect(() => {
    if (!queued || (blocked && waiting)) return;
    setQueued(false);
    form.current?.requestSubmit();
  }, [queued, blocked, waiting]);
  // A press made before this code loaded was held by public/early.js: send it now, once, with the same checks.
  const [live, setLive] = useState(false);
  useEffect(() => { setLive(true); }, []);
  useEffect(() => {
    const f = form.current;
    if (live && f?.hasAttribute("data-early")) { f.removeAttribute("data-early"); f.requestSubmit(); }
  }, [live]);
  return (
    <form data-act={live ? "on" : "wait"} data-outcome={pending ? undefined : miss ? "error" : shown ? (shown.ok ? "ok" : "error") : undefined} ref={form} autoComplete="off" className={className} onSubmit={(e) => {
      // Submit without React's automatic form reset, so typed values stay if the answer is "try again".
      e.preventDefault();
      // A second press while it is saving does nothing (the button is busy, never greyed out).
      if (pending || disabled || noButton) return;
      if (blocked && waiting) { setQueued(true); return; }
      if (blocked) { setMiss(blocked); onBlocked?.(); return; }
      setMiss(null);
      const f = new FormData(e.currentTarget);
      startTransition(() => run(f));
    }}>
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={String(v)} />)}
      {children}
      {!noButton && <button type="submit" disabled={disabled || undefined} aria-busy={pending || queued || undefined} data-testid={testid} className={`btn btn-${variant} ${size === "sm" ? "btn-sm" : ""}`}>
        {pending || queued ? (pendingLabel ?? "Saving…") : label}
      </button>}
      {miss && (
        <p role="alert" data-testid={testid ? `${testid}-missing` : undefined} className="mt-2 text-[13px] font-medium text-[var(--bad)]">{miss}</p>
      )}
      {!miss && shown && (
        <p role="status" data-testid={testid ? `${testid}-result` : undefined} className={`mt-2 text-[13px] ${shown.ok ? "text-[var(--good)]" : "text-[var(--bad)]"}`}>
          {shown.message}
        </p>
      )}
    </form>
  );
}
