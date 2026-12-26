"use client";
/** Takes back a pick that is not sent yet: nothing chosen, as when the page opened. Without `show` it appears by
 *  itself once a choice in the same fieldset (class "group/pick") is ticked, for forms the browser keeps. */
export function ClearPick({ onClear, show, testid = "clear-pick" }: { onClear?: () => void; show?: boolean; testid?: string }) {
  if (show === false) return null;
  return (
    <span className={show ? "" : "hidden group-has-[:checked]/pick:inline"}>
      <button type="button" data-testid={testid} className="btn btn-ghost btn-sm"
        onClick={(e) => {
          e.currentTarget.closest("fieldset")?.querySelectorAll<HTMLInputElement>("input[type=radio]").forEach((x) => { x.checked = false; });
          onClear?.();
        }}>Clear this pick</button>
    </span>
  );
}
