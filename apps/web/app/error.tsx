"use client";
/** Any page that fails shows this instead of a blank screen. */
import Link from "next/link";

export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-[640px] py-10" data-testid="error-screen">
      <p className="label">Something went wrong</p>
      <h1 className="mt-1">This page couldn&apos;t load</h1>
      <p className="mt-2 muted">Nothing you saved is lost: every decision is on the record. Try again, or go back to your home page.</p>
      {error.digest && <p className="mt-2 text-[12.5px] muted">Reference <span className="mono">{error.digest}</span></p>}
      <div className="mt-5 flex gap-2">
        <button type="button" className="btn btn-primary btn-sm" onClick={reset}>Try again</button>
        <Link href="/" className="btn btn-sm">Home</Link>
      </div>
    </div>
  );
}
