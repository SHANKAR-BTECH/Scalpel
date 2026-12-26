import { test, expect, type Browser, type Page } from "@playwright/test";
import { layoutFaults } from "./layout";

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

/** Steps 1-3: the tickets are already in; settle every mismatch Scalpel found (bank's figure; repeat reports left out), save, start the trace. */
async function startTrace(p: Page, caseId = "CASE-001") {
  await p.goto(`/case/${caseId}`);
  await expect(p.getByTestId("intake")).toBeVisible();
  const ex = p.getByTestId("exception");
  for (let i = 0; i < await ex.count(); i++) {
    const e = ex.nth(i);
    const repeat = (await e.getAttribute("data-check"))!.startsWith("repeat:");
    await e.getByTestId(repeat ? "choose-leave" : "choose-bank").click();
    await expect(e).toHaveAttribute("data-settled", "yes");
  }
  await p.getByTestId("save-intake").click();
  await expect(p.getByTestId("plan")).toBeVisible({ timeout: 30_000 });
}

test("tickets arrive on their own; one click settles a mismatch card with a reason she can edit; she can ask the police for more", async ({ browser }) => {
  const priya = await as(browser, "priya");
  await priya.goto("/inbox");
  await expect(priya.getByTestId("inbox-how")).toContainText("cybercrime portal");
  await priya.goto("/case/CASE-001");
  await expect(priya.getByTestId("step-bar")).toHaveCount(0);
  await expect(priya.getByTestId("packet-complaints").locator("tbody tr")).toHaveCount(7);
  await priya.getByTestId("evidence").locator("summary").click();
  const bar = priya.getByTestId("intake-go");
  await expect(bar.getByTestId("left-count")).toContainText("2 cards");
  // Never grey: a click says what is missing and marks the cards in red.
  await priya.getByTestId("save-intake").click();
  await expect(priya.getByTestId("save-intake-missing")).toContainText("marked in red");
  const mismatch = priya.locator("[data-testid=exception][data-check^='amount:']");
  // One click settles the card with a reason she can edit; the effect shows at once.
  await mismatch.getByTestId("choose-leave").click();
  await expect(mismatch).toHaveAttribute("data-settled", "yes");
  await expect(mismatch.getByTestId("choice-effect")).toContainText("drops out of the trace");
  await expect(priya.getByTestId("save-intake")).toContainText("5 of 6");
  await mismatch.getByTestId("choose-bank").click();
  await expect(mismatch.getByTestId("choice-effect")).toContainText("the bank's figure");
  await expect(mismatch.getByTestId("exception-note")).toHaveValue(/Bank record/);
  await expect(priya.getByTestId("save-intake")).toContainText("6 of 6");
  // An empty reason unsettles the card.
  await mismatch.getByTestId("exception-note").fill("");
  await expect(mismatch).toHaveAttribute("data-settled", "no");
  await expect(mismatch.getByTestId("needs-note")).toBeVisible();
  await mismatch.getByTestId("exception-note").fill("Victim dropped a digit");
  await expect(mismatch).toHaveAttribute("data-settled", "yes");
  await expect(bar.getByTestId("left-count")).toContainText("1 card");
  const repeat = priya.locator("[data-testid=exception][data-check^='repeat:']");
  await repeat.getByTestId("choose-leave").click();
  await expect(bar.getByTestId("trace-preview")).toContainText("6 of 6");
  await expect(priya.getByTestId("save-intake")).toBeEnabled();
  // What passed is folded away in a short table.
  await expect(priya.getByTestId("passed")).toBeHidden();
  await priya.getByTestId("passed-box").locator("summary").click();
  await expect(priya.getByTestId("passed").locator("tr").first()).toBeVisible();
  // She can look up a payment reference from a new complaint.
  await more(priya);
  await priya.getByTestId("lookup-input").fill("tp0002794");
  await priya.getByTestId("lookup-ref").click();
  await expect(priya.getByTestId("lookup-ref-result")).toContainText("already on this case");
  await priya.getByTestId("lookup-input").fill("XX999");
  await priya.getByTestId("lookup-ref").click();
  await expect(priya.getByTestId("lookup-ref-result")).toContainText("no such payment");
});

/** Open the folded "Phones, payment lookup and activity" row on the case page. */
async function more(p: Page) {
  const d = p.getByTestId("more");
  if (!(await d.evaluate((x) => (x as HTMLDetailsElement).open))) await d.locator("summary").click();
}

/** Open an account's panel (beside the list). */
async function openBox(p: Page, r: ReturnType<Page["locator"]>) {
  const acct = await r.getAttribute("data-account");
  const d = p.locator(`[data-testid=box-detail][data-account="${acct}"]`);
  if (!(await d.count())) await r.getByTestId("open-row").click();
  await expect(d).toBeVisible();
  return d;
}

/** Sign one account: Scalpel's mule read with a cited statement row, or "innocent receiver" citing a fact. */
async function signBox(p: Page, r: ReturnType<Page["locator"]>, allInnocent = false) {
  const d = await openBox(p, r);
  if (!allInnocent && (await r.getAttribute("data-group")) === "mule") {
    await d.getByTestId("role-mule").check();
  } else await d.getByTestId("role-innocent").check();
  // Where her pick is Scalpel's own read, the evidence and the reason are filled in; otherwise she gives them.
  if (!(await d.locator("[data-cited=yes]").count())) await d.getByTestId("fact").first().click();
  if (!(await d.locator("[data-testid=reason][data-picked=yes]").count())) {
    await d.getByTestId("reason").first().click();
    if (await d.getByTestId("call-reason").count()) await d.getByTestId("call-reason").fill("Old account with ordinary history; checked the statement");
  }
  await d.getByTestId("sign-call").click();
  await expect(r).toHaveAttribute("data-signed", "yes", { timeout: 30_000 });
}

/** Priya with Scalpel: check the complaints, start the trace, sign every account (re-signing any a call moved), send. */
async function traceAndSend(p: Page, caseId = "CASE-001") {
  await startTrace(p, caseId);
  await traceAndSendRest(p);
}

/** Answer Scalpel's pre-send check when it finds something. */
async function confirmUnopened(p: Page) {
  if (await p.getByTestId("override").count()) await p.getByTestId("override").fill("Requests go back to the police; checked the trail");
}

/** Finish a plan already on screen: sign every account, open the random check, send. */
async function traceAndSendRest(p: Page, allInnocent = false) {
  for (let n = 0; n < 40; n++) {
    const left = p.locator("[data-testid=plan-row][data-signed=no][data-emptied=no]");
    if (!(await left.count())) break;
    const acct = await left.first().getAttribute("data-account");
    await signBox(p, p.locator(`[data-testid=plan-row][data-account="${acct}"]`), allInnocent);
  }
  const spot = p.locator("[data-testid=plan-row][data-spot=yes]");
  if (await spot.count()) await openBox(p, spot.first());
  await confirmUnopened(p);
  await p.getByTestId("send-plan").click();
  await expect(p.getByTestId("last-change")).toContainText("Plan sent", { timeout: 30_000 });
}

/** The supervisor answers Scalpel's brief: every check it asks for, its evidence already open, answered on the page. */
async function answerBrief(p: Page, verdict: (k: string) => "agree" | "disagree" = () => "agree") {
  const d = p.getByTestId("detail");
  for (const k of ["path", "amount", "income", "police"]) {
    const c = d.getByTestId(`brief-${k}`);
    if ((await c.getAttribute("data-must")) === "yes") { await expect(c.getByTestId(`evidence-${k}`)).toBeVisible(); await c.getByTestId(`${verdict(k)}-${k}`).check(); }
  }
}
async function reviewAndApprove(p: Page) {
  // An unflagged carve-out row may also wait as an overrule; open the first hold.
  await p.getByTestId("pending-item").first().click();
  await expect(p.getByTestId("detail")).toHaveCount(1);
  await answerBrief(p);
  // One button follows his answers. Where they find a problem, approving takes his own reason.
  const back = p.getByTestId("reject");
  if (await back.count()) {
    await p.getByTestId("decide-other").click();
    await p.getByTestId("approve").click();
    await expect(p.getByTestId("approve-missing")).toContainText("why you approve it anyway");
    await p.getByTestId("approve-note").fill("Checked again: approving as proposed.");
  }
  // The random pick of a clean group offers the whole group instead.
  await p.locator("[data-testid=approve], [data-testid=spot-clean-approve]").click();
}

/** The shift lead's own call: he reads two pieces of evidence and every link the analyst ruled out, then records his
 *  call naming a piece he opened. The AI's suggestion stays hidden from him until then. */
async function leadCall(ravi: Page, action: string, note: string) {
  await expect(ravi.getByTestId("ai-hidden")).toBeVisible();
  await expect(ravi.getByTestId("trace-read-only")).toBeVisible();
  await expect(ravi.getByTestId("link-keep")).toHaveCount(0);
  // Truly blind: no AI suggestion, no smallest-cut hint and none of the analyst's verdicts on the trace.
  await expect(ravi.getByTestId("trace-ai-note")).not.toContainText("suggests");
  await expect(ravi.getByTestId("link-kept")).toHaveCount(0);
  const tabs = ravi.getByTestId("evidence-pieces").locator("button");
  // Big steps and overruled checks need every piece: one press lays them all on the page.
  await ravi.getByTestId("open-all-evidence").click();
  await expect(ravi.getByTestId("evidence-piece")).toHaveCount(await tabs.count());
  const piece = (await tabs.nth(0).getAttribute("data-testid"))!.replace(/^piece-/, "");
  if (await ravi.getByTestId("trace-show-all").count()) await ravi.getByTestId("trace-show-all").click();
  await ravi.getByTestId(`blind-opt-${action}`).locator("input").check();
  await ravi.getByTestId("blind-note").fill(`${piece === "calls" ? "Call records" : piece === "switch" ? "Switch log" : piece}: ${note}`);
  await ravi.getByTestId("blind-piece").selectOption(piece);
  await ravi.getByTestId("blind-record").click();
}

/** Ravi, the second Telco-A analyst, signs a waiting call on his own login. */
async function raviSigns(browser: Browser, alert: string, action: string) {
  const ravi = await as(browser, "ravi");
  // His own page lists what waits for his signature, without the analyst's call.
  await expect(ravi.getByTestId("to-sign")).toContainText("make your own call first");
  await ravi.goto(`/telco/${alert}`);
  await expect(ravi.getByTestId("pending-signoff")).toBeVisible();
  // His own call first, before he sees Imran's.
  await expect(ravi.getByTestId("signoff-sign")).toHaveCount(0);
  await leadCall(ravi, action, "I read the trace and the checks myself before seeing his call");
  await expect(ravi.getByTestId("blind-result")).toContainText("matched", { timeout: 10_000 });
  await expect(ravi.getByTestId("what-analyst-did")).toBeVisible();
  // Imran kept paid links within seconds of opening them, so the page names links Ravi must open himself before he signs.
  if (alert === "RIG-1") await expect(ravi.getByTestId("signoff-needs")).toContainText(/AI's rule|within seconds|linked against/);
  if (await ravi.getByTestId("trace-show-all").count() && (await ravi.getByTestId("trace-show-all").innerText()).includes("Show all")) await ravi.getByTestId("trace-show-all").click();
  const ev = ravi.getByTestId("link-evidence");
  for (let i = 0; i < await ev.count(); i++) if ((await ev.nth(i).getAttribute("data-read")) !== "yes") { await ev.nth(i).locator("summary").click(); await expect(ev.nth(i)).toHaveAttribute("data-read", "yes"); }
  // His own verdict on every link Imran ruled out.
  const outs = ravi.getByTestId("out-verdict");
  for (let i = 0; i < await outs.count(); i++) await outs.nth(i).selectOption("agree");
  for (const why of await ravi.getByTestId("out-why").all()) await why.fill("The timing agrees with the separate parcel enquiry on this line");
  // A handset bar: he opens each genuine line the checklist names, and the line clears (court round 3, F8).
  for (let n = await ravi.getByTestId("need-genuine").count(); n > 0; n--) {
    await ravi.getByTestId("need-genuine").first().click();
    await expect(ravi.getByTestId("need-genuine")).toHaveCount(n - 1, { timeout: 10_000 });
  }
  // His own call already says why. Only where something was overruled or ruled out does he explain again.
  if (await ravi.getByTestId("signoff-why").count()) await ravi.getByTestId("signoff-why").fill("I checked the record myself and agree with this call");
  else await expect(ravi.getByTestId("own-reason")).toBeVisible();
  await ravi.getByTestId("signoff-sign").click();
  await expect(ravi.getByTestId("flash")).toContainText("Signed", { timeout: 10_000 });
  await expect(ravi.getByTestId("review-fingerprint")).toContainText("Fingerprint matches");
  await expect(ravi.getByTestId("decision-record")).toContainText("Signed by Ravi Menon at");
  await expect(ravi.getByTestId("draft-sign")).toHaveCount(0);
  await expect(ravi.getByTestId("my-trace")).toContainText("Imran's trace");
  await expect(ravi.getByTestId("next-alert")).toHaveCount(0);
  await ravi.context().close();
}

/** His work on the trace: he checks the AI's sample links himself (open the rows, then Matches), ties each of the AI's
 *  doubts in his own words, and accepts the rest on the AI's rule. When a check failed, he judges each paid link himself
 *  in the full record. Then he works the evidence: every piece opened, and his own count. */
async function keepLink(p: Page, alert: string) {
  await p.goto(`/telco/${alert}`);
  await expect(p.getByTestId("telco-work")).toBeVisible();
  // One cross-check table: Match on each blind sample row, Tie (with words) on each doubt, one Save.
  for (let round = 0; round < 3; round++) {
    const rows = p.locator("[data-testid=spot-check][data-done=no], [data-testid=doubt][data-done=no]");
    const n = await rows.count();
    if (!n) break;
    for (let i = 0; i < n; i++) {
      const r = rows.nth(i);
      if ((await r.getAttribute("data-testid")) === "doubt") {
        await r.getByTestId("doubt-fits").click();
        await r.getByTestId("link-reason").fill("The victim was told to wait before paying, so it fits this line");
      } else await r.getByTestId("link-keep").click();
    }
    await p.getByTestId("crosscheck-save").click();
    await expect(p.getByTestId("agreed-line")).toBeVisible({ timeout: 30_000 });
    await expect(p.locator("[data-testid=spot-check][data-done=no], [data-testid=doubt][data-done=no]")).toHaveCount(0, { timeout: 30_000 });
  }
  if (await p.getByTestId("ai-missed").count()) {
    // The AI missed two: every other paid link gets his own verdict in the full record.
    await p.getByTestId("full-record").locator("summary").first().click();
    if (await p.getByTestId("trace-show-all").count() && (await p.getByTestId("trace-show-all").innerText()).includes("Show all")) await p.getByTestId("trace-show-all").click();
    const open = p.locator("[data-testid=trace-link][data-paid=yes][data-out=no]").filter({ has: p.getByTestId("link-keep") });
    for (let guard = 0; guard < 40 && await open.count(); guard++) {
      const r = open.first();
      const ev = r.getByTestId("link-evidence");
      if ((await ev.getAttribute("data-read")) !== "yes") { await ev.locator("summary").click(); await expect(ev).toHaveAttribute("data-read", "yes"); }
      await r.getByTestId("link-keep").click();
      await expect(r.getByTestId("link-kept")).toBeVisible({ timeout: 30_000 });
    }
  }
  await readEvidence(p);
}

/** He points at what his call rests on: the first thing his trace holds for it, unless one is already picked. */
async function pickCite(p: Page) {
  const chips = p.getByTestId("cite-chip");
  if (await chips.count() && !(await p.locator("[data-testid=cite-chip][aria-pressed=true]").count())) await chips.first().click();
}

/** Opens each record that doesn't fit the alert (the only ones he must open). */
async function readEvidence(p: Page) {
  // They lie open on the page; his save (or running the checks) says he read them. A button is left only when neither is.
  if (await p.getByTestId("evidence-read").count()) await p.getByTestId("evidence-read").click();
  await expect(p.locator("[data-testid=exception][data-read=no]")).toHaveCount(await p.getByTestId("run-checks").count() ? await p.locator("[data-testid=exception][data-read=no]").count() : 0, { timeout: 15_000 });
}

async function reset(browser: Browser, seeds: boolean) {
  const admin = await as(browser, "asha");
  if (!seeds) await admin.getByTestId("reset-seeds").uncheck();
  await admin.getByTestId("reset").click();
  await expect(admin.getByTestId("reset-result")).toContainText("reset");
  await admin.context().close();
}

test.beforeEach(async ({ browser }) => {
  // Every open page polls the desk: close the last test's, or late tests wait behind dozens of them.
  for (const c of browser.contexts()) await c.close();
  const admin = await as(browser, "asha");
  await admin.getByTestId("reset-seeds").uncheck();
  await admin.getByTestId("reset").click();
  await expect(admin.getByTestId("reset-result")).toContainText("reset");
  await admin.context().close();
});

test("officer proposes, supervisor is notified live and approves, holder explains, release", async ({ browser }) => {
  test.setTimeout(120_000);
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
  await expect(imran.getByTestId("alert-card")).toHaveCount(12);
  await imran.goto("/telco/RIG-1?more=1");
  // Reset leaves a half-built trace: handset and tower only. Barring the handset is not open yet.
  await expect(imran.getByTestId("trace-saved")).toContainText("2 clues pinned");
  // One place to decide ("Your call"), and it opens only once the checks have run.
  await expect(imran.getByTestId("desk-decide")).toHaveCount(0);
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
  await expect(imran.getByTestId("desk-decide")).toHaveCount(0);
  const csv = imran.waitForEvent("download");
  await imran.getByTestId("download-calls").click();
  const chunks: Buffer[] = [];
  for await (const c of await (await csv).createReadStream()) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString();
  expect(text).toContain("Telco-A evidence file");
  expect(text).toContain("Start (IST)");
  expect(text.split("\r\n").length).toBeGreaterThan(14);
  // The records not read yet: the SIM's own papers and any police letter.
  const sim = (await imran.getByTestId("trace-shows").textContent() ?? "").match(/\+91 \d{5} \d{5}/)?.[0] ?? (await imran.getByTestId("telco-work").textContent() ?? "").match(/\+91 \d{5} \d{5}/)![0];
  await imran.goto(`/telco/work?alert=RIG-1&tool=sub&q=${encodeURIComponent(sim)}`);
  await imran.waitForURL("**/telco/work?alert=RIG-1&tool=sub**");
  await imran.getByTestId("tool-run").click();
  const checks = imran.getByTestId("sub-checks");
  await checks.getByTestId("pin").filter({ hasText: "police letter" }).click();
  await checks.getByTestId("pin").filter({ hasText: "company papers" }).click();
  await imran.getByTestId("save-trace").click();
  await expect(imran.getByTestId("save-result")).toContainText("version 3");
  await keepLink(imran, "RIG-1");
  await imran.goto("/telco/RIG-1?more=1");
  await imran.getByTestId("desk-opt-BAR_IMEI").locator("input").check();
  await pickCite(imran);
  // The call also rests on the figures he read himself, so the DoT draft can lean on them.
  await imran.getByTestId("cite-chip").filter({ hasText: "Call statistics" }).click();
  await expect(imran.getByTestId("desk-ceir")).toBeChecked();
  // He changes his mind: the pick goes, with everything it opened, and stays gone after a reload.
  await imran.getByTestId("desk-clear").click();
  await expect(imran.locator("[data-testid^=desk-opt-] input:checked")).toHaveCount(0);
  await expect(imran.getByTestId("desk-ceir")).toHaveCount(0);
  await expect(imran.getByTestId("precheck")).toHaveCount(0);
  await imran.reload();
  await expect(imran.getByTestId("desk-opt-BAR_IMEI")).toBeVisible();
  await expect(imran.locator("[data-testid^=desk-opt-] input:checked")).toHaveCount(0);
  const pickBar = async () => {
    await imran.getByTestId("desk-opt-BAR_IMEI").locator("input").check();
    await pickCite(imran);
    await imran.getByTestId("cite-chip").filter({ hasText: "Call statistics" }).click();
  };
  await pickBar();
  await imran.getByTestId("desk-decide").click();
  // Barring a handset many SIMs have used is high impact: Ravi signs it on his own login before anything happens.
  await expect(imran.getByTestId("pending-signoff")).toContainText("Waiting for Ravi Menon", { timeout: 10_000 });
  // Even then he can take it back, clear the pick, and send it again when he means it.
  await imran.getByTestId("desk-withdraw").click();
  await expect(imran.getByTestId("pending-signoff")).toHaveCount(0, { timeout: 10_000 });
  await expect(imran.getByTestId("desk-opt-BAR_IMEI")).toBeVisible();
  if (await imran.getByTestId("desk-clear").count()) await imran.getByTestId("desk-clear").click();
  await expect(imran.locator("[data-testid^=desk-opt-] input:checked")).toHaveCount(0);
  await pickBar();
  await imran.getByTestId("desk-decide").click();
  await expect(imran.getByTestId("pending-signoff")).toContainText("Waiting for Ravi Menon", { timeout: 10_000 });
  await raviSigns(browser, "RIG-1", "BAR_IMEI");
  await imran.goto("/telco/RIG-1?more=1");
  // A SIM box uses no shared route, so the scorecard and he agree: bar the handset.
  await expect(imran.getByTestId("telco-decided")).toContainText("Agreed with the AI", { timeout: 10_000 });
  await expect(imran.getByTestId("telco-decided")).not.toContainText("Sent to DoT with the decision");
  // The whole picture is drawn at once, with a key, and nothing waits hidden behind a button.
  await expect(imran.getByTestId("trace").getByTestId("graph-key")).toBeVisible();
  await expect(imran.getByTestId("call-to-cash")).toBeVisible();
  await imran.getByTestId("police-packet").click();
  await expect(imran.getByTestId("packet-done")).toBeVisible({ timeout: 10_000 });
  // The assistant's DoT report: an unbacked line blocks signing until he ties it to a pin or deletes it.
  await expect(imran.getByTestId("draft-line").filter({ has: imran.getByTestId("draft-choice") })).toHaveCount(2);
  await imran.getByTestId("draft-sign").click();
  await expect(imran.getByTestId("draft-sign-result")).toContainText("has no pin");
  for (const sel of await imran.getByTestId("draft-choice").all()) await sel.selectOption("delete");
  await imran.getByTestId("draft-sign").click();
  await expect(imran.getByTestId("draft-signed")).toContainText("2 lines deleted", { timeout: 10_000 });
  // The bar sets a watch on RIG-1's tower and shop: two new alerts come in.
  await imran.goto("/telco");
  await expect(imran.getByTestId("watch-chip")).toHaveCount(2);
  await imran.goto("/telco/work?alert=RIG-1");
  await expect(imran.getByTestId("save-locked")).toBeVisible();
  const meera = await as(browser, "meera");
  await expect(meera.getByTestId("telco-ledger-row")).toHaveCount(1);
  await expect(meera.getByTestId("telco-evidence")).toContainText("Trace v3");
  await expect(meera.getByTestId("telco-evidence")).toContainText("CEIR");
});

test("evidence file downloads and verifies; a changed file is caught", async ({ browser }) => {
  test.setTimeout(120_000);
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

test("Priya decides who holds the money, citing the evidence; her call changes the hold; Vikram sees her call", async ({ browser }) => {
  test.setTimeout(90_000);
  const priya = await as(browser, "priya");
  await priya.goto("/case/CASE-001");
  // Step 1: the tickets are already in from the portal; the trace stays locked until the mismatches are settled.
  await expect(priya.getByTestId("packet-complaints").locator("tbody tr")).toHaveCount(7);
  await expect(priya.getByTestId("scalpel-work")).toContainText("2 need you");
  // Step 2: Scalpel checked the complaints; the wrong amount and the repeat report need her. No trace yet.
  await expect(priya.getByTestId("exception")).toHaveCount(2);
  await expect(priya.getByTestId("trace-it")).toHaveCount(0);
  await expect(priya.getByTestId("save-intake")).toBeEnabled();
  // Any number says how it was worked out.
  await priya.getByTestId("case-numbers").getByTestId("how").first().click();
  await expect(priya.getByTestId("how-text")).toContainText("complaints");
  await startTrace(priya);
  await expect(priya.getByTestId("trace-log")).toContainText("payment");
  // Send is never grey: a click says what is left and opens the first account that needs her.
  await expect(priya.getByTestId("send-blockers")).toContainText("to sign");
  await priya.getByTestId("send-plan").click();
  await expect(priya.getByTestId("send-plan-missing")).toContainText("to sign");
  await expect(priya.getByTestId("box-detail")).toBeVisible();
  // The random check is never opened for her.
  await expect(priya.locator("[data-testid=plan-row][data-spot=yes]").getByTestId("spot-chip")).toBeVisible();
  await priya.getByTestId("close-box").click();
  // An ordinary-looking holder: nothing is picked for her; Sign waits for her call, a citation and a reason.
  const row = priya.locator("[data-testid=plan-row][data-group=call][data-draft=HOLD]").first();
  const box = await openBox(priya, row);
  await expect(box.getByTestId("sign-call")).toBeEnabled();
  await box.getByTestId("sign-call").click();
  await expect(box.getByTestId("sign-call-missing")).toContainText("who holds the money");
  await expect(box.getByTestId("roles")).toHaveAttribute("data-missing", "yes");
  const readsInnocent = (await box.getByTestId("scalpel-read").innerText()).includes("an innocent receiver");
  await box.getByTestId("role-innocent").check();
  if (readsInnocent) {
    // Her pick is Scalpel's read, so its evidence and reason are in. She clears them to give her own.
    await expect(box.getByTestId("reason-from")).toContainText("filled in");
    await box.locator("[data-testid=fact][data-cited=yes]").click();
    await box.getByTestId("sign-call").click();
  }
  await expect(box.getByTestId("sign-call-missing")).toContainText("convinced you");
  await expect(box.getByTestId("ledger")).toHaveAttribute("data-missing", "yes");
  await box.getByTestId("fact").first().click();
  // A standard reason, checked against the account's record: one the data doesn't back shows why, and needs her words.
  if (!readsInnocent) {
    await expect(box.getByTestId("sign-call-missing")).toContainText("Pick a reason");
    await expect(box.getByTestId("reasons")).toHaveAttribute("data-missing", "yes");
  }
  await box.locator("[data-testid=reason][data-ok=no]").first().click();
  await expect(box.getByTestId("reason-fact")).toContainText("Doesn't match");
  await expect(box.getByTestId("sign-call-missing")).toContainText("doesn't match the data");
  await box.getByTestId("call-reason").fill("Holder sent shop invoices for these payments");
  await expect(box.getByTestId("sign-call-missing")).toHaveCount(0);
  await box.getByTestId("sign-call").click();
  await expect(row).toHaveAttribute("data-signed", "yes", { timeout: 30_000 });
  // A mule the model and the trace agree on: her mule call needs a statement row, and the figure is computed, never typed.
  const mule = priya.locator("[data-testid=plan-row][data-group=mule][data-spot=no]").first();
  // What Sign records is on the row before she signs: the fair share plus the mule top-up, and the total on the button.
  await expect(mule.getByTestId("draft-chip")).toContainText("+");
  await expect(mule.getByTestId("quick-sign")).toContainText("₹");
  const mb = await openBox(priya, mule);
  // Nothing is picked for her. Her pick matches Scalpel's read, so the payment row and the reason come with it.
  await expect(mb.locator("[data-cited=yes]")).toHaveCount(0);
  await mb.getByTestId("role-mule").check();
  await expect(mb.locator("[data-testid=ledger-row][data-cited=yes]")).toHaveCount(1);
  await expect(mb.getByTestId("reason-from")).toContainText("filled in");
  // A mule call still needs a payment row: with only a fact cited, Sign says so.
  await mb.locator("[data-testid=ledger-row][data-cited=yes]").click();
  await mb.getByTestId("fact").first().click();
  await mb.getByTestId("sign-call").click();
  await expect(mb.getByTestId("sign-call-missing")).toContainText("payment row");
  await mb.getByTestId("ledger-row").first().click();
  await expect(mb.getByTestId("reason-fact")).not.toContainText("Doesn't match");
  await expect(mb.getByTestId("call-reason")).toHaveCount(0);
  await expect(mb.getByTestId("call-figure")).toContainText("₹");
  await mb.getByTestId("sign-call").click();
  await expect(mule).toHaveAttribute("data-signed", "yes", { timeout: 30_000 });
  // The holds split into Scalpel's fair share and her top-ups.
  await expect(priya.getByTestId("plan-split")).toContainText("from your mule calls");
  // The small, ordinary holders: one reason, one signature; each is still signed on its own row.
  const batch = priya.getByTestId("group-batch");
  await expect(batch.getByTestId("batch-reason")).toHaveValue(/Low mule score/);
  await batch.getByTestId("batch-reason").fill("");
  await batch.getByTestId("batch-sign").click();
  await expect(batch.getByTestId("batch-sign-missing")).toContainText("few words");
  await batch.getByTestId("batch-reason").fill("Shops and old accounts with regular trade");
  await batch.getByTestId("batch-sign").click();
  await expect(batch.locator("[data-testid=plan-row][data-signed=no][data-emptied=no]")).toHaveCount(0, { timeout: 30_000 });
  await traceAndSendRest(priya);

  const vikram = await as(browser, "vikram");
  await vikram.goto("/approvals");
  await expect(vikram.getByTestId("priya-call").first()).toBeVisible({ timeout: 12_000 });
  // The call whose reason the data doesn't back is marked in Vikram's list, and says why when he opens it.
  const odd = vikram.getByTestId("mismatch-chip").first();
  await expect(odd).toBeVisible();
  await odd.click();
  await expect(vikram.getByTestId("reason-mismatch")).toContainText("doesn't match the data");

  const meera = await as(browser, "meera");
  await meera.getByTestId("fold-rules").locator("summary").click();
  await meera.getByTestId("tamper-test").click();
  await expect(meera.getByTestId("flash")).toContainText("caught it");
});

test("an alert with no trace keeps the decision locked; the free workbench only looks things up", async ({ browser }) => {
  const imran = await as(browser, "imran");
  await imran.goto("/telco/SIM-2?more=1");
  await expect(imran.getByTestId("trace-empty")).toBeVisible();
  await expect(imran.getByTestId("desk-decide")).toHaveCount(0);
  await expect(imran.getByTestId("ai-locked")).toBeVisible();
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
  // The hand workbench is offered right next to the trace button, even before the checks.
  await expect(priya.getByTestId("intake-go").getByTestId("open-trail")).toBeVisible();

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
  await more(priya);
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
  // Who else gets cut off, under each option once the checks have run.
  await keepLink(imran, "RIG-3");
  await expect(imran.getByTestId("desk-opt-BAR_IMEI").getByTestId("opt-cuts")).toContainText("None of those SIMs is a registered business");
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
  // Her case links open the proof, never another person's sign-in.
  await meera.goto("/holds");
  await meera.getByTestId("hold-row").first().getByRole("link").first().click();
  await meera.waitForURL("**/assure/proof/CASE-001");
  await meera.goto("/mules");
  await meera.getByTestId("mule-row").first().click();
  await expect(meera.getByTestId("open-proof")).toHaveAttribute("href", /\/assure\/proof\/CASE-/);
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

test("a saved trace that is still short keeps the call closed; an option the records can't back says what is missing, with a Find it link", async ({ browser }) => {
  const imran = await as(browser, "imran");
  await imran.goto("/telco/work?alert=RIG-2");
  await imran.getByTestId("tool-run").click();
  await imran.getByTestId("pin-handset").click();
  await imran.getByTestId("save-trace").click();
  await expect(imran.getByTestId("save-result")).toBeVisible();
  await imran.goto("/telco/RIG-2?more=1");
  await expect(imran.getByTestId("desk-decide")).toHaveCount(0);
  await expect(imran.getByTestId("checks-wait")).toBeVisible();
  await keepLink(imran, "GW-1");
  const find = imran.getByTestId("desk-find-KEEP_LIVE");
  await expect(find).toHaveAttribute("href", /\/telco\/work\?alert=GW-1/);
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
  await keepLink(imran, "ABUSE-1");
  await imran.goto("/telco/ABUSE-1?more=1");
  await expect(imran.getByTestId("trace-shows")).toContainText("none on record");
  await imran.getByTestId("desk-opt-DISCONNECT").locator("input").check();
  await pickCite(imran);
  if (!(await imran.getByTestId("desk-reason").inputValue())) await imran.getByTestId("desk-reason").selectOption({ index: 1 });
  // His own sender-registration pin argues against cutting the line: he must answer it in his own words.
  const row = imran.getByTestId("desk-against");
  await expect(row).toContainText("registered business sender");
  await row.getByTestId("desk-answer").first().fill("ok");
  await imran.getByTestId("desk-decide").click();
  await expect(imran.getByTestId("pending-signoff")).toHaveCount(0);
  await row.getByTestId("desk-answer").first().fill("The registration belongs to a lender whose calls pretend to be the bank's KYC desk");
  await expect(imran.getByTestId("desk-decide")).toContainText("Ravi");
  await imran.waitForTimeout(800);
  await imran.getByTestId("desk-decide").click();
  await expect(imran.getByTestId("pending-signoff")).toBeVisible({ timeout: 10_000 });
  // Still waiting: a second try is refused.
  await imran.goto("/telco/ABUSE-1");
  await expect(imran.getByTestId("pending-signoff")).toContainText("Waiting for Ravi Menon");
  await expect(imran.getByTestId("signoff-sign")).toHaveCount(0);
  await raviSigns(browser, "ABUSE-1", "DISCONNECT");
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
  expect(text).toContain("2 of the 3 numbers");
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

test("Vikram works Scalpel's brief on the four demo seeds; Scalpel itself flags the hold whose money path starts at a salary", async ({ browser }) => {
  const admin = await as(browser, "asha");
  await admin.getByTestId("reset").click();
  await expect(admin.getByTestId("reset-result")).toContainText("four holds waiting");
  await admin.reload();
  // No answer key in the product: the admin page says nothing about what each waiting hold holds.
  await expect(admin.getByTestId("answer-key")).toHaveCount(0);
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
  // Scalpel flags the path itself (nothing is wrong on purpose). He opens it, agrees with the flag, and sends it back.
  await expect(path).toHaveAttribute("data-pass", "no");
  await vikram.getByTestId("approve").click();
  await expect(vikram.getByTestId("approve-missing")).toContainText("first: Fine or Problem");
  await answerBrief(vikram);
  await expect(vikram.getByTestId("approve")).toHaveCount(0);
  await expect(vikram.getByTestId("back-code")).toHaveValue("Trail doesn't reach this account");
  await vikram.getByTestId("reject").click();
  await expect(vikram.locator("[data-testid=pending-item][data-seed=yes]")).toHaveCount(3, { timeout: 10_000 });
  const meera = await as(browser, "meera");
  await meera.goto("/assure");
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
  await more(priya);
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

test("closing: every hold of a case goes back on an order, Vikram checks each split, and Meera signs it closed only then", async ({ browser }) => {
  test.setTimeout(150_000);
  const priya = await as(browser, "priya");
  await traceAndSend(priya, "CASE-008");
  const vikram = await as(browser, "vikram");
  const meera = await as(browser, "meera");
  await vikram.goto("/approvals");
  const waiting = vikram.getByTestId("pending-item");
  const holds = await waiting.count();
  expect(holds).toBeGreaterThan(0);
  for (let left = holds; left > 0; left--) {
    await reviewAndApprove(vikram);
    // Stay until the approval has landed.
    await expect(waiting).toHaveCount(left - 1, { timeout: 15_000 });
  }
  // Money still on hold: the page says why the case can't close, and offers no button.
  await meera.goto("/assure");
  const line = meera.locator("[data-testid=close-row][data-case=CASE-008]");
  await expect(line).toContainText("still active");
  await expect(line.getByTestId("close-case")).toHaveCount(0);
  for (let n = 0; n < holds; n++) {
    await priya.goto("/holds");
    const row = priya.getByTestId("hold-row").filter({ has: priya.getByTestId("return-box") }).first();
    await row.getByTestId("return-box").locator("summary").click();
    await row.getByTestId("return-ref").fill("CMM/123/2026");
    await row.getByTestId("propose-return").click();
    await expect(priya.getByTestId("flash")).toContainText("split between", { timeout: 15_000 });
    await vikram.goto("/approvals");
    await waiting.filter({ hasText: "Return to victims" }).first().click();
    await expect(vikram.getByTestId("return-split")).toContainText("CMM/123/2026");
    // A right return never reads as too big: it is compared with the trace its hold was sized on.
    await expect(vikram.getByTestId("detail")).toContainText("Not more than the victims' money");
    await vikram.getByTestId("approve").click();
    await expect(vikram.getByTestId("flash")).toContainText("returned to", { timeout: 15_000 });
  }
  await meera.goto("/assure");
  await line.getByTestId("close-case").click();
  await expect(meera.getByTestId("flash")).toContainText("signed closed", { timeout: 15_000 });
  await expect(line.getByTestId("closed-chip")).toBeVisible();
  // Priya sees it closed, and the landing page keeps what went back.
  await priya.goto("/inbox");
  await expect(priya.locator("[data-testid=case-row][data-case=CASE-008]").getByTestId("case-closed")).toBeVisible();
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/");
  await expect(visitor.getByTestId("live-returned")).toContainText("Returned to victims");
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

test("Priya rules a money move 'not scam money': Scalpel re-runs the trace, holds drop, and she can put it back", async ({ browser }) => {
  test.setTimeout(90_000);
  const p = await as(browser, "priya");
  await startTrace(p);
  const before = await p.getByTestId("held-total").textContent() ?? "";
  // An arrow into an account Scalpel drafted a hold on.
  await expect(p.getByTestId("graph-key")).toBeVisible({ timeout: 20_000 });
  const held = await p.locator("[data-testid=plan-row][data-draft=HOLD]").evaluateAll((xs) => xs.map((x) => x.getAttribute("data-account")));
  const edges = await p.getByTestId("edge-hit").evaluateAll((xs) => xs.map((x) => x.getAttribute("data-edge")!));
  const edge = edges.find((e) => held.includes(e.split(">")[1]!))!;
  expect(edge).toBeTruthy();
  await p.locator(`[data-testid=edge-hit][data-edge="${edge}"]`).dispatchEvent("click");
  await expect(p.getByTestId("cut-panel")).toBeVisible();
  await p.getByTestId("cut-reason").fill("Holder showed an invoice for goods sold");
  await p.getByTestId("cut-arrow").click();
  await expect(p.getByTestId("last-change")).toContainText("re-ran the trace", { timeout: 15_000 });
  await expect(p.getByTestId("cuts")).toContainText("invoice");
  await expect(p.getByTestId("held-total")).not.toHaveText(before);
  await p.getByTestId("uncut").first().click();
  await expect(p.getByTestId("held-total")).toHaveText(before, { timeout: 15_000 });
});

/** Imran decides GW-1 on the one alert page: check the AI, which runs the checks, pick the call, pick a reason, record. */
async function imranDecidesGw1(imran: Page) {
  await keepLink(imran, "GW-1");
  // Saving his check of the AI ran the network checks too.
  await expect(imran.locator("[data-testid=auto-check][data-key=shares]")).toHaveAttribute("data-red", "yes", { timeout: 15_000 });
  await expect(imran.locator("[data-testid=auto-check][data-key=police]")).toHaveAttribute("data-red", "no");
  await expect(imran.locator("[data-testid=auto-check][data-key=shares] [data-testid=check-verdict]")).toHaveText("Stops the block");
  await imran.getByTestId("desk-opt-SUSPEND_TRUNK").locator("input").check();
  await imran.getByTestId("desk-reason").selectOption("Signals match the suggestion");
  await pickCite(imran);
  await expect(imran.getByTestId("desk-why-not")).toHaveCount(0, { timeout: 10_000 });
  await imran.getByTestId("desk-decide").click();
  await expect(imran.getByTestId("telco-decided")).toContainText("Suspend", { timeout: 10_000 });
}

test("GW-1 on one page: the checks run by themselves, the trunk is suspended in 4 clicks; blocking the gateway waits for Ravi", async ({ browser }) => {
  const imran = await as(browser, "imran");
  // His list says what needs him, and nothing else.
  await imran.goto("/telco");
  await expect(imran.getByTestId("telco-need")).toContainText("alerts to decide");
  await imran.goto("/telco/GW-1");
  // What the systems sent and what the AI read, in one line; only what doesn't fit the alert is listed to open.
  await expect(imran.getByTestId("source-line")).toContainText("AI read");
  await expect(imran.getByTestId("evidence-exceptions")).toContainText("gateway");
  await imran.getByTestId("all-records").locator("summary").first().click();
  await expect(imran.getByTestId("evidence-claim").first()).toHaveAttribute("data-exception", "yes");
  await expect(imran.getByTestId("evidence-count")).toBeHidden();
  await imran.getByTestId("piece-switch").click();
  await expect(imran.getByTestId("evidence-piece")).toContainText("18 of 18 calls carried a caller ID");
  // A link is kept only after its evidence is opened: the first click on Keep opens it.
  // The full record holds every link the AI drew. A payment counted on another alert is greyed out, with no Keep or Rule out.
  await imran.getByTestId("full-record").locator("summary").first().click();
  await expect(imran.getByTestId("trace-link").filter({ has: imran.getByTestId("link-also-on") }).first().getByTestId("link-keep")).toHaveCount(0);
  const own = imran.getByTestId("trace-link").filter({ hasNot: imran.getByTestId("link-also-on") }).first();
  await expect(own.getByTestId("link-evidence")).toHaveAttribute("data-read", "no");
  await own.getByTestId("link-keep").click();
  await expect(own.getByTestId("link-kept")).toHaveCount(0);
  await expect(own.getByTestId("link-evidence")).toHaveAttribute("data-read", "yes");
  // A paid link is ruled out only for a reason the records can check: the records disagree here.
  await own.getByTestId("link-rule-out").click();
  await own.getByTestId("link-rule-confirm").click();
  await expect(own.getByTestId("link-rule-confirm-missing")).toContainText("Pick the reason");
  await own.getByTestId("link-code").selectOption("PAID_BEFORE");
  await own.getByTestId("link-reason").fill("The payment was made before this line ever called");
  await own.getByTestId("link-rule-confirm").click();
  await expect(imran.getByTestId("link-rule-confirm-result")).toContainText("records disagree", { timeout: 10_000 });
  // The call opens once there is something to pick: until then one line says what opens it.
  await expect(imran.getByTestId("desk-decide")).toHaveCount(0);
  await expect(imran.getByTestId("checks-wait")).toContainText("Save your check of the AI");
  await keepLink(imran, "GW-1");
  await expect(imran.getByTestId("auto-check")).toHaveCount(4, { timeout: 15_000 });
  await expect(imran.getByTestId("desk-opt-KEEP_LIVE")).toContainText("Needs: a police letter");
  // The trace is on top, drawn before he decides: who was called, who paid, what the bank can still hold.
  // The graph waits behind a button: the AI's analysis graph opens in a panel and closes again.
  await expect(imran.getByTestId("telco-trace").getByTestId("trace-graph")).toHaveCount(0);
  await imran.getByTestId("open-graph").click();
  await expect(imran.getByTestId("graph-panel").getByTestId("trace-graph")).toBeVisible();
  await imran.getByTestId("graph-close").click();
  await expect(imran.getByTestId("graph-panel")).toHaveCount(0);
  await expect(imran.getByTestId("trace-link").first()).toHaveAttribute("data-paid", "yes");
  await expect(imran.getByTestId("trace-ai-note")).toContainText("Suspending trunk");
  // Blocking the whole gateway is high impact and cuts genuine lines: it goes to Ravi.
  // Each call says who else it cuts: the trunk alone spares the business lines, the route takes them down.
  await expect(imran.getByTestId("desk-opt-BLOCK_ROUTE")).toContainText("registered business line");
  await expect(imran.getByTestId("desk-opt-SUSPEND_TRUNK")).toContainText("keep working");
  await imran.getByTestId("desk-opt-BLOCK_ROUTE").locator("input").check();
  await expect(imran.getByTestId("desk-second")).toContainText("high impact");
  // The red "who shares the line" check argues against it: only his own words get past it, and "ok ok ok ok" doesn't.
  await imran.getByTestId("desk-answer").fill("ok ok ok ok ok ok");
  await expect(imran.getByTestId("desk-reason").locator("option", { hasText: "Signals match the suggestion" })).toHaveCount(0);
  await imran.getByTestId("desk-reason").selectOption("Other");
  await pickCite(imran);
  await imran.getByTestId("alert-desk").getByTestId("desk-note").fill("The gateway shares the spoofed traffic across lines");
  await expect(imran.getByTestId("desk-why-not")).toBeVisible({ timeout: 10_000 });
  // The button never greys out: a click says what is still missing.
  await imran.getByTestId("desk-decide").click();
  await expect(imran.getByTestId("desk-decide-missing")).toBeVisible();
  await imran.getByTestId("desk-answer").fill("The gateway carried every spoofed call, so the business lines must move");
  await expect(imran.getByTestId("desk-why-not")).toHaveCount(0, { timeout: 10_000 });
  // The pre-send check reads back what the call does before it goes.
  await expect(imran.getByTestId("precheck")).toContainText("whole gateway");
  await expect(imran.getByTestId("precheck")).toContainText(await imran.getByTestId("desk-second").innerText());
  await expect(imran.getByTestId("precheck")).toContainText("the business lines must move");
  await expect(imran.getByTestId("precheck")).toContainText("The bank hears");
  await imran.getByTestId("desk-decide").click();
  await expect(imran.getByTestId("pending-signoff")).toBeVisible({ timeout: 10_000 });
  // Ravi sends it back with a reason; Imran sees it and makes the narrower call himself.
  const ravi = await as(browser, "ravi");
  await ravi.goto("/telco/GW-1");
  // Ravi doesn't see Imran's call, or the AI's, until he records his own.
  await expect(ravi.getByTestId("pending-signoff")).not.toContainText("Overrules a red check");
  await leadCall(ravi, "SUSPEND_TRUNK", "Suspending the trunk stops every spoofed call without the business lines");
  await expect(ravi.getByTestId("blind-result")).toContainText("different", { timeout: 10_000 });
  await expect(ravi.getByTestId("pending-signoff")).toContainText("Overrules a red check");
  await expect(ravi.getByTestId("pending-signoff")).toContainText("trunk alone");
  await ravi.getByTestId("signoff-note").fill("Two genuine business lines share that gateway. Suspend the trunk.");
  await ravi.getByTestId("signoff-sendback").click();
  await expect(ravi.getByTestId("flash")).toContainText("Sent back", { timeout: 10_000 });
  await imran.reload();
  await expect(imran.getByTestId("alert-desk")).toContainText("Suspend the trunk");
  // He answers Ravi in a line, and changes the call.
  await imran.getByTestId("desk-reply").fill("Agreed, the trunk alone carried every spoofed call");
  await imran.getByTestId("desk-opt-SUSPEND_TRUNK").locator("input").check();
  await imran.getByTestId("desk-reason").selectOption("Signals match the suggestion");
  await pickCite(imran);
  await expect(imran.getByTestId("desk-why-not")).toHaveCount(0, { timeout: 10_000 });
  await imran.getByTestId("desk-decide").click();
  await expect(imran.getByTestId("telco-decided")).toContainText("Suspend", { timeout: 10_000 });
  // After his call: the calls stopped. The record shows what the call rests on, and the next alert is one click away.
  await expect(imran.getByTestId("after-calls")).toHaveAttribute("data-stopped", "yes");
  await expect(imran.getByTestId("decision-record")).toContainText("evidence pieces");
  await expect(imran.getByTestId("decision-record")).toContainText("Agreed, the trunk alone");
  await expect(imran.getByTestId("next-alert")).toBeVisible();
  // The 24-hour re-check: "the calls stopped" is only taken when the records show none since the cut.
  await imran.getByTestId("recheck-stopped").click();
  await expect(imran.getByTestId("recheck-done")).toContainText("the calls stopped", { timeout: 10_000 });
  // Ravi's desk: the open floor with the analyst's progress, and his spot-checks.
  const lead = await as(browser, "ravi");
  await lead.getByTestId("lead-floor").locator("summary").click();
  await expect(lead.getByTestId("floor-row").first()).toBeVisible();
  // Shown only when a call made without him needs a look (one in five is picked at random).
  await expect(lead.getByTestId("lead-spots")).toBeAttached();
  await lead.context().close();
  // The bank hears which of its case payments followed calls on the cut line, with a 2-hour clock; Priya answers.
  await expect(imran.getByTestId("handoff-waiting").first()).toContainText("left");
  const cid = await imran.getByTestId("handoff-case").first().getAttribute("data-case");
  const priya = await as(browser, "priya");
  await priya.goto(`/case/${cid}`);
  await expect(priya.getByTestId("handoff-clock")).toContainText("Answer within 2 hours");
  // Nothing is held on that case yet, so "Held" is refused; she says the money had left.
  await priya.getByTestId("handoff-HELD").first().click();
  await expect(priya.getByTestId("handoff-HELD-result").first()).toContainText("Nothing on this case is held yet", { timeout: 10_000 });
  await priya.getByTestId("handoff-TOO_LATE").first().click();
  await expect(priya.getByTestId("bank-handoff")).toContainText("Too late", { timeout: 10_000 });
  await expect(priya.getByTestId("handoff-answer")).toHaveCount(0);
  await imran.reload();
  await expect(imran.getByTestId("handoff-reply").first()).toContainText("Too late");
});

test("Imran starts from the AI's draft on the gateway: it suggests suspending the trunk alone, and a whole-gateway block still asks who else uses it", async ({ browser }) => {
  const imran = await as(browser, "imran");
  await imran.goto("/telco/work?alert=GW-1");
  await expect(imran.getByTestId("ai-draft")).toContainText("Suspend");
  await imran.getByTestId("use-ai-draft").click();
  await expect(imran.getByTestId("ai-pin").first()).toBeVisible();
  await imran.getByTestId("ai-check").click();
  await expect(imran.getByTestId("signals-sheet")).toContainText("gateway lookup", { timeout: 10_000 });
});

test("Vikram reviews one clean hold in full, then approves the clean group with one note; the landing page counts it", async ({ browser }) => {
  test.setTimeout(120_000);
  const priya = await as(browser, "priya");
  // Only calls that agree with Scalpel's draft can be clean. A mule call tops up the holds downstream of it (shown as
  // "from mule calls upstream", never clean), so here she makes no mule call and the innocent rows stay clean.
  await startTrace(priya, "CASE-001");
  await traceAndSendRest(priya, true);
  const vikram = await as(browser, "vikram");
  await vikram.goto("/approvals");
  await expect(vikram.getByTestId("clean-group")).toBeVisible({ timeout: 12_000 });
  await expect(vikram.getByTestId("spot-clean-approve")).toHaveCount(0);
  // The detail panel slides from the first hold to the picked one: wait for it before reading the brief.
  const spotName = ((await vikram.getByTestId("clean-spot").textContent()) ?? "").trim().replace(/^Check /i, "");
  await vikram.getByTestId("clean-spot").click();
  await expect(vikram.getByTestId("detail")).toHaveCount(1);
  // Its heading, not any text: the first hold's statement can name the picked holder too, while it is still sliding out.
  await expect(vikram.getByTestId("detail").getByRole("heading").first()).toContainText(spotName);
  await answerBrief(vikram);
  await vikram.getByTestId("spot-clean-note").fill("Checked one in full; briefs and drafts agree");
  await vikram.getByTestId("spot-clean-approve").click();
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
    // Wait for each try's own answer: the text is the same every time, so it can't show that this try landed.
    // A press while the last try is still saving is ignored, so wait until the button is free.
    await expect(holder.getByTestId("lookup")).not.toHaveAttribute("aria-busy", "true");
    await Promise.all([holder.waitForResponse((r) => r.request().method() === "POST"), holder.getByTestId("lookup").click()]);
    await expect(holder.getByTestId("lookup-result")).toHaveText("We couldn't find a hold with those details.");
  }
  await expect(holder.getByTestId("lookup")).not.toHaveAttribute("aria-busy", "true");
  await holder.getByTestId("lookup").click();
  await expect(holder.getByTestId("lookup-result")).toContainText("Too many wrong tries");
});

test("one truth: the inbox, the case header and the trace box show the same money for a case", async ({ browser }) => {
  test.setTimeout(90_000);
  const p = await as(browser, "priya");
  const id = "CASE-005";
  await startTrace(p, id);
  const header = (await p.getByTestId("still-here").getByTestId("how").innerText()).trim();
  await expect(p.getByTestId("trace-here")).toHaveText(header);
  await p.goto("/inbox");
  await expect(p.locator(`[data-testid=case-row][data-case=${id}] [data-testid=case-here]`)).toHaveText(header);
});

test("the Scalpel mark asks before going to the homepage", async ({ browser }) => {
  const p = await as(browser, "imran");
  await p.goto("/telco");
  const before = (await p.locator("header").boundingBox())!.height;
  await p.getByTestId("home-link").click();
  await expect(p.getByTestId("home-ask")).toBeVisible();
  // The question floats over the page; the top bar keeps its height.
  expect((await p.locator("header").boundingBox())!.height).toBe(before);
  await p.getByTestId("home-no").click();
  await expect(p.getByTestId("home-ask")).toHaveCount(0);
  await expect(p).toHaveURL(/\/telco$/);
  await p.getByTestId("home-link").click();
  await p.getByTestId("home-yes").click();
  await expect(p).toHaveURL(/\/$/);
});

test("History: an officer keeps finished work, it survives a reset, the team sees it, only she can delete it", async ({ browser }) => {
  const priya = await as(browser, "priya");
  await startTrace(priya, "CASE-002");
  await priya.getByRole("link", { name: "History" }).click();
  await expect(priya).toHaveURL(/\/history$/);
  await priya.getByTestId("history-space").locator("summary").click();
  await expect(priya.getByTestId("meter-mine")).toBeVisible();
  const item = priya.locator('[data-testid="work-item"][data-case="CASE-002"]');
  await item.getByLabel("Note").fill("intake settled, trace started");
  await item.getByTestId("keep-CASE-002").click();
  await expect(item.getByTestId("work-kept")).toBeVisible();
  const asha = await as(browser, "asha");
  await asha.goto("/admin");
  await asha.getByTestId("maintenance").locator("summary").click();
  await expect(asha.getByTestId("admin-meter-history")).toBeVisible();
  await asha.getByTestId("reset").click();
  await expect(asha.getByTestId("reset-result")).toBeVisible({ timeout: 30_000 });
  const vikram = await as(browser, "vikram");
  await vikram.goto("/history?who=all");
  const row = vikram.getByTestId("kept-row").filter({ hasText: "Case CASE-002" }).first();
  await expect(row).toContainText("Priya Nair");
  await expect(row).toContainText("intake settled");
  await expect(row.getByRole("button", { name: "Delete" })).toHaveCount(0);
  await row.getByRole("link").click();
  await expect(vikram.getByTestId("kept-lines")).toContainText("Priya Nair");
  await priya.goto("/history");
  await priya.getByTestId("kept-row").filter({ hasText: "Case CASE-002" }).first().getByRole("button", { name: "Delete" }).click();
  await expect(priya.getByText(/Deleted "Case CASE-002"/).first()).toBeVisible();
});

test("a hold Vikram sends back can be lowered: Priya answers his note, and he gets the new figure", async ({ browser }) => {
  test.setTimeout(120_000);
  const priya = await as(browser, "priya");
  await traceAndSend(priya, "CASE-002");
  const vikram = await as(browser, "vikram");
  await vikram.goto("/approvals");
  await vikram.getByTestId("pending-item").first().click();
  await answerBrief(vikram);
  // His answers may all say Fine: sending back then takes a click on the other way, and his reason.
  if (!(await vikram.getByTestId("reject").count())) await vikram.getByTestId("decide-other").click();
  await vikram.getByTestId("back-code").selectOption("Amount doesn't match the trail");
  await vikram.getByTestId("back-note").fill("One payment was for goods, please lower it");
  await vikram.getByTestId("reject").click();
  await expect(vikram.getByTestId("flash")).toContainText("Sent back", { timeout: 10_000 });
  // Back on her case: his note, no plan to resend, and nothing picked for her.
  await priya.goto("/case/CASE-002");
  const row = priya.getByTestId("sent-back-row");
  await expect(row).toHaveCount(1);
  await expect(row.getByTestId("sent-back-note")).toContainText("please lower it");
  await expect(priya.getByTestId("send-plan")).toHaveCount(0);
  await row.getByTestId("answer-send").click();
  await expect(row.getByTestId("answer-send-missing")).toContainText("Pick what happens");
  await row.getByTestId("answer-HOLD").check();
  await row.getByTestId("answer-amount").fill("5,000");
  await row.getByTestId("answer-text").fill("Took the payment for goods out");
  await row.getByTestId("answer-send").click();
  await expect(priya.getByTestId("sent-back")).toHaveCount(0, { timeout: 15_000 });
  await expect(priya.getByTestId("case-done")).toBeVisible();
  await vikram.goto("/approvals");
  await expect(vikram.getByTestId("pending-item").filter({ hasText: "₹5,000" })).toHaveCount(1);
});

test("a button pressed before the page has finished loading still counts", async ({ browser }) => {
  const p = await as(browser, "priya");
  // A slow connection: the page shows at once, its code comes 2 seconds later.
  await p.route("**/_next/static/**/*.js", async (r) => { await new Promise((x) => setTimeout(x, 2000)); await r.continue(); });
  await p.goto("/case/CASE-002", { waitUntil: "commit" });
  await p.getByTestId("save-intake").click();
  await expect(p.getByTestId("plan")).toBeVisible({ timeout: 25_000 });
});

test("nothing overlaps, is cut off or spills out of its box, with an account open and on Imran's alerts", async ({ browser }) => {
  test.setTimeout(150_000);
  const clean = async (p: Page, where: string) => {
    for (const width of [1280, 1568]) {
      await p.setViewportSize({ width, height: 900 });
      await p.waitForTimeout(300);
      expect(await p.evaluate(layoutFaults), `${where} at ${width}px`).toEqual([]);
    }
  };
  const priya = await as(browser, "priya");
  await startTrace(priya, "CASE-003");
  await expect(priya.getByTestId("trail-graph")).toBeVisible();
  await openBox(priya, priya.getByTestId("plan-row").first());
  await expect(priya.getByTestId("box-detail")).toBeVisible();
  await clean(priya, "CASE-003 with an account open");
  const imran = await as(browser, "imran");
  for (const id of ["RIG-1", "SIM-2", "GW-1"]) {
    await imran.goto(`/telco/${id}`);
    await expect(imran.getByTestId("graph-key").first()).toBeVisible();
    await clean(imran, id);
  }
});

test("Imran's page defines Linked and Not linked, and says when each payment came against the call", async ({ browser }) => {
  const imran = await as(browser, "imran");
  await imran.goto("/telco/RIG-1");
  const work = imran.getByTestId("telco-work");
  await expect(work).toContainText("Did this call lead to the payment?");
  await expect(work).toContainText("Linked");
  await expect(work).toContainText("Not linked");
  await expect(work).toContainText(/during the call|min after/);
});

const PAGES: Record<string, string[]> = {
  priya: ["/inbox", "/mules", "/holds", "/history", "/case/CASE-003/work", "/case/CASE-008"],
  vikram: ["/approvals", "/holds", "/history"],
  meera: ["/assure", "/assure/proof/CASE-001", "/holds"],
  imran: ["/telco", "/telco/work", "/telco/police", "/telco/police/LEA-3", "/telco/BIZ-1", "/telco/ABUSE-1"],
  ravi: ["/telco", "/telco/RIG-1"],
  asha: ["/admin"],
};
for (const [who, pages] of Object.entries(PAGES)) {
  test(`${who}'s pages, with every section opened, fit a laptop and a phone and read right`, async ({ browser }) => {
    test.setTimeout(120_000);
    // Four holds wait for Vikram after a reset, so his page is checked with real work on it.
    if (who === "vikram") await reset(browser, true);
    const p = await as(browser, who);
    for (const url of pages) {
      await p.goto(url);
      await p.locator("main").waitFor();
      await p.evaluate(() => document.querySelectorAll("details").forEach((x) => { x.open = true; }));
      for (const width of [1280, 390, 360]) {
        await p.setViewportSize({ width, height: 900 });
        await p.waitForTimeout(250);
        expect(await p.evaluate(layoutFaults), `${url} at ${width}px`).toEqual([]);
      }
    }
  });
}

test("a hold Priya sent can be taken back and changed until Vikram starts on it; every form's pick can be cleared", async ({ browser }) => {
  test.setTimeout(120_000);
  const priya = await as(browser, "priya");
  await traceAndSend(priya, "CASE-003");
  await priya.goto("/case/CASE-003");
  const item = priya.getByTestId("decided").locator("li").filter({ has: priya.getByTestId("take-it-back") }).first();
  const acct = await item.getAttribute("data-account");
  await item.getByTestId("take-it-back").click();
  const row = priya.locator(`[data-testid=sent-back-row][data-account="${acct}"]`);
  await expect(row).toContainText("You took this back", { timeout: 10_000 });
  await row.getByTestId("answer-NO_HOLD").check();
  await row.getByTestId("answer-clear").click();
  await expect(row.locator("input:checked")).toHaveCount(0);
  await row.getByTestId("answer-NO_HOLD").check();
  await row.getByTestId("answer-text").fill("Holder showed the invoice for this payment");
  await row.getByTestId("answer-send").click();
  await expect(row).toHaveCount(0, { timeout: 10_000 });
  const imran = await as(browser, "imran");
  await imran.goto("/telco/police/LEA-3");
  await imran.getByTestId("lea-REFUSE").check();
  await imran.getByTestId("lea-clear").click();
  await expect(imran.locator("[data-testid^=lea-]:checked")).toHaveCount(0);
  await expect(imran.getByTestId("lea-clear")).toHaveCount(0);
});
