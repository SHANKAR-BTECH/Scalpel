"use client";

import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useStill } from "./useStill";
import type { OrbitSelection } from "./orbitSteps";

const Hero = dynamic(() => import("./HeroScene"), { ssr: false });

class SceneBoundary extends Component<{ children: ReactNode; fallback: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function Scene({ children, orbit }: { orbit?: OrbitSelection; children: ReactNode }) {
  const still = useStill();
  const frame = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [active, setActive] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (still || !window.WebGL2RenderingContext) { setReady(false); return; }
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
  }, [still]);
  const props = { active, onReady: () => setReady(true), onLost: () => setReady(false) };
  return (
    <div ref={frame} className={"hero-stage"}>
      <SceneBoundary fallback={children}>
        {(!ready || still) && children}
        {!still && loaded && <div className="scene-layer" data-ready={ready}>
          <Hero {...props} orbit={orbit} />
        </div>}
      </SceneBoundary>
    </div>
  );
}
