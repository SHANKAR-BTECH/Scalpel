"use client";
/**
 * Depth for the whole site: a card leans gently toward the pointer (a few degrees on small cards, barely at all on
 * wide ones) and settles back when the pointer leaves. Cards with buttons or fields stay still. One listener for the page; off for touch screens and for
 * anyone whose device asks for less motion. Mark a card data-flat to keep it still.
 */
import { useEffect } from "react";

export function Depth() {
  useEffect(() => {
    if (!window.matchMedia?.("(pointer: fine)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let on: HTMLElement | null = null;
    let raf = 0;
    const settle = (el: HTMLElement) => { el.style.removeProperty("--rx"); el.style.removeProperty("--ry"); el.style.removeProperty("--gx"); el.style.removeProperty("--gy"); el.classList.remove("tilting"); };
    const move = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(".card:not([data-flat]), .lift");
      if (on && on !== el) { settle(on); on = null; }
      // Cards you work in (buttons, fields) stay still, so nothing moves under the pointer while you click or type.
      if (!el || el.querySelector("button, input, select, textarea")) return;
      on = el;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        // Wide working panels barely move; small cards lean up to 4 degrees.
        const max = r.width > 900 ? 0.5 : r.width > 520 ? 1.4 : 4;
        const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
        el.classList.add("tilting");
        el.style.setProperty("--rx", `${(-py * max).toFixed(2)}deg`);
        el.style.setProperty("--ry", `${(px * max).toFixed(2)}deg`);
        el.style.setProperty("--gx", `${((px + 0.5) * 100).toFixed(0)}%`);
        el.style.setProperty("--gy", `${((py + 0.5) * 100).toFixed(0)}%`);
      });
    };
    const leave = () => { if (on) { settle(on); on = null; } };
    document.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerleave", leave);
    return () => { document.removeEventListener("pointermove", move); document.removeEventListener("pointerleave", leave); cancelAnimationFrame(raf); };
  }, []);
  return null;
}
