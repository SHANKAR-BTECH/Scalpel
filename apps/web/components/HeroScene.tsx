import { RoundedBox } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useRef } from "react";
import { MathUtils, type Group } from "three";
import { Path, SceneCanvas, type CanvasProps, type Point } from "./SceneCanvas";

const ink = "#24262a", gold = "#ffd215", porcelain = "#f4f6fa";
const phone: Point = [-265, 0, 12], bank: Point = [265, 0, 10];
const sims: Point[] = [[-90, 112, -12], [-90, 0, 28], [-90, -112, 4]];
const people: Point[] = [[90, 135, 16], [90, 45, -4], [90, -45, 26], [90, -135, 8]];

function Block({ at, size, color, radius = 3 }: { at: Point; size: Point; color: string; radius?: number }) {
  return <RoundedBox position={at} args={size} radius={Math.min(radius, ...size.map(edge => edge * 0.48))} smoothness={2}>
    <meshStandardMaterial color={color} roughness={0.36} metalness={0.12} />
  </RoundedBox>;
}

function Phone() {
  return <group position={phone} rotation={[0.16, -0.32, -0.14]}>
    <Block at={[0, 0, 0]} size={[108, 202, 21]} radius={10} color={ink} />
    <Block at={[0, 0, 11]} size={[96, 190, 6]} radius={3} color={gold} />
    <Block at={[0, 82, 15]} size={[32, 8, 3]} color={ink} />
    <Block at={[0, -84, 15]} size={[35, 3, 2]} color={ink} />
    {[12, 26, 42, 21, 60, 36, 17, 28, 10].map((height, i) =>
      <Block key={i} at={[(i - 4) * 8, 0, 16]} size={[4, height, 4]} color={ink} />)}
  </group>;
}

function Sim() {
  return <group rotation={[0.14, -0.4, -0.12]}>
    <Block at={[0, 0, 0]} size={[58, 77, 13]} color={porcelain} radius={6} />
    <Block at={[0, -5, 7]} size={[40, 44, 4]} color="#9d7500" />
    {[-1, 0, 1].map(row => [-1, 1].map(col =>
      <Block key={row + ":" + col} at={[col * 9.5, row * 14 - 5, 10]} size={[17, 12, 3]} color={gold} />))}
    <Block at={[0, 26, 7]} size={[22, 3, 2]} color={ink} />
  </group>;
}

function Person() {
  return <group rotation={[0.18, -0.28, 0]} position={[0, 0, 10]}>
    <mesh rotation={[Math.PI / 2, 0, 0]}>
      <cylinderGeometry args={[32, 32, 13, 48]} /><meshStandardMaterial color={porcelain} />
    </mesh>
    <mesh position={[0, 0, 7]}><torusGeometry args={[30, 2, 8, 48]} /><meshStandardMaterial color="#c1c7cf" /></mesh>
    <mesh position={[0, 8, 10]}><sphereGeometry args={[9, 24, 16]} /><meshStandardMaterial color={ink} /></mesh>
    <mesh position={[0, -13, 10]} scale={[1, 0.64, 0.45]}>
      <sphereGeometry args={[17, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color={ink} />
    </mesh>
  </group>;
}

function Bank() {
  return <group position={bank} rotation={[0.22, -0.42, 0]}>
    <Block at={[0, -57, 0]} size={[148, 12, 78]} color={ink} />
    <Block at={[0, -46, 0]} size={[134, 10, 68]} color={porcelain} />
    <Block at={[0, -4, -24]} size={[116, 78, 14]} color={ink} />
    {[-48, -16, 16, 48].map(x => <group key={x} position={[x, -4, 16]}>
      <mesh><cylinderGeometry args={[8, 10, 72, 20]} /><meshStandardMaterial color={porcelain} /></mesh>
      {[-35, 35].map(y => <Block key={y} at={[0, y, 0]} size={[23, 8, 23]} color={porcelain} />)}
    </group>)}
    <Block at={[0, 38, 0]} size={[140, 12, 72]} color={gold} />
    <mesh position={[0, 64, 0]} rotation={[0, Math.PI / 4, 0]} scale={[1, 1, 0.52]}>
      <coneGeometry args={[102, 42, 4]} /><meshStandardMaterial color={ink} />
    </mesh>
  </group>;
}

function Diagram() {
  const rig = useRef<Group>(null);
  const size = useThree(state => state.size);
  useFrame(({ clock, pointer }, delta) => {
    const rotation = rig.current!.rotation;
    const t = clock.elapsedTime * 0.36;
    rotation.y = MathUtils.damp(rotation.y, Math.sin(t) * 0.105 + pointer.x * 0.15, 5, delta);
    rotation.x = MathUtils.damp(rotation.x, Math.cos(t) * 0.04 - pointer.y * 0.12, 5, delta);
  });
  return <group ref={rig} scale={Math.min(size.width / 755, size.height / 390)}>
    {sims.map((sim, i) => <group key={i}>
      <Path start={phone} end={sim} color="#878e98" flow offset={i * 0.34} />
      {[i, i + 1].map(j => <Path key={j} start={sim} end={people[j]!} color="#949aa4" flow offset={j * 0.32 + i * 0.2} />)}
      <group position={sim}><Sim /></group>
    </group>)}
    {people.map((person, i) => <group key={i}>
      <Path start={person} end={bank} color="#282b31" radius={1.6} flow offset={i * 0.24} />
      <group position={person}><Person /></group>
    </group>)}
    <Phone /><Bank />
  </group>;
}

export default function HeroScene(props: CanvasProps) {
  return <SceneCanvas {...props}><Diagram /></SceneCanvas>;
}
