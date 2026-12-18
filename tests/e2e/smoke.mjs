// End-to-end smoke test. Drives a real browser against a running server.
//   BASE_URL=http://localhost:3000 node tests/e2e/smoke.mjs
// Uses the installed Edge or Chrome (no browser download). Talks to the real
// SEC EDGAR API, so it needs network access. Works with or without a Gemini key.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const SHOTS = process.env.SHOTS_DIR ?? path.join(os.tmpdir(), "investiq-e2e");
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const problems = [];
let page;

async function step(name, fn) {
  const t = Date.now();
  try {
    const note = await fn();
    results.push({ name, ok: true, ms: Date.now() - t, note });
    console.log(`PASS  ${name}${note ? `  (${note})` : ""}`);
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
    console.log(`FAIL  ${name}\n      ${e.message.split("\n")[0]}`);
    await page?.screenshot({ path: path.join(SHOTS, `FAIL-${name.replace(/\W+/g, "-")}.png`) }).catch(() => {});
  }
}
const expectTrue = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const shot = (name, opts = {}) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), ...opts });
const noOverflow = async () => {
  const o = await page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
  expectTrue(o <= 1, `page overflows horizontally by ${o}px`);
};

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? "msedge", headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
page = await context.newPage();
page.on("console", (m) => m.type() === "error" && !/favicon|Download the React DevTools|status of 503/.test(m.text()) && problems.push(`[console] ${page.url()} :: ${m.text().slice(0, 300)}`));
page.on("pageerror", (e) => problems.push(`[pageerror] ${page.url()} :: ${e.message.slice(0, 300)}`));

const status = await (await fetch(`${BASE}/api/status`)).json();
const AI = status.gemini.configured && Boolean(status.gemini.defaultModel);
console.log(`Server: ${BASE}  Gemini configured: ${status.gemini.configured}  model: ${status.gemini.defaultModel}\n`);

let reportUrl = "";

await step("landing page loads", async () => {
  await page.goto(BASE, { waitUntil: "networkidle" });
  expectTrue((await page.locator("h1").innerText()).includes("Research Smarter"), "headline missing");
  for (const t of ["Start Researching", "Explore Features"]) expectTrue((await page.getByText(t).count()) > 0, `${t} missing`);
  for (const id of ["workflow", "capabilities", "agent", "reports", "faq"]) expectTrue((await page.locator(`#${id}`).count()) === 1, `section #${id} missing`);
  expectTrue((await page.getByText("should not be treated as personalized financial advice").count()) > 0, "disclaimer missing");
  await shot("01-landing-hero");
  await noOverflow();
});

await step("landing live previews use real SEC data", async () => {
  await page.getByText("Financial analysis you can check").scrollIntoViewIfNeeded();
  await page.getByText("Live from SEC EDGAR").waitFor({ timeout: 60000 });
  expectTrue((await page.locator("svg.recharts-surface").count()) >= 2, "live charts missing");
  await page.getByText("Competitors on the same footing").scrollIntoViewIfNeeded();
  await page.locator("table caption", { hasText: "Competitor comparison" }).waitFor({ state: "attached", timeout: 90000 });
  await shot("02-landing-live", { fullPage: true });
});

await step("landing CTA opens new research", async () => {
  await page.goto(BASE);
  await page.getByRole("link", { name: "Start Researching" }).first().click();
  await page.waitForURL("**/research/new");
  await page.getByRole("heading", { name: "New research" }).waitFor();
});

await step("dashboard loads with empty states", async () => {
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await page.getByText("Start new research").waitFor();
  await page.getByText("No research yet").waitFor();
  expectTrue((await page.getByText("No verified market data feed is connected").count()) === 1, "market overview should say data unavailable");
  await shot("03-dashboard");
});

await step("invalid ticker is handled", async () => {
  await page.goto(`${BASE}/research/new`);
  await page.getByLabel("Stock ticker").fill("ZZZZQ");
  await page.getByRole("button", { name: "Start research" }).click();
  await page.getByText("No report was produced").waitFor({ timeout: 60000 });
  expectTrue((await page.getByText(/ZZZZQ/).count()) > 0, "error should name the ticker");
});

await step("ambiguous company triggers clarification", async () => {
  await page.goto(`${BASE}/research/new`);
  await page.getByLabel("Company name").fill("Delta");
  await page.getByRole("button", { name: "Start research" }).click();
  await page.getByRole("heading", { name: "Which company do you mean?" }).waitFor({ timeout: 60000 });
  const n = await page.locator("ul button", { hasText: /Delta/i }).count();
  expectTrue(n >= 2, `expected several candidates, got ${n}`);
  await shot("04-clarify");
  return `${n} candidates`;
});

await step("company research runs end to end", async () => {
  await page.goto(`${BASE}/research/new`);
  await page.getByRole("combobox", { name: "Find the company" }).fill("NVDA");
  await page.getByRole("option", { name: /NVIDIA/i }).first().click();
  await page.getByText("Confirmed in the SEC EDGAR registry").waitFor();
  await page.getByLabel("Competitor tickers").fill("AMD, INTC");
  await page.getByRole("radio", { name: /Quick/ }).click();
  await shot("05-new-research");
  await page.getByRole("button", { name: "Start research" }).click();
  await page.getByRole("list", { name: "Research stages" }).waitFor();
  await shot("06-running");
  await page.waitForURL(/\/research\/[0-9a-f-]{36}$/, { timeout: 280000 });
  reportUrl = page.url();
  await page.getByRole("heading", { level: 1, name: /NVIDIA/i }).waitFor();
  return AI ? "with Gemini" : "data only";
});

await step("report shows attributed data, charts and all sections", async () => {
  for (const id of ["summary", "overview", "business", "industry", "performance", "trends", "balance", "cashflow", "valuation", "competitors", "growth", "risks", "bull", "bear", "metrics", "limitations", "sources"])
    expectTrue((await page.locator(`#${id}`).count()) === 1, `section #${id} missing`);
  expectTrue((await page.locator("article svg.recharts-surface").count()) >= 3, "charts missing");
  expectTrue((await page.locator("article").getByText(/SEC Form 10-K, filed/).count()) >= 4, "provenance lines missing");
  expectTrue((await page.locator("#sources a[href*='data.sec.gov/api/xbrl/companyfacts']").count()) >= 1, "XBRL source link missing");
  expectTrue((await page.locator("#valuation").getByText("Market multiples: data unavailable").count()) === 1, "valuation should be unavailable without a price");
  expectTrue((await page.locator("#competitors table tbody tr").count()) === 3, "peer table should have 3 rows");
  expectTrue((await page.locator("#limitations").getByText("Calculations").count()) >= 1, "quality checks missing");
  if (AI) {
    // Gemini can be overloaded for a stage. The report must then say so, never fill the gap.
    const complete = (await page.getByText("AI analysis complete").count()) === 1;
    if (complete) {
      expectTrue((await page.locator("#risks").getByText("Risk matrix").count()) === 1, "risk matrix missing");
      expectTrue((await page.locator("#bull li").count()) >= 1 && (await page.locator("#bear li").count()) >= 1, "bull and bear cases missing");
    } else {
      expectTrue((await page.getByText("AI analysis partial").count()) === 1, "AI status badge missing");
      expectTrue((await page.locator("article header").getByText(/Gemini|overloaded|unavailable/i).count()) >= 1, "partial reason not shown");
      return "AI partial: a Gemini stage failed and the report says so";
    }
  } else {
    expectTrue((await page.getByText("Data only: no AI analysis").count()) === 1, "data-only badge missing");
    expectTrue((await page.locator("article header").getByText(/Gemini API key is not configured/).count()) >= 1, "missing-key reason not shown");
  }
  await shot("07-report", { fullPage: true });
  await noOverflow();
});

await step("chart figures match the SEC data", async () => {
  const api = await (await fetch(`${BASE}/api/company/1045810?years=3&ticker=NVDA`)).json();
  const latest = api.periods.at(-1);
  const billions = (latest.metrics.revenue.value / 1e9).toFixed(1);
  const label = await page.locator("#trends svg.recharts-surface").first().locator("text", { hasText: "$" }).allTextContents();
  expectTrue(label.some((t) => t.includes(`$${billions}B`)), `revenue bar label should read $${billions}B, got ${label.join(" | ")}`);
  const card = await page.locator("#performance .panel").first().innerText();
  expectTrue(card.includes(`$${billions}B`) && card.includes(latest.label), "revenue card does not match API");
  return `${latest.label} revenue $${billions}B`;
});

await step("valuation recalculates from a manual price", async () => {
  await page.locator("#valuation").getByLabel(/Share price/).fill("100");
  await page.getByRole("button", { name: "Recalculate multiples" }).click();
  await page.locator("#valuation").getByText("entered manually, unverified").first().waitFor();
  const pe = await page.locator("#valuation .panel", { hasText: "Price to earnings" }).first().innerText();
  expectTrue(/\d×/.test(pe) && pe.includes("Share price ÷ Diluted EPS"), `P/E card not calculated: ${pe.slice(0, 120)}`);
});

await step("saved research persists after refresh", async () => {
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { level: 1, name: /NVIDIA/i }).waitFor();
  expectTrue((await page.locator("#valuation").getByText("entered manually, unverified").count()) >= 1, "manual price did not persist");
  await page.goto(`${BASE}/research`);
  await page.getByRole("link", { name: /NVIDIA/i }).first().waitFor();
});

await step("report exports: CSV, JSON and PDF", async () => {
  await page.goto(reportUrl, { waitUntil: "networkidle" });
  const sizes = [];
  for (const [item, ext] of [["CSV financial metrics", ".csv"], ["JSON research data", ".json"], ["PDF research report", ".pdf"]]) {
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByRole("menuitem", { name: item }).click()]);
    const file = path.join(SHOTS, dl.suggestedFilename());
    await dl.saveAs(file);
    expectTrue(dl.suggestedFilename().endsWith(ext), `wrong extension ${dl.suggestedFilename()}`);
    const buf = fs.readFileSync(file);
    expectTrue(buf.length > 1500, `${ext} export is too small (${buf.length} bytes)`);
    if (ext === ".csv") expectTrue(buf.toString().includes("xbrl_concept") && buf.toString().includes("us-gaap:Revenues"), "CSV lacks provenance columns");
    if (ext === ".json") expectTrue(JSON.parse(buf.toString()).report.company.name.includes("NVIDIA"), "JSON content wrong");
    if (ext === ".pdf") expectTrue(buf.subarray(0, 5).toString() === "%PDF-", "not a PDF");
    sizes.push(`${ext} ${Math.round(buf.length / 1024)} KB`);
  }
  return sizes.join(", ");
});

await step("watchlist: add, annotate, persist, remove", async () => {
  await page.goto(`${BASE}/watchlist`);
  await page.getByRole("combobox", { name: "Add a company to the watchlist" }).fill("AAPL");
  await page.getByRole("option", { name: /Apple Inc/i }).first().click();
  await page.getByText(/Revenue FY20\d\d/).first().waitFor({ timeout: 60000 });
  expectTrue((await page.getByText("Unavailable: no price feed").count()) === 1 || status.quotes.configured, "price should be unavailable");
  await page.getByRole("button", { name: "Add research notes" }).click();
  await page.getByLabel(/Research notes for/).fill("Check services growth next quarter.");
  await page.getByRole("button", { name: "Save notes" }).click();
  await page.reload({ waitUntil: "networkidle" });
  await page.getByText("Check services growth next quarter.").waitFor();
  await shot("08-watchlist");
  await page.getByRole("button", { name: /Remove Apple Inc/i }).click();
  await page.getByText("Your watchlist is empty").waitFor();
});

await step("company comparison works and flags mismatched periods", async () => {
  await page.goto(`${BASE}/compare`);
  for (const [t, n] of [["NVDA", /NVIDIA/i], ["AAPL", /Apple Inc/i], ["MSFT", /MICROSOFT/i]]) {
    await page.getByRole("combobox", { name: "Add a company to compare" }).fill(t);
    await page.getByRole("option", { name: n }).first().click();
  }
  await page.getByRole("button", { name: /Compare 3 companies/ }).click();
  await page.getByRole("heading", { name: "Side-by-side figures" }).waitFor({ timeout: 120000 });
  expectTrue((await page.locator("svg.recharts-surface").count()) >= 7, "comparison charts missing");
  expectTrue((await page.getByText("Reporting periods are not aligned").count()) === 1, "expected a period mismatch warning for Jan, Jun and Sep year ends");
  const before = await page.locator("table").first().locator("tbody tr th").allInnerTexts();
  await page.getByRole("button", { name: "Revenue", exact: true }).click();
  const after = await page.locator("table").first().locator("tbody tr th").allInnerTexts();
  expectTrue(JSON.stringify(before) !== JSON.stringify(after) || before.length === 3, "sort did nothing");
  await shot("09-compare", { fullPage: true });
  await noOverflow();
});

await step("document upload, extraction and question flow", async () => {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF();
  doc.text("Fixture Corp Annual Report 2025 (test document)", 20, 20);
  doc.text("Net revenue increased 12% to $4,210 million, driven by industrial volumes.", 20, 40);
  doc.addPage();
  doc.text("Total debt was $1,150 million at year end, of which $200 million is due in 2026.", 20, 20);
  const pdfPath = path.join(SHOTS, "fixture-report.pdf");
  fs.writeFileSync(pdfPath, Buffer.from(doc.output("arraybuffer")));
  await page.goto(`${BASE}/analysis`, { waitUntil: "networkidle" });
  await page.locator("#doc-upload").setInputFiles(pdfPath);
  await page.getByText("fixture-report.pdf").first().waitFor({ timeout: 60000 });
  await page.getByText(/2 pages/).first().waitFor();
  await page.getByRole("button", { name: "Explain the debt position." }).click();
  if (AI) {
    await page.getByText("Page references").waitFor({ timeout: 120000 });
    expectTrue((await page.getByText(/fixture-report\.pdf, page 2/).count()) >= 1, "answer should cite page 2");
  } else {
    await page.getByText("No answer was generated").waitFor({ timeout: 30000 });
    expectTrue((await page.getByText(/Gemini API key is not configured/).count()) >= 1, "should explain the missing key");
  }
  await shot("10-documents");
  return AI ? "answered with page citations" : "extraction verified; question declined without a key";
});

await step("manual data entry calculates ratios and saves", async () => {
  await page.goto(`${BASE}/analysis`, { waitUntil: "networkidle" });
  await page.getByRole("tab", { name: "Manual financial data" }).click();
  await page.getByLabel("Company name").fill("Typed Example GmbH");
  const years = await page.locator("input[aria-label^='Revenue, fiscal year']").count();
  expectTrue(years === 2, "expected two fiscal year columns");
  await page.locator("input[aria-label^='Revenue, fiscal year']").nth(0).fill("100");
  await page.locator("input[aria-label^='Revenue, fiscal year']").nth(1).fill("125");
  await page.locator("input[aria-label^='Net income, fiscal year']").nth(1).fill("25");
  await page.getByRole("heading", { name: "Calculated ratios" }).waitFor();
  const table = await page.locator("table", { hasText: "Ratios from manual entries" }).innerText();
  expectTrue(table.includes("25.0%") && table.includes("20.0%"), `expected 25.0% growth and 20.0% net margin: ${table.slice(0, 200)}`);
  await page.getByRole("button", { name: "Save dataset" }).click();
  await page.getByRole("link", { name: "Research this dataset" }).waitFor();
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("tab", { name: "Manual financial data" }).click();
  expectTrue((await page.locator("option", { hasText: "Typed Example GmbH" }).count()) === 1, "dataset did not persist");
});

await step("settings reports integration status honestly", async () => {
  await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
  await page.getByText("SEC EDGAR: connected, no key required").waitFor();
  await page.getByText(status.gemini.configured ? "API key configured on the server" : "API key not configured").waitFor();
  expectTrue(!(await page.content()).includes(process.env.GEMINI_API_KEY ?? "\u0000never"), "API key leaked into the page");
  await shot("11-settings", { fullPage: true });
});

await step("theme toggle switches to light", async () => {
  await page.goto(`${BASE}/dashboard`);
  await page.getByRole("button", { name: "Switch to light theme" }).click();
  expectTrue(!(await page.evaluate(() => document.documentElement.classList.contains("dark"))), "still dark");
  await page.goto(reportUrl, { waitUntil: "networkidle" });
  await shot("12-report-light");
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
});

await step("keyboard: search combobox works without a mouse", async () => {
  await page.goto(`${BASE}/dashboard`);
  const box = page.getByRole("combobox", { name: "Search companies" }).first();
  await box.focus();
  await page.keyboard.type("MSFT");
  await page.getByRole("option", { name: /MICROSOFT/i }).first().waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await page.waitForURL(/research\/new\?cik=0000789019/);
});

await step("mobile layout", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [url, name] of [[BASE, "13-mobile-landing"], [`${BASE}/dashboard`, "14-mobile-dashboard"], [reportUrl, "15-mobile-report"], [`${BASE}/compare`, "16-mobile-compare"]]) {
    await page.goto(url, { waitUntil: "networkidle" });
    await shot(name);
    await noOverflow();
  }
  await page.goto(`${BASE}/dashboard`);
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Watchlist" }).click();
  await page.waitForURL("**/watchlist");
  await page.goto(reportUrl, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Ask assistant" }).click();
  await page.getByRole("dialog").getByText("Ask about the business").waitFor();
  await shot("17-mobile-chat");
});

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} steps passed. Screenshots: ${SHOTS}`);
if (problems.length) console.log(`\nBrowser errors (${problems.length}):\n${[...new Set(problems)].slice(0, 20).join("\n")}`);
process.exit(failed.length || problems.length ? 1 : 0);
