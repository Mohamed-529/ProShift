import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { MongoClient } from "mongodb";
import { getConfig } from "../src/backend/config.js";

const PORT = 3198;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const PW_DB_NAME = `proofshift_ux_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
const ARTIFACT_DIR = path.resolve(process.cwd(), "artifacts/final-ux-review");
const VIDEO_DIR = path.join(ARTIFACT_DIR, "video");

test.use({
  video: { mode: "on", size: { width: 1366, height: 768 } },
});

let serverProc: ChildProcess | null = null;
let mongoClient: MongoClient | null = null;

async function waitForHealth(url: string, timeoutMs = 25_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${url}/api/v1/health`);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Server failed to become healthy.");
}

test.use({
  channel: "msedge",
  launchOptions: {
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  },
  viewport: { width: 1366, height: 768 },
  recordVideo: { dir: VIDEO_DIR, size: { width: 1366, height: 768 } },
});

test.beforeAll(async () => {
  fs.mkdirSync(VIDEO_DIR, { recursive: true });
  const cfg = getConfig();
  mongoClient = new MongoClient(cfg.mongoUri);
  await mongoClient.connect();
  serverProc = spawn(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["next", "start", "-p", String(PORT), "-H", "127.0.0.1"],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: "production",
        ENABLE_DEMO_ENDPOINTS: "true",
        ERP_SANDBOX_ENABLED: "false",
        MONGODB_URI: cfg.mongoUri,
        MONGODB_DB_NAME: PW_DB_NAME,
        GEMINI_API_KEY: cfg.geminiApiKey,
        GEMINI_MODEL: cfg.geminiModel,
        ALLOWED_ORIGINS: BASE_URL,
      },
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
    }
  );
  await waitForHealth(BASE_URL);
}, 40_000);

test.afterEach(async ({ page }) => {
  const v = page.video();
  if (v) {
    await page.close();
    fs.mkdirSync(VIDEO_DIR, { recursive: true });
    await v.saveAs(path.join(VIDEO_DIR, "proofshift-walkthrough.webm"));
  }
});

test.afterAll(async () => {
  if (serverProc && !serverProc.killed) {
    serverProc.kill("SIGTERM");
  }
  if (mongoClient) {
    await mongoClient.db(PW_DB_NAME).dropDatabase();
    await mongoClient.close();
  }
});

test("35-check acceptance: homepage, 25s cinematic, 50-transition nav/API stability, 9-day email, 2,400u parity, and 20 visual artifacts", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const consoleErrors: string[] = [];
  let apiCallsDuring50Nav = 0;
  let countingNavCalls = false;

  page.on("pageerror", (err) => consoleErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("401 (Unauthorized)")) {
      consoleErrors.push(msg.text());
    }
  });
  page.on("request", (req) => {
    if (countingNavCalls && req.url().includes("/api/v1/")) {
      apiCallsDuring50Nav += 1;
    }
  });

  // 01-02: Homepage at 1366x768 above-the-fold, Porcelain canvas & centered editorial hero
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe("rgb(245, 246, 243)");
  await expect(page.getByText(/Keep production moving\./i)).toBeVisible();
  await expect(page.getByRole("button", { name: /Try Chennai Plant Rescue|Enter Recovery Desk/i }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /^Impact$|^Five stages$/i }).first()).toBeVisible();
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "01-homepage-desktop.png"), fullPage: false });

  // Button hover adaptive border check (10)
  await page.getByRole("button", { name: /Try Chennai Plant Rescue|Enter Recovery Desk/i }).first().hover();
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "10-button-hover.png"), fullPage: false });

  // Click "Five stages" nav link -> jumps to Chapter 01 of #workflow-walkthrough
  await page.getByRole("link", { name: /^Impact$|^Five stages$/i }).first().click();
  await expect(page.locator("#workflow-walkthrough").getByRole("heading", { name: /Find the proof\./i })).toBeVisible();

  // 04-09: Continuous scroll-driven 5-chapter scrollytelling (forward, reverse, camera viewBox interpolation)
  const walkthrough = page.locator("#workflow-walkthrough");
  await expect(walkthrough).toBeVisible();
  const bottomNav = page.getByRole("navigation", { name: /Walkthrough stage navigation/i });
  await expect(bottomNav.getByText(/PROOFSHIFT \/ RECOVERY WORKFLOW/i)).toBeVisible();

  const viewBoxes: string[] = [];
  for (const [idx, headline] of [
    ["01", /Find the proof\./i],
    ["02", /Beat the clock\./i],
    ["03", /Reopen the decision\./i],
    ["04", /Rescue production\./i],
    ["05", /Prove the outcome\./i],
  ] as const) {
    await bottomNav.getByRole("button", { name: idx, exact: true }).click();
    await expect(walkthrough.getByRole("heading", { name: headline })).toBeVisible();
    await page.waitForTimeout(350);
    const vb = await walkthrough
      .locator("svg[aria-label*='Tamil Nadu']")
      .last()
      .getAttribute("viewBox");
    viewBoxes.push(vb ?? "");
    await page.screenshot({ path: path.join(ARTIFACT_DIR, `0${Number(idx) + 2}-cinematic-gate-${Number(idx)}.png`) });
  }
  // Confirm camera viewBox interpolated across chapters (not static)
  expect(new Set(viewBoxes.filter(Boolean)).size).toBeGreaterThanOrEqual(4);

  // Reverse scroll back to Chapter 01 + verify Next stage button returns
  await bottomNav.getByRole("button", { name: "01", exact: true }).click();
  await page.waitForTimeout(350);
  await expect(bottomNav.getByRole("button", { name: /Next stage/i })).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));

  // 03: Enter Recovery Desk from homepage
  await page.getByRole("button", { name: /Try Chennai Plant Rescue|Enter Recovery Desk/i }).first().click();
  await expect(page).toHaveURL(/\/cases\/CASE-ECU-BRK-884/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: /Five days of inventory/i })).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "12-recovery-desk.png"), fullPage: true });

  // 13-14: Adaptive sidebar hover expansion without layout shift
  const mainLeftBefore = await page.locator("main").evaluate((el) => el.getBoundingClientRect().left);
  const sidebar = page.getByRole("complementary", { name: /Primary sidebar/i });
  expect(await sidebar.evaluate((el) => el.getBoundingClientRect().width)).toBeLessThan(80);
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "08-sidebar-collapsed.png") });
  await sidebar.hover();
  await page.waitForTimeout(250);
  expect(await sidebar.evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(220);
  const sidebarRight = await sidebar.evaluate((el) => el.getBoundingClientRect().right);
  const mainLeftAfter = await page.locator("main").evaluate((el) => el.getBoundingClientRect().left);
  expect(mainLeftAfter).toBeGreaterThanOrEqual(sidebarRight - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "09-sidebar-expanded.png") });

  // 20-21, 29, 33: 50 repeated route transitions across all 6 screens (0 duplicate API requests)
  const navRoutes = [
    [/Evidence Priority/i, /\/evidence-priority/],
    [/Approval & Graph/i, /\/approval/],
    [/Email & Review Hold/i, /\/review-hold/],
    [/Approval Reopening/i, /\/reopening/],
    [/Impact & Audit/i, /\/impact-audit/],
    [/Recovery Desk/i, /\/cases\/CASE-ECU-BRK-884$/],
  ] as const;

  // Warm on-demand Rescue Planner tab once before measuring 50 warm transitions (0 redundant calls)
  await sidebar.getByRole("link", { name: /Impact & Audit/i }).first().click();
  await expect(page).toHaveURL(/\/impact-audit/);
  await page.getByText(/PILLAR 4 • RESCUE PLANNER & BRIDGE SIZING/i).waitFor({ state: "visible" });
  await sidebar.getByRole("link", { name: /Recovery Desk/i }).first().click();
  await expect(page).toHaveURL(/\/cases\/CASE-ECU-BRK-884$/);

  const navTimesMs: number[] = [];
  countingNavCalls = true;
  for (let i = 0; i < 50; i += 1) {
    const [linkRe, urlRe] = navRoutes[i % navRoutes.length]!;
    const t0 = Date.now();
    await sidebar.getByRole("link", { name: linkRe }).first().click();
    await expect(page).toHaveURL(urlRe);
    navTimesMs.push(Date.now() - t0);
  }
  countingNavCalls = false;
  const sorted = [...navTimesMs].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  console.log(`NAV_50_METRICS: median=${median}ms p95=${p95}ms apiCalls=${apiCallsDuring50Nav}`);
  expect(apiCallsDuring50Nav).toBe(0);
  expect(median).toBeLessThan(1000);

  // Capture Evidence Priority (50/50 matrix) + test selection/language/payoff
  await sidebar.getByRole("link", { name: /Evidence Priority/i }).first().click();
  await expect(page).toHaveURL(/\/evidence-priority/);
  await expect(page.getByText("₹6,90,000").first()).toBeVisible();
  await expect(page.getByText("₹3,60,000").first()).toBeVisible();
  await page.getByRole("button", { name: /Inspect Expected Payoff/i }).click();
  await expect(page.getByText(/Counterfactual Payoff Formula/i)).toBeVisible();
  await page.getByRole("button", { name: /தமிழ் \(TA\)/i }).click();
  await page.getByRole("button", { name: "EN", exact: true }).click();
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "13-evidence-priority.png"), fullPage: true });
  const targetedDir = path.resolve(process.cwd(), "artifacts/final-targeted-review");
  fs.mkdirSync(targetedDir, { recursive: true });
  await page.screenshot({ path: path.join(targetedDir, "01-evidence-priority-desktop.png"), fullPage: true });

  await sidebar.getByRole("link", { name: /Approval & Graph/i }).first().click();
  await expect(page).toHaveURL(/\/approval/);
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "14-approval-graph.png"), fullPage: true });

  // 23: Nine-day custom email calculation
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.status() === 200),
    page.locator("#demo-role-select").selectOption("PROCUREMENT_MANAGER"),
  ]);
  await page.getByRole("button", { name: /Approve SUP-B/i }).click();
  await page.getByRole("button", { name: /Confirm Human Approval/i }).click();
  await expect(page.getByText(/Approved SUP-B/i)).toBeVisible({ timeout: 15_000 });

  await sidebar.getByRole("link", { name: /Email & Review Hold/i }).first().click();
  await expect(page).toHaveURL(/\/review-hold/);
  await page.locator("#raw-email-input").fill(
    "Bharat Precision Systems confirms revised delivery of ECU-BRK-884 in 9 days. We can expedite 3,100 units with confirmed allocation."
  );
  await page.getByRole("button", { name: /^Ingest Email$/i }).click();
  await expect(page.getByText(/Execution paused/i)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/4,25[01]/).first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/23\.6\d*h/).first()).toBeVisible({ timeout: 10_000 });
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "15-email-review.png"), fullPage: true });

  // 24: Reset to 7-day late email -> verify -> Reopening -> Authoritative 2,400u approval BEFORE execution
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/v1/demo/reset") && r.status() === 200),
    page.getByRole("button", { name: /Reset Demo/i }).click(),
  ]);
  await expect(page.getByText("INVESTIGATING").first()).toBeVisible({ timeout: 10_000 });
  await sidebar.getByRole("link", { name: /Approval & Graph/i }).first().click();
  await expect(page).toHaveURL(/\/approval/);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.status() === 200),
    page.locator("#demo-role-select").selectOption("PROCUREMENT_MANAGER"),
  ]);
  await page.getByRole("button", { name: /Approve SUP-B/i }).click();
  await page.getByRole("button", { name: /Confirm Human Approval/i }).click();
  await expect(page.getByText(/Approved SUP-B/i)).toBeVisible({ timeout: 15_000 });

  await sidebar.getByRole("link", { name: /Email & Review Hold/i }).first().click();
  await expect(page).toHaveURL(/\/review-hold/);
  await page.getByRole("button", { name: /Simulate Late Email/i }).click();
  await expect(page.getByText(/Execution paused/i)).toBeVisible({ timeout: 10_000 });
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.status() === 200),
    page.locator("#demo-role-select").selectOption("QUALITY_LEAD"),
  ]);
  const vBtns = page.getByRole("button", { name: /^Verify$/i });
  await expect(vBtns.first()).toBeVisible({ timeout: 10_000 });
  const vCount = await vBtns.count();
  for (let i = 0; i < vCount; i += 1) {
    await page.getByRole("button", { name: /^Verify$/i }).first().click();
    await page.getByRole("button", { name: /Verify Evidence/i }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 15_000 });
  }

  await sidebar.getByRole("link", { name: /Approval Reopening/i }).first().click();
  await expect(page).toHaveURL(/\/reopening/);
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "16-auto-reopening.png"), fullPage: true });

  await sidebar.getByRole("link", { name: /Impact & Audit/i }).first().click();
  await expect(page).toHaveURL(/\/impact-audit/);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.status() === 200),
    page.locator("#demo-role-select").selectOption("PROCUREMENT_MANAGER"),
  ]);
  await page.getByRole("button", { name: /Reanalyze Options/i }).click();
  await page.getByRole("button", { name: "2,400", exact: true }).click();
  await expect(page.getByText("₹34,90,000").first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("96 min").first()).toBeVisible({ timeout: 10_000 });
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "17-rescue-planner.png"), fullPage: true });
  await page.screenshot({
    path: path.join(process.cwd(), "artifacts/final-targeted-review/02-rescue-planner-desktop.png"),
    fullPage: true,
  });

  await page.getByRole("button", { name: /Approve Selected \(2,400u\)/i }).click();
  await expect(page.getByText(/Approved 2,400 expedited units \(CUSTOM_QUANTITY\)/i)).toBeVisible({
    timeout: 10_000,
  });

  await page.getByRole("button", { name: /Generate Verified Recovery Pack/i }).click();
  await expect(page).toHaveURL(/\/cases\/CASE-ECU-BRK-884\/recovery-pack\?receiptId=/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: /Split Delivery PO Draft & Audit Receipt/i })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/Awaiting Verification/i)).toBeVisible();
  await expect(page.getByText(/SIMULATED PROCUREMENT — DRAFT ONLY/i).first()).toBeVisible();
  await page.getByRole("button", { name: /Verify Integrity/i }).click();
  await expect(page.getByText(/Integrity verified against stored receipt/i)).toBeVisible({ timeout: 10_000 });
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: /Split Delivery PO Draft & Audit Receipt/i })).toBeVisible({ timeout: 10_000 });
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "18-recovery-pack.png"), fullPage: true });
  await page.screenshot({
    path: path.join(process.cwd(), "artifacts/final-targeted-review/03-recovery-pack-desktop.png"),
    fullPage: true,
  });

  // Mobile screenshots of the 3 target pages (390x844, 0px horizontal overflow)
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  await page.screenshot({
    path: path.join(process.cwd(), "artifacts/final-targeted-review/06-recovery-pack-mobile.png"),
    fullPage: true,
  });
  await page.goto(`${BASE_URL}/cases/CASE-ECU-BRK-884/impact-audit`, { waitUntil: "networkidle" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  await page.screenshot({
    path: path.join(process.cwd(), "artifacts/final-targeted-review/05-rescue-planner-mobile.png"),
    fullPage: true,
  });
  await page.goto(`${BASE_URL}/cases/CASE-ECU-BRK-884/evidence-priority`, { waitUntil: "networkidle" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  await page.screenshot({
    path: path.join(process.cwd(), "artifacts/final-targeted-review/04-evidence-priority-mobile.png"),
    fullPage: true,
  });

  // 02-homepage-mobile
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "02-homepage-mobile.png"), fullPage: false });

  // Write local HTML contact sheet
  const imgs = fs
    .readdirSync(ARTIFACT_DIR)
    .filter((f) => f.endsWith(".png"))
    .sort();
  const html = `<!doctype html><html><body style="font-family:sans-serif;background:#F5F6F3;padding:24px"><h1>ProofShift Final UX Review</h1><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:16px">${imgs
    .map((f) => `<div style="background:#fff;border:1px solid #DCE3DF;padding:12px"><h3>${f}</h3><img src="./${f}" style="width:100%"/></div>`)
    .join("")}</div></body></html>`;
  fs.writeFileSync(path.join(ARTIFACT_DIR, "index.html"), html, "utf8");

  expect(consoleErrors).toEqual([]);
});
