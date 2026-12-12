export default function Loading() {
  return <div role="status" aria-label="Loading" className="grid gap-4" aria-busy>
    <div className="skeleton h-12 w-1/3" />
    <div className="skeleton h-32" />
    <div className="skeleton h-64" />
  </div>;
}
