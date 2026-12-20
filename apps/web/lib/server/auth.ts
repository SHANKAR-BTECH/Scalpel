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

/** A sign-in carries its own time inside the signature, so a copied cookie stops working when the session ends
 *  even if a browser keeps it longer. */
const packTimed = (v: string, now = Date.now()) => pack(`${v}|${now}`);
function unpackTimed(c: string | undefined, maxAgeMs: number, now = Date.now()): string | null {
  const v = unpack(c);
  const i = v?.lastIndexOf("|") ?? -1;
  if (!v || i < 1) return null;
  const at = Number(v.slice(i + 1));
  return Number.isFinite(at) && at <= now + 60_000 && now - at < maxAgeMs ? v.slice(0, i) : null;
}

const STAFF = "scalpel_staff";
const HOLDER = "scalpel_holder";
const opts = { httpOnly: true, sameSite: "lax" as const, path: "/", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 12 };

export async function currentUser(): Promise<User | null> {
  const id = unpackTimed((await cookies()).get(STAFF)?.value, opts.maxAge * 1000);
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
  c.set(STAFF, packTimed(id), opts);
}
export async function signOut() { const c = await cookies(); c.delete(STAFF); c.delete(HOLDER); }

/** The account holder's session. A staff cookie and a holder cookie never live in one browser together. */
export async function holderRef(): Promise<string | null> {
  const c = await cookies();
  if (c.get(STAFF)?.value) return null;
  return unpackTimed(c.get(HOLDER)?.value, HOLDER_MAX_S * 1000);
}
const HOLDER_MAX_S = 60 * 30;
export async function signInHolder(ref: string) { const c = await cookies(); c.delete(STAFF); c.set(HOLDER, packTimed(ref), { ...opts, maxAge: HOLDER_MAX_S }); }

/** Wrong look-ups (hold reference, victim complaint): after 5 in 15 minutes the look-up locks, per browser and per
 *  reference. The per-reference count lives in the database, so every server copy sees it; a right answer clears it. */
const TRIES = "scalpel_tries";
const LOCK_MS = 15 * 60_000, MAX_TRIES = 5;
const recent = (xs: number[], now: number) => xs.filter((t) => now - t < LOCK_MS);
async function sec() { return (await import("./store")).store(); }
async function ip() { return (await import("./guard")).clientKey(); }
export async function lookupLocked(ref: string, now = Date.now()): Promise<boolean> {
  const mine = recent((unpack((await cookies()).get(TRIES)?.value) ?? "").split(",").filter(Boolean).map(Number), now);
  if (mine.length >= MAX_TRIES) return true;
  return ref ? (await (await sec()).secWrong(ref, now - LOCK_MS)) >= MAX_TRIES : false;
}
export async function lookupFailed(ref: string, now = Date.now()) {
  const c = await cookies();
  const mine = recent((unpack(c.get(TRIES)?.value) ?? "").split(",").filter(Boolean).map(Number), now);
  c.set(TRIES, pack([...mine, now].join(",")), { ...opts, maxAge: LOCK_MS / 1000 });
  if (ref) await (await sec()).secLog({ at: now, kind: "wrong", who: await ip(), key: ref.slice(0, 40) });
}
export async function lookupPassed(ref: string, now = Date.now()) {
  (await cookies()).delete(TRIES);
  await (await sec()).secLog({ at: now, kind: "pass", who: await ip(), key: ref.slice(0, 40) });
}
/** A staff, victim or holder sign-in, kept with the security events (who, from which address). */
export async function logSignIn(who: string) {
  try {
    const key = await ip();
    (await import("./log")).log("info", "sign_in", { who, ip: key });
    await (await sec()).secLog({ at: Date.now(), kind: "signin", who, key });
  } catch { /* never block a sign-in on logging */ }
}

/** The admin can wipe the shared desk, so on the live site the admin sign-in can need a passcode (ADMIN_PASSCODE in
 *  the host's settings, 8+ characters). Without one set, the admin signs in like everyone else. */
export function adminLocked(): boolean { return (process.env.ADMIN_PASSCODE ?? "").length >= 8; }
export function adminCodeOk(typed: string): boolean {
  if (!adminLocked()) return true;
  const a = createHmac("sha256", "scalpel-admin").update(typed).digest(), b = createHmac("sha256", "scalpel-admin").update(process.env.ADMIN_PASSCODE!).digest();
  return timingSafeEqual(a, b);
}
