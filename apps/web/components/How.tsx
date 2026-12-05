"use client";
/** A number she can click to see how Scalpel worked it out (in place of a chat box). */
import { useState } from "react";

export function How({ v, how, className = "" }: { v: React.ReactNode; how: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-block">
      <button type="button" className={`money underline decoration-dotted underline-offset-4 ${className}`} aria-expanded={open} onClick={() => setOpen((x) => !x)} data-testid="how">{v}</button>
      {open && (
        <span role="note" className="pop-in absolute left-0 top-full z-30 mt-1 block w-[min(320px,80vw)] rounded-xl border border-[var(--line-strong)] bg-white p-3 text-left text-[13px] font-normal leading-snug text-[var(--fg)] shadow-lg" data-testid="how-text">
          {how}
        </span>
      )}
    </span>
  );
}
