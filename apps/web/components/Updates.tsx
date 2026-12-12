"use client";
import { useEffect } from "react";
import { useStill } from "./useStill";

// Animate changed server-rendered values without replacing text or remounting controls.
export function Updates() {
  const still = useStill();
  useEffect(() => {
    if (still) return;
    const observer = new MutationObserver(records => {
      for (const record of records) {
        if (record.type === "characterData") {
          const el = record.target.parentElement;
          if (!el || el.closest("[data-counter]") || !el.matches(".money,.timer") || el.textContent === record.oldValue) continue;
          el.animate([{ opacity: .35, translate: "0 6px" }, { opacity: 1, translate: "0 0" }], { duration: 320, easing:"ease-out" });
        } else for (const node of record.addedNodes) {
          if (node instanceof HTMLElement && node.matches(".board-row,.queue-item,[data-testid=case-row]")) {
            node.animate([{ translate: "0 -8px", backgroundColor:"#fff4bb" }, { translate:"0 0", backgroundColor:"transparent" }], {duration:650, easing:"ease-out"});
          }
        }
      }
    });
    observer.observe(document.querySelector("main")!, { subtree:true, childList:true, characterData:true, characterDataOldValue:true });
    return () => observer.disconnect();
  }, [still]);
  return null;
}
