export const steps = [
  ["Scam call", "A handset starts the call."],
  ["Spoofed number", "The caller shows a different number."],
  ["SIM box", "Several SIMs carry the calls."],
  ["Victim pays", "The caller tricks someone into paying."],
  ["Mule account", "The payment reaches another account."],
  ["Trace", "The bank follows the payment."],
  ["Hold placed", "The bank holds the traced share."],
  ["Line blocked", "The operator blocks the scam line."],
] as const;

// Circular paths in the same inclined plane. The inner planets lap the outer ones.
export const incline = Math.acos(.49);
export const roll = .18;
export const planets = steps.map((_, i) => ({
  radius: 91 + i * 28,
  size: [10, 14, 11, 16, 13, 18, 14, 16][i]!,
  phase: [2.8, 5.3, 1.1, 3.7, .34, 2.34, 4.62, 6.04][i]!,
  period: 15 * Math.pow(1.21, i),
  color: ["#292e38", "#ffca18", "#a4b1bf", "#343842", "#fffaf0", "#ffca18", "#525966", "#fffaf0"][i]!,
}));

export interface OrbitSelection {
  selected: number | null;
  select: (index: number | null) => void;
}
