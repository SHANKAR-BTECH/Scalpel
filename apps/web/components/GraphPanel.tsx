"use client";
import { useStill } from "./useStill";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Network, X } from "lucide-react";
import { Graph } from "./NumberTrace";
import type { TraceView } from "@/lib/server/telco";

export function GraphButton({ view, out, title }: { view: TraceView; out: Set<string>; title: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-sm inline-flex items-center gap-1.5" onClick={() => setOpen(true)} data-testid="open-graph"><Network size={15} aria-hidden />See the full network</button>
      <AnimatePresence>{open && <GraphPanel view={view} out={out} title={title} onClose={() => setOpen(false)} />}</AnimatePresence>
    </>
  );
}

function GraphPanel({ view, out, title, onClose }: { view: TraceView; out: Set<string>; title: string; onClose: () => void }) {
  const reduce = useStill();
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) onClose(); };
    document.addEventListener("keydown", key);
    const o = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = o; };
  }, [onClose]);
  return createPortal(
    <motion.div exit={reduce ? undefined : { opacity: 0 }} style={{ backdropFilter: "blur(7px)" }} className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-[rgba(13,13,13,.45)] p-4 sm:p-8" initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} onClick={onClose} data-testid="graph-panel">
      <motion.div role="dialog" aria-modal="true" aria-label="The full network" className="card w-full max-w-[1180px] p-5" data-flat
        initial={reduce ? false : { opacity: 0, x: 96 }} animate={{ opacity: 1, x: 0 }} exit={reduce ? undefined : { opacity: 0, x: 96 }}
        transition={{ type: "spring", stiffness: 260, damping: 26 }} onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2>The full network</h2>
            <p className="mt-0.5 text-[13px] muted">{title}: drawn by Telco-A&apos;s AI from the call records.</p>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose} data-testid="graph-close"><X size={13} aria-hidden />Close</button>
        </div>
        <Graph view={view} out={out} />
      </motion.div>
    </motion.div>,
    document.body,
  );
}
