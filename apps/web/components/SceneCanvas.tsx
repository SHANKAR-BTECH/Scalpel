import { Line } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { useMemo, useRef, type ReactNode } from "react";
import { CubicBezierCurve3, Vector3, type Mesh } from "three";

export interface CanvasProps {
  active: boolean;
  onReady: () => void;
  onLost: () => void;
}

export function SceneCanvas({ active, onReady, onLost, children }: CanvasProps & { children: ReactNode }) {
  return (
    <Canvas orthographic camera={{ position: [0, 0, 900], near: 1, far: 2000 }}
      dpr={[1, 1.5]} frameloop={active ? "always" : "never"}
      gl={{ alpha: true, antialias: true, powerPreference: "low-power" }}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener("webglcontextlost", onLost);
        gl.domElement.addEventListener("webglcontextrestored", onReady);
        onReady();
      }}>
      <hemisphereLight intensity={1.85} color="#ffffff" groundColor="#bfc5cd" />
      <directionalLight position={[-250, 400, 500]} intensity={2.2} />
      {children}
    </Canvas>
  );
}

export type Point = [number, number, number];

export function Path({ start, end, color, flow, offset, cut, dim, radius = 1 }: {
  cut?: boolean; dim?: boolean; start: Point; end: Point; color: string; flow: boolean; offset: number; radius?: number;
}) {
  const tube = useRef<Mesh>(null);
  const dash = useRef<React.ComponentRef<typeof Line>>(null);
  const time = useRef(0);
  const particle = useRef<Mesh>(null);
  const curve = useMemo(() => {
    const a = new Vector3(...start), b = new Vector3(...end);
    const mid = (a.x + b.x) / 2;
    if (Math.abs(a.x - b.x) < 1) {
      return new CubicBezierCurve3(a, new Vector3(mid + 165, a.y, a.z), new Vector3(mid + 165, b.y, b.z), b);
    }
    return new CubicBezierCurve3(a, new Vector3(mid, a.y, a.z), new Vector3(mid, b.y, b.z), b);
  }, [start, end]);
  const points = useMemo(() => curve.getPoints(36), [curve]);
  useFrame(({ clock }, dt) => {
    time.current += dt;
    if (dash.current) dash.current.material.opacity = dim ? .2 : .38 + .5 * Math.exp(-time.current / 3);
    if (tube.current) tube.current.geometry.setDrawRange(0, Math.min(36, Math.ceil(time.current * 90)) * 36);
    if (particle.current) particle.current.visible = time.current > .4;
    if (particle.current) curve.getPoint((clock.elapsedTime * 0.38 + offset) % 1, particle.current.position);
  });
  return <>
    {cut ? <Line ref={dash} points={points} dashed dashSize={6} gapSize={5} color="#9298a1" transparent opacity={dim ? .2 : .65} /> : <mesh ref={tube}><tubeGeometry args={[curve, 36, radius, 6, false]} /><meshBasicMaterial color={color} transparent opacity={dim ? .2 : 1} /></mesh>}
    {flow && <mesh ref={particle}>
      <sphereGeometry args={[radius * 3.8, 12, 8]} />
      <meshBasicMaterial color="#ffc400" />
      <mesh><sphereGeometry args={[radius * 7, 12, 8]} /><meshBasicMaterial color="#ffdb35" transparent opacity={0.22} depthWrite={false} /></mesh>
    </mesh>}
  </>;
}
