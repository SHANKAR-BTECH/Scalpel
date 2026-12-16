// @vitest-environment node
/** Court round 2, F5: the supervisor sees, without a click, that the officer sent her plan past Scalpel's warnings. */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryStore, useStore } from "@/lib/server/store";
import { desk } from "@/lib/server/desk";
import { OfficerWork } from "./OfficerWork";

describe("OfficerWork summary", () => {
  it("names the warnings she sent past in the closed summary line", async () => {
    useStore(new MemoryStore());
    const d = await desk();
    d.handovers.set("CASE-001", { text: "Note", by: "priya", at: d.now, warnings: ["₹1 of victims' money is not held."] });
    const html = renderToStaticMarkup(<OfficerWork d={d} caseId="CASE-001" />);
    const summary = html.slice(html.indexOf("<summary"), html.indexOf("</summary>"));
    expect(summary).toContain("sent past 1 warning");
    expect(summary).not.toContain("1 warnings");
    d.handovers.set("CASE-001", { text: "Note", by: "priya", at: d.now, warnings: [] });
    expect(renderToStaticMarkup(<OfficerWork d={d} caseId="CASE-001" />)).not.toContain("sent past");
  });
});
