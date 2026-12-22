import { test, expect, type Browser, type Page } from "@playwright/test";

/** Attacks that must keep failing: browser locks, role tricks on hidden buttons, script typed into boxes. */
const PAYLOAD = `x"'><img src=x onerror="window.__xss=1"><svg onload=window.__xss=1><script>window.__xss=1</script>`;

async function as(browser: Browser, who: string): Promise<Page> {
  const p = await (await browser.newContext()).newPage();
  await p.goto("/login");
  await p.getByTestId(`login-${who}`).click();
  await p.waitForURL((u) => !u.pathname.startsWith("/login"));
  return p;
}
/** True when typed text turned into page code instead of plain text. */
const injected = (p: Page) => p.evaluate(() => Boolean((window as unknown as { __xss?: number }).__xss) || document.querySelectorAll("img[src=x], svg[onload], [onerror]").length > 0);

test("every page carries the browser locks and hides the framework name", async ({ request }) => {
  for (const path of ["/login", "/portal", "/api/health"]) {
    const r = await request.get(path);
    const h = r.headers();
    expect(h["content-security-policy"], path).toContain("frame-ancestors 'none'");
    expect(h["x-frame-options"], path).toBe("DENY");
    expect(h["x-content-type-options"], path).toBe("nosniff");
    expect(h["x-powered-by"], path).toBeUndefined();
  }
});

test("health page answers without touching the database, and with ?db=1 checks it", async ({ request }) => {
  expect(await (await request.get("/api/health")).json()).toEqual({ ok: true });
  const db = await (await request.get("/api/health?db=1")).json();
  expect(db.ok).toBe(true);
});

test("the admin's buttons refuse everyone else, even when the request is replayed by hand", async ({ browser }) => {
  const asha = await as(browser, "asha");
  await asha.goto("/admin");
  const before = await asha.getByTestId("admin-now").innerText();
  const req = asha.waitForRequest((r) => r.method() === "POST" && Boolean(r.headers()["next-action"]));
  await asha.getByTestId("clock-1").click();
  const sent = await req;
  await expect(asha.getByTestId("admin-now")).not.toHaveText(before);
  const after = await asha.getByTestId("admin-now").innerText();
  for (const who of ["priya", "vikram", "meera", "imran"]) {
    const p = await as(browser, who);
    const r = await p.request.post("/admin", { headers: { ...sent.headers(), origin: new URL(p.url()).origin }, data: sent.postDataBuffer()! });
    expect(await r.text(), who).toContain("Only the admin moves the clock");
  }
  await asha.reload();
  await expect(asha.getByTestId("admin-now")).toHaveText(after);
});

test("backup download is for the admin only", async ({ browser, request }) => {
  expect((await request.get("/api/backup")).status()).toBe(403);
  const priya = await as(browser, "priya");
  expect((await priya.request.get("/api/backup")).status()).toBe(403);
  const asha = await as(browser, "asha");
  const b = await (await asha.request.get("/api/backup")).json();
  expect(b.format).toBe("scalpel-backup-1");
  expect(Array.isArray(b.audit)).toBe(true);
});

test("script typed into every box on a case, and Telco-A's desk shows as plain text", async ({ browser }) => {
  test.setTimeout(150_000);
  for (const [who, paths] of [["priya", ["/case/CASE-004"]], ["imran", ["/telco"]]] as const) {
    const p = await as(browser, who);
    p.on("dialog", (d) => { throw new Error(`a dialog opened on ${p.url()}: ${d.message()}`); });
    for (const path of paths) {
      await p.goto(path);
      const n = await p.locator("form").count();
      for (let i = 0; i < Math.min(n, 8); i++) {
        const f = p.locator("form").nth(i);
        if (/reset|clear all|sign out/i.test(await f.innerText({ timeout: 1_500 }).catch(() => ""))) continue;
        const boxes = f.locator("textarea:visible, input[type=text]:visible, input:not([type]):visible");
        for (let j = 0; j < await boxes.count(); j++) await boxes.nth(j).fill(PAYLOAD, { timeout: 1_500 }).catch(() => undefined);
        const btn = f.locator("button[type=submit]:enabled, button:not([type=button]):enabled").first();
        if (await btn.count()) await btn.click({ timeout: 2_000 }).catch(() => undefined);
        await p.waitForTimeout(300);
        expect(await injected(p), `${who} ${path} form ${i}`).toBe(false);
      }
      await p.reload();
      expect(await injected(p), `${who} ${path} after reload`).toBe(false);
    }
  }
});

test("sign-in never follows a path to another site", async ({ page }) => {
  await page.goto("/login");
  for (const next of ["//evil.example", "https://evil.example", "/\\evil.example"]) {
    await page.goto("/login");
    await page.evaluate((v) => { const f = document.querySelector('[data-testid="login-priya"]')!.closest("form")!; const i = document.createElement("input"); i.type = "hidden"; i.name = "next"; i.value = v; f.appendChild(i); }, next);
    await page.getByTestId("login-priya").click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));
    expect(new URL(page.url()).host).toBe(`localhost:${process.env.E2E_PORT ?? 4173}`);
    await page.context().clearCookies();
  }
});
