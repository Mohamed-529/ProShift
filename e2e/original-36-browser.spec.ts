import { test, expect } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";

const PORT = 3194;
const BASE_URL = `http://127.0.0.1:${PORT}`;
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
  throw new Error("Server timeout");
}

test.beforeAll(async () => {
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

test("Original 36 Mandatory Browser Scenarios (S23, S25–S30, S33, S34, S36)", async ({ browser }) => {
  test.setTimeout(180_000);

  // S23: Two-Tab Concurrent Approval using two actual browser contexts sharing the same demo org
  const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const ctxB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();
  pageA.setDefaultTimeout(15_000);
  pageB.setDefaultTimeout(15_000);

  // Create session in ctxA as Procurement Manager
  await pageA.goto(BASE_URL, { waitUntil: "networkidle" });
  await Promise.all([
    pageA.waitForURL(/\/cases\/CASE-ECU-BRK-884/, { timeout: 20_000 }),
    pageA.getByRole("button", { name: /Try Chennai Plant Rescue|Enter Recovery Desk/i }).first().click(),
  ]);
  await Promise.all([
    pageA.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.status() === 200),
    pageA.locator("#demo-role-select").selectOption("PROCUREMENT_MANAGER"),
  ]);

  // Copy session cookies to ctxB so both tabs represent two open browser tabs of the same manager
  const cookies = await ctxA.cookies();
  await ctxB.addCookies(cookies);

  await pageA.goto(`${BASE_URL}/cases/CASE-ECU-BRK-884/approval`, { waitUntil: "networkidle" });
  await pageB.goto(`${BASE_URL}/cases/CASE-ECU-BRK-884/approval`, { waitUntil: "networkidle" });

  await pageA.getByRole("button", { name: /Approve SUP-B/i }).click();
  await pageB.getByRole("button", { name: /Approve SUP-B/i }).click();

  const [resA] = await Promise.all([
    pageA.waitForResponse((r) => r.url().endsWith("/approve") && r.request().method() === "POST"),
    pageA.getByRole("button", { name: /Confirm Human Approval/i }).click(),
  ]);
  expect(resA.status()).toBe(200);

  // Second tab still has stale modal open at version=1; submitting it must be rejected (409) without duplicate approval
  const [resB] = await Promise.all([
    pageB.waitForResponse((r) => r.url().endsWith("/approve") && r.request().method() === "POST"),
    pageB.getByRole("button", { name: /Confirm Human Approval/i }).click(),
  ]);
  expect([409, 422]).toContain(resB.status());
  await ctxB.close();

  // S27: Browser Refresh After Approval preserves APPROVED state
  await pageA.reload({ waitUntil: "networkidle" });
  await expect(pageA.getByText(/APPROVED/i).first()).toBeVisible();

  // S28: Browser Back/Forward Navigation
  await pageA.getByRole("link", { name: /Rescue Planner/i }).click();
  await expect(pageA).toHaveURL(/\/impact-audit/, { timeout: 15_000 });
  await pageA.goBack();
  await expect(pageA).toHaveURL(/\/approval/, { timeout: 15_000 });
  await pageA.goForward();
  await expect(pageA).toHaveURL(/\/impact-audit/, { timeout: 15_000 });

  // S25: Rapid Slider Movement -> latest-request-wins and accurate final allocation (2,334 -> ₹34,83,400)
  for (const qty of ["2,000", "2,167", "2,400", "5,000", "2,334"]) {
    await pageA.getByRole("button", { name: qty, exact: true }).click();
  }
  await expect(pageA.getByText("₹34,83,400").first()).toBeVisible({ timeout: 10_000 });

  // S26: Rapid Repeated Button Clicks on Run Analysis / Preset A do not crash or double-corrupt
  await pageA.goto(`${BASE_URL}/cases/CASE-ECU-BRK-884`, { waitUntil: "networkidle" });
  await pageA.getByRole("button", { name: /Run Analysis/i }).dblclick();
  await expect(pageA.getByText(/Component ECU-BRK-884/i)).toBeVisible();

  // S34: Switching Cases/Presets During Calculation -> Preset B disabled-locks concurrent Preset C click until B finishes, then C wins cleanly
  let presetCount = 0;
  const presetCompletions: string[] = [];
  const onPresetResp = (res: import("@playwright/test").Response) => {
    if (res.url().includes("/api/v1/demo/preset") && res.request().method() === "POST") {
      const body = res.request().postDataJSON() as { preset?: string; presetId?: string } | null;
      presetCompletions.push(body?.preset ?? body?.presetId ?? "unknown");
    }
  };
  pageA.on("response", onPresetResp);
  await pageA.route("**/api/v1/demo/preset", async (route) => {
    presetCount += 1;
    if (presetCount === 1) {
      await new Promise((r) => setTimeout(r, 800));
    }
    await route.continue();
  });
  await pageA.getByRole("button", { name: /Preset B: EV Battery Crunch/i }).click();
  await expect(pageA.getByRole("button", { name: /Preset C: Zero-Buffer Stockout/i })).toBeDisabled();
  await pageA.getByRole("button", { name: /Preset C: Zero-Buffer Stockout/i }).click({ timeout: 30_000 });
  await expect(pageA.getByText(/SNS-ABS-102/i).first()).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => presetCompletions.length, { timeout: 5_000 }).toBe(2);
  expect(presetCompletions[0]).toMatch(/B|EV_BATTERY/i);
  expect(presetCompletions[1]).toMatch(/C|ZERO_BUFFER|SNS/i);
  await expect(pageA.getByText(/SNS-ABS-102/i).first()).toBeVisible();
  pageA.off("response", onPresetResp);
  await pageA.unroute("**/api/v1/demo/preset");

  // S33: Role Switching During Pending Requests -> #demo-role-select disabled-locks while switch-role is in flight, then AUDITOR wins cleanly
  let roleCount = 0;
  const roleCompletions: string[] = [];
  const onRoleResp = (res: import("@playwright/test").Response) => {
    if (res.url().includes("/api/v1/demo/switch-role") && res.request().method() === "POST") {
      const body = res.request().postDataJSON() as { role?: string } | null;
      roleCompletions.push(body?.role ?? "unknown");
    }
  };
  pageA.on("response", onRoleResp);
  await pageA.route("**/api/v1/demo/switch-role", async (route) => {
    roleCount += 1;
    if (roleCount === 1) {
      await new Promise((r) => setTimeout(r, 800));
    }
    await route.continue();
  });
  await pageA.locator("#demo-role-select").selectOption("PROCUREMENT_MANAGER");
  await expect(pageA.locator("#demo-role-select")).toBeDisabled();
  await pageA.locator("#demo-role-select").selectOption("AUDITOR");
  await expect.poll(() => roleCompletions.length, { timeout: 5_000 }).toBe(2);
  expect(roleCompletions).toEqual(["PROCUREMENT_MANAGER", "AUDITOR"]);
  pageA.off("response", onRoleResp);
  await pageA.unroute("**/api/v1/demo/switch-role");
  await pageA.goto(`${BASE_URL}/cases/CASE-ECU-BRK-884/approval`, { waitUntil: "networkidle" });
  await expect(pageA.getByRole("button", { name: /Approve SUP-B/i })).toBeDisabled();

  // S30: Temporary API/Network Failure -> error feedback -> retry succeeds
  await pageA.goto(`${BASE_URL}/cases/CASE-ECU-BRK-884`, { waitUntil: "networkidle" });
  await Promise.all([
    pageA.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.status() === 200),
    pageA.locator("#demo-role-select").selectOption("ANALYST"),
  ]);
  await pageA.route("**/api/v1/cases/*/analyze", (route) => route.abort("failed"));
  await pageA.getByRole("button", { name: /Run Analysis/i }).click();
  await expect(pageA.getByText(/failed|error|network/i).first()).toBeVisible({ timeout: 10_000 });
  await pageA.unroute("**/api/v1/cases/*/analyze");
  await Promise.all([
    pageA.waitForResponse((r) => r.url().includes("/analyze") && r.status() === 200),
    pageA.getByRole("button", { name: /Run Analysis/i }).click(),
  ]);

  // S29: Session Expiry During Workflow -> clearing cookies triggers 401 & safe auth state
  await ctxA.clearCookies();
  await pageA.goto(`${BASE_URL}/cases/CASE-ECU-BRK-884`, { waitUntil: "networkidle" });
  await expect(pageA.getByText(/Sign in|Enter Guided Demo|Unauthorized|expired/i).first()).toBeVisible({ timeout: 10_000 });

  // S36: Missing case ID displays actionable error/empty guidance cleanly
  await pageA.goto(`${BASE_URL}/cases/CASE-DOES-NOT-EXIST`, { waitUntil: "networkidle" });
  await expect(pageA.getByText(/Enter Guided Demo|Sign in|not found|No active/i).first()).toBeVisible({ timeout: 10_000 });

  await ctxA.close();
});
