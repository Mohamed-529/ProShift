import { describe, expect, it } from "vitest";
import type { Db } from "mongodb";
import type { AuthenticatedSession } from "../src/backend/auth.js";
import { addOrUpdateSupplier, createCase } from "../src/backend/services/case-service.js";
import { evaluateCaseCorridors } from "../src/backend/services/corridor-service.js";
import {
  computeCaseMultiSupplierPlan,
  createSupplierQuoteLink,
  getCaseBomBlastRadius,
  getPublicSupplierQuoteContext,
  listSupplierQuoteLinks,
  submitPublicSupplierQuote,
  updateCaseBom,
} from "../src/backend/services/expansion-services.js";

/**
 * Lightweight in-memory MongoDB Db test double supporting custom cases, custom suppliers,
 * evidence records, audit events, and atomic supplier_quote_tokens findOneAndUpdate.
 */
function createInMemoryDb(): Db {
  const store = new Map<string, Array<Record<string, unknown>>>();
  const scalarStr = (val: unknown): string =>
    typeof val === "string" || typeof val === "number" || typeof val === "boolean" ? String(val) : "";

  const col = (name: string) => {
    let rows = store.get(name);
    if (!rows) {
      rows = [];
      store.set(name, rows);
    }

    const matches = (row: Record<string, unknown>, filter: Record<string, unknown>) =>
      Object.entries(filter).every(([k, v]) => row[k] === v);

    return {
      insertOne(doc: Record<string, unknown>) {
        rows.push(structuredClone(doc));
        return Promise.resolve({ acknowledged: true });
      },
      insertMany(docs: Array<Record<string, unknown>>) {
        for (const d of docs) rows.push(structuredClone(d));
        return Promise.resolve({ acknowledged: true });
      },
      findOne(filter: Record<string, unknown>) {
        const hit = rows.find((r) => matches(r, filter));
        return Promise.resolve(hit ? structuredClone(hit) : null);
      },
      find(filter: Record<string, unknown>) {
        let current = rows.filter((r) => matches(r, filter)).map((r) => structuredClone(r));
        const cursor = {
          sort(spec: Record<string, 1 | -1>) {
            const [field, dir] = Object.entries(spec)[0] ?? [];
            if (field && dir) {
              current = current.sort((a, b) =>
                scalarStr(a[field]).localeCompare(scalarStr(b[field])) * dir
              );
            }
            return cursor;
          },
          skip(n: number) {
            current = current.slice(n);
            return cursor;
          },
          limit(n: number) {
            current = current.slice(0, n);
            return cursor;
          },
          toArray() {
            return Promise.resolve(current);
          },
        };
        return cursor;
      },
      countDocuments(filter: Record<string, unknown>) {
        return Promise.resolve(rows.filter((r) => matches(r, filter)).length);
      },
      updateOne(
        filter: Record<string, unknown>,
        update: { $set?: Record<string, unknown>; $setOnInsert?: Record<string, unknown> },
        opts?: { upsert?: boolean }
      ) {
        const idx = rows.findIndex((r) => matches(r, filter));
        const target = idx >= 0 ? rows[idx] : undefined;
        if (idx >= 0 && target) {
          rows[idx] = { ...target, ...(update.$set ?? {}) };
        } else if (opts?.upsert) {
          rows.push(structuredClone({ ...filter, ...(update.$setOnInsert ?? {}), ...(update.$set ?? {}) }));
        }
        return Promise.resolve({ acknowledged: true });
      },
      findOneAndUpdate(
        filter: Record<string, unknown>,
        update: { $set?: Record<string, unknown> }
      ) {
        const idx = rows.findIndex((r) => matches(r, filter));
        const target = idx >= 0 ? rows[idx] : undefined;
        if (idx < 0 || !target) return Promise.resolve(null);
        const updated = { ...target, ...(update.$set ?? {}) };
        rows[idx] = updated;
        return Promise.resolve(structuredClone(updated));
      },
      createIndex() {
        return Promise.resolve("ok");
      },
    };
  };

  return {
    collection: col,
  } as unknown as Db;
}

describe("Enterprise 4 Dynamic Expansions — End-to-End Custom Case & Custom Supplier Backend Verification", () => {
  const buyerSession: AuthenticatedSession = {
    sessionId: "sess-test-1",
    userId: "USR-CUSTOM-01",
    orgId: "ORG-CUSTOM-PLANT",
    email: "buyer@customplant.in",
    name: "Priya Subramanian",
    role: "PROCUREMENT_MANAGER",
    expiresAt: new Date(Date.now() + 3_600_000),
  };

  it("executes all 4 expansions dynamically on a brand-new user-created case and custom suppliers", async () => {
    const db = createInMemoryDb();

    // Create a brand-new custom non-demo case (isSyntheticAssumption: false, plantCity: Bengaluru)
    const customCase = await createCase(db, buyerSession, {
      title: "Bengaluru Inverter Line — IGBT Module Shortage",
      inventory: {
        componentId: "IGBT-MOD-900",
        availableInventoryUnits: 1800,
        dailyConsumptionUnits: 900, // 48h stockout runway!
        operatingHoursPerDay: 24,
        requiredQuantityUnits: 4000,
        approvalDurationHours: 2,
        safetyBufferHours: 2,
        incidentTimestampIso: new Date().toISOString(),
        downtimeCostPerHour: 80000,
        revenueExposurePerUnit: 25000,
        currency: "INR",
        isSyntheticAssumption: false,
        plantCity: "Bengaluru",
      },
    });

    // Add 3 custom suppliers from different cities & freight modes
    await addOrUpdateSupplier(db, buyerSession, customCase.caseId, {
      id: "VEN-HOSUR",
      name: "Hosur Power Semiconductors",
      currency: "INR",
      unitPrice: 1200,
      deliveryHours: 24,
      confirmedCapacityUnits: 1500, // partial fast bridge capacity!
      qualityCertStatus: "VERIFIED",
      priceStatus: "CONFIRMED",
      evidenceStatus: "VERIFIED",
      missingEvidenceFields: [],
      evidenceIds: [],
      originCity: "Hosur",
      corridorMode: "ROAD",
      moqUnits: 500,
      lotSizeUnits: 100,
      freightPerUnit: 15,
      dutyTaxPct: 18,
    });

    await addOrUpdateSupplier(db, buyerSession, customCase.caseId, {
      id: "VEN-PUNE",
      name: "Pune Industrial Drives",
      currency: "INR",
      unitPrice: 950,
      deliveryHours: 76,
      confirmedCapacityUnits: 4000, // full bulk capacity, slower arrival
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
    });

    await addOrUpdateSupplier(db, buyerSession, customCase.caseId, {
      id: "VEN-SHENZHEN",
      name: "Shenzhen Wafer Tech",
      currency: "INR",
      unitPrice: 820,
      deliveryHours: 60,
      confirmedCapacityUnits: null, // unverified candidate needing counter-quote portal!
      qualityCertStatus: "UNVERIFIED",
      priceStatus: "INDICATIVE",
      evidenceStatus: "UNVERIFIED",
      missingEvidenceFields: ["capacityUnits", "qualityCert"],
      evidenceIds: [],
      originCity: "Shenzhen",
      corridorMode: "SEA",
      moqUnits: 1000,
      freightPerUnit: 65,
      dutyTaxPct: 22,
    });

    // 1. Dynamic BOM Blast-Radius: starts with derived baseline, then updates via custom CSV
    const initialBom = await getCaseBomBlastRadius(db, buyerSession, customCase.caseId);
    expect(initialBom.source).toBe("DERIVED_INVENTORY_BASELINE");
    expect(initialBom.allocations).toHaveLength(1);

    const updatedBom = await updateCaseBom(db, buyerSession, customCase.caseId, {
      csvContent: [
        "skuId,skuName,componentsPerSku,dailyDemandSkus,contributionMarginPerSku,revenuePerSku,contractPenaltyPerUnservedSku,priorityOverride",
        "INV-RAIL-HV,Metro Traction Inverter,2,250,18000,55000,5000,CRITICAL",
        "INV-SOLAR-3P,Commercial Solar Inverter,1,400,6000,20000,500,STANDARD",
      ].join("\n"),
    });
    expect(updatedBom.source).toBe("CONFIGURED_CASE_BOM");
    expect(updatedBom.allocations).toHaveLength(2);
    expect(updatedBom.allocations[0]?.skuId).toBe("INV-RAIL-HV");
    expect(Number(updatedBom.runwayExtensionHours)).toBeGreaterThan(0);

    // 2. Dynamic N-Supplier Split Optimizer across custom verified suppliers (VEN-HOSUR partial bridge + VEN-PUNE bulk)
    const splitPlan = await computeCaseMultiSupplierPlan(db, buyerSession, customCase.caseId, {
      onlyEligible: true,
    });
    expect(splitPlan.status).toBe("OPTIMAL_MULTI_SUPPLIER_SPLIT");
    expect(splitPlan.totalAllocatedUnits).toBe(4000);
    expect(splitPlan.activeSupplierCount).toBe(2);
    expect(Number(splitPlan.savingsVsBestSingleSupplier)).toBeGreaterThan(0);

    // 3. Dynamic Corridor Telemetry across Hosur->Bengaluru (ROAD), Pune->Bengaluru (ROAD), Shenzhen->Bengaluru (SEA)
    const corridors = await evaluateCaseCorridors(db, buyerSession, customCase.caseId, {
      simulateStormShock: true,
    });
    expect(corridors.plantCity).toBe("Bengaluru");
    expect(corridors.corridors).toHaveLength(3);
    const shenzhenSea = corridors.corridors.find((c) => c.supplierId === "VEN-SHENZHEN");
    expect(shenzhenSea?.corridorMode).toBe("SEA");
    expect(shenzhenSea?.severity).toBe("SEVERE_CORRIDOR_SHOCK");
    expect(Number(shenzhenSea?.weatherDelayHours)).toBeGreaterThan(10);

    // 4. Live Shareable Supplier Counter-Quote Portal for VEN-SHENZHEN
    const issued = await createSupplierQuoteLink(db, buyerSession, customCase.caseId, {
      supplierId: "VEN-SHENZHEN",
      expiresInHours: 24,
    });
    expect(issued.token.startsWith("sqt_")).toBe(true);
    expect(Number(issued.buyerInternalGuardrails.maxWalkAwayUnitPrice)).toBeGreaterThan(0);

    // Public GET must NOT leak buyer walk-away price!
    const publicCtx = await getPublicSupplierQuoteContext(db, issued.token);
    expect(publicCtx.supplierId).toBe("VEN-SHENZHEN");
    expect("maxWalkAwayUnitPrice" in publicCtx).toBe(false);
    expect("buyerInternalGuardrails" in publicCtx).toBe(false);

    // Supplier submits quote with Tamil conditional note -> auto-flags contradiction & queues UNVERIFIED/CONFLICT evidence
    const submitted = await submitPublicSupplierQuote(db, issued.token, {
      unitPrice: 840,
      confirmedCapacityUnits: 4000,
      deliveryHours: 44,
      qualityCertConfirmed: true,
      notes: "விலை மாறலாம் subject to raw wafer surcharge; 44 மணி நேரத்தில் dispatch.",
      useLiveGemini: false,
    });
    expect(submitted.submitted).toBe(true);
    expect(submitted.createdEvidenceCount).toBe(4);
    expect(submitted.contradictionsDetected).toBeGreaterThan(0);

    // Replay of same token is blocked (409 QUOTE_ALREADY_SUBMITTED)
    await expect(
      submitPublicSupplierQuote(db, issued.token, {
        unitPrice: 800,
        confirmedCapacityUnits: 4000,
        deliveryHours: 40,
        qualityCertConfirmed: true,
        notes: "Replay attempt",
      })
    ).rejects.toThrow(/already been submitted/);

    // Buyer sees submitted quote + guardrail classification
    const linksAfter = await listSupplierQuoteLinks(db, buyerSession, customCase.caseId);
    expect(linksAfter).toHaveLength(1);
    expect(linksAfter[0]?.status).toBe("SUBMITTED");
    expect(linksAfter[0]?.buyerGuardrails.evaluationStatus).toBe("WITHIN_GUARDRAILS");
  });
});
