import { test, expect } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PORT = 3194;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const ARTIFACT_DIR = path.resolve(process.cwd(), "artifacts/phase-5-1");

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
  throw new Error(`Server did not start within ${timeoutMs}ms`);
}

test.beforeAll(async () => {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  serverProc = spawn("npx", ["next", "start", "-p", String(PORT), "-H", "127.0.0.1"], {
    cwd: process.cwd(),
    stdio: "pipe",
    shell: true,
    env: {
      ...process.env,
      NODE_ENV: "production",
      ALLOWED_ORIGINS: `${BASE_URL},http://localhost:${PORT}`,
      ENABLE_DEMO_ENDPOINTS: "true",
      ERP_SANDBOX_ENABLED: "false",
    },
  });
  await waitForServer(BASE_URL);
});

test.afterAll(() => {
  if (serverProc && serverProc.pid) {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(serverProc.pid), "/T", "/F"], { stdio: "ignore" });
    } else if (!serverProc.killed) {
      serverProc.kill();
    }
  }
});

test("Guided 7/7 complete journey + 150-transition warm navigation benchmark (no video)", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const server5xx: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("401 (Unauthorized)")) {
      consoleErrors.push(msg.text());
    }
  });
  page.on("response", (res) => {
    if (res.status() >= 500) server5xx.push(`${res.status()} ${res.url()}`);
  });

  // 1. Launch Guided Mode from Homepage
  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  const [sessRes] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/v1/demo/session") && r.ok(), {
      timeout: 30_000,
    }),
    page.getByRole("button", { name: /Start guided demo/i }).first().click(),
  ]);
  expect(sessRes.ok()).toBe(true);
  await expect(page).toHaveURL(/\/cases\/CASE-ECU-BRK-884\?guided=1/, { timeout: 25_000 });

  // Stage 01/07: Discover the risk
  await expect(page.getByText(/GUIDED 01\/07/i)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Five days of inventory/i })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("18h", { exact: true }).first()).toBeVisible();

  // Stage 02/07: Prioritize the evidence
  await page.getByRole("button", { name: /^Next$/i }).click();
  await expect(page).toHaveURL(/\/evidence-priority/);
  await expect(page.getByText(/GUIDED 02\/07/i)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Which question is worth asking first\?/i }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/6,90,000/).first()).toBeVisible();

  // Back -> 01/07, Next -> 02/07 -> Next -> 03/07
  await page.getByRole("button", { name: /^Back$/i }).click();
  await expect(page.getByText(/GUIDED 01\/07/i)).toBeVisible();
  await page.getByRole("button", { name: /^Next$/i }).click();
  await expect(page.getByText(/GUIDED 02\/07/i)).toBeVisible();
  await page.getByRole("button", { name: /^Next$/i }).click();

  // Stage 03/07: Beat the deadline (Role switch via guided bar + Approve SUP-B)
  await expect(page).toHaveURL(/\/approval/);
  await expect(page.getByText(/GUIDED 03\/07/i)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Approve the decision\./i }).first()).toBeVisible({ timeout: 15_000 });
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.ok()),
    page.getByRole("button", { name: /Switch to PROCUREMENT_MANAGER/i }).click(),
  ]);
  await page.getByRole("button", { name: /Approve SUP-B/i }).click();
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/approve") && r.ok(), { timeout: 25_000 }),
    page.getByRole("button", { name: /Confirm Human Approval/i }).click(),
  ]);
  await expect(page.getByText(/✓ State ready/i)).toBeVisible({ timeout: 15_000 });

  // Stage 04/07: Challenge the approval (Simulate late email -> Quality Lead verify)
  await page.getByRole("button", { name: /^Next$/i }).click();
  await expect(page).toHaveURL(/\/review-hold/);
  await expect(page.getByText(/GUIDED 04\/07/i)).toBeVisible();
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/simulate-late-email") && r.ok(), {
      timeout: 25_000,
    }),
    page.getByRole("button", { name: /Simulate Late Email/i }).click(),
  ]);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.ok()),
    page.getByRole("button", { name: /Switch to QUALITY_LEAD/i }).click(),
  ]);
  const verifyBtns = page.getByRole("button", { name: /^Verify$/i });
  await expect(verifyBtns.first()).toBeVisible({ timeout: 15_000 });
  const vCount = await verifyBtns.count();
  for (let i = 0; i < vCount; i += 1) {
    await page.getByRole("button", { name: /^Verify$/i }).first().click();
    await page.getByRole("button", { name: /Verify Evidence/i }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 15_000 });
  }
  await expect(page.getByText(/✓ State ready/i)).toBeVisible({ timeout: 15_000 });

  // Stage 05/07: Witness automatic reopening
  await page.getByRole("button", { name: /^Next$/i }).click();
  await expect(page).toHaveURL(/\/reopening/);
  await expect(page.getByText(/GUIDED 05\/07/i)).toBeVisible();
  await expect(page.getByText(/INVALIDATED_REOPENED/i).first()).toBeVisible();

  // Stage 06/07: Rescue production (compare quantities + Fresh Approval + Execute)
  await page.getByRole("button", { name: /^Next$/i }).click();
  await expect(page).toHaveURL(/\/impact-audit/);
  await expect(page.getByText(/GUIDED 06\/07/i)).toBeVisible();
  for (const qty of ["2,000", "2,167", "2,334", "2,400", "5,000"]) {
    await page.getByRole("button", { name: qty, exact: true }).click();
  }
  await page.getByRole("button", { name: "2,334", exact: true }).click();
  await expect(page.getByText("₹34,83,400").first()).toBeVisible({ timeout: 10_000 });
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.ok()),
    page.getByRole("button", { name: /Switch to PROCUREMENT_MANAGER/i }).click(),
  ]);
  await page.getByRole("button", { name: /Fresh Human Approval/i }).click();
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/approve") && r.ok(), { timeout: 25_000 }),
    page.getByRole("button", { name: /Approve Recovery Plan/i }).click(),
  ]);
  await expect(page.getByText(/Fresh approval recorded/i)).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: /Simulate Execution/i }).click();
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/execute") && r.ok(), { timeout: 25_000 }),
    page.getByRole("button", { name: /Execute Simulated PO/i }).click(),
  ]);
  await expect(page.getByText(/Simulated procurement execution completed/i)).toBeVisible({
    timeout: 15_000,
  });
  await Promise.all([
    page.waitForResponse(
      (r) => r.url().includes("/api/v1/cases/") && r.url().includes("/recovery-pack") && r.request().method() === "POST" && r.ok(),
      { timeout: 25_000 }
    ),
    page.getByRole("button", { name: /Generate Verified Recovery Pack/i }).click(),
  ]);
  await expect(page).toHaveURL(/\/recovery-pack/, { timeout: 15_000 });

  // Stage 07/07: Prove the decision (Verify SHA-256, ERP Sandbox Dispatch)
  await page.getByRole("button", { name: /^Next$/i }).click();
  await expect(page).toHaveURL(/\/recovery-pack/);
  await expect(page.getByText(/GUIDED 07\/07/i)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Split Delivery PO Draft & Audit Receipt/i })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText(/23,66,600/).first()).toBeVisible();
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/recovery-pack/verify") && r.ok(), {
      timeout: 25_000,
    }),
    page.getByRole("button", { name: /Verify Integrity/i }).click(),
  ]);
  await expect(page.getByText(/Integrity verified against stored receipt/i)).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: /ERP Sandbox Integration/i }).click();
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/recovery-pack/dispatch") && r.ok(), {
      timeout: 25_000,
    }),
    page.getByRole("button", { name: /Dispatch Signed Payload/i }).click(),
  ]);
  await expect(page.getByText(/202 \(ACKNOWLEDGED\)/i)).toBeVisible({ timeout: 15_000 });

  // Page refresh recovery + Exit + Resume + Keyboard + Restart
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByText(/GUIDED 07\/07/i)).toBeVisible();
  const bar = page.getByRole("complementary", { name: /Guided Incident Mode/i });
  await bar.focus();
  await bar.press("ArrowLeft");
  await expect(page.getByText(/GUIDED 06\/07/i)).toBeVisible();
  await bar.press("ArrowRight");
  await expect(page.getByText(/GUIDED 07\/07/i)).toBeVisible();
  await page.getByRole("button", { name: /Exit guided mode/i }).click();
  await expect(page.getByRole("button", { name: /Resume Guided Mode/i })).toBeVisible();
  await page.getByRole("button", { name: /Resume Guided Mode/i }).click();
  await expect(page.getByText(/GUIDED 07\/07/i)).toBeVisible();
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/v1/demo/reset") && r.ok(), {
      timeout: 30_000,
    }),
    page.getByRole("button", { name: /Restart/i }).click(),
  ]);
  await expect(page.getByText(/GUIDED 01\/07/i)).toBeVisible();

  // 2. 150-transition warm navigation benchmark (no video, equivalent warmup)
  await page.goto(`${BASE_URL}/cases/CASE-ECU-BRK-884`, { waitUntil: "networkidle" });
  const navApiCalls: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/v1/")) navApiCalls.push(req.url());
  });
  const navTargets: Array<{ href: string; heading: RegExp }> = [
    { href: "/cases/CASE-ECU-BRK-884/evidence-priority", heading: /Which question is worth asking first\?/i },
    { href: "/cases/CASE-ECU-BRK-884/approval", heading: /Approve the decision\./i },
    { href: "/cases/CASE-ECU-BRK-884/review-hold", heading: /One email changed the decision\./i },
    { href: "/cases/CASE-ECU-BRK-884/reopening", heading: /The evidence changed\. Approval reopened\./i },
    { href: "/cases/CASE-ECU-BRK-884/impact-audit", heading: /One supplier update changed/i },
    { href: "/cases/CASE-ECU-BRK-884", heading: /Five days of inventory\./i },
  ];
  // Warmup pass
  for (const t of navTargets) {
    await page.locator(`nav[aria-label="Recovery workflow"] a[href="${t.href}"]`).first().click();
    await expect(page.getByRole("heading", { name: t.heading }).first()).toBeVisible();
  }
  navApiCalls.length = 0;

  const durations: number[] = [];
  for (let i = 0; i < 150; i += 1) {
    const t = navTargets[i % navTargets.length]!;
    const t0 = performance.now();
    await page.locator(`nav[aria-label="Recovery workflow"] a[href="${t.href}"]`).first().click();
    await expect(page.getByRole("heading", { name: t.heading }).first()).toBeVisible();
    durations.push(Math.round(performance.now() - t0));
  }
  durations.sort((a, b) => a - b);
  const median = durations[Math.floor(durations.length * 0.5)] ?? 0;
  const p95 = durations[Math.floor(durations.length * 0.95)] ?? 0;
  const max = durations[durations.length - 1] ?? 0;
  const summary = { transitions: durations.length, medianMs: median, p95Ms: p95, maxMs: max, apiCalls: navApiCalls.length };
  fs.writeFileSync(path.join(ARTIFACT_DIR, "nav-150-summary.json"), JSON.stringify(summary, null, 2));
  console.log("GUIDED_7_7_AND_NAV_150:", JSON.stringify(summary));

  expect(navApiCalls).toEqual([]);
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(server5xx).toEqual([]);

  await context.close();
});
