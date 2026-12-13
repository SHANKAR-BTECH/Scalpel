"use client";
/**
 * The top of Imran's desk: his shift as it runs. A clock on the shift, what is open and what is at risk, the latest
 * calls on the lines he watches (newest first), and the follow-ups that come back to him: bank replies to his
 * handoffs, calls Ravi sent back, record requests. The clocks tick on screen from the record's time.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { Clock, PhoneOutgoing, Reply } from "lucide-react";
import { inr } from "@/lib/format";

export interface FeedCall { id: string; at: number; line: string; alert: string; to: string; shown: string | null; seconds: number; paid: number | null }
export interface FollowUp { key: string; text: string; href: string; due: number | null; tone: "good" | "warn" | "bad" | "plain" }
export interface ShiftDeskProps {
  now: number; start: number; label: string;
  stats: { open: number; atRisk: number; replies: number; decided: number };
  feed: FeedCall[]; follow: FollowUp[];
}

const hms = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return `${h} h ${String(m).padStart(2, "0")} min ${String(x).padStart(2, "0")} s`; };
const since = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const left = (ms: number) => { const m = Math.round(ms / 60_000); return m < 0 ? `late by ${m <= -60 ? `${Math.floor(-m / 60)} h ${-m % 60} min` : `${-m} min`}` : m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min left` : `${m} min left`; };

export function ShiftDesk(p: ShiftDeskProps) {
  const [mounted] = useState(() => Date.now());
  const [tick, setTick] = useState(mounted);
  useEffect(() => { const t = setInterval(() => setTick(Date.now()), 1000); return () => clearInterval(t); }, []);
  const now = p.now + (tick - mounted);
  return (
    <section className="mt-4 grid gap-4 lg:grid-cols-[1.1fr_1fr]" data-testid="shift-desk">
      <div className="card p-4" data-flat>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="flex items-center gap-2"><Clock size={16} aria-hidden />Your shift</h2>
          <span className="mono text-[13px]" data-testid="shift-clock">{p.label} · on shift {hms(now - p.start)}</span>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 text-[13px]" data-testid="shift-stats">
          <div className="rounded-xl bg-[var(--phone-tint,#eef4ff)] px-3 py-2"><dt className="label">Alerts open</dt><dd className="text-[18px] font-semibold">{p.stats.open}</dd></div>
          <div className="rounded-xl bg-[var(--good-tint,#eaf7ef)] px-3 py-2"><dt className="label">Bank can still hold</dt><dd className="text-[18px] font-semibold">{inr(p.stats.atRisk)}</dd></div>
          <div className="rounded-xl bg-white/70 px-3 py-2"><dt className="label">Awaiting bank replies</dt><dd className="text-[18px] font-semibold">{p.stats.replies}</dd></div>
          <div className="rounded-xl bg-white/70 px-3 py-2"><dt className="label">Decided this shift</dt><dd className="text-[18px] font-semibold">{p.stats.decided}</dd></div>
        </dl>
        <p className="label mt-4 flex items-center gap-1.5"><Reply size={12} aria-hidden />Coming back to you</p>
        {p.follow.length === 0 ? <p className="mt-1 text-[13px] muted">Nothing waiting on you from the bank, Ravi or the police.</p> : (
          <ul className="mt-1.5 space-y-1.5 text-[13px]" data-testid="shift-follow">
            {p.follow.map((f) => (
              <li key={f.key} className="flex flex-wrap items-baseline justify-between gap-x-3" data-testid="follow-up">
                <Link href={f.href} className={`link ${f.tone === "good" ? "text-[var(--good,#1a7f4b)]" : f.tone === "bad" ? "text-[var(--bad)]" : f.tone === "warn" ? "text-[var(--warn)]" : ""}`}>{f.text}</Link>
                {f.due !== null && <span className={`chip ${f.due - now < 0 ? "chip-bad" : "chip-grey"} mono`} data-testid="follow-clock">{left(f.due - now)}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="card p-4" data-flat>
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="flex items-center gap-2"><PhoneOutgoing size={16} aria-hidden />Calls on watched lines</h2>
          <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--bad)]"><span className="inline-block h-2 w-2 animate-pulse rounded-full bg-[var(--bad)]" aria-hidden />Recent calls</span>
        </div>
        <ul className="mt-2 divide-y divide-[var(--line)] text-[13px]" data-testid="shift-feed">
          {p.feed.map((c) => (
            <li key={c.id} className="py-1.5" data-testid="feed-call">
              <Link href={`/telco/${c.alert}`} className="grid grid-cols-[78px_1fr] gap-x-2 hover:bg-white/60">
                <span className="mono text-[12px] muted">{since(now - c.at)}</span>
                <span><b>{c.line}</b> called <b>{c.to}</b>, {c.seconds >= 60 ? `${Math.round(c.seconds / 60)} min` : `${c.seconds} s`}{c.shown ? <span className="text-[var(--warn)]"> · showed {c.shown}</span> : null}{c.paid ? <span className="text-[var(--bad)]"> · paid {inr(c.paid)} after</span> : null}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
