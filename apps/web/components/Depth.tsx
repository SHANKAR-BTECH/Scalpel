"use client";
/**
 * Depth for the whole site: a card leans gently toward the pointer (a few degrees on small cards, barely at all on
 * wide ones) and settles back when the pointer leaves. Cards with buttons or fields stay still. One listener for the page; off for touch screens and for
 * anyone whose device asks for less motion. Mark a card data-flat to keep it still.
 */
import { useStill } from "./useStill";
import { useEffect } from "react";

export function Depth() {
  const still = useStill();
  useEffect(() => {
    if (!window.matchMedia?.("(pointer: fine)").matches || still) return;
    let on: HTMLElement | null = null;
    let raf = 0;
    let magnet: HTMLElement | null = null;
    const settle = (el: HTMLElement) => {
      for (const property of ["--sx", "--sy", "--rx", "--ry", "--gx", "--gy"]) {
        el.style.removeProperty(property);
      }
      el.classList.remove("tilting");
    };
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      const target = e.target instanceof Element ? e.target : null;
      const button = target?.closest<HTMLElement>(".hero-actions .btn, .topbar .btn") ?? null;
      if (magnet && magnet !== button) magnet.style.removeProperty("translate");
      magnet = button;
      if (button) {
        raf = requestAnimationFrame(() => {
          const r = button.getBoundingClientRect();
          button.style.translate = `${(e.clientX - r.left - r.width / 2) * 0.045}px ${(e.clientY - r.top - r.height / 2) * 0.1}px`;
        });
      }
      const el = target?.closest<HTMLElement>(".card:not([data-flat]), .lift");
      const stationary = el?.closest("[data-flat], form, .card:has(button, input, select, textarea), .lift:has(button, input, select, textarea)");
      if (on && (on !== el || stationary)) { settle(on); on = null; }
      if (!el || stationary || button) return;
      on = el;
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        // Wide working panels barely move; small cards lean up to 4 degrees.
        const max = r.width > 900 ? 0.5 : r.width > 520 ? 1.4 : 4;
        const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
        el.classList.add("tilting");
        el.style.setProperty("--sx", String(-px * 22) + "px");
        el.style.setProperty("--sy", String(24 - py * 12) + "px");
        el.style.setProperty("--rx", `${(-py * max).toFixed(2)}deg`);
        el.style.setProperty("--ry", `${(px * max).toFixed(2)}deg`);
        el.style.setProperty("--gx", `${((px + 0.5) * 100).toFixed(0)}%`);
        el.style.setProperty("--gy", `${((py + 0.5) * 100).toFixed(0)}%`);
      });
    };
    const leave = () => { cancelAnimationFrame(raf); magnet?.style.removeProperty("translate"); if (on) { settle(on); on = null; } };
    document.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerleave", leave);
    return () => { document.removeEventListener("pointermove", move); document.removeEventListener("pointerleave", leave); leave(); };
  }, [still]);
  return null;
}
