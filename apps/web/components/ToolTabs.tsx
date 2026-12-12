"use client";
import { motion } from "framer-motion";
import { useRef, useId } from "react";
import { useStill } from "./useStill";

export function ToolTabs<T extends string>({ tools, tool, select }: {
  tools: readonly (readonly [T, string, ...unknown[]])[];
  tool: T;
  select: (key: T) => void;
}) {
  const still = useStill();
  const bar = useRef<HTMLDivElement>(null);
  const id = useId();
  return <div ref={bar} className="flex flex-wrap gap-1 border-b border-[var(--line)] pb-2" role="tablist">
    {tools.map(([t, label], i) =>
      <button key={t} type="button" role="tab" aria-selected={tool === t}
        onClick={() => {
          if (!still && tool !== t) {
            const x = i > tools.findIndex(([key]) => key === tool) ? 16 : -16;
            bar.current?.nextElementSibling?.animate([{ transform: `translateX(${x}px)`, opacity: .45 }, { transform: "none", opacity: 1 }], { duration: 260, easing: "ease-out" });
          }
          select(t);
        }} className="btn btn-sm btn-ghost" data-testid={`tool-${t}`}>
        {tool === t && <motion.span aria-hidden className="tab-marker" layoutId={still ? undefined : id} />}
        {label}
      </button>)}
  </div>;
}
