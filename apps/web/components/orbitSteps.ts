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

export function position(index: number): [number, number, number] {
  const angle = index * Math.PI / 4;
  return [222 * Math.sin(angle), 128 * Math.cos(angle), 52 * Math.sin(angle + 1)];
}
