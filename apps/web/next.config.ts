import type { NextConfig } from "next";

// Browser-side locks for every page: nothing loads from other sites, no other site can frame the desk (clickjacking),
// files are never guessed as another type, and the browser always uses HTTPS. Development keeps 'unsafe-eval'
// because Next's dev server needs it; the live site does not.
const dev = process.env.NODE_ENV !== "production";
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

// A server app: logins, a shared database (Neon Postgres when DATABASE_URL is set) and live updates.
const config: NextConfig = {
  transpilePackages: ["@scalpel/engine"],
  // Type checking runs separately (`pnpm typecheck`) with the repo's TypeScript version.
  typescript: { ignoreBuildErrors: true },
  // Don't tell visitors which framework runs the site.
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
};

export default config;
