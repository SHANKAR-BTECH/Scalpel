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

export function Path({ start, end, color, flow, offset, radius = 1 }: {
  start: Point; end: Point; color: string; flow: boolean; offset: number; radius?: number;
}) {
  const particle = useRef<Mesh>(null);
  const curve = useMemo(() => {
    const a = new Vector3(...start), b = new Vector3(...end);
    const mid = (a.x + b.x) / 2;
    if (Math.abs(a.x - b.x) < 1) {
      return new CubicBezierCurve3(a, new Vector3(mid + 165, a.y, a.z), new Vector3(mid + 165, b.y, b.z), b);
    }
    return new CubicBezierCurve3(a, new Vector3(mid, a.y, a.z), new Vector3(mid, b.y, b.z), b);
  }, [start, end]);
  useFrame(({ clock }) => {
    if (particle.current) curve.getPoint((clock.elapsedTime * 0.38 + offset) % 1, particle.current.position);
  });
  return <>
    <mesh><tubeGeometry args={[curve, 36, radius, 6, false]} /><meshBasicMaterial color={color} /></mesh>
    {flow && <mesh ref={particle}>
      <sphereGeometry args={[radius * 3.8, 12, 8]} />
      <meshBasicMaterial color="#ffc400" />
      <mesh><sphereGeometry args={[radius * 7, 12, 8]} /><meshBasicMaterial color="#ffdb35" transparent opacity={0.22} depthWrite={false} /></mesh>
    </mesh>}
  </>;
}
