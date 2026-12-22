import { Updates } from "@/components/Updates";
import type { Metadata } from "next";
import "./globals.css";
import "./surfaces.css";
import "./sharp.css";
import "./edges.css";
import { Header } from "@/components/Header";
import { Flash } from "@/components/Flash";
import { Motion } from "@/components/Motion";
import { Depth } from "@/components/Depth";

export const metadata: Metadata = {
  title: "Scalpel · hold the scam money, block the scam phone",
  description: "A product for a bank and a telecom company: follow scam money and the phones behind it, hold only the traced amount, block only the real source, and prove every step. Fictional data.",
};

export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      {/* Loaded before anything can be pressed (see the file): it must not wait for the page's own code. */}
      {/* eslint-disable-next-line @next/next/no-sync-scripts */}
      <head><script src="/early.js" /></head>
      <body className="min-h-screen bg-white">
        <Motion>
        <Header />
        <main className="mx-auto w-full max-w-[1760px] px-4 pb-16 pt-6 sm:px-6 lg:px-10">{children}</main>
        <footer className="mx-auto w-full max-w-[1760px] px-4 pb-6 text-[12px] muted sm:px-6 lg:px-10 no-print"><span aria-hidden className="footer-mark" /><span data-testid="sim-banner">Simulation with fictional data. Not legal advice.</span> <a className="link" href="/legal">The law behind Scalpel</a>.</footer>
        <Flash />
        <Depth />
        <Updates />
        </Motion>
      </body>
    </html>
  );
}
