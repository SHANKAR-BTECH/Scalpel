"use client";
/** A number that counts up smoothly when it first appears. */
import { useEffect, useRef, useState } from "react";
import { useStill } from "./useStill";
import { inr, inrShort } from "@/lib/format";

const FMT = { inr, inrShort, int: (n: number) => Math.round(n).toLocaleString("en-IN") };

export function CountUp({ value, format = "int", delay = 0, ms = 1100 }: { value: number; format?: keyof typeof FMT; delay?: number; ms?: number }) {
  const still = useStill();
  const [n, setN] = useState(0);
  const el = useRef<HTMLSpanElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (still) { setN(value); return; }
    const from = first.current ? 0 : n;
    let t0 = 0;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.max(0, Math.min(1, (t - t0) / ms));
      const e = 1 - Math.pow(1 - k, 4);
      setN(from + (value - from) * e);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      t0 = performance.now() + (first.current ? delay : 0);
      first.current = false;
      raf = requestAnimationFrame(step);
    });
    observer.observe(el.current!);
    return () => { observer.disconnect(); cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, ms, still, delay]);
  // Money is in paise: keep whole paise while counting so the format stays clean.
  if (still) return <>{FMT[format](value)}</>;
  return <span ref={el} data-counter>{FMT[format](format === "int" ? n : Math.round(n))}</span>;
}
