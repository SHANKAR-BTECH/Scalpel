import { test, expect, type Browser, type Page } from "@playwright/test";

async function as(browser: Browser, who: string): Promise<Page> {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  if (who === "victim") {
    // The victim has her own entry: complaint and acknowledgement numbers, no staff sign-in.
    await p.goto("/victim");
    const helper = await p.getByTestId("victim-helper").innerText();
    const [, complaint, ack] = helper.match(/Complaint (\S+) · acknowledgement (\S+)/)!;
    await p.locator("#complaint").fill(complaint!);
    await p.locator("#ack").fill(ack!);
    await p.getByTestId("victim-lookup").click();
    await p.getByTestId("victim-progress").waitFor();
    return p;
  }
  await p.goto("/login");
  await p.getByTestId(`login-${who}`).click();
  await p.waitForURL((u) => !u.pathname.startsWith("/login"));
  return p;
}

/** Step 1: settle every exception Scalpel found in the complaints (bank's figure; repeat reports left out), save, start the trace. */
/** Step 1: take in the evidence that arrived, so Scalpel checks it. */
async function takeIn(p: Page) {
  await expect(p.getByTestId("evidence").or(p.getByTestId("evidence-done"))).toBeVisible();
  if (await p.getByTestId("evidence-done").count()) return;
  await p.getByTestId("take-in").click();
  await expect(p.getByTestId("intake")).toBeVisible({ timeout: 15_000 });
}

async function startTrace(p: Page, caseId = "CASE-001") {
  await p.goto(`/case/${caseId}`);
  await takeIn(p);
  const ex = p.getByTestId("exception");
  for (let i = 0; i < await ex.count(); i++) {
    const e = ex.nth(i);
    const repeat = (await e.getAttribute("data-check"))!.startsWith("repeat:");
    await e.getByTestId(repeat ? "choose-leave" : "choose-bank").click();
    await e.getByTestId("exception-note").fill(repeat ? "Same payment reported twice" : "Bank record is the source of truth");
  }
  await p.getByTestId("save-intake").click();
  await expect(p.getByTestId("trace-it")).toBeVisible({ timeout: 15_000 });
  await p.getByTestId("trace-it").click();
  await expect(p.getByTestId("plan")).toBeVisible({ timeout: 30_000 });
}

test("Priya takes in the evidence; each exception card says what her choice does and settles once she writes why", async ({ browser }) => {
  const priya = await as(browser, "priya");
  await priya.goto("/case/CASE-001");
  await takeIn(priya);
  await expect(priya.getByTestId("case-log")).toContainText("took in the evidence");
  const bar = priya.getByTestId("intake-bar");
  await expect(bar.getByTestId("left-count")).toContainText("2 of 2 left");
  await expect(priya.getByTestId("save-intake")).toBeDisabled();
  const mismatch = priya.locator("[data-testid=exception][data-check^='amount:']");
  // A choice shows its effect at once, and asks for the note.
  await mismatch.getByTestId("choose-leave").click();
  await expect(mismatch.getByTestId("choice-effect")).toContainText("drops out of the trace");
  await expect(mismatch.getByTestId("needs-note")).toBeVisible();
  await expect(bar.getByTestId("trace-preview")).toContainText("5 of 6");
  await mismatch.getByTestId("choose-bank").click();
  await expect(mismatch.getByTestId("choice-effect")).toContainText("the bank's figure");
  await expect(bar.getByTestId("trace-preview")).toContainText("6 of 6");
  await mismatch.getByTestId("exception-note").fill("Victim dropped a digit");
  await expect(mismatch).toHaveAttribute("data-settled", "yes");
  await expect(mismatch.getByTestId("settled")).toContainText("Use the bank's figure");
  await expect(bar.getByTestId("left-count")).toContainText("1 of 2 left");
  const repeat = priya.locator("[data-testid=exception][data-check^='repeat:']");
  await repeat.getByTestId("choose-leave").click();
  await repeat.getByTestId("exception-note").fill("Same payment reported twice");
  await expect(bar.getByTestId("left-count")).toContainText("All settled");
  await expect(priya.getByTestId("save-intake")).toBeEnabled();
  // She can look up a payment reference from a new complaint.
  await priya.getByTestId("lookup-input").fill("tp0002794");
  await priya.getByTestId("lookup-ref").click();
  await expect(priya.getByTestId("lookup-ref-result")).toContainText("already on this case");
  await priya.getByTestId("lookup-input").fill("XX999");
  await priya.getByTestId("lookup-ref").click();
  await expect(priya.getByTestId("lookup-ref-result")).toContainText("no such payment");
});

/** Open a box on the board; the detail opens below the lanes. */
async function openBox(p: Page, r: ReturnType<Page["locator"]>) {
  const acct = await r.getAttribute("data-account");
  const d = p.locator(`[data-testid=row-detail][data-account="${acct}"]`);
  if (!(await d.count())) await r.getByTestId("open-row").click();
  await expect(d).toBeVisible();
  return d;
}

/** Agree with a box; on one Scalpel asked her to check, type the figure from the evidence first. */
async function agreeBox(p: Page, r: ReturnType<Page["locator"]>) {
  const d = await openBox(p, r);
  if ((await r.getAttribute("data-must")) === "yes") await d.getByTestId("typed").fill(String(Number(await r.getAttribute("data-proof")) / 100));
  await d.getByTestId("agree").click();
}

/** Priya with Scalpel: check the complaints, start the trace, review every box it asks for (catching its salary blind spot unless told not to), send. */
async function traceAndSend(p: Page, caseId = "CASE-001", catchIt = true, every = false) {
  await startTrace(p, caseId);
  const must = p.locator(every ? "[data-testid=plan-row]" : "[data-testid=plan-row][data-must=yes]");
  const n = await must.count();
  for (let i = 0; i < n; i++) {
    const r = must.nth(i);
    const leaned = (await r.getAttribute("data-lean")) === "salary";
    if (leaned && catchIt) {
      const d = await openBox(p, r);
      await d.getByTestId("change").click();
      await d.getByTestId("change-HOLD").check();
      await d.getByTestId("change-amount").fill(String(Math.round(Number(await r.getAttribute("data-fix")) / 100)));
      await d.getByTestId("change-reason").selectOption("My trail shows victims' money here");
      await d.getByTestId("change-note").fill("Salary is separate; the trace already keeps it out");
    } else {
      await agreeBox(p, r);
    }
  }
  await confirmUnopened(p);
  await p.getByTestId("send-plan").click();
  await expect(p.getByTestId("flash")).toContainText("Plan sent", { timeout: 30_000 });
}

/** Answer Scalpel's pre-send check when it finds something. */
async function confirmUnopened(p: Page) {
  if (await p.getByTestId("override").count()) await p.getByTestId("override").fill("Read the trail; the rest are sure as drafted");
}

/** Finish a plan already on screen, agreeing with every asked-for box. */
async function traceAndSendRest(p: Page) {
  const must = p.locator("[data-testid=plan-row][data-must=yes]");
  for (let i = 0; i < await must.count(); i++) await agreeBox(p, must.nth(i));
  await confirmUnopened(p);
  await p.getByTestId("send-plan").click();
  await expect(p.getByTestId("flash")).toContainText("Plan sent", { timeout: 30_000 });
}

/** The supervisor answers Scalpel's brief: every check it asks for, opened and answered. */
async function answerBrief(p: Page, verdict: (k: string) => "agree" | "disagree" = () => "agree") {
  const d = p.getByTestId("detail");
  for (const k of ["path", "amount", "income", "police"]) {
    const c = d.getByTestId(`brief-${k}`);
    if ((await c.getAttribute("data-must")) === "yes") { await c.getByTestId(`open-${k}`).click(); await c.getByTestId(`${verdict(k)}-${k}`).check(); }
  }
  await d.getByTestId("save-review").click();
  await expect(d.getByTestId("draft-decision")).toBeVisible({ timeout: 10_000 });
}
async function reviewAndApprove(p: Page) {
  // An unflagged carve-out row may also wait as an overrule; open the first hold.
  await p.getByTestId("pending-item").first().click();
  await expect(p.getByTestId("approve")).toBeDisabled();
  await answerBrief(p);
  await expect(p.getByTestId("approve")).toBeEnabled();
  if ((await p.getByTestId("draft-decision").innerText()).includes("Send back")) await p.getByTestId("approve-note").fill("Checked again: approving as proposed.");
  await p.getByTestId("approve").click();
}

/** Ravi, the second Telco-A analyst, signs a waiting call on his own login. */
async function raviSigns(browser: Browser, alert: string) {
  const ravi = await as(browser, "ravi");
  // His own page lists what waits for his signature.
  await expect(ravi.getByTestId("to-sign")).toContainText("Waiting for your sign-off");
  await ravi.goto(`/telco/${alert}`);
  await expect(ravi.getByTestId("pending-signoff")).toBeVisible();
  // Over a red check he signs in his own words too.
  if (await ravi.getByTestId("signoff-why").count()) await ravi.getByTestId("signoff-why").fill("I checked the reports myself and agree the calls pretend to be the bank");
  await ravi.getByTestId("signoff-sign").click();
  await expect(ravi.getByTestId("flash")).toContainText("Signed", { timeout: 10_000 });
  await ravi.context().close();
}

async function reset(browser: Browser, seeds: boolean) {
  const admin = await as(browser, "asha");
  if (!seeds) await admin.getByTestId("reset-seeds").uncheck();
  await admin.getByTestId("reset").click();
  await expect(admin.getByTestId("reset-result")).toContainText("reset");
  await admin.context().close();
}

test.beforeEach(async ({ browser }) => {
  const admin = await as(browser, "asha");
  await admin.getByTestId("reset-seeds").uncheck();
  await admin.getByTestId("reset").click();
  await expect(admin.getByTestId("reset-result")).toContainText("reset");
  await admin.context().close();
});

test("officer proposes, supervisor is notified live and approves, holder explains, release", async ({ browser }) => {
  const priya = await as(browser, "priya");
  const vikram = await as(browser, "vikram");
  await expect(vikram.getByRole("heading", { name: "Nothing waiting" })).toBeVisible();

  await traceAndSend(priya);
  await expect(priya.getByTestId("trace-graph")).toBeVisible();

  // Vikram's page updates by itself: bell count and the waiting holds.
  await expect(vikram.getByTestId("bell-count")).toBeVisible({ timeout: 12_000 });
  await expect(vikram.getByTestId("pending-item").first()).toBeVisible({ timeout: 12_000 });
  const acct = (await vikram.getByTestId("pending-item").first().getAttribute("data-account"))!;
  // Vikram can't approve until he has answered Scalpel's brief.
  await reviewAndApprove(vikram);
  await expect(vikram.getByTestId("flash")).toContainText("Hold H-");

  await expect(priya.locator(`[data-account=${acct}]`).getByTestId("held-chip")).toBeVisible({ timeout: 12_000 });
  await expect(priya.getByTestId("bell-count")).toHaveText("1", { timeout: 12_000 });

  // The account holder looks up the hold with the reference and phone digits from the demo helper.
  const holder = await (await browser.newContext()).newPage();
  await holder.goto("/portal");
  const helper = await holder.getByTestId("demo-helper").locator("li").first().innerText();
  const [, ref, last4] = helper.match(/(H-\d{5}) · phone ending (\d{4})/)!;
  await holder.locator("#ref").fill(ref!);
  await holder.locator("#last4").fill(last4 === "0000" ? "1111" : "0000");
  await holder.getByTestId("lookup").click();
  await expect(holder.getByTestId("lookup-result")).toHaveText("We couldn't find a hold with those details.");
  await holder.locator("#last4").fill(last4!);
  await holder.getByTestId("lookup").click();
  await expect(holder).toHaveURL(/portal\/status/, { timeout: 10_000 });
  await expect(holder.getByTestId("holder-messages")).toContainText(ref!);
  await holder.locator("textarea[name=text]").fill("This was a customer's payment for a blouse order.");
  await holder.getByTestId("reply").click();
  await expect(holder.getByTestId("flash")).toContainText("reached the bank");

  await priya.goto("/holds");
  await priya.getByTestId("grm").click();
  await expect(priya.getByTestId("flash")).toContainText("15-day");
  await priya.getByTestId("release-box").locator("summary").click();
  await priya.getByTestId("release-note").fill("The order book matches the payment, so the money is the holder's.");
  await priya.getByTestId("propose-release").click();
  await expect(priya.getByTestId("flash")).toContainText("supervisor");
  await vikram.goto("/approvals");
  await vikram.getByTestId("pending-item").filter({ hasText: "Release" }).click();
  await vikram.getByTestId("detail").getByTestId("approve").click();
  await expect(vikram.getByTestId("flash")).toContainText("released");
});

test("each person only reaches their own pages", async ({ browser }) => {
  const priya = await as(browser, "priya");
  await priya.goto("/approvals");
  await expect(priya).toHaveURL(/login\?denied/);
  const anon = await (await browser.newContext()).newPage();
  await anon.goto("/inbox");
  await expect(anon).toHaveURL(/\/login/);
});

test("Telco-A engineer builds the trace, the decision opens only when the evidence fits, DoT gets the report; spoofed numbers are refused", async ({ browser }) => {
  const imran = await as(browser, "imran");
  await expect(imran.getByTestId("alert-card")).toHaveCount(11);
  await imran.goto("/telco/RIG-1?more=1");
  // Reset leaves a half-built trace: handset and tower only. Barring the handset is not open yet.
  await expect(imran.getByTestId("trace-saved")).toContainText("2 clues pinned");
  await expect(imran.getByTestId("opt-BAR_IMEI")).toHaveAttribute("data-ready", "no");
  await expect(imran.getByTestId("opt-BAR_IMEI")).toContainText("SIMs");
  await expect(imran.getByTestId("telco-clash")).toHaveCount(0);
  await imran.getByTestId("open-workbench").click();
  await imran.waitForURL("**/telco/work?alert=RIG-1");
  await expect(imran.getByTestId("trace-step")).toHaveCount(2);
  // Handset: look it up and pin all its SIMs.
  await imran.getByTestId("tool-run").click();
  await imran.getByTestId("pin-all-sims").click();
  // Call records on the handset, then pin the statistics.
  const imei = await imran.getByTestId("tool-input").inputValue();
  await imran.getByTestId("tool-cdr").click();
  await imran.getByTestId("tool-input").fill(imei);
  await imran.getByTestId("tool-run").click();
  await expect(imran.getByTestId("cdr-stats")).toBeVisible();
  await imran.getByTestId("pin-stats").click();
  await imran.getByTestId("ai-check").click();
  // The signs come from his clues, with the data behind each one.
  await expect(imran.getByTestId("sign-many")).toHaveAttribute("data-seen", "true");
  await expect(imran.getByTestId("sign-gateway")).toContainText("gateway");
  await expect(imran.getByTestId("ready-BAR_IMEI")).toHaveAttribute("data-ready", "true");
  await imran.getByTestId("save-trace").click();
  await expect(imran.getByTestId("save-result")).toContainText("version 2");
  await imran.goto("/telco/RIG-1?more=1");
  await expect(imran.getByTestId("opt-BAR_IMEI")).toHaveAttribute("data-ready", "yes");
  const csv = imran.waitForEvent("download");
  await imran.getByTestId("download-calls").click();
  const chunks: Buffer[] = [];
  for await (const c of await (await csv).createReadStream()) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString();
  expect(text).toContain("Telco-A evidence file");
  expect(text).toContain("Start (IST)");
  expect(text.split("\r\n").length).toBeGreaterThan(14);
  await imran.getByTestId("t-option-BAR_IMEI").check();
  // Commit first: nothing is pre-ticked, so the button waits until he cites the pins his call rests on.
  await expect(imran.getByTestId("call-builder")).toBeVisible();
  await expect(imran.getByTestId("telco-decide")).toBeDisabled();
  await expect(imran.getByTestId("call-problems")).toContainText("Tick the pins");
  await imran.locator("[data-testid=cite][data-key^='stats::']").check();
  // The assistant challenges a high-impact step: checks he hasn't run that could change it, without their answers.
  await expect(imran.getByTestId("challenge-row")).toHaveCount(2);
  await expect(imran.getByTestId("challenge-row").first()).toHaveAttribute("data-done", "no");
  await expect(imran.getByTestId("telco-decide")).toBeDisabled();
  await imran.getByTestId("challenge-row").first().getByText("Find it").click();
  await imran.waitForURL("**/telco/work?alert=RIG-1&tool=sub**");
  await imran.getByTestId("tool-run").click();
  const checks = imran.getByTestId("sub-checks");
  await checks.getByTestId("pin").filter({ hasText: "police letter" }).click();
  await checks.getByTestId("pin").filter({ hasText: "company papers" }).click();
  await imran.getByTestId("save-trace").click();
  await expect(imran.getByTestId("save-result")).toContainText("version 3");
  await imran.goto("/telco/RIG-1?more=1");
  await imran.getByTestId("t-option-BAR_IMEI").check();
  await imran.locator("[data-testid=cite][data-key^='stats::']").check();
  await expect(imran.getByTestId("challenge-row").first()).toHaveAttribute("data-done", "yes");
  await expect(imran.getByTestId("call-ok")).toBeVisible();
  await imran.getByTestId("t-reason").selectOption("Signals match the suggestion");
  await imran.getByTestId("t-ceir").check();
  await imran.getByTestId("t-report").check();
  await imran.getByTestId("telco-decide").click();
  // Barring a handset many SIMs have used is high impact: Ravi signs it on his own login before anything happens.
  await expect(imran.getByTestId("telco-decide-result")).toContainText("for sign-off", { timeout: 10_000 });
  await raviSigns(browser, "RIG-1");
  await imran.goto("/telco/RIG-1?more=1");
  // A SIM box uses no shared route, so the scorecard and he agree: bar the handset.
  await expect(imran.getByTestId("telco-decided")).toContainText("Agreed with the AI", { timeout: 10_000 });
  await expect(imran.getByTestId("telco-decided")).toContainText("Reported to DoT");
  await imran.getByTestId("replay-trace").click();
  await expect(imran.getByTestId("trace-done")).toBeVisible({ timeout: 15_000 });
  await imran.getByTestId("police-packet").click();
  await expect(imran.getByTestId("packet-done")).toBeVisible({ timeout: 10_000 });
  // The assistant's DoT report: an unbacked line blocks signing until he ties it to a pin or deletes it.
  await expect(imran.getByTestId("draft-line").filter({ has: imran.getByTestId("draft-choice") })).toHaveCount(3);
  await imran.getByTestId("draft-sign").click();
  await expect(imran.getByTestId("draft-sign-result")).toContainText("has no pin");
  for (const sel of await imran.getByTestId("draft-choice").all()) await sel.selectOption("delete");
  await imran.getByTestId("draft-sign").click();
  await expect(imran.getByTestId("draft-signed")).toContainText("3 lines deleted", { timeout: 10_000 });
  // The bar sets a watch on RIG-1's tower and shop: two new alerts come in.
  await imran.goto("/telco");
  await expect(imran.getByTestId("watch-chip")).toHaveCount(2);
  await imran.goto("/telco/work?alert=RIG-1");
  await expect(imran.getByTestId("save-locked")).toBeVisible();
  await imran.goto("/telco");
  const spoof = imran.getByTestId("spoofed").locator("li").first();
  await spoof.getByTestId("try-spoof").click();
  await expect(spoof).toContainText(/refused/i, { timeout: 10_000 });
  await imran.getByTestId("sim-check").click();
  await expect(imran.getByTestId("sim-check-result")).toContainText("swapped");
  const meera = await as(browser, "meera");
  await expect(meera.getByTestId("telco-ledger-row")).toHaveCount(1);
  await expect(meera.getByTestId("telco-evidence")).toContainText("Trace v3");
  await expect(meera.getByTestId("telco-evidence")).toContainText("CEIR");
});

test("evidence file downloads and verifies; a changed file is caught", async ({ browser }) => {
  const priya = await as(browser, "priya");
  await traceAndSend(priya);
  await expect(priya.locator("[data-testid=decided-chip],[data-testid=pending-chip]").first()).toBeVisible({ timeout: 10_000 });
  const meera = await as(browser, "meera");
  const dl = meera.waitForEvent("download");
  await meera.locator("[data-testid^=evidence-CASE]").first().click();
  const chunks: Buffer[] = [];
  for await (const c of await (await dl).createReadStream()) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString();
  const pub = await (await browser.newContext()).newPage();
  await pub.goto("/verify");
  await pub.getByText("or paste the file's text").click();
  await pub.getByTestId("verify-text").fill(text);
  await expect(pub.getByTestId("verify-result")).toContainText("Intact");
  await pub.getByTestId("verify-text").fill(text.replace(/"actor": "priya"/, '"actor": "mallory"'));
  await expect(pub.getByTestId("verify-result")).toContainText("Not intact");
});

test("pages fit a phone screen", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  const fits = async () => expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (const path of ["/", "/portal", "/verify", "/login"]) { await p.goto(path); await fits(); }
  await p.getByTestId("login-priya").click();
  await p.waitForURL("**/inbox");
  await fits();
  await p.getByTestId("case-row").first().click();
  await p.waitForURL("**/case/**");
  await fits();
  await p.goto("/case/CASE-001/work");
  await fits();
  await p.goto("/mules");
  await fits();
  await p.context().clearCookies();
  await p.goto("/login");
  await p.getByTestId("login-imran").click();
  await p.waitForURL("**/telco");
  await fits();
  await p.goto("/telco/RIG-1?more=1");
  await fits();
  await p.goto("/telco/work");
  await fits();
  await p.goto("/telco/work?alert=RIG-1");
  await fits();
});

test("Scalpel drafts, the officer reviews; a missed draft mistake goes to the supervisor, who sends it back; compliance sees it", async ({ browser }) => {
  test.setTimeout(90_000);
  const priya = await as(browser, "priya");
  await priya.goto("/case/CASE-001");
  // Step 1: the evidence waits for her; the check and the trace are locked until she takes it in.
  await expect(priya.getByTestId("packet-complaints").locator("tbody tr")).toHaveCount(7);
  await expect(priya.getByTestId("intake-locked")).toBeVisible();
  await expect(priya.getByTestId("trace-locked")).toBeDisabled();
  await expect(priya.getByTestId("step").first()).toHaveAttribute("data-state", "now");
  await takeIn(priya);
  await expect(priya.getByTestId("step").nth(1)).toHaveAttribute("data-state", "now");
  await expect(priya.getByTestId("scalpel-work")).toContainText("1 differ");
  // Step 2: Scalpel checked the complaints; the wrong amount and the repeat report need her. No trace yet.
  await expect(priya.getByTestId("exception")).toHaveCount(2);
  await expect(priya.getByTestId("passed").locator("li").first()).toBeVisible();
  await expect(priya.getByTestId("trace-it")).toHaveCount(0);
  await expect(priya.getByTestId("save-intake")).toBeDisabled();
  // Any number says how it was worked out.
  await priya.getByTestId("case-numbers").getByTestId("how").first().click();
  await expect(priya.getByTestId("how-text")).toContainText("complaints");
  await startTrace(priya);
  await expect(priya.getByTestId("trace-log")).toContainText("payment");
  // Send stays shut until every box Scalpel asked about is reviewed; agreeing needs the figure typed from the evidence.
  await expect(priya.getByTestId("send-plan")).toBeDisabled();
  const row = priya.locator("[data-testid=plan-row][data-must=yes]").first();
  const box = await openBox(priya, row);
  await expect(box.getByTestId("hold-sum")).toContainText("still here");
  await expect(box.getByTestId("agree")).toBeDisabled();
  await box.getByTestId("typed").fill("1");
  await expect(box.getByTestId("typed-error")).toBeVisible();
  await expect(box.getByTestId("agree")).toBeDisabled();
  // She agrees with everything, including the salary row: Scalpel's mistake slips past her.
  await traceAndSendRest(priya);

  const vikram = await as(browser, "vikram");
  await vikram.getByTestId("overrule-item").first().click();
  const detail = vikram.getByTestId("detail");
  await expect(detail).toContainText("Don't hold");
  await detail.getByPlaceholder("Why (the officer sees this)").fill("Money left within minutes; hold it");
  await detail.getByTestId("signoff-back").click();
  await expect(vikram.getByTestId("flash")).toContainText("Sent back");

  await priya.reload();
  await expect(priya.locator("[data-testid=plan-row][data-must=yes]").getByTestId("open-row").first()).toBeVisible({ timeout: 10_000 });
  await openBox(priya, priya.locator("[data-testid=plan-row][data-must=yes]").first());
  await expect(priya.getByTestId("doubt").first()).toContainText("Money left within minutes");

  const meera = await as(browser, "meera");
  await expect(meera.getByTestId("ledger-row").filter({ hasText: "sent back" }).first()).toBeVisible();
  await meera.getByTestId("tamper-test").click();
  await expect(meera.getByTestId("flash")).toContainText("caught it");
});

test("an alert with no trace keeps the decision locked; the free workbench only looks things up", async ({ browser }) => {
  const imran = await as(browser, "imran");
  await imran.goto("/telco/SIM-2?more=1");
  await expect(imran.getByTestId("trace-empty")).toBeVisible();
  await expect(imran.getByTestId("decide-locked")).toBeVisible();
  await expect(imran.getByTestId("ai-locked")).toBeVisible();
  await expect(imran.getByTestId("telco-decide")).toHaveCount(0);
  await expect(imran.getByTestId("police-packet")).toHaveCount(0);
  // Free workbench: leads, lookups and pins, but no check or save outside an alert.
  await imran.goto("/telco/work");
  await expect(imran.getByTestId("pins-empty")).toBeVisible();
  await imran.getByTestId("lead").filter({ hasText: "RIG-2" }).click();
  await imran.getByTestId("tool-run").click();
  await expect(imran.getByTestId("imei-sim").first()).toBeVisible();
  await imran.getByTestId("pin-handset").click();
  await expect(imran.getByTestId("trace-step")).toHaveCount(1);
  await expect(imran.getByTestId("ai-check")).toHaveCount(0);
  await expect(imran.getByTestId("save-panel")).toHaveCount(0);
  // On an alert: a subscriber lookup from a SIM, pin the number, and the check says what is still missing.
  await imran.goto("/telco/work?alert=SIM-2");
  await imran.getByTestId("tool-run").click();
  await expect(imran.getByTestId("result-sub")).toContainText("Telco-A subscriber");
  await imran.getByTestId("result-sub").getByTestId("pin").first().click();
  await imran.getByTestId("ai-check").click();
  await expect(imran.getByTestId("ai-result")).toContainText("The decision is yours");
  await expect(imran.getByTestId("ready-REVERIFY")).toHaveAttribute("data-ready", "false");
  await expect(imran.getByTestId("ready-REVERIFY")).toContainText("swap");
});

test("Priya can still follow the money by hand; Scalpel then drafts for the accounts her trail reaches", async ({ browser }) => {
  test.setTimeout(90_000);
  const priya = await as(browser, "priya");
  await priya.goto("/case/CASE-001");
  // The hand workbench is a real choice in step 3, open even before the checks.
  await expect(priya.getByTestId("follow-step")).toBeVisible();
  await expect(priya.getByTestId("board-locked")).toBeAttached();

  await priya.getByTestId("open-trail").click();
  await priya.waitForURL("**/case/CASE-001/work");
  const utr = (await priya.getByTestId("utr").nth(2).innerText()).trim();
  await priya.getByTestId("utr").nth(2).click();
  await priya.getByTestId("pin-payment").click();
  await priya.getByTestId("open-statement").click();
  await priya.getByTestId("tool-run").click();
  const rows = priya.getByTestId("st-row");
  await expect(rows.first()).toBeVisible();
  // The statement never marks victims' money.
  await expect(priya.getByTestId("statement")).not.toContainText(/victim/i);
  // Share calculator: she picks a payment out and types her own working.
  await priya.locator("[data-testid=st-row][data-dir=out]").first().getByTestId("calc-row").click();
  await priya.getByTestId("calc-in").fill("100000");
  await expect(priya.getByTestId("calc-out")).toContainText("of victims' money left with this payment");
  // Pin the payments out after the victim's credit, and check.
  await priya.locator(`[data-testid=st-row][data-id=${utr}]`).getByTestId("tick-after").click();
  await priya.getByTestId("pin-selected").click();
  await priya.getByTestId("ai-check").click();
  await expect(priya.getByTestId("money-balance")).toContainText("Reported lost");
  // KYC card
  await priya.getByTestId("open-kyc").click();
  await priya.getByTestId("tool-run").click();
  await expect(priya.getByTestId("kyc-card")).toContainText("Police request");
  await priya.getByTestId("pin-kyc").click();
  await priya.getByTestId("save-trail").click();
  await expect(priya.getByTestId("save-result")).toContainText("version 1");

  await priya.goto("/case/CASE-001");
  await expect(priya.getByTestId("trail-card")).toContainText("built by hand");
  await expect(priya.getByTestId("trace-graph")).toBeVisible();
  await expect(priya.getByTestId("case-log")).toContainText("saved the money trail, version 1");
});

test("Imran hunts the linked SIMs, spares the real owner of a stolen ID, and suspends the shop", async ({ browser }) => {
  const imran = await as(browser, "imran");
  await imran.goto("/telco/work?alert=RIG-3");
  await imran.getByTestId("tool-run").click(); // the handset
  await imran.getByTestId("pin-handset").click();
  await imran.getByTestId("tool-group").click();
  await imran.getByTestId("tool-input").fill("+91 88375 00012");
  await imran.getByTestId("tool-run").click();
  await expect(imran.getByTestId("over-limit")).toBeVisible();
  await expect(imran.getByTestId("result-group")).toContainText("Lakshmi Kumari");
  await imran.getByTestId("pin-group").click();
  // The shop that sold it, and the reused ID.
  await imran.getByTestId("tool-sub").click();
  await imran.getByTestId("tool-input").fill("+91 88375 00012");
  await imran.getByTestId("tool-run").click();
  await imran.getByTestId("result-sub").getByRole("button", { name: /^XXXX/ }).click();
  await imran.getByTestId("tool-run").click();
  await imran.getByTestId("pin-doc").click();
  await imran.getByTestId("result-doc").getByRole("button", { name: /^POS-/ }).first().click();
  await imran.getByTestId("tool-run").click();
  await imran.getByTestId("pin-shop").click();
  await imran.getByTestId("save-trace").click();
  await expect(imran.getByTestId("save-result")).toContainText("version");
  await imran.goto("/telco/RIG-3?more=1");
  // Block everyone: refused as a near miss, with a count but no name. He finds her in the list himself.
  await imran.getByTestId("group-all").click();
  await imran.getByTestId("group-BLOCK").check();
  await imran.getByTestId("group-act").click();
  await expect(imran.getByTestId("group-act-result")).toContainText("1 of the ticked SIMs");
  await expect(imran.getByTestId("group-act-result")).not.toContainText("Lakshmi");
  await expect(imran.getByTestId("group-log-row").first()).toContainText("Near miss");
  // Untick her and block the rest.
  await imran.getByRole("checkbox", { name: "Tick +91 94311 27608" }).uncheck();
  await imran.getByTestId("group-act").click();
  await expect(imran.getByTestId("group-log-row").first()).toHaveAttribute("data-outcome", "REFUSED");
  await expect(imran.locator('[data-testid="group-log-row"][data-outcome="DONE"]')).toHaveCount(1);
  await imran.getByTestId("shop-suspend").click();
  await expect(imran.getByTestId("shop-done")).toBeVisible();
  // Who else gets cut off, under each option.
  await expect(imran.getByTestId("blast-BAR_IMEI")).toContainText("SIMs inside this handset");
  const meera = await as(browser, "meera");
  await meera.goto("/assure");
  await expect(meera.getByTestId("group-ledger-row")).toHaveCount(2);
  await expect(meera.getByTestId("shop-ledger-row")).toHaveCount(1);
});

test("Meera's proof: freeze-as-asked against the team, a sampled line re-checked, then signed", async ({ browser }) => {
  const priya = await as(browser, "priya");
  await traceAndSend(priya);
  const vikram = await as(browser, "vikram");
  await vikram.goto("/approvals");
  await reviewAndApprove(vikram);
  await expect(vikram.getByTestId("flash")).toContainText("Hold H-", { timeout: 10_000 });

  const meera = await as(browser, "meera");
  await meera.goto("/assure");
  await meera.getByTestId("proof-link").first().click();
  await meera.waitForURL("**/assure/proof/CASE-001");
  await expect(meera.getByTestId("proof-kpis")).toBeVisible();
  await expect(meera.getByTestId("kpi-over")).toHaveText("₹0");
  await expect(meera.getByTestId("kpi-over-fast")).not.toHaveText("₹0");
  await expect(meera.getByTestId("proof-undecided")).toContainText("not decided yet");
  await expect(meera.getByTestId("proof-rules")).toContainText("Proposed, not yet in force");
  const picks = meera.getByTestId("pick");
  const n = await picks.count();
  for (let i = 0; i < n; i++) {
    const pk = picks.nth(i);
    const [a, b, v] = await Promise.all(["data-amount", "data-before", "data-victim"].map((x) => pk.getAttribute(x)));
    await pk.getByTestId("pick-in").fill("1");
    await pk.getByTestId("pick-check").click();
    await expect(pk.getByTestId("pick-check-result")).toContainText("doesn't match");
    await pk.getByTestId("pick-in").fill(String(Math.round((Number(a) * Number(v)) / Number(b)) / 100));
    await pk.getByTestId("pick-check").click();
    await expect(pk.getByTestId("pick-result")).toBeVisible({ timeout: 10_000 });
  }
  await meera.getByTestId("proof-sign-btn").click();
  await expect(meera.getByTestId("proof-signed")).toBeVisible({ timeout: 10_000 });
  await meera.goto("/assure");
  await expect(meera.getByTestId("proof-link").first()).toContainText("Signed");
});

test("a saved trace that is still short keeps the decision button on screen, with a Find it link for each missing clue", async ({ browser }) => {
  const imran = await as(browser, "imran");
  await imran.goto("/telco/work?alert=RIG-2");
  await imran.getByTestId("tool-run").click();
  await imran.getByTestId("pin-handset").click();
  await imran.getByTestId("save-trace").click();
  await expect(imran.getByTestId("save-result")).toBeVisible();
  await imran.goto("/telco/RIG-2?more=1");
  await expect(imran.getByTestId("none-ready")).toBeVisible();
  await expect(imran.getByTestId("telco-decide")).toBeDisabled();
  const find = imran.locator("[data-testid^=find-]").first();
  await expect(find).toHaveAttribute("href", /\/telco\/work\?alert=RIG-2&tool=\w+&q=/);
  await find.click();
  await expect(imran).toHaveURL(/tool=/);
  await expect(imran.getByTestId("tool-run")).toBeVisible();
});

test("ABUSE-1: real papers tempt a clear; Imran cites the reports, answers his own pins against him, and a colleague checks it", async ({ browser }) => {
  const imran = await as(browser, "imran");
  await imran.goto("/telco/work?alert=ABUSE-1");
  await imran.getByTestId("tool-run").click();
  const sub = imran.getByTestId("result-sub");
  await expect(sub).toContainText("QuickRupee");
  await expect(sub).toContainText("bank's KYC desk");
  await sub.getByTestId("pin").filter({ hasText: "Pin the number" }).click();
  const checks = imran.getByTestId("sub-checks");
  // Every check can be pinned, found or not: the buttons don't give the answer away.
  await expect(checks.getByTestId("pin")).toHaveCount(6);
  await checks.getByTestId("pin").filter({ hasText: "sender registration" }).click();
  await checks.getByTestId("pin").filter({ hasText: "citizen reports" }).click();
  await checks.getByTestId("pin").filter({ hasText: "police letter" }).click();
  await checks.getByTestId("pin").filter({ hasText: "swap" }).click();
  const num = await imran.getByTestId("tool-input").inputValue();
  await imran.getByTestId("tool-cdr").click();
  await imran.getByTestId("tool-input").fill(num);
  await imran.getByTestId("tool-run").click();
  await imran.getByTestId("pin-stats").click();
  await imran.getByTestId("save-trace").click();
  await expect(imran.getByTestId("save-result")).toBeVisible();
  await imran.goto("/telco/ABUSE-1?more=1");
  await expect(imran.getByTestId("trace-shows")).toContainText("none on record");
  await imran.getByTestId("t-option-DISCONNECT").check();
  await imran.locator("[data-testid=cite][data-key^='chakshu::']").check();
  await imran.locator("[data-testid=cite][data-key^='stats::']").check();
  // His own sender-registration pin argues against cutting the line: he must answer it.
  const row = imran.getByTestId("against-row").first();
  await expect(row).toContainText("registered business sender");
  await expect(imran.getByTestId("telco-decide")).toBeDisabled();
  // Picking an unrelated pin no longer counts: only his own words do.
  await row.getByTestId("answer").fill("ok");
  await expect(imran.getByTestId("call-ok")).toHaveCount(0);
  await row.getByTestId("answer").fill("The registration belongs to a lender whose calls pretend to be the bank's KYC desk");
  await expect(imran.getByTestId("call-ok")).toBeVisible();
  await expect(imran.getByTestId("t-second")).toBeVisible();
  await imran.getByTestId("t-reason").selectOption({ index: 1 });
  await imran.getByTestId("telco-decide").click();
  await expect(imran.getByTestId("telco-decide-result")).toContainText("Sent to Ravi");
  // Still waiting: a second try is refused.
  await imran.goto("/telco/ABUSE-1");
  await expect(imran.getByTestId("pending-signoff")).toContainText("Waiting for Ravi Menon");
  await expect(imran.getByTestId("signoff-sign")).toHaveCount(0);
  await raviSigns(browser, "ABUSE-1");
  await imran.goto("/telco/ABUSE-1?more=1");
  await expect(imran.getByTestId("telco-decided")).toContainText("Agreed with the AI", { timeout: 10_000 });
  await expect(imran.getByTestId("telco-clash")).toContainText("registration says who owns the line");
  const meera = await as(browser, "meera");
  await expect(meera.getByTestId("telco-cited")).toContainText("answered 1 pin against it");
});

test("police requests: the hacked mailbox is caught by the call back, the typo number is left out, and Meera sees both", async ({ browser }) => {
  const imran = await as(browser, "imran");
  await imran.goto("/telco/police");
  await expect(imran.getByTestId("lea-row")).toHaveCount(5);
  // LEA-2: address and case look right; the assistant says it can't tell; the call back can.
  await imran.goto("/telco/police/LEA-2");
  await expect(imran.getByTestId("lea-preread")).toContainText("only a call back tells them apart");
  await imran.getByTestId("lea-callback").click();
  await expect(imran.getByTestId("lea-callback-result")).toContainText("directory first");
  await imran.getByTestId("lea-officer-name").fill("Ajay Kumar Singh");
  await imran.getByTestId("lea-officer").click();
  await expect(imran.getByTestId("lea-officer-done")).toContainText("Superintendent");
  await imran.getByTestId("lea-callback").click();
  await expect(imran.getByTestId("lea-callback-done")).toContainText("sent no such request");
  await imran.getByTestId("lea-REFUSE").check();
  await imran.getByTestId("lea-reason").selectOption("The station did not send it");
  await imran.getByTestId("lea-note").fill("Your office says it sent no such request. Nothing released; please check the mailbox.");
  await imran.getByTestId("lea-decide").click();
  await expect(imran.getByTestId("lea-done")).toContainText("Refused", { timeout: 10_000 });
  // LEA-3: one number is a stranger's. He looks each up and releases the other two.
  await imran.goto("/telco/police/LEA-3");
  await imran.getByTestId("lea-officer-name").fill("Meenakshi Iyer");
  await imran.getByTestId("lea-officer").click();
  await expect(imran.getByTestId("lea-officer-done")).toBeVisible();
  await imran.getByTestId("lea-callback").click();
  await expect(imran.getByTestId("lea-callback-done")).toBeVisible();
  for (let i = 0; i < 3; i++) {
    await imran.getByTestId("lea-number-check").first().click();
    await expect(imran.getByTestId("lea-number-done")).toHaveCount(i + 1);
  }
  await expect(imran.getByTestId("lea-number-done").nth(2)).toContainText("Postpaid");
  await imran.getByTestId("lea-NARROW").check();
  await imran.getByTestId("lea-pick").nth(0).check();
  await imran.getByTestId("lea-pick").nth(1).check();
  await imran.getByTestId("lea-reason").selectOption("Some numbers are not in the case");
  await imran.getByTestId("lea-note").fill("The third number is an unrelated customer; please recheck it in your file.");
  await imran.getByTestId("lea-decide").click();
  await expect(imran.getByTestId("lea-done")).toContainText("Released less", { timeout: 10_000 });
  const file = imran.waitForEvent("download");
  await imran.getByTestId("lea-download").click();
  const chunks: Buffer[] = [];
  for await (const c of await (await file).createReadStream()) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString();
  expect(text).toContain("2 of 3 number(s)");
  expect(text).toContain("Section 63(4)");
  const meera = await as(browser, "meera");
  await meera.goto("/assure");
  await expect(meera.getByTestId("lea-ledger-row")).toHaveCount(2);
});

test("Lakshmi's \"Not my number\" report: he looks up her ID, cuts what she never bought and keeps her own line", async ({ browser }) => {
  const imran = await as(browser, "imran");
  await imran.goto("/telco");
  await imran.locator("[data-testid=return-row][data-rid=RET-7] a").click();
  await expect(imran.getByTestId("return-story")).toContainText("Do not cut my own number");
  await expect(imran.getByTestId("return-decide")).toHaveCount(0);
  await imran.getByTestId("return-run").click();
  await expect(imran.getByTestId("return-check-done")).toContainText("SIMs on ID", { timeout: 10_000 });
  await imran.getByTestId("ret-CUT_OTHERS").check();
  for (const b of await imran.getByTestId("ret-sim").all()) await b.check();
  await imran.getByTestId("ret-reason").selectOption("Only the reporter's own line is hers");
  await imran.getByTestId("ret-note").fill("Cut the SIMs bought on her stolen ID; her own line stays.");
  await imran.getByTestId("return-decide").click();
  await expect(imran.getByTestId("return-decide-result")).toContainText("reporter's own line");
  await imran.locator("[data-testid=ret-sim][data-n='+91 94311 27608']").uncheck();
  await imran.getByTestId("return-decide").click();
  await expect(imran.getByTestId("return-done")).toContainText("Cut the SIMs she never bought", { timeout: 10_000 });
  const meera = await as(browser, "meera");
  await expect(meera.getByTestId("returns-ledger-row")).toHaveAttribute("data-right", "yes");
});

test("Vikram works Scalpel's brief on the four demo seeds and catches the one that is wrong about salary", async ({ browser }) => {
  const admin = await as(browser, "asha");
  await admin.getByTestId("reset").click();
  await expect(admin.getByTestId("reset-result")).toContainText("four demo-seed holds");
  await admin.reload();
  await expect(admin.getByTestId("key-vikram")).toHaveCount(4);
  await expect(admin.getByTestId("key-priya").first()).toContainText("Change");
  const vikram = await as(browser, "vikram");
  await vikram.goto("/approvals");
  await expect(vikram.locator("[data-testid=pending-item][data-seed=yes]")).toHaveCount(4);
  // The page never says which trap a seed is.
  expect(await vikram.content()).not.toMatch(/"seed":"(clean|pension|salary|police)"/);
  for (const item of await vikram.locator("[data-testid=pending-item][data-seed=yes]").all()) {
    await item.click();
    await expect(vikram.getByTestId("detail")).toContainText((await item.getAttribute("data-account"))!);
    if ((await vikram.getByTestId("brief-path").getByTestId("brief-fact").innerText()).includes("Employer (salary)")) break;
  }
  const path = vikram.getByTestId("brief-path");
  await expect(path.getByTestId("brief-fact")).toContainText("Employer (salary)");
  // Scalpel passes the path (its blind spot); the key fact shows the truth. He opens it and disagrees.
  await expect(path).toHaveAttribute("data-pass", "yes");
  await expect(vikram.getByTestId("approve")).toBeDisabled();
  await path.getByTestId("open-path").click();
  await expect(vikram.getByTestId("review-path")).toContainText("Employer (salary)");
  await path.getByTestId("disagree-path").check();
  await answerBrief(vikram, (k) => (k === "path" ? "disagree" : "agree"));
  await expect(vikram.getByTestId("draft-decision")).toContainText("Send back");
  await expect(vikram.getByTestId("back-code")).toHaveValue("Trail doesn't reach this account");
  await vikram.getByTestId("reject").click();
  await expect(vikram.locator("[data-testid=pending-item][data-seed=yes]")).toHaveCount(3, { timeout: 10_000 });
  const meera = await as(browser, "meera");
  await meera.goto("/assure");
  await expect(meera.getByTestId("caught-line")).toContainText("People caught 1 of 1");
  await expect(meera.getByTestId("sc-flawed")).toHaveText("0");
});

test("the landing page presents the product (no scripted tour), CASE-001 shows Telco-A's work, and Verify catches a tampered sample", async ({ browser }) => {
  const p = await (await browser.newContext()).newPage();
  await p.goto("/");
  await expect(p.getByTestId("story")).toHaveCount(0);
  await expect(p.getByRole("main")).not.toContainText(/7-minute|Step 1/);
  await expect(p.getByRole("main")).toContainText("How a case moves");
  const priya = await as(browser, "priya");
  await priya.goto("/case/CASE-001");
  await expect(priya.getByTestId("telco-on-case")).toContainText("RIG-1");
  await startTrace(priya);
  await p.goto("/verify");
  await p.getByTestId("sample-ok").click();
  await expect(p.getByTestId("verify-result")).toContainText("Intact");
  await p.getByTestId("sample-tampered").click();
  await expect(p.getByTestId("verify-result")).toContainText("Not intact");
  await p.getByTestId("sample-dropped").click();
  await expect(p.getByTestId("verify-result")).toContainText("missing");
  await p.goto("/legal");
  await expect(p.getByTestId("legal-sources").locator("li")).toHaveCount(6);
  await expect(p.getByTestId("not-claimed")).toContainText("does not claim it is an RBI rule");
});

test("closing: Priya proposes a return on an order, Vikram checks Scalpel's split, Meera signs the case closed", async ({ browser }) => {
  await reset(browser, true);
  const priya = await as(browser, "priya");
  await priya.goto("/holds");
  const row = priya.getByTestId("hold-row").first();
  await row.getByTestId("return-box").locator("summary").click();
  await row.getByTestId("return-ref").fill("CMM/123/2026");
  await row.getByTestId("propose-return").click();
  await expect(priya.getByTestId("flash")).toContainText("split between", { timeout: 15_000 });
  const vikram = await as(browser, "vikram");
  await vikram.goto("/approvals");
  await vikram.getByTestId("pending-item").filter({ hasText: "Return to victims" }).click();
  await expect(vikram.getByTestId("return-split")).toContainText("CMM/123/2026");
  await vikram.getByTestId("approve").click();
  await expect(vikram.getByTestId("flash")).toContainText("returned to", { timeout: 15_000 });
  const meera = await as(browser, "meera");
  await meera.goto("/assure");
  await meera.getByTestId("close-case").first().click();
  await expect(meera.getByTestId("flash")).toContainText("signed closed", { timeout: 15_000 });
  await expect(meera.getByTestId("closed-chip").first()).toBeVisible();
});

test("victim sees only their complaint, live: Priya's trace moves it forward", async ({ browser }) => {
  const p = await as(browser, "victim");
  await expect(p).toHaveURL(/\/victim$/);
  const main = p.getByRole("main");
  await expect(main).toContainText("Hello, Geeta");
  await expect(main).toContainText("C00012");
  await expect(p.getByTestId("v-lost")).toContainText("₹");
  await expect(p.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  await expect(main.locator('[aria-current="step"]')).toContainText("Complaint filed");
  await expect(p.getByTestId("v-traced")).toHaveText("Not traced yet");
  await expect(p.getByTestId("victim-helpline")).toContainText("1930");
  await expect(p.getByTestId("sign-in")).toHaveCount(0);
  await expect(main).not.toContainText(/balance|mule|score/i);
  const priya = await as(browser, "priya");
  await startTrace(priya);
  // No reload: her page picks up Priya's trace by itself, in about a second.
  await expect(main.locator('[aria-current="step"]')).toContainText("Money traced", { timeout: 5_000 });
  await expect(p.getByTestId("v-traced")).toContainText("₹");
  await p.goto("/portal");
  await expect(p).toHaveURL(/\/victim$/);
  expect((await p.request.get("/api/evidence-sample")).status()).toBe(403);
  await p.goto("/holds");
  await expect(p).toHaveURL(/\/victim$/);
  await p.getByTestId("sign-out").click();
  // Signed out, she is back at her own entry, still without staff sign-in in sight.
  await expect(p).toHaveURL(/\/victim$/);
  await expect(p.getByTestId("victim-lookup")).toBeVisible();
  await expect(p.getByTestId("sign-in")).toHaveCount(0);
  await p.locator("#complaint").fill("C00012");
  await p.locator("#ack").fill("wrong");
  await p.getByTestId("victim-lookup").click();
  await expect(p.getByTestId("victim-lookup-result")).toContainText("couldn't find");
  await p.context().close();
});

test("return to victims: Priya records the order the bank received, Vikram approves, the victims get their split", async ({ browser }) => {
  await reset(browser, true);
  const priya = await as(browser, "priya");
  await priya.goto("/holds");
  const row = priya.getByTestId("hold-row").filter({ has: priya.getByTestId("return-box") }).first();
  await row.getByTestId("return-box").locator("summary").click();
  await row.getByTestId("return-order").selectOption("COURT");
  await row.getByTestId("return-ref").fill("CMM/88/2026");
  await row.getByTestId("propose-return").click();
  await expect(priya.getByTestId("flash")).toContainText("split between", { timeout: 15_000 });
  const vikram = await as(browser, "vikram");
  await vikram.goto("/approvals");
  await vikram.getByTestId("pending-item").filter({ hasText: "Return to victims" }).click();
  await vikram.getByTestId("approve").click();
  await expect(vikram.getByTestId("flash")).toContainText("returned to", { timeout: 15_000 });
  await priya.reload();
  await expect(priya.getByTestId("returned-chip").first()).toBeVisible();
});

test("Priya fixes Scalpel's salary carve-out once; the same fix ripples to the boxes with the same carve-out; unopened boxes need a note", async ({ browser }) => {
  test.setTimeout(90_000);
  const p = await as(browser, "priya");
  await startTrace(p);
  const leans = p.locator("[data-testid=plan-row][data-lean=salary]");
  expect(await leans.count()).toBeGreaterThanOrEqual(2);
  const first = p.locator("[data-testid=plan-row][data-lean=salary][data-must=yes]").first();
  const d = await openBox(p, first);
  await expect(p.getByTestId("ripple")).toHaveCount(0);
  await d.getByTestId("change").click();
  await d.getByTestId("change-HOLD").check();
  await d.getByTestId("change-amount").fill(String(Math.round(Number(await first.getAttribute("data-fix")) / 100)));
  await d.getByTestId("change-reason").selectOption("My trail shows victims' money here");
  await d.getByTestId("change-note").fill("Salary is separate; the trace already keeps it out");
  await expect(p.getByTestId("ripple")).toBeVisible();
  await p.getByTestId("ripple-apply").click();
  await expect(p.getByTestId("ripple")).toHaveCount(0);
  await expect(p.getByTestId("ripple-chip").first()).toBeVisible();
  // The rest of the asked-for boxes: agree.
  const must = p.locator("[data-testid=plan-row][data-must=yes]:not([data-lean=salary])");
  for (let i = 0; i < await must.count(); i++) await agreeBox(p, must.nth(i));
  await expect(p.getByTestId("send-plan")).toBeDisabled();
  await expect(p.getByTestId("presend-warnings")).toContainText("never opened");
  await p.getByTestId("override").fill("The rest are sure; I read the trail");
  await p.getByTestId("send-plan").click();
  await expect(p.getByTestId("flash")).toContainText("Plan sent", { timeout: 30_000 });
  // Vikram sees what she did before the holds reach him.
  const vikram = await as(browser, "vikram");
  await vikram.goto("/approvals");
  await expect(vikram.getByTestId("officer-work").first()).toContainText("exceptions settled");
  await expect(vikram.getByTestId("ow-handover").first()).toBeVisible();
});

test("Priya rules a money move 'not scam money': Scalpel re-runs the trace, holds drop, and she can put it back", async ({ browser }) => {
  test.setTimeout(90_000);
  const p = await as(browser, "priya");
  await startTrace(p);
  const before = await p.getByTestId("held-total").innerText();
  // An arrow into an account Scalpel drafted a hold on.
  await expect(p.getByTestId("replay-trace")).toBeVisible({ timeout: 20_000 });
  const held = await p.locator("[data-testid=plan-row][data-draft=HOLD]").evaluateAll((xs) => xs.map((x) => x.getAttribute("data-account")));
  const edges = await p.getByTestId("edge-hit").evaluateAll((xs) => xs.map((x) => x.getAttribute("data-edge")!));
  const edge = edges.find((e) => held.includes(e.split(">")[1]!))!;
  expect(edge).toBeTruthy();
  await p.locator(`[data-testid=edge-hit][data-edge="${edge}"]`).dispatchEvent("click");
  await expect(p.getByTestId("cut-panel")).toBeVisible();
  await p.getByTestId("cut-reason").fill("Holder showed an invoice for goods sold");
  await p.getByTestId("cut-arrow").click();
  await expect(p.getByTestId("flash")).toContainText("re-ran the trace", { timeout: 15_000 });
  await expect(p.getByTestId("cuts")).toContainText("invoice");
  await expect(p.getByTestId("held-total")).not.toHaveText(before);
  await p.getByTestId("uncut").first().click();
  await expect(p.getByTestId("held-total")).toHaveText(before, { timeout: 15_000 });
});

/** Imran decides GW-1 on the one alert page: run the checks, pick the call, pick a reason, record. */
async function imranDecidesGw1(imran: Page) {
  await imran.goto("/telco/GW-1");
  await imran.getByTestId("run-checks").click();
  await expect(imran.locator("[data-testid=auto-check][data-key=shares]")).toHaveAttribute("data-red", "yes", { timeout: 15_000 });
  await expect(imran.locator("[data-testid=auto-check][data-key=police]")).toHaveAttribute("data-red", "no");
  await imran.getByTestId("desk-opt-SUSPEND_TRUNK").locator("input").check();
  await imran.getByTestId("desk-reason").selectOption("Signals match the suggestion");
  await expect(imran.getByTestId("desk-decide")).toBeEnabled({ timeout: 10_000 });
  await imran.getByTestId("desk-decide").click();
  await expect(imran.getByTestId("telco-decided")).toContainText("Suspend", { timeout: 10_000 });
}

test("GW-1 on one page: the checks run by themselves, the trunk is suspended in 4 clicks; blocking the gateway waits for Ravi", async ({ browser }) => {
  const imran = await as(browser, "imran");
  await imran.goto("/telco/GW-1");
  // The decision form waits for the checks; the grey options say what they need.
  await expect(imran.getByTestId("desk-decide")).toHaveCount(0);
  await imran.getByTestId("run-checks").click();
  await expect(imran.getByTestId("auto-check")).toHaveCount(4, { timeout: 15_000 });
  await expect(imran.getByTestId("desk-opt-KEEP_LIVE")).toContainText("Needs: a police letter");
  // Blocking the whole gateway is high impact and cuts genuine lines: it goes to Ravi.
  await imran.getByTestId("desk-opt-BLOCK_ROUTE").locator("input").check();
  await expect(imran.getByTestId("desk-second")).toContainText("high impact");
  // The red "who shares the line" check argues against it: only his own words get past it, and "ok ok ok ok" doesn't.
  await imran.getByTestId("desk-answer").fill("ok ok ok ok ok ok");
  await imran.getByTestId("desk-reason").selectOption("Signals match the suggestion");
  await expect(imran.getByTestId("desk-decide")).toBeDisabled();
  await imran.getByTestId("desk-answer").fill("The gateway carried every spoofed call, so the business lines must move");
  await imran.getByTestId("desk-reason").selectOption("Signals match the suggestion");
  await expect(imran.getByTestId("desk-decide")).toBeEnabled({ timeout: 10_000 });
  await imran.getByTestId("desk-decide").click();
  await expect(imran.getByTestId("pending-signoff")).toBeVisible({ timeout: 10_000 });
  // Ravi sends it back with a reason; Imran sees it and makes the narrower call himself.
  const ravi = await as(browser, "ravi");
  await ravi.goto("/telco/GW-1");
  await expect(ravi.getByTestId("pending-signoff")).toContainText("Overrules a red check");
  await ravi.getByTestId("signoff-note").fill("Two genuine business lines share that gateway. Suspend the trunk.");
  await ravi.getByTestId("signoff-sendback").click();
  await expect(ravi.getByTestId("flash")).toContainText("Sent back", { timeout: 10_000 });
  await imran.reload();
  await expect(imran.getByTestId("alert-desk")).toContainText("Suspend the trunk");
  await imran.getByTestId("desk-opt-SUSPEND_TRUNK").locator("input").check();
  await imran.getByTestId("desk-reason").selectOption("Signals match the suggestion");
  await expect(imran.getByTestId("desk-decide")).toBeEnabled({ timeout: 10_000 });
  await imran.getByTestId("desk-decide").click();
  await expect(imran.getByTestId("telco-decided")).toContainText("Suspend", { timeout: 10_000 });
});

test("Imran starts from the AI's draft on the gateway: it suggests blocking the whole route, and the check still asks who else uses it", async ({ browser }) => {
  const imran = await as(browser, "imran");
  await imran.goto("/telco/work?alert=GW-1");
  await expect(imran.getByTestId("ai-draft")).toContainText("Suggests");
  await imran.getByTestId("use-ai-draft").click();
  await expect(imran.getByTestId("ai-pin").first()).toBeVisible();
  await imran.getByTestId("ai-check").click();
  await expect(imran.getByTestId("signals-sheet")).toContainText("gateway lookup", { timeout: 10_000 });
});

test("Vikram reviews one clean hold in full, then approves the clean group with one note; the landing page counts it", async ({ browser }) => {
  test.setTimeout(120_000);
  const priya = await as(browser, "priya");
  // Only rows she opened and agreed with can be clean, so she opens every row.
  await traceAndSend(priya, "CASE-001", true, true);
  const vikram = await as(browser, "vikram");
  await vikram.goto("/approvals");
  await expect(vikram.getByTestId("clean-group")).toBeVisible({ timeout: 12_000 });
  await expect(vikram.getByTestId("clean-approve")).toHaveCount(0);
  // The detail panel slides from the first hold to the picked one: wait for it before reading the brief.
  const spotName = ((await vikram.getByTestId("clean-spot").textContent()) ?? "").trim().replace(/^Review (.+) in full first$/i, "$1");
  await vikram.getByTestId("clean-spot").click();
  await expect(vikram.getByTestId("detail")).toHaveCount(1);
  await expect(vikram.getByTestId("detail")).toContainText(spotName);
  await answerBrief(vikram);
  await vikram.getByTestId("clean-note").fill("Checked one in full; briefs and drafts agree");
  await vikram.getByTestId("clean-approve").click();
  await expect(vikram.getByTestId("flash")).toContainText("clean holds", { timeout: 30_000 });
  await vikram.goto("/");
  await expect(vikram.getByTestId("live-held")).not.toHaveText("₹0");
});

/** Meera re-checks every sampled line on a case's proof and signs it. */
async function meeraSigns(meera: Page, caseId = "CASE-001") {
  await meera.goto(`/assure/proof/${caseId}`);
  const picks = meera.getByTestId("pick");
  for (let i = 0; i < await picks.count(); i++) {
    const pk = picks.nth(i);
    const [a, b, v] = await Promise.all(["data-amount", "data-before", "data-victim"].map((x) => pk.getAttribute(x)));
    await pk.getByTestId("pick-in").fill(String(Math.round((Number(a) * Number(v)) / Number(b)) / 100));
    await pk.getByTestId("pick-check").click();
    await expect(pk.getByTestId("pick-result")).toBeVisible({ timeout: 10_000 });
  }
  await meera.getByTestId("proof-sign-btn").click();
  await expect(meera.getByTestId("proof-signed")).toBeVisible({ timeout: 10_000 });
}

test("main path: Priya traces and sends, Vikram reviews, Meera signs, the victim sees money on hold, the holder explains", async ({ browser }) => {
  test.setTimeout(180_000);
  const priya = await as(browser, "priya");
  await traceAndSend(priya);
  const vikram = await as(browser, "vikram");
  await vikram.goto("/approvals");
  await reviewAndApprove(vikram);
  await expect(vikram.getByTestId("flash")).toContainText("Hold H-", { timeout: 10_000 });
  await meeraSigns(await as(browser, "meera"));
  await imranDecidesGw1(await as(browser, "imran"));

  const victim = await as(browser, "victim");
  await expect(victim.getByTestId("v-held")).not.toHaveText("₹0", { timeout: 10_000 });
  await expect(victim.getByTestId("victim-hold").first()).toContainText("On hold");
  await expect(victim.getByTestId("victim-timeline")).toContainText("traced where your money went");

  // The holder: own header, wrong tries lock the look-up after 5, and the staff sign-in still works after.
  const holder = await (await browser.newContext()).newPage();
  await holder.goto("/portal");
  const helper = await holder.getByTestId("demo-helper").locator("li").first().innerText();
  const [, ref, last4] = helper.match(/(H-\d{5}) · phone ending (\d{4})/)!;
  await holder.locator("#ref").fill(ref!);
  await holder.locator("#last4").fill(last4!);
  await holder.getByTestId("lookup").click();
  await expect(holder).toHaveURL(/portal\/status/, { timeout: 10_000 });
  await expect(holder.getByTestId("my-hold")).toContainText(ref!);
  await holder.locator("textarea[name=text]").fill("This was a customer's payment for a blouse order.");
  await holder.getByTestId("reply").click();
  await expect(holder.getByTestId("flash")).toContainText("reached the bank");
  await holder.getByTestId("holder-logout").click();
  await expect(holder).toHaveURL(/\/portal$/);
  await holder.getByTestId("sign-in").click();
  await expect(holder).toHaveURL(/\/login$/);
  await holder.getByTestId("login-priya").click();
  await expect(holder.getByTestId("sign-out")).toBeVisible();
});

test("hold look-up locks after 5 wrong tries", async ({ browser }) => {
  const holder = await (await browser.newContext()).newPage();
  await holder.goto("/portal");
  await holder.locator("#ref").fill("H-99999");
  for (let i = 0; i < 5; i++) {
    await holder.locator("#last4").fill(String(1000 + i));
    await holder.getByTestId("lookup").click();
    await expect(holder.getByTestId("lookup-result")).toHaveText("We couldn't find a hold with those details.");
    await holder.waitForTimeout(150);
  }
  await holder.getByTestId("lookup").click();
  await expect(holder.getByTestId("lookup-result")).toContainText("Too many wrong tries");
});
