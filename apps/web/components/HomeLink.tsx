"use client";
/** The Scalpel mark and name. A click asks "Go to the homepage?" first, so a half-done screen is not left by accident. */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export function HomeLink() {
  const [ask, setAsk] = useState(false);
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ask) return;
    const off = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setAsk(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAsk(false); };
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
  }, [ask]);
  return (
    <div ref={box} className="relative">
      <a href="/" className="flex items-center gap-2" aria-label="Scalpel home" data-testid="home-link"
        onClick={(e) => { e.preventDefault(); setAsk((v) => !v); }}>
        <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden><rect width="32" height="32" fill="#0d0d0d" /><path d="M8 22 L22 8 L24 10 L12 22 Z" fill="var(--hi)" /></svg>
        <span className="title text-[15px]">Scalpel</span>
      </a>
      {ask && (
        <div role="dialog" aria-label="Go to the homepage?" data-testid="home-ask"
          className="card left-0 top-full z-50 mt-2 w-[240px] p-3 shadow-lg" style={{ position: "absolute" }}>
          <p className="text-[13.5px] font-semibold">Go to the homepage?</p>
          <p className="mt-0.5 text-[12px] muted">You stay signed in. Anything not saved on this page is left as it is.</p>
          <div className="mt-3 flex gap-2">
            <button type="button" className="btn btn-primary btn-sm" data-testid="home-yes" onClick={() => { setAsk(false); router.push("/"); }}>Yes, go</button>
            <button type="button" className="btn btn-ghost btn-sm" data-testid="home-no" onClick={() => setAsk(false)}>Stay here</button>
          </div>
        </div>
      )}
    </div>
  );
}
