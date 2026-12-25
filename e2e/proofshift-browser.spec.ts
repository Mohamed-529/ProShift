import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { MongoClient } from "mongodb";
import { getConfig } from "../src/backend/config.js";

const PORT = 3197;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const PW_DB_NAME = `proofshift_pw_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
const SCREENSHOT_DIR =
  "C:/Users/ADMIN/.gemini/antigravity/brain/a8f4afaa-39b8-47f7-bca5-cb5120ed77a2/scratch/screenshots";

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
});

test.beforeAll(async () => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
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
  serverProc.stdout?.on("data", (d: Buffer) => console.log("[next-stdout]", d.toString()));
  serverProc.stderr?.on("data", (d: Buffer) => console.error("[next-stderr]", d.toString()));
  serverProc.on("exit", (code, sig) => console.error("[next-exit]", code, sig));
  await waitForHealth(BASE_URL);
});

test.afterAll(async () => {
  if (serverProc && !serverProc.killed) {
    if (process.platform === "win32" && serverProc.pid) {
      spawn("taskkill", ["/PID", String(serverProc.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      serverProc.kill("SIGTERM");
    }
  }
  if (mongoClient) {
    await mongoClient.db(PW_DB_NAME).dropDatabase();
    await mongoClient.close();
  }
});

test("Complete 6-screen ProofShift operator journey, responsive viewports, and MongoDB persistence", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const consoleErrors: string[] = [];
  page.on("pageerror", (err) => consoleErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("401 (Unauthorized)")) {
      consoleErrors.push(msg.text());
    }
  });

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${BASE_URL}/cases/CASE-ECU-BRK-884`, { waitUntil: "networkidle" });

  // 1. Enter Guided Demo & test Scenario Presets A, B, C
  await page.getByRole("button", { name: /Enter Guided Demo/i }).click();
  await expect(page.getByText(/Five days of inventory/i)).toBeVisible({ timeout: 35_000 });
  await expect(page.getByText("18h", { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "01-recovery-desk-desktop.png"), fullPage: true });

  await page.getByRole("button", { name: /Preset B: EV Battery Crunch/i }).click();
  await expect(page.getByText(/CELL-LFP-480/i).first()).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: /Preset C: Zero-Buffer Stockout/i }).click();
  await expect(page.getByText(/SNS-ABS-102/i).first()).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: /Preset A: Chennai Brake ECU/i }).click();
  await expect(page.getByText(/Component ECU-BRK-884/i)).toBeVisible({ timeout: 10_000 });

  // 2. Screen 02: Evidence Priority & Tamil/English Draft
  await page.getByRole("link", { name: /Evidence Priority/i }).first().click();
  await expect(page).toHaveURL(/\/evidence-priority/);
  await expect(page.getByText(/Which question is worth asking first/i)).toBeVisible();
  await expect(page.getByText(/₹6,90,000/).first()).toBeVisible();
  await page.getByRole("button", { name: /Request Evidence \(EN\)/i }).click();
  await expect(page.getByText(/Draft prepared just now/i)).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: /தமிழ் \(TA\)/i }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Copy draft/i }).click();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "02-evidence-priority-drawer.png"), fullPage: true });
  await page.getByRole("button", { name: /Close drawer/i }).click();

  // 3. Screen 03: Decision Graph (Executive vs Engineering view) + Procurement Manager Approval
  await page.getByRole("link", { name: /Approval & Graph/i }).first().click();
  await expect(page).toHaveURL(/\/approval/);
  await expect(page.getByRole("img", { name: /Evidence dependency graph/i })).toBeVisible();
  await page.getByRole("button", { name: /Executive Summary View/i }).click();
  await expect(page.getByRole("button", { name: /Detailed Engineering View/i })).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "03-approval-graph-desktop.png"), fullPage: true });

  // Switch persona to Procurement Manager
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.status() === 200),
    page.locator("#demo-role-select").selectOption("PROCUREMENT_MANAGER"),
  ]);
  await expect(page.getByRole("button", { name: /Approve SUP-B/i })).toBeEnabled();
  await page.getByRole("button", { name: /Approve SUP-B/i }).click();
  await page.getByRole("button", { name: /Confirm Human Approval/i }).click();
  await expect(page.getByText(/Approved SUP-B/i)).toBeVisible();

  // 4. Screen 04: Simulate Late Email -> Review Hold -> Quality Lead Verify
  await page.getByRole("link", { name: /Email & Review Hold/i }).first().click();
  await expect(page).toHaveURL(/\/review-hold/);
  await page.getByRole("button", { name: /Simulate Late Email/i }).click();
  await expect(page.getByText(/Execution paused\. A newer supplier commitment conflicts/i)).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "04-review-hold-desktop.png"), fullPage: true });

  // Switch persona to Quality Lead & verify 168h delivery
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.status() === 200),
    page.locator("#demo-role-select").selectOption("QUALITY_LEAD"),
  ]);
  const verifyButtons = page.getByRole("button", { name: /^Verify$/i });
  await expect(verifyButtons.first()).toBeVisible({ timeout: 10_000 });
  const count = await verifyButtons.count();
  for (let i = 0; i < count; i += 1) {
    await page.getByRole("button", { name: /^Verify$/i }).first().click();
    await page.getByRole("button", { name: /Verify Evidence/i }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 15_000 });
  }

  // 5. Screen 05: Approval Reopening Cascade & Replay
  await page.getByRole("link", { name: /Approval Reopening/i }).first().click();
  await expect(page).toHaveURL(/\/reopening/);
  await expect(page.getByRole("heading", { name: /Approval reopened/i })).toBeVisible();
  await page.getByRole("button", { name: /Replay Automation Sequence/i }).click();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "05-approval-reopening-desktop.png"), fullPage: true });

  // 6. Screen 06: Financial Impact, Fresh Approval, Simulated Execution & Audit
  await page.getByRole("link", { name: /Review financial impact/i }).click();
  await expect(page).toHaveURL(/\/impact-audit/);
  await expect(page.getByText(/₹25,00,000/).first()).toBeVisible();
  await expect(page.getByText(/50 hours/i).first()).toBeVisible();

  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.status() === 200),
    page.locator("#demo-role-select").selectOption("PROCUREMENT_MANAGER"),
  ]);
  await page.getByRole("button", { name: /Fresh Human Approval/i }).click();
  await page.getByRole("button", { name: /Approve Recovery Plan/i }).click();
  await expect(page.getByText(/Fresh approval recorded/i)).toBeVisible();

  await page.getByRole("button", { name: /Simulate Execution/i }).click();
  await page.getByRole("button", { name: /Execute Simulated PO/i }).click();
  await expect(page.getByText(/Simulated procurement execution completed/i)).toBeVisible();

  // Pillar 4 & 5: All 6 Rescue Planner slider milestones (0, 2000, 2167, 2334, 2400, 5000),
  // Engineering Evidence drawer, & Verified Recovery Pack + PDF/JSON + tampered receipt check
  await expect(page.getByText(/You may not need all 5,000 units immediately/i)).toBeVisible();
  await expect(page.getByText("2,334 units", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "0", exact: true }).click();
  await expect(page.getByText("0 Units").first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("5,000 Units").first()).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "2,000", exact: true }).click();
  await expect(page.getByText("2,000 Units").first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("3,000 Units").first()).toBeVisible({ timeout: 10_000 });
  // Guided demo starts at T+2h (revised arrival 172h, coverage 120h + 48h = 168h), so residual downtime is strictly 4h
  await expect(page.getByTestId("rescue-residual-downtime")).toHaveText("4h", { timeout: 10_000 });
  await page.getByRole("button", { name: "2,167", exact: true }).click();
  await expect(page.getByText("2,167 Units").first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("2,833 Units").first()).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "5,000", exact: true }).click();
  await expect(page.getByText("₹37,50,000").first()).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "2,334", exact: true }).click();
  await expect(page.getByText("₹34,83,400").first()).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "2,400", exact: true }).click();
  await expect(page.getByText("96 min").first()).toBeVisible({ timeout: 10_000 });

  await page.getByRole("button", { name: /Engineering Evidence/i }).click();
  await expect(page.getByText(/1,000 randomized recovery scenarios passed/i)).toBeVisible();
  await page.getByRole("button", { name: /Close drawer/i }).click();

  await page.getByRole("button", { name: /Generate Verified Recovery Pack/i }).click();
  await expect(page).toHaveURL(/\/cases\/CASE-ECU-BRK-884\/recovery-pack\?receiptId=/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: /Split Delivery PO Draft & Audit Receipt/i })).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: /Verify Integrity/i }).click();
  await expect(page.getByText(/Integrity verified against stored receipt/i)).toBeVisible({ timeout: 10_000 });
  const receiptId = new URL(page.url()).searchParams.get("receiptId") ?? "";
  expect(receiptId).toBeTruthy();
  const pdfRes = await page.request.get(`${BASE_URL}/api/v1/cases/CASE-ECU-BRK-884/recovery-pack/${encodeURIComponent(receiptId)}/pdf`);
  expect(pdfRes.status()).toBe(200);
  expect((await pdfRes.body()).subarray(0, 5).toString("utf8")).toBe("%PDF-");
  expect((await pdfRes.body()).byteLength).toBeGreaterThan(2000);
  const jsonRes = await page.request.get(`${BASE_URL}/api/v1/cases/CASE-ECU-BRK-884/recovery-pack/${encodeURIComponent(receiptId)}/json`);
  expect(jsonRes.status()).toBe(200);
  const jsonBody = (await jsonRes.json()) as {
    receiptId: string;
    pack: Record<string, unknown>;
  };
  const tamperRes = await page.request.post(`${BASE_URL}/api/v1/cases/CASE-ECU-BRK-884/recovery-pack/verify`, {
    data: {
      receiptId: jsonBody.receiptId,
      document: { ...jsonBody.pack, supplierName: "Tampered Vendor" },
    },
  });
  expect(tamperRes.status()).toBe(200);
  const tamperJson = (await tamperRes.json()) as { data: { verified: boolean; label: string } };
  expect(tamperJson.data.verified).toBe(false);
  expect(tamperJson.data.label).toBe("Document differs from stored receipt");
  await page.getByRole("link", { name: /Back to Rescue Planner/i }).click();
  await expect(page).toHaveURL(/\/impact-audit/);

  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "06-impact-audit-desktop.png"), fullPage: true });

  // RBAC negative check: Auditor role cannot approve or execute
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.status() === 200),
    page.locator("#demo-role-select").selectOption("AUDITOR"),
  ]);
  await expect(page.getByRole("button", { name: /Fresh Human Approval/i })).toHaveCount(0);

  // Reload persistence check
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByText("EXECUTED").first()).toBeVisible();

  // Responsive viewport checks (zero horizontal overflow across all 7 required viewports)
  for (const vp of [
    { width: 1920, height: 1080 },
    { width: 1440, height: 900 },
    { width: 1366, height: 768 },
    { width: 1024, height: 768 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ]) {
    await page.setViewportSize(vp);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow, `Horizontal overflow at ${vp.width}x${vp.height}`).toBe(false);
    if (vp.width === 390) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "06-impact-audit-mobile.png"), fullPage: true });
    }
  }

  expect(consoleErrors).toEqual([]);
});
