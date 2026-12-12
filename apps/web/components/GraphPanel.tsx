"use client";
import { Scene } from "./Scene";
import { useStill } from "./useStill";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Network, Play, X } from "lucide-react";
import { Graph } from "./NumberTrace";
import type { TraceView } from "@/lib/server/telco";

const STEPS = 7;

export function GraphButton({ view, out, title }: { view: TraceView; out: Set<string>; title: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-phone" onClick={() => setOpen(true)} data-testid="open-graph"><Network size={15} aria-hidden />AI&apos;s analysis graph</button>
      <AnimatePresence>{open && <GraphPanel view={view} out={out} title={title} onClose={() => setOpen(false)} />}</AnimatePresence>
    </>
  );
}

function GraphPanel({ view, out, title, onClose }: { view: TraceView; out: Set<string>; title: string; onClose: () => void }) {
  const reduce = useStill();
  const [flat, setFlat] = useState(false);
  const [reset, setReset] = useState(0);
  const [step, setStep] = useState(1);
  const play = () => setStep(0);
  useEffect(() => {
    if (reduce || step >= STEPS) return;
    const t = setTimeout(() => setStep((s) => s + 1), step === 0 ? 250 : 420);
    return () => clearTimeout(t);
  }, [step, reduce]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) onClose(); };
    document.addEventListener("keydown", key);
    const o = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = o; };
  }, [onClose]);
  return createPortal(
      <motion.div exit={reduce ? undefined : { opacity: 0 }} style={{ backdropFilter: "blur(7px)" }} className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-[rgba(13,13,13,.45)] p-4 sm:p-8" initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} onClick={onClose} data-testid="graph-panel">
        <motion.div role="dialog" aria-modal="true" aria-label="AI's analysis graph" className="card w-full max-w-[1180px] p-5" data-flat
          initial={reduce ? false : { opacity: 0, x: 96 }} animate={{ opacity: 1, x: 0 }} exit={reduce ? undefined : { opacity: 0, x: 96 }}
          transition={{ type: "spring", stiffness: 260, damping: 26 }} onClick={(e) => e.stopPropagation()}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2>AI&apos;s analysis graph</h2>
              <p className="mt-0.5 text-[13px] muted">{title}: drawn by Telco-A&apos;s AI from the call records. Money paths run toward the bank; links you ruled out are greyed.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {!reduce && <>
                <button className="btn btn-sm" onClick={() => setFlat(!flat)}>{flat ? "3D" : "2D"}</button>
                <button className="btn btn-sm" onClick={() => { setReset(v => v + 1); setStep(STEPS); }}>Reset view</button>
              </>}
              {!reduce && <button type="button" className="btn btn-ghost btn-sm" onClick={play} data-testid="graph-replay"><Play size={13} aria-hidden />Replay</button>}
              <button type="button" className="btn btn-sm" onClick={onClose} data-testid="graph-close"><X size={13} aria-hidden />Close</button>
            </div>
          </div>
          <div className="thread mt-3"><div className="thread-fill" style={{ width: `${((reduce ? STEPS : step) / STEPS) * 100}%`, background: "#0d0d0d" }} /></div>
          <Scene flat={flat} trace={{ view, out, step, reset }}>
            <Graph view={view} step={reduce ? STEPS : step} out={out} />
          </Scene>
          <p className="mt-3 text-[12.5px] muted" data-testid="graph-legend"><span className="font-semibold text-[var(--bad)]">Red</span>: call to a person who paid · <span className="font-semibold text-[var(--accent)]">black</span>: payment reported on a bank case · <span className="font-semibold">grey</span>: ruled out by you</p>
        </motion.div>
      </motion.div>
    ,
    document.body,
  );
}
