/** A link to something that isn't there. */
import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-[640px] py-10" data-testid="not-found">
      <p className="label">Not found</p>
      <h1 className="mt-1">There&apos;s nothing at this address</h1>
      <p className="mt-2 muted">The case, hold or alert may have a different number, or the environment was reset.</p>
      <Link href="/" className="btn btn-sm mt-5">Home</Link>
    </div>
  );
}
