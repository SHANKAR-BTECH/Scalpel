import { Scene } from "./Scene";

export function Orbit() {
  return (
    <div className="orbit" aria-hidden data-testid="orbit">
      <Scene><div className="hero-still" /></Scene>
      <div className="orbit-labels">{["Phone", "SIMs", "People", "Bank"].map(label => <span key={label}>{label}</span>)}</div>
    </div>
  );
}
