/**
 * Demo logins. Each person is a fictional employee; signing in sets a signed cookie (HMAC-SHA256), so a browser
 * cannot pretend to be someone else by editing it. The account holder signs in with a hold reference and the last
 * four digits of their phone instead.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { USERS, type Role, type User } from "@/lib/users";

// The live site refuses the public default secret: anyone could sign cookies with it. Without SESSION_SECRET, a
// secret is derived from the database address (itself secret); with neither, only previews and local runs start.
const DEFAULT_SECRET = "scalpel-demo-secret-change-me";
export function secretSource(): "set" | "database" | "default" {
  const s = process.env.SESSION_SECRET;
  if (s && s !== DEFAULT_SECRET && s.length >= 16) return "set";
  return process.env.DATABASE_URL || process.env.POSTGRES_URL ? "database" : "default";
}
function secret(): string {
  const src = secretSource();
  if (src === "set") return process.env.SESSION_SECRET!;
  if (src === "database") return createHmac("sha256", "scalpel-session").update(process.env.DATABASE_URL || process.env.POSTGRES_URL || "").digest("base64url");
  if (process.env.VERCEL_ENV === "production") throw new Error("SESSION_SECRET is missing. Set it (16+ characters) in the Vercel project's environment variables.");
  return DEFAULT_SECRET;
}
const SECRET = secret();
const sign = (v: string) => createHmac("sha256", SECRET).update(v).digest("base64url");
const pack = (v: string) => `${v}.${sign(v)}`;
function unpack(c: string | undefined): string | null {
  if (!c) return null;
  const i = c.lastIndexOf(".");
  if (i < 1) return null;
  const v = c.slice(0, i), sig = Buffer.from(c.slice(i + 1)), want = Buffer.from(sign(v));
  return sig.length === want.length && timingSafeEqual(sig, want) ? v : null;
}

const STAFF = "scalpel_staff";
const HOLDER = "scalpel_holder";
const opts = { httpOnly: true, sameSite: "lax" as const, path: "/", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 12 };

export async function currentUser(): Promise<User | null> {
  const id = unpack((await cookies()).get(STAFF)?.value);
  return USERS.find((u) => u.id === id) ?? null;
}

export async function requireUser(...roles: Role[]): Promise<User> {
  const u = await currentUser();
  if (!u) redirect("/login");
  // The victim never lands on staff sign-in: any page that isn't hers sends her back to her own.
  if (roles.length && !roles.includes(u.role)) redirect(u.role === "victim" ? "/victim" : `/login?denied=${encodeURIComponent(roles.join(","))}`);
  return u;
}

export async function signIn(id: string) {
  const c = await cookies();
  c.delete(HOLDER);
  c.set(STAFF, pack(id), opts);
}
export async function signOut() { const c = await cookies(); c.delete(STAFF); c.delete(HOLDER); }

/** The account holder's session. A staff cookie and a holder cookie never live in one browser together. */
export async function holderRef(): Promise<string | null> {
  const c = await cookies();
  if (c.get(STAFF)?.value) return null;
  return unpack(c.get(HOLDER)?.value);
}
export async function signInHolder(ref: string) { const c = await cookies(); c.delete(STAFF); c.set(HOLDER, pack(ref), { ...opts, maxAge: 60 * 30 }); }

/** Wrong hold look-ups: after 5 in 15 minutes the look-up locks, per browser and per hold reference. */
const TRIES = "scalpel_tries";
const LOCK_MS = 15 * 60_000, MAX_TRIES = 5;
const refTries = new Map<string, number[]>();
const recent = (xs: number[], now: number) => xs.filter((t) => now - t < LOCK_MS);
export async function lookupLocked(ref: string, now = Date.now()): Promise<boolean> {
  const mine = recent((unpack((await cookies()).get(TRIES)?.value) ?? "").split(",").filter(Boolean).map(Number), now);
  return mine.length >= MAX_TRIES || recent(refTries.get(ref) ?? [], now).length >= MAX_TRIES;
}
export async function lookupFailed(ref: string, now = Date.now()) {
  const c = await cookies();
  const mine = recent((unpack(c.get(TRIES)?.value) ?? "").split(",").filter(Boolean).map(Number), now);
  c.set(TRIES, pack([...mine, now].join(",")), { ...opts, maxAge: LOCK_MS / 1000 });
  if (ref) refTries.set(ref, [...recent(refTries.get(ref) ?? [], now), now]);
}
export async function lookupPassed(ref: string) { (await cookies()).delete(TRIES); refTries.delete(ref); }
