import { test, expect } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { createHmac, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { canonicalJson } from "../src/domain/recovery-pack";

const PORT = 3196;
const BASE_URL = `http://127.0.0.1:${PORT}`;
let serverProc: ChildProcess | null = null;

function readEnvLocal(): Record<string, string> {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return {};
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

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

test.describe("Phase 5.1 — Live External ERP Webhook Delivery Verification", () => {
  test.skip(process.env.RUN_LIVE_WEBHOOK_E2E !== "1", "Explicitly gated to avoid unprompted external webhook calls.");

  test.beforeAll(async () => {
    serverProc = spawn("npx", ["next", "start", "-p", String(PORT)], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        ALLOWED_ORIGINS: BASE_URL,
        ENABLE_DEMO_ENDPOINTS: "true",
        ERP_SANDBOX_ENABLED: "true",
      },
      shell: true,
      stdio: "pipe",
    });
    await waitForServer(BASE_URL);
  }, 60_000);

  test.afterAll(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill("SIGTERM");
    }
  });

  test("delivers ONE signed synthetic payload via browser UI, verifies Webhook.site receipt + HMAC-SHA256 + idempotency + RBAC", async ({
    page,
  }) => {
    const env = readEnvLocal();
    const sandboxUrl = env.ERP_SANDBOX_URL ?? process.env.ERP_SANDBOX_URL ?? "";
    const webhookSecret = env.ERP_WEBHOOK_SECRET ?? process.env.ERP_WEBHOOK_SECRET ?? "";

    expect(sandboxUrl.startsWith("https://webhook.site/")).toBe(true);
    expect(webhookSecret.length).toBeGreaterThanOrEqual(32);

    const tokenMatch = new URL(sandboxUrl).pathname.match(/^\/([0-9a-f-]+)/i);
    expect(tokenMatch?.[1]).toBeTruthy();
    const webhookToken = tokenMatch![1];

    // 1. Enter isolated demo session via homepage CTA
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    const [demoRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/v1/demo/session"), { timeout: 30_000 }),
      page.getByRole("button", { name: /Start guided demo/i }).first().click(),
    ]);
    if (!demoRes.ok()) {
      throw new Error(`demo/session failed: ${demoRes.status()} ${await demoRes.text()}`);
    }
    await expect(page).toHaveURL(/\/cases\/CASE-ECU-BRK-884/, { timeout: 25_000 });
    const exitGuidedBtn = page.getByRole("button", { name: /Exit guided mode/i });
    if (await exitGuidedBtn.isVisible().catch(() => false)) {
      await exitGuidedBtn.click();
    }
    await expect(page.getByRole("button", { name: /Run Analysis/i }).first()).toBeVisible({ timeout: 30_000 });

    // 2. Switch role to PROCUREMENT_MANAGER and approve SUP-B on Screen 04
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.status() === 200),
      page.locator("#demo-role-select").selectOption("PROCUREMENT_MANAGER"),
    ]);
    await page.getByRole("link", { name: /Approval & Graph/i }).first().click();
    await expect(page).toHaveURL(/\/cases\/CASE-ECU-BRK-884\/approval/, { timeout: 20_000 });
    await page.getByRole("button", { name: /Approve SUP-B/i }).click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/approve") && r.status() === 200),
      page.getByRole("button", { name: /Confirm Human Approval/i }).click(),
    ]);
    await expect(page.getByText(/Approved SUP-B/i)).toBeVisible({ timeout: 20_000 });

    // 3. Trigger controlled 7-day late supplier update -> REVIEW_HOLD -> QUALITY_LEAD Verify -> INVALIDATED_REOPENED
    await page.goto(`${BASE_URL}/cases/CASE-ECU-BRK-884/review-hold`, { waitUntil: "networkidle" });
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/simulate-late-email") && r.status() === 201, { timeout: 25_000 }),
      page.getByRole("button", { name: /Simulate Late Email/i }).click(),
    ]);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.status() === 200),
      page.locator("#demo-role-select").selectOption("QUALITY_LEAD"),
    ]);
    const verifyBtns = page.getByRole("button", { name: /^Verify$/i });
    await expect(verifyBtns.first()).toBeVisible({ timeout: 10_000 });
    const verifyCount = await verifyBtns.count();
    for (let i = 0; i < verifyCount; i += 1) {
      await page.getByRole("button", { name: /^Verify$/i }).first().click();
      await Promise.all([
        page.waitForResponse((r) => r.url().includes("/verify") && r.status() === 200, { timeout: 20_000 }),
        page.getByRole("button", { name: /Verify Evidence/i }).click(),
      ]);
      await expect(page.getByRole("dialog")).toBeHidden();
    }

    // 4. Navigate to Impact & Audit (Screen 07), select 2,334 bridge units, Fresh Approval, Execute, Generate Pack
    await page.goto(`${BASE_URL}/cases/CASE-ECU-BRK-884/impact-audit`, { waitUntil: "networkidle" });
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.status() === 200),
      page.locator("#demo-role-select").selectOption("PROCUREMENT_MANAGER"),
    ]);
    await page.getByRole("button", { name: "2,334", exact: true }).click();
    await page.getByRole("button", { name: /Fresh Human Approval/i }).click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/approve") && r.status() === 200),
      page.getByRole("button", { name: /Approve Recovery Plan/i }).click(),
    ]);
    await expect(page.getByText(/Fresh approval recorded/i)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /Simulate Execution/i }).click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/execute") && r.status() === 200, { timeout: 25_000 }),
      page.getByRole("button", { name: /Execute Simulated PO/i }).click(),
    ]);
    await expect(page.getByText(/Simulated procurement execution completed/i)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "2,334", exact: true }).click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/recovery-pack") && r.status() === 201, { timeout: 25_000 }),
      page.getByRole("button", { name: /Generate Verified Recovery Pack/i }).first().click(),
    ]);
    await expect(page).toHaveURL(/\/cases\/CASE-ECU-BRK-884\/recovery-pack\?receiptId=/, { timeout: 20_000 });
    await expect(page.getByRole("heading", { name: /Split Delivery PO Draft & Audit Receipt/i })).toBeVisible({
      timeout: 20_000,
    });

    // 4. Open collapsible ERP Sandbox Integration & dispatch ONE signed payload
    await page.getByRole("button", { name: /ERP Sandbox Integration/i }).click();
    await expect(page.getByText(/ERP SANDBOX — SIMULATED PROCUREMENT/i)).toBeVisible();

    const dispatchRespPromise = page.waitForResponse(
      (r) => r.url().includes("/recovery-pack/dispatch") && r.request().method() === "POST",
      { timeout: 25_000 }
    );
    await page.getByRole("button", { name: /Dispatch Signed Payload/i }).click();
    const dispatchResp = await dispatchRespPromise;
    expect(dispatchResp.ok()).toBe(true);
    const dispatchBody = (await dispatchResp.json()) as {
      data: {
        mode: string;
        isLocalSimulation: boolean;
        httpStatus: number;
        latencyMs: number;
        eventId: string;
        receiptId: string;
        signatureVerified: boolean;
        deduplicated: boolean;
        payloadPreview: {
          syntheticOnly: boolean;
          emergencyUnits: number;
          balanceUnits: number;
          totalCostInr: string;
          packSha256Digest: string;
        };
      };
    };

    const d = dispatchBody.data;
    expect(d.mode).toBe("EXTERNAL_SANDBOX");
    expect(d.isLocalSimulation).toBe(false);
    expect(d.httpStatus).toBeGreaterThanOrEqual(200);
    expect(d.httpStatus).toBeLessThan(300);
    expect(d.signatureVerified).toBe(true);
    expect(d.deduplicated).toBe(false);
    expect(d.payloadPreview.syntheticOnly).toBe(true);
    expect(d.payloadPreview.emergencyUnits).toBe(2334);
    expect(d.payloadPreview.balanceUnits).toBe(2666);
    expect(d.payloadPreview.emergencyUnits + d.payloadPreview.balanceUnits).toBe(5000);
    expect(Number(d.payloadPreview.totalCostInr)).toBe(3483400);

    // 5. Independently verify Webhook.site receiver evidence & HMAC-SHA256 signature
    let matchedReq: {
      uuid: string;
      method: string;
      content: string;
      headers: Record<string, string[]>;
    } | null = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const whRes = await fetch(`https://webhook.site/token/${webhookToken}/requests?sorting=newest`);
      if (whRes.ok) {
        const whJson = (await whRes.json()) as {
          data: Array<{
            uuid: string;
            method: string;
            content: string;
            headers: Record<string, string[]>;
          }>;
        };
        matchedReq =
          whJson.data.find((r) => (r.headers["x-proofshift-event-id"]?.[0] ?? "") === d.eventId) ?? null;
        if (matchedReq) break;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    expect(matchedReq).not.toBeNull();
    expect(matchedReq!.method).toBe("POST");

    const recvSig = matchedReq!.headers["x-proofshift-signature"]?.[0] ?? "";
    const recvTs = matchedReq!.headers["x-proofshift-timestamp"]?.[0] ?? "";
    const recvEventId = matchedReq!.headers["x-proofshift-event-id"]?.[0] ?? "";
    expect(recvEventId).toBe(d.eventId);

    const parsedPayload = JSON.parse(matchedReq!.content) as Record<string, unknown>;
    expect(parsedPayload.syntheticOnly).toBe(true);
    expect(parsedPayload.emergencyUnits).toBe(d.payloadPreview.emergencyUnits);
    expect(parsedPayload.balanceUnits).toBe(d.payloadPreview.balanceUnits);
    expect(parsedPayload.totalCostInr).toBe(d.payloadPreview.totalCostInr);
    expect(parsedPayload.receiptId).toBe(d.receiptId);
    expect(parsedPayload.packSha256Digest).toBe(d.payloadPreview.packSha256Digest);

    const canonicalMsg = `${recvTs}.${recvEventId}.${canonicalJson(parsedPayload)}`;
    const expectedSig = `sha256=${createHmac("sha256", webhookSecret).update(canonicalMsg, "utf8").digest("hex")}`;
    const sigMatch =
      recvSig.length === expectedSig.length &&
      timingSafeEqual(Buffer.from(recvSig, "utf8"), Buffer.from(expectedSig, "utf8"));
    expect(sigMatch).toBe(true);

    // 6. Verify idempotency prevents duplicate external delivery
    const dupRespPromise = page.waitForResponse(
      (r) => r.url().includes("/recovery-pack/dispatch") && r.request().method() === "POST",
      { timeout: 15_000 }
    );
    await page.getByRole("button", { name: /Dispatch Signed Payload/i }).click();
    const dupResp = await dupRespPromise;
    expect(dupResp.ok()).toBe(true);
    const dupJson = (await dupResp.json()) as { data: { deduplicated: boolean; eventId: string } };
    expect(dupJson.data.deduplicated).toBe(true);
    expect(dupJson.data.eventId).toBe(d.eventId);

    const whAfterRes = await fetch(`https://webhook.site/token/${webhookToken}/requests?sorting=newest`);
    expect(whAfterRes.ok).toBe(true);
    const whAfterJson = (await whAfterRes.json()) as {
      data: Array<{ headers: Record<string, string[]> }>;
    };
    const countForEvent = whAfterJson.data.filter(
      (r) => (r.headers["x-proofshift-event-id"]?.[0] ?? "") === d.eventId
    ).length;
    expect(countForEvent).toBe(1);

    // 7. Verify unauthorized role (ANALYST) cannot dispatch (UI disabled + API 403)
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/v1/demo/switch-role") && r.status() === 200),
      page.locator("#demo-role-select").selectOption("ANALYST"),
    ]);
    await expect(page.getByRole("button", { name: /Dispatch Signed Payload/i })).toBeDisabled();
    const unauthStatus = await page.evaluate(async () => {
      const r = await fetch("/api/v1/cases/CASE-ECU-BRK-884/recovery-pack/dispatch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      return r.status;
    });
    expect(unauthStatus).toBe(403);

    // 8. Verify authoritative procurement state & receipt remain intact
    await page.getByRole("button", { name: /Verify Integrity/i }).click();
    await expect(page.getByText(/Integrity verified against stored receipt/i)).toBeVisible({ timeout: 15_000 });

    console.log(
      "LIVE_ERP_WEBHOOK_VERIFIED:",
      JSON.stringify({
        mode: d.mode,
        httpStatus: d.httpStatus,
        latencyMs: d.latencyMs,
        hmacVerified: sigMatch,
        deduplicated: dupJson.data.deduplicated,
        externalDeliveriesForEvent: countForEvent,
        unauthorizedHttpStatus: unauthStatus,
        emergencyUnits: parsedPayload.emergencyUnits,
        balanceUnits: parsedPayload.balanceUnits,
        totalCostInr: parsedPayload.totalCostInr,
      })
    );
  });
});
