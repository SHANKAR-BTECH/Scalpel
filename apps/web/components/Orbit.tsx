"use client";

import { useState } from "react";
import { Scene } from "./Scene";
import { steps, planets, incline, roll } from "./orbitSteps";

function StillSystem({ selected }: { selected: number | null }) {
  const ratio = Math.cos(incline);
  return <svg className="hero-still" viewBox="-320 -180 640 360" aria-hidden>
    <defs>
      <radialGradient id="sun" cx=".33" cy=".2" r=".8">
        <stop stopColor="#fffadb"/><stop offset=".42" stopColor="#ffe14d"/><stop offset="1" stopColor="#eba506"/>
      </radialGradient>
      <radialGradient id="shade" cx=".3" cy=".2" r=".85">
        <stop stopColor="white" stopOpacity=".7"/><stop offset=".55" stopOpacity="0"/><stop offset="1" stopOpacity=".42"/>
      </radialGradient>
    </defs>
    <g transform={`rotate(${-roll * 180 / Math.PI})`}>
      {planets.map(({radius}, i) => <ellipse key={radius} rx={radius} ry={radius * ratio} fill="none"
        stroke={selected === i ? "#d4a200" : "#c8cbd0"} strokeWidth={selected === i ? 3 : 1.2} />)}
      <circle r="47" fill="url(#sun)" />
      <path d="M-16 10L16 -14L19 -9L-8 15Z" fill="#191c22" />
      {planets.map(({radius, phase, size, color}, i) =>
        <g key={radius} transform={`translate(${Math.cos(phase) * radius} ${-Math.sin(phase) * radius * ratio})`}>
          <circle r={size} fill={color} stroke={selected === i ? "#ffc400" : "#acb1ba"} />
          <circle r={size} fill="url(#shade)" />
          {i === 5 && <ellipse rx="29" ry="6" fill="none" stroke="#625b45" strokeWidth="3" />}
        </g>)}
    </g>
  </svg>;
}

export function Orbit() {
  const [selected, select] = useState<number | null>(null);
  return <div className="orbit" data-testid="orbit">
    <Scene orbit={{selected, select}}><StillSystem selected={selected} /></Scene>
    <div className="planet-key">
      {steps.map(([name, detail], i) =>
        <button key={name} type="button" className="waypoint" data-active={selected === i}
          aria-label={name + ". " + detail} onFocus={() => select(i)} onBlur={() => select(null)}
          onPointerEnter={() => select(i)} onPointerLeave={() => select(null)}
          onClick={() => select(i)} onKeyDown={e => { if (e.key === "Escape") select(null); }}>
          <b>0{i + 1}</b>{name}
        </button>)}
      {selected !== null && <span className="planet-note">{steps[selected]![1]}</span>}
    </div>
  </div>;
}
