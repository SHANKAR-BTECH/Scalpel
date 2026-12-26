"use client";
/** The case picture, left to right: phones, victims, accounts by layer, where the money left the bank.
 *  Every line runs in the gaps between boxes (never behind one) and ends in an arrow. The key under the picture names
 *  each kind of line and box that is on it. Hover a box to light up its lines; click an account to open it. */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Graph, GNode, GEdge } from "@/lib/server/graph";
import { useStill } from "./useStill";
import { count, inr } from "@/lib/format";

const H = 48, ROW = 64, TOP = 30, MIN_W = 136, MAX_W = 176, MIN_GAP = 26, MAX_GAP = 96;
const GREY = "#8b919b";
type Line = "call" | "money" | "main" | "exit";
const INK: Record<Line, string> = { call: "var(--phone)", money: GREY, main: "var(--fg)", exit: "var(--bad)" };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
/** The box's second line: the state first when it has one, always with its amount. */
const under = (n: GNode) => {
  const amount = n.sub.replace("victims' money ", "");
  if (n.status === "held") return `${amount} held`;
  if (n.status === "pending") return `${amount} to approve`;
  return n.sub.startsWith("victims' money ") ? `${amount} here` : n.sub;
};

/** `onEdge`: arrows between two real accounts become clickable (she can rule one out); `picked` is the one selected. */
/** `onNode`: account boxes become clickable (opens that account's panel); `focus` is the account open now. */
export function TrailGraph({ g, onEdge, picked, onNode, focus }: { g: Graph; onEdge?: (e: { from: string; to: string; amount: number }) => void; picked?: string | null; onNode?: (id: string) => void; focus?: string | null }) {
  const [hover, setHover] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState(0);
  const still = useStill();
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAvail(el.clientWidth - 24));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A column with nobody in it is left out, and the rest share the full width. On a phone the picture scrolls sideways.
  const cols = useMemo(() => g.cols.map((title, col) => ({ title, col })).filter((c) => g.nodes.some((n) => n.col === c.col)), [g]);
  const n = Math.max(1, cols.length);
  const W = Math.floor(Math.max(MIN_W, Math.min(MAX_W, (avail - (n - 1) * MIN_GAP) / n)));
  const GAP = Math.floor(Math.max(MIN_GAP, Math.min(MAX_GAP, n > 1 ? (avail - n * W) / (n - 1) : MIN_GAP)));
  const at = useMemo(() => {
    const p = new Map<string, { c: number; r: number; x: number; y: number }>();
    cols.forEach(({ col }, c) => g.nodes.filter((x) => x.col === col)
      .sort((a, b) => Number(a.kind === "group") - Number(b.kind === "group") || b.amount - a.amount || a.label.localeCompare(b.label))
      .forEach((x, r) => p.set(x.id, { c, r, x: c * (W + GAP), y: TOP + r * ROW })));
    return p;
  }, [g, cols, W, GAP]);

  const chain = useMemo(() => new Set(g.chain.slice(1).map((id, i) => `${g.chain[i]}>${id}`)), [g]);
  const rows = Math.max(1, ...cols.map((c) => g.nodes.filter((x) => x.col === c.col).length));
  const width = n * (W + GAP) - GAP, height = TOP + rows * ROW;
  const most = Math.max(1, ...g.edges.map((e) => e.amount));
  const kind = (e: GEdge): Line => (e.kind === "call" ? "call" : chain.has(`${e.from}>${e.to}`) ? "main" : e.kind === "exit" ? "exit" : "money");

  /** The path of one line, kept in the gaps: straight across to the next column, along the gap between two rows when
   *  it skips columns, and round the side when it joins two boxes of one column. */
  const path = (e: GEdge): string | null => {
    const a = at.get(e.from), b = at.get(e.to);
    if (!a || !b) return null;
    const ya = a.y + H / 2, yb = b.y + H / 2, half = GAP / 2;
    if (a.c === b.c) {
      const x = a.x + W, out = x + Math.min(half, 16);
      return `M${x},${ya + 6} C${out},${ya + 6} ${out},${yb - 6} ${x + 2},${yb - 6}`;
    }
    const fwd = b.c > a.c;
    const x1 = fwd ? a.x + W : a.x, x2 = fwd ? b.x - 2 : b.x + W + 2, s = fwd ? 1 : -1;
    // Money going back to an earlier layer sits a little lower, so it never covers the line it answers.
    const off = fwd ? 0 : 10;
    if (Math.abs(b.c - a.c) === 1) { const m = (x1 + x2) / 2; return `M${x1},${ya + off} C${m},${ya + off} ${m},${yb + off} ${x2},${yb + off}`; }
    const lane = TOP + (yb >= ya ? Math.max(a.r + 1, b.r) : a.r) * ROW - (ROW - H) / 2;
    const l1 = x1 + s * GAP, l2 = x2 - s * GAP;
    return `M${x1},${ya + off} C${x1 + s * half},${ya + off} ${x1 + s * half},${lane} ${l1},${lane} L${l2},${lane} C${x2 - s * half},${lane} ${x2 - s * half},${yb + off} ${x2},${yb + off}`;
  };

  const lines = g.edges.map((e) => ({ e, k: kind(e), d: path(e), key: `${e.from}>${e.to}` })).filter((l): l is typeof l & { d: string } => l.d !== null)
    .sort((a, b) => Number(a.k === "main") - Number(b.k === "main"));
  const thick = (l: (typeof lines)[number]) => (l.k === "call" ? 1.5 : (l.k === "main" ? 2 : 1.2) + 3 * Math.sqrt(l.e.amount / most));
  const lit = (e: GEdge) => e.from === hover || e.to === hover;
  const has = (k: Line) => lines.some((l) => l.k === k);
  const chars = Math.floor((W - 20) / 6.9);

  return (
    <div data-testid="trail-graph">
      <div ref={box} className="overflow-x-auto border border-[var(--line)] bg-white p-3">
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Money and phone trail for this case" className="block">
          <defs>
            {(Object.keys(INK) as Line[]).map((k) => (
              <marker key={k} id={`tip-${k}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth={k === "main" ? 11 : 8} markerHeight={k === "main" ? 11 : 8} markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill={INK[k]} /></marker>
            ))}
          </defs>
          {cols.map((c, i) => <text key={c.title} x={i * (W + GAP)} y={14} fontSize="10.5" fontWeight="700" letterSpacing="0.05em" fill="var(--muted)" style={{ textTransform: "uppercase" }}>{c.title}</text>)}
          {lines.map((l) => (
            <path key={`${l.key}>${l.e.kind}`} d={l.d} fill="none" stroke={INK[l.k]} strokeWidth={thick(l)} strokeDasharray={l.k === "call" ? "4 4" : undefined}
              markerEnd={`url(#tip-${l.k})`} opacity={hover && !lit(l.e) ? 0.12 : l.k === "main" || (hover && lit(l.e)) ? 1 : 0.6} style={{ transition: "opacity .2s" }} data-line={l.k}>
              <title>{l.e.kind === "call" ? count(l.e.calls ?? 1, "calls") : inr(l.e.amount)}</title>
            </path>
          ))}
          {/* Dots run along the main road only, the way the money went. */}
          {!still && lines.filter((l) => l.k === "main").map((l, i) => (
            <circle key={`p${l.key}`} r={3.2} fill="var(--hi, #ffe14d)" stroke="var(--fg)" strokeWidth="1" opacity={hover && !lit(l.e) ? 0 : 1}>
              <animateMotion dur="2.4s" begin={`-${i * 0.4}s`} repeatCount="indefinite" path={l.d} />
            </circle>
          ))}
          {onEdge && lines.filter(({ e }) => e.kind === "money" && !/^[VG]:/.test(e.from) && !e.to.startsWith("G:")).map((l) => {
            const on = picked === l.key;
            return (
              <path key={`hit${l.key}`} d={l.d} fill="none" stroke={on ? "var(--warn)" : "transparent"} strokeWidth={on ? 4 : 14} strokeDasharray={on ? "6 4" : undefined}
                style={{ cursor: "pointer", pointerEvents: "stroke" }} onClick={() => onEdge({ from: l.e.from, to: l.e.to, amount: l.e.amount })} data-testid="edge-hit" data-edge={l.key}>
                <title>{`${inr(l.e.amount)} moved on. Click to check this payment.`}</title>
              </path>
            );
          })}
          {g.nodes.map((x) => {
            const p = at.get(x.id);
            if (!p) return null;
            const held = x.status === "held", pending = x.status === "pending";
            const clickable = Boolean(onNode) && (x.kind === "mule" || x.kind === "innocent");
            const node = (
              <g transform={`translate(${p.x},${p.y})`} style={{ cursor: x.href || clickable ? "pointer" : "default" }}
                onMouseEnter={() => setHover(x.id)} onMouseLeave={() => setHover(null)} data-node={x.kind} data-account={clickable ? x.id : undefined}
                onClick={clickable ? () => onNode!(x.id) : undefined}>
                <rect width={W} height={H} fill={focus === x.id ? "var(--hi, #ffe14d)" : held ? "var(--accent-tint)" : x.kind === "group" ? "var(--panel)" : "#fff"}
                  stroke={x.kind === "phone" ? "var(--phone)" : pending ? "var(--warn)" : held || focus === x.id ? "var(--fg)" : "var(--line-strong)"}
                  strokeWidth={held || pending || focus === x.id ? 1.8 : 1} strokeDasharray={x.kind === "group" ? "3 3" : undefined} />
                {x.kind === "mule" && <rect width={4} height={H} fill="var(--bad)" data-mule="yes" />}
                <text x="11" y="20" fontSize="12.5" fontWeight="600" fill={x.kind === "phone" ? "var(--phone)" : "var(--fg)"}>{clip(x.label, chars)}</text>
                <text x="11" y="37" fontSize="11" fill={held ? "var(--accent-ink)" : pending ? "var(--warn)" : "var(--muted)"}>{clip(under(x), Math.floor((W - 16) / 5.4))}</text>
                <title>{[x.label, under(x), x.tip].filter(Boolean).join(" · ")}</title>
              </g>
            );
            return x.href && !clickable ? <a key={x.id} href={x.href}>{node}</a> : <g key={x.id}>{node}</g>;
          })}
        </svg>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-[12.5px] muted" data-testid="graph-key">
        {has("call") && <Key line="call">Scam call</Key>}
        {has("money") && <Key line="money">Victims&apos; money moved (thicker is more)</Key>}
        {has("main") && <Key line="main">Biggest path it took</Key>}
        {has("exit") && <Key line="exit">Left the bank</Key>}
        {g.nodes.some((x) => x.kind === "mule") && <Box mule>Likely mule</Box>}
        {g.nodes.some((x) => x.kind === "innocent") && <Box>Other account</Box>}
        {g.nodes.some((x) => x.kind === "group") && <Box dashed>Several people in one box</Box>}
        {g.nodes.some((x) => x.status === "pending") && <Box stroke="var(--warn)">Waiting for approval</Box>}
        {g.nodes.some((x) => x.status === "held") && <Box stroke="var(--fg)" fill="var(--accent-tint)">Held</Box>}
      </ul>
    </div>
  );
}

function Key({ line, children }: { line: Line; children: React.ReactNode }) {
  return <li className="inline-flex items-center gap-1.5"><svg width="28" height="10" aria-hidden><line x1="0" y1="5" x2="22" y2="5" stroke={INK[line]} strokeWidth={line === "main" ? 3.5 : 1.8} strokeDasharray={line === "call" ? "4 3" : undefined} /><path d="M20,1 L28,5 L20,9 Z" fill={INK[line]} /></svg>{children}</li>;
}
function Box({ children, mule, dashed, stroke = "var(--line-strong)", fill = "#fff" }: { children: React.ReactNode; mule?: boolean; dashed?: boolean; stroke?: string; fill?: string }) {
  return <li className="inline-flex items-center gap-1.5"><svg width="20" height="14" aria-hidden><rect x=".75" y=".75" width="18.5" height="12.5" fill={dashed ? "var(--panel)" : fill} stroke={stroke} strokeWidth={stroke === "var(--line-strong)" ? 1 : 1.6} strokeDasharray={dashed ? "3 2" : undefined} />{mule && <rect width="4" height="14" fill="var(--bad)" />}</svg>{children}</li>;
}
