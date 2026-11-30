"use client";
/** A number the victims saw on their screens. The officer checks it with the network herself; the page gives
 *  the facts, not a verdict on whether to block it. */
import { useState } from "react";

export function CallerCheck({ msisdn, calls, spoofed, isProtected, owner }: { msisdn: string; calls: number; spoofed: boolean; isProtected: boolean; owner?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3 rounded-xl border border-[var(--line)] p-3 text-[13px]" data-testid="caller-check">
      <p><span className="label block">Number victims saw</span><span className="mono">{msisdn}</span> <span className="muted">· on {calls} call{calls === 1 ? "" : "s"}</span></p>
      {!open ? (
        <button type="button" className="btn btn-sm mt-2" onClick={() => setOpen(true)} data-testid="caller-check-run">Check this number with the network</button>
      ) : spoofed ? (
        <div className="mt-2" data-testid="spoof-note">
          <p>Owner on record: {isProtected ? `${owner ?? "a business"} (registered 1600-series business number)` : `${owner ?? "a customer"} (ordinary customer line)`}.</p>
          <p className="mt-1">Calls from this number to the victims on the network: none. They came in through an internet calling line (SIP trunk), where the caller sets the number shown. Blocking this number would cut off its real owner.</p>
        </div>
      ) : (
        <p className="mt-2" data-testid="caller-real">The network shows the calls to the victims did come from this SIM.</p>
      )}
    </div>
  );
}
