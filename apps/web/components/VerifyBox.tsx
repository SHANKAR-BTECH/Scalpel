"use client";
import { useState } from "react";
import { merkleRoot, verifyEvidencePack, type EvidencePack } from "@scalpel/engine";

export function VerifyBox() {
  const [out, setOut] = useState<{ ok: boolean; problems: string[]; caseId?: string; n?: number } | null>(null);
  const check = async (text: string) => {
    try {
      const p = JSON.parse(text) as EvidencePack;
      if (p.kind !== "scalpel-evidence-pack/v1") throw new Error("not a Scalpel evidence file");
      setOut({ ...(await verifyEvidencePack(p)), caseId: p.caseId, n: p.entries.length });
    } catch (e) {
      setOut({ ok: false, problems: [`Could not read the file: ${(e as Error).message}`] });
    }
  };
  // Samples: the demo's own CASE-001 file, as it is, or with one past record quietly changed.
  // "drop" takes one record out and rebuilds the case fingerprint and certificate, as a careful forger would.
  const sample = async (tamper: boolean | "drop") => {
    const p = (await (await fetch("/api/evidence-sample", { cache: "no-store" })).json()) as EvidencePack;
    if (tamper === "drop" && p.entries.length >= 2) {
      p.entries.splice(Math.floor((p.entries.length - 1) / 2), 1);   // never the newest: see the note on Verify
      p.merkleRoot = await merkleRoot(p.entries.map((e) => e.hash));
      p.certificate.partA["Merkle root of records"] = p.merkleRoot;
    } else if (tamper && p.entries.length) {
      const e = p.entries[Math.floor(p.entries.length / 2)]!;
      e.payload = { ...(e.payload as Record<string, unknown>), note: "changed after the fact" } as typeof e.payload;
    }
    await check(JSON.stringify(p));
  };
  return (
    <div className="card mt-5 p-5">
      <div className="mb-4 flex flex-wrap gap-2">
        <button type="button" className="btn btn-sm" onClick={() => sample(false)} data-testid="sample-ok">Try a sample file</button>
        <button type="button" className="btn btn-sm" onClick={() => sample(true)} data-testid="sample-tampered">Try a tampered sample</button>
        <button type="button" className="btn btn-sm" onClick={() => sample("drop")} data-testid="sample-dropped">Try a sample with a record removed</button>
      </div>
      <input type="file" accept="application/json,.json" aria-label="Choose an evidence file to check" data-testid="verify-file" onChange={async (e) => { const f = e.target.files?.[0]; if (f) await check(await f.text()); }} className="block text-[14px]" />
      <details className="mt-3 text-[13.5px]"><summary className="link">or paste the file&apos;s text</summary>
        <textarea rows={6} className="input mt-2 mono text-[12px]" data-testid="verify-text" onChange={(e) => e.target.value.trim() && check(e.target.value)} />
      </details>
      {out && (
        <div role="status" data-testid="verify-result" className={`mt-4 rounded-xl p-3 text-[14px] ${out.ok ? "bg-[var(--good-tint)] text-[var(--good)]" : "bg-[var(--bad-tint)] text-[var(--bad)]"}`}>
          {out.ok ? <p className="font-semibold">Intact: all {out.n} records for {out.caseId} match their fingerprints.</p> : <><p className="font-semibold">Not intact</p><ul className="mt-1 list-disc pl-5">{out.problems.map((p) => <li key={p}>{p}</li>)}</ul></>}
        </div>
      )}
    </div>
  );
}
