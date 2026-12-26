/** Runs in the page: text drawn over other text, text cut or spilling out of its box, and boxes scrolling sideways. */
export function layoutFaults(): string[] {
  const out = new Set<string>();
  const vis = (e: Element) => {
    const r = e.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  const width = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > width + 1) out.add(`page wider than the screen: ${document.documentElement.scrollWidth} > ${width}`);

  const texts: { p: Element; l: number; t: number; r: number; b: number; s: string }[] = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const p = n.parentElement;
    if (!n.textContent!.trim() || !p || !vis(p) || p.closest("h1,script,style,title,option,.sr-only,[aria-hidden=true],header")) continue;
    // Only what can be seen: inside every scrolling box around it, and never a notice that floats over the page.
    let clip: { left: number; right: number; top: number; bottom: number } | null = null, floats = false;
    for (let a: Element | null = p; a && a !== document.body; a = a.parentElement) {
      const o = getComputedStyle(a);
      if (o.position === "fixed") { floats = true; break; }
      if (/auto|scroll|hidden|clip/.test(o.overflowX + o.overflowY)) {
        const c = a.getBoundingClientRect();
        clip = clip ? { left: Math.max(clip.left, c.left), right: Math.min(clip.right, c.right), top: Math.max(clip.top, c.top), bottom: Math.min(clip.bottom, c.bottom) } : c;
      }
    }
    if (floats) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (r.width < 2 || r.height < 4) continue;
      if (clip && (r.right < clip.left + 2 || r.left > clip.right - 2 || r.bottom < clip.top + 2 || r.top > clip.bottom - 2)) continue;
      texts.push({ p, l: r.left, t: r.top + 2, r: r.right, b: r.bottom - 2, s: n.textContent!.trim().slice(0, 40) });
    }
  }
  texts.forEach((a, i) => texts.slice(i + 1).forEach((b) => {
    if (a.p !== b.p && Math.min(a.r, b.r) - Math.max(a.l, b.l) > 3 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 3) out.add(`"${a.s}" is drawn over "${b.s}"`);
  }));

  for (const e of document.querySelectorAll<HTMLElement>("main *")) {
    if (e.closest("svg") || !vis(e)) continue;
    const s = getComputedStyle(e);
    const own = [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent!.trim());
    const label = `${e.closest("[data-testid]")?.getAttribute("data-testid") ?? ""} "${(e.textContent ?? "").trim().slice(0, 40)}"`;
    if (own && /hidden|clip/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1) out.add(`cut text: ${label}`);
    if (width >= 1200 && /auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 2) out.add(`scrolls sideways: ${label}`);
  }
  for (const g of document.querySelectorAll("svg g")) {
    const box = [...g.children].filter((c) => c.tagName === "rect").map((c) => c.getBoundingClientRect()).sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (!box || box.width < 40) continue;
    for (const t of g.children) {
      const r = t.getBoundingClientRect();
      if (t.tagName === "text" && r.width && (r.right > box.right + 1 || r.left < box.left - 1)) out.add(`text spills out of its graph box: "${t.textContent}"`);
    }
  }
  // Words a person would never write.
  const said = document.querySelector("main")?.innerText ?? "";
  for (const re of [/\b(NaN|undefined|Invalid Date)\b/, /(^|[^\d,.])1 (accounts|holds|people|payments|calls|cases|numbers|alerts|victims|complaints|rows|links|clues|records|days)\b/, /\d \w+\(s\)/, /\b\d{4,} minutes\b/]) {
    const m = said.match(re);
    if (m) out.add(`reads wrong: "${said.slice(Math.max(0, m.index! - 30), m.index! + 40).replace(/\s+/g, " ")}"`);
  }
  return [...out];
}
