"use client";
/** Re-mounts on every page change, so each page settles in: it slides up and tips forward into place. */
import { motion } from "framer-motion";

export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 18, rotateX: -5, transformPerspective: 1400 }} animate={{ opacity: 1, y: 0, rotateX: 0 }} transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }} style={{ transformOrigin: "50% 0%" }}>
      {children}
    </motion.div>
  );
}
