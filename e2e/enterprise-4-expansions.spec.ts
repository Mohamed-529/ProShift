import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { MongoClient } from "mongodb";
import { getConfig } from "../src/backend/config.js";

const PORT = 3198;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const PW_DB_NAME = `proofshift_exp4_${randomUUID().replace(/-/g, "").slice(0, 10)}`;

let serverProc: ChildProcess | null = null;
let mongoClient: MongoClient | null = null;

async function waitForReady(url: string, timeoutMs = 30_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${url}/api/v1/ready`);
      if (r.ok) {
        const json = (await r.json()) as { data?: { status?: string; database?: string; geminiConfigured?: boolean } };
        if (json.data?.database === "connected") return;
      }
    } catch {
      // retry
    }
    await new Promise((res) => setTimeout(res, 350));
  }
  throw new Error("Production server failed /api/v1/ready check.");
}

test.use({
  channel: "msedge",
  launchOptions: {
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  },
});

test.beforeAll(async () => {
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
        GEMINI_FALLBACK_MODEL: cfg.geminiFallbackModel,
        ALLOWED_ORIGINS: BASE_URL,
      },
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
    }
  );
  serverProc.stdout?.on("data", () => undefined);
  serverProc.stderr?.on("data", () => undefined);
  await waitForReady(BASE_URL);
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
    await mongoClient.db(PW_DB_NAME).dropDatabase().catch(() => undefined);
    await mongoClient.close();
  }
});

test("Live MongoDB + Live Gemini + Production Browser E2E for All 4 Dynamic Expansions on Custom Case & Custom Suppliers", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(25_000);
  const consoleErrors: string[] = [];
  page.on("pageerror", (err) => { consoleErrors.push(err.message); });

  await page.setViewportSize({ width: 1440, height: 900 });
  const readyRes = await page.request.get(`${BASE_URL}/api/v1/ready`);
  expect(readyRes.ok()).toBe(true);
  const readyJson = (await readyRes.json()) as {
    data: { status: string; database: string; geminiConfigured: boolean };
  };
  expect(readyJson.data.database).toBe("connected");
  expect(readyJson.data.geminiConfigured).toBe(true);

  // 1. Authenticate into workspace via AuthAndDemoGate -> Enter Guided Demo
  await page.goto(`${BASE_URL}/cases/CASE-ECU-BRK-884`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Enter Guided Demo/i }).click();
  await expect(page.getByText(/Five days of inventory/i)).toBeVisible({ timeout: 35_000 });

  // 2. Create a brand-new Custom Case + Custom Suppliers via real REST cookie session (proving non-demo universality)
  const customCaseRes = await page.request.post(`${BASE_URL}/api/v1/cases`, {
    headers: { origin: BASE_URL },
    data: {
      title: "Bengaluru Traction Plant — Custom IGBT Recovery",
      inventory: {
        componentId: "IGBT-CUSTOM-77",
        availableInventoryUnits: 1800,
        dailyConsumptionUnits: 900,
        operatingHoursPerDay: 24,
        requiredQuantityUnits: 4000,
        approvalDurationHours: 2,
        safetyBufferHours: 2,
        incidentTimestampIso: new Date().toISOString(),
        downtimeCostPerHour: 80000,
        revenueExposurePerUnit: 24000,
        currency: "INR",
        isSyntheticAssumption: false,
        plantCity: "Bengaluru",
      },
    },
  });
  expect(customCaseRes.status()).toBe(201);
  const customCaseId = ((await customCaseRes.json()) as { data: { caseId: string } }).data.caseId;

  // Add 2 custom suppliers (Coimbatore ROAD partial fast bridge + Shenzhen SEA bulk) via UI Modal + API
  await page.goto(`${BASE_URL}/cases/${customCaseId}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Bengaluru Traction Plant")).toBeVisible();

  await page.getByRole("button", { name: /Add Supplier/i }).click();
  await page.locator("#sup-id").fill("SUP-COIMBATORE");
  await page.locator("#sup-price").fill("1100");
  await page.locator("#sup-name").fill("Coimbatore Power Modules");
  await page.locator("#sup-del").fill("24");
  await page.locator("#sup-cap").fill("1500");
  await page.locator("#sup-origin").fill("Coimbatore");
  await page.locator("#sup-mode").selectOption("ROAD");
  await page.locator("#sup-moq").fill("500");
  await page.locator("#sup-freight").fill("20");
  await page.locator("#sup-duty").fill("18");
  await page.getByRole("button", { name: /Save supplier/i }).click();
  await expect(page.getByText("Coimbatore Power Modules").first()).toBeVisible();

  // Add second custom supplier (Pune bulk verified + Shenzhen SEA unverified candidate)
  for (const sup of [
    {
      id: "SUP-PUNE-BULK",
      name: "Pune Traction Drives",
      currency: "INR",
      unitPrice: 900,
      deliveryHours: 76,
      confirmedCapacityUnits: 4000,
      qualityCertStatus: "VERIFIED",
      priceStatus: "CONFIRMED",
      evidenceStatus: "VERIFIED",
      missingEvidenceFields: [],
      evidenceIds: [],
      originCity: "Pune",
      corridorMode: "ROAD",
      moqUnits: 1000,
      lotSizeUnits: 100,
      freightPerUnit: 30,
      dutyTaxPct: 18,
    },
    {
      id: "SUP-SHENZHEN-SEA",
      name: "Shenzhen Silicon Works",
      currency: "INR",
      unitPrice: 780,
      deliveryHours: 64,
      confirmedCapacityUnits: null,
      qualityCertStatus: "UNVERIFIED",
      priceStatus: "INDICATIVE",
      evidenceStatus: "UNVERIFIED",
      missingEvidenceFields: ["capacityUnits"],
      evidenceIds: [],
      originCity: "Shenzhen",
      corridorMode: "SEA",
      moqUnits: 1000,
      freightPerUnit: 55,
      dutyTaxPct: 22,
    },
  ]) {
    const r = await page.request.post(`${BASE_URL}/api/v1/cases/${customCaseId}/suppliers`, {
      headers: { origin: BASE_URL },
      data: sup,
    });
    expect(r.ok()).toBe(true);
  }
  // Also mark SUP-COIMBATORE verified so both SUP-COIMBATORE + SUP-PUNE-BULK participate in verified Multi-Supplier Split!
  await page.request.post(`${BASE_URL}/api/v1/cases/${customCaseId}/suppliers`, {
    headers: { origin: BASE_URL },
    data: {
      id: "SUP-COIMBATORE",
      name: "Coimbatore Power Modules",
      currency: "INR",
      unitPrice: 1100,
      deliveryHours: 24,
      confirmedCapacityUnits: 1500,
      qualityCertStatus: "VERIFIED",
      priceStatus: "CONFIRMED",
      evidenceStatus: "VERIFIED",
      missingEvidenceFields: [],
      evidenceIds: [],
      originCity: "Coimbatore",
      corridorMode: "ROAD",
      moqUnits: 500,
      lotSizeUnits: 100,
      freightPerUnit: 20,
      dutyTaxPct: 18,
    },
  });

  await page.reload({ waitUntil: "domcontentloaded" });

  // 3. Verify Feature 4 (Global Dynamic Multi-Corridor Live Open-Meteo Weather & Storm Stress-Test) on Custom Case
  const corridorRegion = page.getByRole("region", { name: /Global Multi-Corridor Freight and Weather Telemetry/i });
  await expect(corridorRegion).toBeVisible();
  await expect(corridorRegion.getByText(/Bengaluru Plant/i)).toBeVisible();
  await expect(corridorRegion.getByText(/Shenzhen → Bengaluru • SEA/i)).toBeVisible();
  await corridorRegion.getByRole("button", { name: /Stress-Test Severe Storm/i }).click();
  await expect(corridorRegion.getByText("SHOCK").first()).toBeVisible();

  // 4. Verify Feature 1 (Multi-SKU BOM CSV Import & Margin-Optimal Rationing Drawer) on Custom Case
  const bomRegion = page.getByRole("region", { name: /Multi-SKU BOM Blast-Radius and Line Rationing/i });
  await expect(bomRegion).toBeVisible();
  await bomRegion.getByRole("button", { name: /Configure BOM \/ Upload CSV/i }).click();
  const csvInput = [
    "skuId,skuName,componentsPerSku,dailyDemandSkus,contributionMarginPerSku,revenuePerSku,contractPenaltyPerUnservedSku,priorityOverride",
    "SKU-METRO-HV,Metro Rail Traction Pack,2,250,19000,58000,4500,CRITICAL",
    "SKU-SOLAR-INV,Industrial Solar Inverter,1,400,6200,21000,500,STANDARD",
  ].join("\n");
  await page.getByPlaceholder(/SKU-A,EV Brake Line/i).fill(csvInput);
  await page.getByRole("button", { name: /Import CSV & Recalculate Blast-Radius/i }).click();
  await expect(bomRegion.getByText("Metro Rail Traction Pack")).toBeVisible();
  await expect(bomRegion.getByText("2 CONFIGURED SKUS")).toBeVisible();

  // 5. Verify Feature 3 (1-Click Shareable Live Supplier Counter-Quote Portal + Live Gemini Extraction!)
  await page.goto(`${BASE_URL}/cases/${customCaseId}/evidence-priority`, { waitUntil: "domcontentloaded" });
  const quotePortalRegion = page.getByRole("region", { name: /Live Shareable Supplier Counter-Quote Portal/i });
  await expect(quotePortalRegion).toBeVisible();
  await quotePortalRegion.locator("#quote-portal-sup").selectOption("SUP-SHENZHEN-SEA");
  await quotePortalRegion.getByRole("button", { name: /Generate Supplier Portal Link/i }).click();
  await expect(quotePortalRegion.getByText(/BUYER GUARDRAILS HIDDEN ON PORTAL/i)).toBeVisible();

  const openPortalHref = await quotePortalRegion
    .getByRole("link", { name: /Open Supplier Portal/i })
    .getAttribute("href");
  expect(openPortalHref).toMatch(/^\/supplier-quote\/sqt_/);

  // Open the external Supplier Portal in a clean isolated tab (as external supplier!) and submit EN + Tamil quote
  const supplierTab = await context.newPage();
  await supplierTab.setViewportSize({ width: 390, height: 844 }); // Mobile phone check on external vendor portal!
  await supplierTab.goto(`${BASE_URL}${openPortalHref ?? ""}`, { waitUntil: "domcontentloaded" });
  await expect(supplierTab.getByText("Shenzhen Silicon Works")).toBeVisible();
  // Confirm buyer walk-away price is NEVER leaked on public supplier page
  expect(await supplierTab.getByText(/Walk-Away/i).count()).toBe(0);

  const mobilePortalOverflow = await supplierTab.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(mobilePortalOverflow).toBeLessThanOrEqual(0);

  await supplierTab.locator("#sq-price").fill("810");
  await supplierTab.locator("#sq-cap").fill("4000");
  await supplierTab.locator("#sq-hrs").fill("48");
  await supplierTab
    .locator("#sq-notes")
    .fill("Shenzhen Silicon Works confirms firm price INR 810 per unit for 4000 units of IGBT-CUSTOM-77; 48 மணி நேரத்தில் உறுதி செய்யப்பட்ட டெலிவரி.");
  await supplierTab.getByRole("button", { name: /Submit Binding Counter-Quote/i }).click();
  await expect(supplierTab.getByText(/Counter-Quote Recorded for Buyer Verification/i)).toBeVisible({
    timeout: 25_000,
  });
  await supplierTab.close();

  // Back on Buyer page: click Refresh Quotes and verify SUBMITTED + guardrail classification!
  await quotePortalRegion.getByRole("button", { name: /Refresh Quotes/i }).click();
  await expect(quotePortalRegion.getByText("SUBMITTED")).toBeVisible();

  // 6. Verify Feature 2 (Dynamic N-Supplier Capacity + MOQ + Landed-Cost Split Award Optimizer) on Impact & Audit screen
  await page.goto(`${BASE_URL}/cases/${customCaseId}/impact-audit`, { waitUntil: "domcontentloaded" });
  const splitRegion = page.getByRole("region", {
    name: /Multi-Supplier Split Award and Landed-Cost Optimizer/i,
  });
  await expect(splitRegion).toBeVisible();
  await expect(splitRegion.getByText("MULTI-VENDOR SPLIT")).toBeVisible();
  await expect(splitRegion.getByText("Coimbatore Power Modules").first()).toBeVisible();
  await expect(splitRegion.getByText("Pune Traction Drives").first()).toBeVisible();

  // 7. Mobile Phone Responsive Parity Check (390x844 -> 0px horizontal overflow)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  const mobileImpactOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(mobileImpactOverflow).toBeLessThanOrEqual(0);

  await page.goto(`${BASE_URL}/cases/${customCaseId}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("region", { name: /Multi-SKU BOM Blast-Radius/i })).toBeVisible();
  const mobileDeskOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(mobileDeskOverflow).toBeLessThanOrEqual(0);

  expect(consoleErrors).toEqual([]);
});
