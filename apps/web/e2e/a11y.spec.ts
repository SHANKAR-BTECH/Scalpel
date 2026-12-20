import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Accessibility check: no serious or critical WCAG 2 A/AA problems on the main screens.
const ROUNDS: [string | null, string[]][] = [
  [null, ["/", "/login", "/verify"]],
  ["priya", ["/inbox", "/case/CASE-001"]],
  ["imran", ["/telco", "/telco/RIG-1"]],
  ["asha", ["/admin"]],
];

for (const [who, pages] of ROUNDS) {
  test(`no serious accessibility problems: ${who ?? "signed out"}`, async ({ page }) => {
    if (who) {
      await page.goto("/login");
      await page.click(`[data-testid=login-${who}]`);
      await page.waitForURL((u) => !u.pathname.startsWith("/login"));
    }
    for (const path of pages) {
      await page.goto(path);
      await page.waitForTimeout(800);
      const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      const bad = r.violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .map((v) => `${path} ${v.id}: ${v.nodes[0]?.target}`);
      expect(bad).toEqual([]);
    }
  });
}
