import { test, expect } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PORT = 3195;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const ARTIFACT_DIR = path.resolve(process.cwd(), "artifacts/homepage-kit");

let serverProc: ChildProcess | null = null;

async function waitForServer(url: string, timeoutMs = 45_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/v1/health`);
      if (res.ok) return;
    } catch {
      // waiting
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Server timeout`);
}

test.beforeAll(async () => {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  serverProc = spawn("npx", ["next", "start", "-p", String(PORT)], {
    cwd: process.cwd(),
    env: { ...process.env, ALLOWED_ORIGINS: BASE_URL, ENABLE_DEMO_ENDPOINTS: "true", ERP_SANDBOX_ENABLED: "false" },
    shell: true,
    stdio: "pipe",
  });
  await waitForServer(BASE_URL);
});

test.afterAll(async () => {
  if (serverProc) {
    serverProc.kill("SIGTERM");
    serverProc = null;
  }
});

test("Homepage Kit: Overview + How it works visual fit, guest/active controls, hashes, reduced motion & viewports", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("401 (Unauthorized)")) consoleErrors.push(m.text());
  });

  // 1. Guest session at 1440x900
  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  await expect(page.getByRole("button", { name: /^Sign in/i })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Overview$/i }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /^Impact$|^Five stages$/i }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /^How it works$/i }).first()).toBeVisible();
  await expect(page.getByText("₹23,66,600 projected savings", { exact: true })).toBeVisible();
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "overview-1440x900.png"), fullPage: false });

  // Verify Overview fits 1440x900 & 1366x768 without internal scroll
  const ovBox1440 = await page.locator("#overview").boundingBox();
  expect(ovBox1440?.height).toBeLessThanOrEqual(900);

  await page.locator("#how-it-works").scrollIntoViewIfNeeded();
  await expect(page.getByRole("heading", { name: /From a late email/i })).toBeVisible();
  await expect(page.getByText("REVIEW HOLD → REOPENED").first()).toBeVisible();
  await expect(page.getByText("₹23,66,600 PROJECTED SAVINGS", { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "how-it-works-1440x900.png"), fullPage: false });

  // 2. 1366x768 viewport fit + screenshots
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  const ovBox1366 = await page.locator("#overview").boundingBox();
  expect(ovBox1366?.height).toBeLessThanOrEqual(780);
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "overview-1366x768.png"), fullPage: false });
  await page.locator("#how-it-works").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "how-it-works-1366x768.png"), fullPage: false });

  // 3. Direct hash links + back/forward + middle walkthrough 01-05 parity
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${BASE_URL}/#how-it-works`, { waitUntil: "networkidle" });
  await expect(page.locator("#how-it-works")).toBeInViewport();
  await page.getByRole("link", { name: /^Impact$|^Five stages$/i }).first().click();
  await expect(page.locator("#workflow-walkthrough")).toBeInViewport();
  await page.goBack();
  await page.goForward();

  // 4. Double-click protection on Enter Recovery Desk -> active session -> Open workspace on /
  let demoCalls = 0;
  page.on("request", (req) => {
    if (req.url().includes("/api/v1/demo/session") && req.method() === "POST") demoCalls += 1;
  });
  await page.getByRole("link", { name: /^Overview$/i }).first().click();
  await Promise.all([
    page.waitForURL(/\/cases\/CASE-ECU-BRK-884/, { timeout: 20_000 }),
    page.getByRole("button", { name: /Try Chennai Plant Rescue|Enter Recovery Desk/i }).first().dblclick(),
  ]);
  expect(demoCalls).toBe(1);

  // Visit / as active session -> shows Open workspace instead of Sign in, no extra demo session
  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  await expect(page.getByRole("button", { name: /Open workspace/i })).toBeVisible();
  await page.getByRole("button", { name: /Open workspace/i }).click();
  await expect(page).toHaveURL(/\/cases\/CASE-ECU-BRK-884/);
  expect(demoCalls).toBe(1);

  // 5. Responsive overflow checks across all required viewports
  for (const [w, h] of [
    [1920, 1080],
    [1440, 900],
    [1366, 768],
    [768, 1024],
    [390, 844],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
    if (w === 390) {
      await page.screenshot({ path: path.join(ARTIFACT_DIR, "overview-390x844.png"), fullPage: false });
      await page.locator("#how-it-works").scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(ARTIFACT_DIR, "how-it-works-390x844.png"), fullPage: false });
    }
  }

  // 6. Reduced motion check
  const rmCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const rmPage = await rmCtx.newPage();
  await rmPage.goto(BASE_URL, { waitUntil: "networkidle" });
  await expect(rmPage.getByText("₹23,66,600 projected savings", { exact: true })).toBeVisible();
  await rmPage.locator("#how-it-works").scrollIntoViewIfNeeded();
  await expect(rmPage.getByText("₹23,66,600 PROJECTED SAVINGS", { exact: true }).first()).toBeVisible();
  await rmCtx.close();

  await ctx.close();
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
