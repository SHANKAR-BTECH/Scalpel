"use client";
/** The sign-in button says it is working: the first page can take a few seconds to load. */
import { useFormStatus } from "react-dom";

export function SignInButton({ id, first }: { id: string; first: string }) {
  const { pending } = useFormStatus();
  return <button className="btn btn-sm" aria-busy={pending || undefined} data-testid={`login-${id}`}>{pending ? "Signing in…" : `Sign in as ${first}`}</button>;
}
