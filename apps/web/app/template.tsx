"use client";

import { ViewTransition } from "react";
import { motion } from "framer-motion";
import { useStill } from "@/components/useStill";

export default function Template({ children }: { children: React.ReactNode }) {
  const still = useStill();
  return (
    <ViewTransition name="page" update="none" share={still ? "none" : "route"} enter="none" exit="none">
      <motion.div initial={still ? false : { opacity: 0, y: 12, rotateX: -2, transformPerspective: 1400 }}
        animate={{ opacity: 1, y: 0, rotateX: 0 }}
        transition={{ type: "spring", stiffness: 320, damping: 32 }}
        style={{ transformOrigin: "50% 0%" }}>
        {children}
      </motion.div>
    </ViewTransition>
  );
}
