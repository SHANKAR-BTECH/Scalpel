/** One plain bar: how much of a limit is used. Turns amber at 60% and red at 85%. */
export function UsageMeter({ label, used, of, text, testid }: { label: string; used: number; of: number; text: string; testid?: string }) {
  const pct = of > 0 ? Math.min(100, (used / of) * 100) : 0;
  const tone = pct >= 85 ? "var(--bad)" : pct >= 60 ? "var(--warn, #b7791f)" : "var(--good)";
  return (
    <div data-testid={testid} data-pct={Math.round(pct)}>
      <div className="flex justify-between gap-3 text-[13px]"><b>{label}</b><span className="muted">{text}</span></div>
      <div className="mt-1 h-2 border border-[var(--line)]" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
        <div className="h-full" style={{ width: `${Math.max(pct, used > 0 ? 1 : 0)}%`, background: tone }} />
      </div>
    </div>
  );
}
