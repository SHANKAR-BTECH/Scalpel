import type { CSSProperties, ReactNode } from "react";

// Telco desks use a quiet highlight: soft brown text and near-white tints,
// so flagged items stand out by a thin edge, not by a bright fill.
const CALM = {
  "--warn": "#7d6330",
  "--warn-tint": "#fdfbf4",
  "--hi-tint": "#ffffff",
} as CSSProperties;

export default function TelcoLayout({ children }: { children: ReactNode }) {
  return <div style={CALM}>{children}</div>;
}
