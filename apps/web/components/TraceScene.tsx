import { AnimatePresence, motion } from "framer-motion";
import { Html, RoundedBox } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { MathUtils, type Group } from "three";
import { Path, SceneCanvas, type CanvasProps, type Point } from "./SceneCanvas";
import type { Graph } from "@/lib/server/graph";
import type { TraceView } from "@/lib/server/telco";
import type { TraceProps } from "./Scene";

interface Item {
  id: string;
  label: string;
  sub: string;
  point: Point;
  stage: number;
  cut: boolean;
}

function bankLayout(bank: Graph) {
  const width = bank.cols.length * 270;
  const columns = bank.cols.map((_, i) => bank.nodes.filter(n => n.col === i));
  const height = Math.max(550, ...columns.map(column => column.length * 62 + 70));
  const nodes = columns.flatMap((column, col) => column.map((node, row): Item => ({
    id: node.id, label: node.label, sub: [node.status, node.sub, node.tip].filter(Boolean).join(" · "),
    point: [(col + 0.5) * 270 - width / 2, ((column.length - 1) / 2 - row) * 62, col * 8],
    stage: col + 1, cut: false,
  })));
  const lookup = new Map(nodes.map(n => [n.id, n]));
  const links = bank.edges.flatMap(edge => {
    const a = lookup.get(edge.from), b = lookup.get(edge.to);
    return a && b ? [{ a, b, kind: edge.kind, amount: edge.amount }] : [];
  });
  return { nodes, links, width, height, labels: bank.cols };
}

function layout(view: TraceView, out: Set<string>) {
  const columns = [[{ ...view.device, id: "device" }], view.sims, view.people, view.bank];
  if (!view.bank.length) columns.pop();
  const nodes = columns.flatMap((column, index) => column.map((node, row): Item => ({
    ...node,
    point: [-405 + 810 * index / (columns.length - 1), ((column.length - 1) / 2 - row) * 62, index * 12],
    stage: [1, 2, 4, 6][index]!,
    cut: out.has(node.id),
  })));
  const lookup = new Map(nodes.map(n => [n.id, n]));
  const links = [...view.sims.map(sim => ["device", sim.id] as const), ...view.edges].flatMap(([from, to]) => {
    const a = lookup.get(from), b = lookup.get(to);
    return a && b ? [{ a, b, amount: view.cash.find(c => c.who === a.label && c.caseId === b.label)?.amount, kind: b.stage === 6 ? "money" : b.stage === 4 ? "call" : "sim" }] : [];
  });
  const labels = ["Device", "SIMs" + (view.simsMore ? " (+" + view.simsMore + " more)" : ""),
    "People called" + (view.peopleMore ? " (+" + view.peopleMore + " more)" : "")];
  if (view.bank.length) labels.push("At the bank");
  return { nodes, links, width: 1080, height: 550, labels };
}

function Tile({ item, selected, dim, hover, focus, scale }: {
  scale: number; dim: boolean;
  item: Item; selected: boolean; hover: (node: Item | null) => void; focus: () => void;
}) {
  const tile = useRef<Group>(null);
  const elapsed = useRef(0);
  useFrame((_, dt) => {
    elapsed.current += Math.min(dt, .05);
    const t = elapsed.current;
    const group = tile.current!;
    group.position.y = (selected ? 6 : 0) - 32 * Math.exp(-8 * t) * Math.cos(13 * t);
    group.position.z = MathUtils.damp(group.position.z, selected ? 36 : 0, 10, dt);
  });
  return <group position={item.point}>
    <group ref={tile} position={[0, -32, -54]}>
      <RoundedBox visible={!dim} args={[218, 47, 12]} radius={5} smoothness={1}>
        <meshStandardMaterial color={selected ? "#ffdd35" : item.cut ? "#d4d4d4" : "#e1e4e9"} />
      </RoundedBox>
      <Html center distanceFactor={1} zIndexRange={[4, 1]} position={[0, 0, 7]}>
        <button type="button" className="network-node" style={{ opacity: dim ? .2 : 1, scale: scale * (selected ? 1.04 : 1) }} data-cut={item.cut} data-stage={item.stage}
          aria-pressed={selected} onPointerEnter={() => hover(item)} onPointerLeave={() => hover(null)}
          onFocus={() => hover(item)} onBlur={() => hover(null)} onClick={focus}>
          <strong>{item.label}</strong><span>{item.cut ? "Ruled out" : item.sub}</span>
        </button>
      </Html>
    </group>
  </group>;
}

function MapView({ graph, step, target, hovered, setHover, setTarget }: {
  graph: ReturnType<typeof layout>; step: number; target: Item | null; hovered: Item | null;
  setHover: (node: Item | null) => void; setTarget: (node: Item | null) => void;
}) {
  const rig = useRef<Group>(null);
  const size = useThree(s => s.size);
  const scale = size.width / graph.width;
  useFrame(({ camera, pointer }, dt) => {
    const x = target?.point[0] ?? 0, y = target?.point[1] ?? 0;
    camera.position.x = MathUtils.damp(camera.position.x, x * scale, 8, dt);
    camera.position.y = MathUtils.damp(camera.position.y, y * scale, 8, dt);
    const zoom = target ? 1.32 : 1;
    if (camera.zoom !== zoom) {
      camera.zoom = MathUtils.damp(camera.zoom, zoom, 8, dt);
      if (Math.abs(camera.zoom - zoom) < 0.0001) camera.zoom = zoom;
      camera.updateProjectionMatrix();
    }
    rig.current!.rotation.y = MathUtils.damp(rig.current!.rotation.y, -0.11 + pointer.x * 0.045, 5, dt);
  });
  const active = target ?? hovered;
  const near = new Set([active?.id]);
  for (const {a,b} of graph.links) {
    if (active && (a.id === active.id || b.id === active.id)) { near.add(a.id); near.add(b.id); }
  }
  const max = Math.max(1, ...graph.links.map(link => link.amount ?? 0));
  return <group scale={scale} ref={rig} rotation={[0.16, -0.11, 0]}>
    {graph.links.map(({ a, b, kind, amount }, i) => {
      if (step < Math.max(a.stage, b.stage)) return null;
      const cut = a.cut || b.cut;
      const dim = active && active.id !== a.id && active.id !== b.id;
      const money = kind === "money";
      const color = cut || dim ? "#d6d9df" : money ? "#181b20" : kind === "call" ? "#bc493c" : "#939aa5";
      return <Path key={i} start={a.point} end={b.point} color={color} flow={money && !cut && !dim}
        cut={cut} dim={!!dim} radius={money ? 1.25 + Math.sqrt((amount ?? 0) / max) * 1.5 : 1} offset={i * 0.29} />;
    })}
    {graph.nodes.map(node => step >= node.stage && <Tile dim={!!active && !near.has(node.id)} key={node.id} item={node} scale={scale}
      selected={active?.id === node.id} hover={setHover} focus={() => setTarget(target?.id === node.id ? null : node)} />)}
  </group>;
}

export default function TraceScene(props: TraceProps & CanvasProps) {
  const { step, active: running, onReady, onLost } = props;
  const bank = "bank" in props ? props.bank : null;
  const view = "view" in props ? props.view : null;
  const out = "out" in props ? props.out : null;
  const graph = useMemo(() => bank ? bankLayout(bank) : layout(view!, out!), [bank, view, out]);
  const [hoverId, setHoverId] = useState<string | undefined>();
  const [targetId, setTargetId] = useState<string | undefined>();
  const reset = "reset" in props ? props.reset : undefined;
  useEffect(() => { setTargetId(undefined); setHoverId(undefined); }, [reset]);
  useEffect(() => {
    if (!targetId) return;
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); setTargetId(undefined); setHoverId(undefined); }
    }
    document.addEventListener("keydown", escape, true);
    return () => document.removeEventListener("keydown", escape, true);
  }, [targetId]);
  useEffect(() => {
    if (step === 0) { setTargetId(undefined); setHoverId(undefined); }
  }, [step]);
  const hovered = graph.nodes.find(node => node.id === hoverId && node.stage <= step) ?? null;
  const target = graph.nodes.find(node => node.id === targetId && node.stage <= step) ?? null;
  const setHover = (node: Item | null) => setHoverId(node?.id);
  const container = useRef<HTMLDivElement>(null);
  const setTarget = (node: Item | null) => {
    setHoverId(undefined);
    setTargetId(node?.id);
    const viewport = container.current?.closest(".trace-stage");
    if (node && viewport) {
      viewport.scrollTo({ left: (viewport.scrollWidth - viewport.clientWidth) / 2, behavior: "smooth" });
    }
  };
  const active = target ?? hovered;
  return <div className="network" ref={container} data-testid={bank ? "bank-network" : "trace-graph"}>
    <div style={{ minWidth: graph.width * 0.88 }}>
      <div className="network-labels">{graph.labels.map(label => <span key={label}>{label}</span>)}</div>
      <div className="network-space" style={{ aspectRatio: graph.width / graph.height }}>
        <SceneCanvas active={running} onReady={onReady} onLost={onLost}>
          <MapView {...{ graph, step, target, hovered, setHover, setTarget }} />
        </SceneCanvas>
      </div>
    </div>
    <AnimatePresence>{target && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="focus-shade" onClick={() => setTarget(null)}>
      <motion.aside initial={{ x: 100 }} animate={{ x: 0 }} exit={{ x: 100 }} transition={{type:"spring", stiffness:340, damping:32}} onClick={e => e.stopPropagation()}>
        <p className="label">Evidence</p>
        <h3>{target.label}</h3><p>{target.sub}</p>
        {target.cut && <p>Ruled out</p>}
        <button className="btn btn-sm" onClick={() => setTarget(null)}>Close evidence</button>
      </motion.aside>
    </motion.div>}</AnimatePresence>
    <div className="network-evidence">
      <span>{active ? <><strong>{active.label}</strong> · {active.sub}{active.cut && " · Ruled out"}</> : "Hover for evidence or select a node to focus."}</span>
      {bank && target && <button className="btn btn-sm" onClick={() => setTarget(null)}>Reset view</button>}
    </div>
  </div>;
}
