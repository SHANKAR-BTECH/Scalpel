import { Html } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useRef, useState } from "react";
import { CatmullRomCurve3, MathUtils, Vector3, type Group, type Mesh } from "three";
import { SceneCanvas, type CanvasProps } from "./SceneCanvas";
import { steps, position } from "./orbitSteps";

const track = new CatmullRomCurve3(steps.map((_, i) => new Vector3(...position(i))), true);

function Diagram() {
  const rig = useRef<Group>(null);
  const core = useRef<Group>(null);
  const money = useRef<Mesh>(null);
  const [over, setOver] = useState<number>();
  const scale = useThree(s => s.size.width / 640);
  useFrame(({ camera, clock, pointer }, dt) => {
    const t = clock.elapsedTime;
    const tilt = (v: number) => MathUtils.clamp(v, -1, 1) * .095;
    const r = rig.current!.rotation;
    r.x = MathUtils.damp(r.x, tilt(pointer.y), 4, dt);
    r.y = MathUtils.damp(r.y, tilt(pointer.x) + .04 * Math.sin(t * .42), 4, dt);
    core.current!.rotation.y = t * .36;
    const progress = t % 12 / 12;
    track.getPoint(progress, money.current!.position);
    const material = money.current!.material;
    if ("color" in material) (material.color as import("three").Color).set(progress < .75 ? "#ca312a" : "#148050");
    const zoom = 1 - .12 * Math.exp(-4 * t);
    if (t < 3) { camera.zoom = zoom; camera.updateProjectionMatrix(); }
  });

  return <group ref={rig} scale={scale}>
    <mesh><tubeGeometry args={[track, 128, 1.7, 6, true]} /><meshStandardMaterial color="#a1a8af" /></mesh>
    <mesh ref={money}><sphereGeometry args={[6, 16, 12]} /><meshBasicMaterial /></mesh>
    <group ref={core} rotation={[.36, 0, -.5]}>
      <mesh><sphereGeometry args={[76, 64, 40]} /><meshPhysicalMaterial color="#ffd000" roughness={.29} metalness={.18} clearcoat={1} /></mesh>
      {[-.19, 0, .19].map(angle => <mesh key={angle} rotation={[Math.PI / 2 + angle, 0, 0]}>
        <torusGeometry args={[78, angle ? 1 : 4, 12, 100]} /><meshStandardMaterial color={angle ? "#fff2a1" : "#252629"} />
      </mesh>)}
    </group>
    {steps.map(([name, detail], i) => <group key={name} position={position(i)}>
      <mesh><sphereGeometry args={[12, 16, 12]} /><meshStandardMaterial color="#ffe14d" /></mesh>
      <Html center zIndexRange={over === i ? [6, 5] : [3, 1]}>
        <button type="button" className="waypoint" data-bottom={i > 2 && i < 6}
          onPointerEnter={() => setOver(i)} onPointerLeave={() => setOver(undefined)}
          onFocus={() => setOver(i)} onBlur={() => setOver(undefined)}>
          {name}<span>{detail}</span>
        </button>
      </Html>
    </group>)}
  </group>;
}
export default function HeroScene(props: CanvasProps) {
  return <SceneCanvas {...props}><Diagram /></SceneCanvas>;
}
