"use client";
/** Top-bar navigation with a yellow marker slides under the open one. */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useStill } from "./useStill";
import { motion } from "framer-motion";

export function NavLinks({ links }: { links: { href: string; label: string; badge: number }[] }) {
  const still = useStill();
  const path = usePathname();
  const match = (href: string) => path === href || path.startsWith(href + "/") || (href === "/inbox" && path.startsWith("/case/"));
  // Only the closest link is marked: /telco/work marks Workbench, not Alerts too.
  const best = links.filter((l) => match(l.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const isOn = (href: string) => href === best;
  return (
    <nav className="tabbar no-scrollbar order-last w-full overflow-x-auto sm:order-none sm:w-auto sm:overflow-visible" aria-label="Main">
      {links.map((l) => {
        const on = isOn(l.href);
        return (
          <Link key={l.href} href={l.href} aria-current={on ? "page" : undefined} className={`tab ${on ? "tab-on" : ""}`}>
            {l.label}
            {l.badge > 0 && <span className="tab-badge">{l.badge}</span>}
            {on && <motion.span layoutId={still ? undefined : "nav-marker"} transition={{ type: "spring", stiffness: 460, damping: 36 }} className="tab-marker" aria-hidden />}
          </Link>
        );
      })}
    </nav>
  );
}
