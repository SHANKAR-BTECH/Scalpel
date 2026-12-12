/**
 * The landing page's 3D piece: the path from a scam call to money held, as a slowly turning ring of steps around
 * Scalpel. Pure CSS 3D (no library); it stands still for anyone whose device asks for less motion.
 */
const STEPS = ["Scam call", "SIM box", "Spoofed number", "Victim pays", "Mule account", "Trace", "Hold placed", "Line blocked"];

export function Orbit() {
  return (
    <div className="orbit" aria-hidden data-testid="orbit">
      <div className="orbit-core"><span>Scalpel</span></div>
      <div className="orbit-ring">
        {STEPS.map((s, i) => (
          <span key={s} className={`orbit-node ${i % 2 ? "orbit-phone" : "orbit-money"}`} style={{ "--a": `${(i * 360) / STEPS.length}deg` } as React.CSSProperties}>{s}</span>
        ))}
      </div>
    </div>
  );
}
