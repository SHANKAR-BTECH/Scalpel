"use client";
/** The staff "Sign in" button, hidden on the victim's own entry so she never sees staff sign-in. */
import Link from "next/link";
import { usePathname } from "next/navigation";

export function StaffSignIn() {
  const path = usePathname();
  if (path.startsWith("/victim")) return null;
  return <Link href="/login" className="btn btn-primary btn-sm" data-testid="sign-in">Sign in</Link>;
}
