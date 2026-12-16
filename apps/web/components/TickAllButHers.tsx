"use client";
/** "Not my number": one click ticks every SIM on her ID except her own line. Nothing is ticked until he presses it. */
export function TickAllButHers({ own }: { own: string }) {
  return (
    <button type="button" className="btn btn-ghost btn-sm mb-2" data-testid="ret-tick-all"
      onClick={(e) => {
        const box = (e.currentTarget as HTMLElement).closest("fieldset");
        box?.querySelectorAll<HTMLInputElement>("input[data-testid=ret-sim]").forEach((x) => { x.checked = x.dataset.n !== own; });
      }}>Tick all but hers</button>
  );
}
