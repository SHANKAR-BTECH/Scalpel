import { useFrame, useThree } from "@react-three/fiber";
import { useRef } from "react";
import { MathUtils, type Group, type Mesh, type MeshBasicMaterial } from "three";
import { SceneCanvas, type CanvasProps } from "./SceneCanvas";
import { planets, incline, roll, type OrbitSelection } from "./orbitSteps";

function Planet({ index, orbit }: { index: number; orbit?: OrbitSelection }) {
  const { radius, size, phase, period, color } = planets[index]!;
  const planet = useRef<Group>(null);
  const track = useRef<MeshBasicMaterial>(null);
  const angle = useRef(phase);
  const selected = orbit?.selected === index;
  useFrame((_, dt) => {
    const step = Math.min(dt, .05);
    if (orbit?.selected == null) angle.current += step * Math.PI * 2 / period;
    const body = planet.current!;
    body.position.set(radius * Math.cos(angle.current), radius * Math.sin(angle.current), 0);
    body.scale.setScalar(MathUtils.damp(body.scale.x, selected ? 1.35 : 1, 10, step));
    body.rotation.y += step * .42;
    track.current!.opacity = MathUtils.damp(track.current!.opacity, selected ? 1 : .42, 8, step);
  });

  return <>
    <mesh>
      <torusGeometry args={[radius, selected ? 1.65 : .65, 5, 128]} />
      <meshBasicMaterial ref={track} transparent depthWrite={false} opacity={.42} color={selected ? "#d99e00" : "#929bad"} />
    </mesh>
    <group ref={planet} rotation={[.2, 0, .26]}
      onPointerOver={e => { e.stopPropagation(); orbit?.select(index); }}
      onPointerOut={() => orbit?.select(null)}>
      <mesh>
        <sphereGeometry args={[size, 28, 18]} />
        <meshStandardMaterial color={color} roughness={.32} metalness={.14}
          emissive="#ffe14d" emissiveIntensity={selected ? .4 : 0} />
      </mesh>
      {(index === 5 || index === 3) && <mesh rotation={[-.2, .22, 0]}>
        <torusGeometry args={[size * 1.53, 1.9, 8, 64]} />
        <meshStandardMaterial color={index === 5 ? "#655938" : "#ffcf26"} />
      </mesh>}
      {index === 7 && <mesh position={[size + 9, 0, 0]}>
        <sphereGeometry args={[4, 12, 8]} /><meshStandardMaterial color="#292e38" />
      </mesh>}
    </group>
  </>;
}

function Diagram({ orbit }: { orbit?: OrbitSelection }) {
  const rig = useRef<Group>(null);
  const sun = useRef<Mesh>(null);
  const money = useRef<Mesh>(null);
  const tint = useRef<MeshBasicMaterial>(null);
  const time = useRef(0);
  const scale = useThree(s => s.size.width / 640);
  useFrame(({ camera, pointer }, dt) => {
    const step = Math.min(dt, .05);
    time.current += step;
    const t = time.current;
    const tilt = (v: number) => MathUtils.clamp(v, -1, 1) * .065;
    const r = rig.current!.rotation;
    r.x = MathUtils.damp(r.x, tilt(pointer.y), 4, step);
    r.y = MathUtils.damp(r.y, tilt(pointer.x), 4, step);
    sun.current!.rotation.y = t * .3;
    // Spiral out through all eight stages. Fade at the ends to restart the path.
    const progress = t % 14 / 14;
    const stage = progress * (planets.length - 1);
    const radius = planets[0]!.radius + stage * (planets[1]!.radius - planets[0]!.radius);
    const angle = progress * Math.PI * 6;
    money.current!.position.set(radius * Math.cos(angle), radius * Math.sin(angle), 0);
    money.current!.scale.setScalar(Math.min(1, progress * 30, (1 - progress) * 30));
    tint.current!.color.set(stage < 6 ? "#ca312a" : "#148050");
    if (t < 2) { camera.zoom = 1 - .14 * Math.exp(-4 * t); camera.updateProjectionMatrix(); }
  });

  return <group ref={rig} scale={scale}>
    <mesh ref={sun}>
      <sphereGeometry args={[47, 48, 32]} />
      <meshPhysicalMaterial color="#ffd322" roughness={.28} clearcoat={1} emissive="#ffb400" emissiveIntensity={.24} />
    </mesh>
    <mesh position={[0, 0, 47]} rotation={[0, 0, .82]}>
      <boxGeometry args={[42, 8, 2]} /><meshBasicMaterial color="#191c22" />
    </mesh>
    <group rotation={[incline, 0, roll, "ZXY"]}>
      {planets.map((p, i) => <Planet key={p.radius} index={i} orbit={orbit} />)}
      <mesh ref={money}><sphereGeometry args={[5, 12, 8]} /><meshBasicMaterial ref={tint} /></mesh>
    </group>
  </group>;
}

export default function HeroScene({ orbit, ...props }: CanvasProps & { orbit?: OrbitSelection }) {
  return <SceneCanvas {...props}><Diagram orbit={orbit} /></SceneCanvas>;
}
