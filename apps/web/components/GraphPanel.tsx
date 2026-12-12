"use client";
/**
 * The AI's analysis graph, opened from a button on the alert: it draws itself step by step (device, SIMs, people
 * called, bank cases), sits on a tilted 3D stage that leans with the pointer, and the money paths flow toward the bank.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Network, Play, X } from "lucide-react";
import { Graph } from "./NumberTrace";
import type { TraceView } from "@/lib/server/telco";

const STEPS = 7;

export function GraphButton({ view, out, title }: { view: TraceView; out: Set<string>; title: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-phone" onClick={() => setOpen(true)} data-testid="open-graph"><Network size={15} aria-hidden />AI&apos;s analysis graph</button>
      {open && <GraphPanel view={view} out={out} title={title} onClose={() => setOpen(false)} />}
    </>
  );
}

function GraphPanel({ view, out, title, onClose }: { view: TraceView; out: Set<string>; title: string; onClose: () => void }) {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(reduce ? STEPS : 0);
  const [tilt, setTilt] = useState({ x: 7, y: 0 });
  const stage = useRef<HTMLDivElement>(null);
  const play = () => setStep(reduce ? STEPS : 0);
  useEffect(() => {
    if (step >= STEPS) return;
    const t = setTimeout(() => setStep((s) => s + 1), step === 0 ? 250 : 420);
    return () => clearTimeout(t);
  }, [step]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    const o = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = o; };
  }, [onClose]);
  const lean = (e: React.PointerEvent) => {
    if (reduce || !stage.current) return;
    const r = stage.current.getBoundingClientRect();
    setTilt({ x: 7 - ((e.clientY - r.top) / r.height - 0.5) * 6, y: ((e.clientX - r.left) / r.width - 0.5) * 8 });
  };
  return createPortal(
    <AnimatePresence>
      <motion.div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-[rgba(13,13,13,.45)] p-4 sm:p-8" initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={onClose} data-testid="graph-panel">
        <motion.div role="dialog" aria-modal="true" aria-label="AI's analysis graph" className="card w-full max-w-[1180px] p-5" data-flat
          initial={{ opacity: 0, y: 40, rotateX: 14, scale: 0.96, transformPerspective: 1600 }} animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
          transition={{ type: "spring", stiffness: 260, damping: 26 }} onClick={(e) => e.stopPropagation()}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2>AI&apos;s analysis graph</h2>
              <p className="mt-0.5 text-[13px] muted">{title}: drawn by Telco-A&apos;s AI from the call records. Money paths run toward the bank; links you ruled out are greyed.</p>
            </div>
            <div className="flex gap-2">
              <button type="button" className="btn btn-ghost btn-sm" onClick={play} data-testid="graph-replay"><Play size={13} aria-hidden />Replay</button>
              <button type="button" className="btn btn-sm" onClick={onClose} data-testid="graph-close"><X size={13} aria-hidden />Close</button>
            </div>
          </div>
          <div className="thread mt-3"><div className="thread-fill" style={{ width: `${(step / STEPS) * 100}%`, background: "#0d0d0d" }} /></div>
          <div ref={stage} onPointerMove={lean} onPointerLeave={() => setTilt({ x: 7, y: 0 })} style={{ perspective: 1600 }} className="mt-2">
            <motion.div animate={{ rotateX: reduce ? 0 : tilt.x, rotateY: reduce ? 0 : tilt.y }} transition={{ type: "spring", stiffness: 120, damping: 18 }}
              style={{ transformStyle: "preserve-3d", transformOrigin: "50% 60%" }} className="rounded-md bg-[linear-gradient(180deg,#fff,#f6f6f6)] px-2 pb-3 shadow-[0_40px_60px_-40px_rgba(13,13,13,.45)]">
              <Graph view={view} step={step} out={out} glow />
            </motion.div>
          </div>
          <p className="mt-3 text-[12.5px] muted" data-testid="graph-legend"><span className="font-semibold text-[var(--bad)]">Red</span>: call to a person who paid · <span className="font-semibold text-[var(--accent)]">blue</span>: payment reported on a bank case · <span className="font-semibold">grey dashed</span>: ruled out by you</p>
        </motion.div>
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
}
