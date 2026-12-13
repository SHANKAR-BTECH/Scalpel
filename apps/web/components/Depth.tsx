"use client";
/**
 * Depth on the homepage only (inside the role pages boxes stay flat, Shankar 13 Dec): a card leans gently toward the pointer (a few degrees on small cards, barely at all on
 * wide ones) and settles back when the pointer leaves. Cards with buttons or fields stay still. One listener for the page; off for touch screens and for
 * anyone whose device asks for less motion. Mark a card data-flat to keep it still.
 */
import { useStill } from "./useStill";
import { useEffect } from "react";

export function Depth() {
  const still = useStill();
  useEffect(() => {
    const header = document.querySelector(".topbar");
    const update = () => header?.classList.toggle("scrolled", window.scrollY > 4);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);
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
          const x = (e.clientX - r.left - r.width / 2) * 0.05;
          const y = (e.clientY - r.top - r.height / 2) * 0.1;
          const strength = Math.min(1, 6 / Math.hypot(x, y));
          button.style.translate = `${x * strength}px ${y * strength}px`;
        });
      }
      const el = target?.closest<HTMLElement>(".landing .card:not([data-flat]), .landing .lift");
      const stationary = el?.closest("[data-flat], form, .card:has(button, form, input, select, textarea, a, summary), .lift:has(button, form, input, select, textarea)");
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
