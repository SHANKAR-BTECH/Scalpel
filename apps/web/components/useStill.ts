"use client";

import { useSyncExternalStore } from "react";

const preference = "(prefers-reduced-motion: reduce), (max-width: 767px)";
function subscribe(update: () => void) {
  const media = matchMedia(preference);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

export function useStill() {
  return useSyncExternalStore(subscribe, () => matchMedia(preference).matches, () => true);
}
