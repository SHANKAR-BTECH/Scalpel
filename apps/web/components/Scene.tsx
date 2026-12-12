"use client";

import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useStill } from "./useStill";
import type { OrbitSelection } from "./orbitSteps";
import type { Graph } from "@/lib/server/graph";
import type { TraceView } from "@/lib/server/telco";

const Hero = dynamic(() => import("./HeroScene"), { ssr: false });
const Network = dynamic(() => import("./TraceScene"), { ssr: false });

export type TraceProps = { view: TraceView; reset?: number; out: Set<string>; step: number } | { bank: Graph; step: number };

class SceneBoundary extends Component<{ children: ReactNode; fallback: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function Scene({ trace, children, orbit, flat = false }: { orbit?: OrbitSelection; flat?: boolean; trace?: TraceProps; children: ReactNode }) {
  const still = useStill();
  const frame = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [active, setActive] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (flat || still || !window.WebGL2RenderingContext) { setReady(false); return; }
    let visible = false;
    const update = () => setActive(visible && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      if (visible) setLoaded(true);
      update();
    });
    observer.observe(frame.current!);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [still, flat]);
  const props = { active, onReady: () => setReady(true), onLost: () => setReady(false) };
  return (
    <div ref={frame} className={trace ? "trace-stage" : "hero-stage"}>
      <SceneBoundary fallback={children}>
        {(flat || !ready || still) && children}
        {!flat && !still && loaded && <div className="scene-layer" data-ready={ready}>
          {trace ? <Network {...props} {...trace} /> : <Hero {...props} orbit={orbit} />}
        </div>}
      </SceneBoundary>
    </div>
  );
}
