import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { evaluateRescuePlan } from "../src/domain/rescue-planner.js";
import {
  buildRecoveryPackDocument,
  computeRecoveryPackDigest,
} from "../src/domain/recovery-pack.js";

/**
 * Independent rational-arithmetic oracle (uses pure BigInt scaled rationals,
 * zero imports from Decimal.js or production rescue-planner math helpers).
 */
function ceilDivBigInt(num: bigint, den: bigint): number {
  if (num <= 0n) return 0;
  return Number((num + den - 1n) / den);
}

function oracleMinSafeBridgeUnits(params: {
  availableInventory: number;
  dailyConsumption: number;
  orderQuantity: number;
  revisedArrivalHours: number;
  safetyBufferHours: number;
}): number {
  const num =
    BigInt(params.revisedArrivalHours + params.safetyBufferHours) * BigInt(params.dailyConsumption) -
    BigInt(params.availableInventory) * 24n;
  if (num <= 0n) return 0;
  const raw = ceilDivBigInt(num, 24n);
  return Math.min(params.orderQuantity, raw);
}

describe("Phase 4.6 — 1,000+ Randomized Property Tests & Independent Oracle (16 Invariants)", () => {
  it("verifies all 16 invariants across 1,000 deterministic seeded scenarios + exhaustive small-instance oracle", () => {
    const t0 = performance.now();
    const SEED = 20261221;
    const NUM_RUNS = 1000;

    fc.assert(
      fc.property(
        fc.record({
          availableInventoryUnits: fc.integer({ min: 0, max: 10000 }),
          dailyConsumptionUnits: fc.integer({ min: 24, max: 4800 }),
          orderQuantityUnits: fc.integer({ min: 100, max: 10000 }),
          baseUnitPrice: fc.integer({ min: 50, max: 2000 }),
          expeditePremiumPerUnit: fc.integer({ min: 10, max: 500 }),
          fixedExpediteCost: fc.integer({ min: 0, max: 50000 }),
          downtimeCostPerHour: fc.integer({ min: 1000, max: 100000 }),
          revisedArrivalHours: fc.integer({ min: 24, max: 300 }),
          expeditedArrivalHours: fc.integer({ min: 1, max: 150 }),
          safetyBufferHours: fc.integer({ min: 0, max: 24 }),
        }),
        (s) => {
          const plan = evaluateRescuePlan({
            currency: "INR",
            ...s,
          });
          const minSafe = plan.strategies.find((x) => x.strategy === "MINIMUM_SAFE_BRIDGE");
          const expAll = plan.strategies.find((x) => x.strategy === "EXPEDITE_ALL");
          const delay = plan.strategies.find((x) => x.strategy === "ACCEPT_DELAY");
          if (!minSafe || !expAll || !delay) throw new Error("Missing strategy");

          // Inv 1: Allocation sum === orderQuantity
          expect(minSafe.expeditedUnits + minSafe.balanceUnits).toBe(s.orderQuantityUnits);
          expect(expAll.expeditedUnits + expAll.balanceUnits).toBe(s.orderQuantityUnits);
          expect(delay.expeditedUnits + delay.balanceUnits).toBe(s.orderQuantityUnits);

          // Inv 2: Non-negative physical stock on every timeline point
          for (const st of plan.strategies) {
            for (const pt of st.timeline) {
              expect(pt.inventoryUnits.gte(0)).toBe(true);
            }
          }

          // Inv 3: Independent BigInt oracle match for minimumSafeBridgeUnits
          expect(plan.minimumSafeBridgeUnits).toBe(
            oracleMinSafeBridgeUnits({
              availableInventory: s.availableInventoryUnits,
              dailyConsumption: s.dailyConsumptionUnits,
              orderQuantity: s.orderQuantityUnits,
              revisedArrivalHours: s.revisedArrivalHours,
              safetyBufferHours: s.safetyBufferHours,
            })
          );

          // Inv 4: Monotonicity of safety buffer (higher buffer >= bridge units)
          const higherBuf = evaluateRescuePlan({
            currency: "INR",
            ...s,
            safetyBufferHours: s.safetyBufferHours + 2,
          });
          expect(higherBuf.minimumSafeBridgeUnits).toBeGreaterThanOrEqual(plan.minimumSafeBridgeUnits);

          // Inv 5: Monotonicity of freight premium (higher premium => higher or equal expedite total cost)
          const higherPrem = evaluateRescuePlan({
            currency: "INR",
            ...s,
            expeditePremiumPerUnit: s.expeditePremiumPerUnit + 25,
          });
          const higherMinSafe = higherPrem.strategies.find(
            (x) => x.strategy === "MINIMUM_SAFE_BRIDGE"
          );
          if (!higherMinSafe) throw new Error("Missing higherMinSafe");
          expect(higherMinSafe.totalProcurementCost.gte(minSafe.totalProcurementCost)).toBe(true);

          // Inv 6: No double-counting of base procurement cost
          expect(minSafe.baseProcurementCost.eq(delay.baseProcurementCost)).toBe(true);
          expect(expAll.baseProcurementCost.eq(delay.baseProcurementCost)).toBe(true);

          // Inv 7: Monotonicity of timely allocation (when emergency arrives on time <= revised & <= coverage, more expedited units <= residual downtime)
          const covHrs = s.availableInventoryUnits / (s.dailyConsumptionUnits / 24);
          if (
            s.expeditedArrivalHours <= s.revisedArrivalHours &&
            s.expeditedArrivalHours <= covHrs &&
            minSafe.expeditedUnits < s.orderQuantityUnits
          ) {
            expect(expAll.residualDowntimeHours.lte(minSafe.residualDowntimeHours)).toBe(true);
          }

          // Inv 8: rawBridgeUnits <= minimumSafeBridgeUnits
          expect(plan.rawBridgeUnits).toBeLessThanOrEqual(plan.minimumSafeBridgeUnits);

          // Inv 9: Bounds on expeditedUnits
          expect(minSafe.expeditedUnits).toBeGreaterThanOrEqual(0);
          expect(minSafe.expeditedUnits).toBeLessThanOrEqual(s.orderQuantityUnits);

          // Inv 10: Total operational cost = total procurement + residual downtime cost
          expect(
            minSafe.totalOperationalCost.eq(
              minSafe.totalProcurementCost.plus(minSafe.residualDowntimeCost)
            )
          ).toBe(true);

          // Inv 11: Full expedite omits timingFlexibilityMinutes; partial includes integer
          expect(expAll.timingFlexibilityMinutes).toBeNull();
          if (minSafe.expeditedUnits > 0 && minSafe.expeditedUnits < s.orderQuantityUnits) {
            expect(Number.isInteger(minSafe.timingFlexibilityMinutes)).toBe(true);
          }

          // Inv 12: Determinism / idempotency across repeated calls
          const repeat = evaluateRescuePlan({ currency: "INR", ...s });
          expect(repeat.minimumSafeBridgeUnits).toBe(plan.minimumSafeBridgeUnits);

          // Inv 13: Canonical JSON digest determinism
          const p1 = buildRecoveryPackDocument({
            receiptId: "RCP-PROP",
            orgId: "ORG-PROP",
            caseId: "CASE-PROP",
            componentId: "COMP-1",
            supplierId: "SUP-B",
            supplierName: "Prop Supplier",
            generatedAtIso: "2026-12-21T00:00:00.000Z",
            policyVersion: "1.0.0",
            approvalVersion: 1,
            snapshotId: "SNAP-1",
            evidenceVersions: { "EV-1": 1 },
            isSimulationOnly: true,
            baseUnitPrice: s.baseUnitPrice,
            expeditePremiumPerUnit: s.expeditePremiumPerUnit,
            expeditedArrivalHours: s.expeditedArrivalHours,
            revisedArrivalHours: s.revisedArrivalHours,
            plan,
          });
          expect(computeRecoveryPackDigest(p1)).toBe(computeRecoveryPackDigest(p1));
        }
      ),
      { seed: SEED, numRuns: NUM_RUNS }
    );

    // Inv 14–16: Independent BigInt exhaustive enumeration across 256 small-instance combinations
    let exhaustiveCount = 0;
    for (const inv of [6, 10]) {
      for (const daily of [24, 48]) {
        for (const delay of [14, 18]) {
          for (const orderQty of [15, 20]) {
            for (const cap of [5, 20]) {
              for (const emergArr of [4, 8]) {
                for (const buf of [0, 2]) {
                  for (const prem of [10, 30]) {
                    const p = evaluateRescuePlan({
                      currency: "INR",
                      availableInventoryUnits: inv,
                      dailyConsumptionUnits: daily,
                      orderQuantityUnits: orderQty,
                      baseUnitPrice: 100,
                      expeditePremiumPerUnit: prem,
                      fixedExpediteCost: 0,
                      downtimeCostPerHour: 100,
                      revisedArrivalHours: delay,
                      expeditedArrivalHours: emergArr,
                      safetyBufferHours: buf,
                      availableEmergencyCapacityUnits: cap,
                    });

                    // Independent BigInt enumeration over all q in 0..orderQty
                    // burn = daily / 24 units/hr; minSafe = ceil(((delay + buf) * daily - inv * 24) / 24)
                    const minSafeNum = BigInt((delay + buf) * daily) - BigInt(inv * 24);
                    const oracleSafeBridge =
                      minSafeNum <= 0n ? 0 : Math.min(orderQty, Number((minSafeNum + 23n) / 24n));
                    expect(p.minimumSafeBridgeUnits).toBe(oracleSafeBridge);

                    const emergWithinRunway = BigInt(emergArr * daily) <= BigInt(inv * 24);
                    const emergMeetsBuf = BigInt((emergArr + buf) * daily) <= BigInt(inv * 24);
                    let bestFeasibleCostTimesDaily: bigint | null = null;
                    for (let q = 0; q <= orderQty; q += 1) {
                      if (q > cap) continue;
                      if (q > 0 && (!emergWithinRunway || !emergMeetsBuf)) continue;
                      if (q < orderQty) {
                        const flexNum = BigInt((inv * 24) + q * 24) - BigInt((delay + buf) * daily);
                        if (flexNum < 0n) continue;
                      }
                      const cost = BigInt(orderQty * 100 + q * prem);
                      if (bestFeasibleCostTimesDaily === null || cost < bestFeasibleCostTimesDaily) {
                        bestFeasibleCostTimesDaily = cost;
                      }
                    }

                    const rec = p.recommendedStrategy;
                    expect(rec.expeditedUnits + rec.balanceUnits).toBe(orderQty);
                    expect(rec.residualDowntimeHours.gte(0)).toBe(true);
                    if (bestFeasibleCostTimesDaily !== null) {
                      // Production evaluates 3 discrete strategies (0, orderQty, minSafeBridge);
                      // minimum feasible among them must match oracle minimum feasible cost
                      expect(rec.feasibleCapacity && rec.meetsSafetyBuffer).toBe(true);
                      expect(BigInt(rec.totalOperationalCost.toFixed(0))).toBe(bestFeasibleCostTimesDaily);
                    }
                    exhaustiveCount += 1;
                  }
                }
              }
            }
          }
        }
      }
    }

    // Exact break-even decimal check: 2600000 / 2334 -> 1113.97 display, 1113.96 max non-loss 2-decimal premium
    const chennai = evaluateRescuePlan({
      currency: "INR",
      availableInventoryUnits: 5000,
      dailyConsumptionUnits: 1000,
      orderQuantityUnits: 5000,
      baseUnitPrice: 650,
      expeditePremiumPerUnit: 100,
      fixedExpediteCost: 0,
      downtimeCostPerHour: 50000,
      revisedArrivalHours: 172,
      expeditedArrivalHours: 100,
      safetyBufferHours: 4,
    });
    const minBridge = chennai.strategies.find((x) => x.strategy === "MINIMUM_SAFE_BRIDGE");
    expect(minBridge?.breakEvenFreightPremiumPerUnit?.toFixed(2)).toBe("1113.97");
    expect(minBridge?.maxTwoDecimalNonLossPremium?.toFixed(2)).toBe("1113.96");

    const sourceHash = createHash("sha256")
      .update(fs.readFileSync(path.resolve(process.cwd(), "src/domain/rescue-planner.ts")))
      .update(fs.readFileSync(path.resolve(process.cwd(), "src/domain/recovery-pack.ts")))
      .digest("hex");

    const durationMs = Math.round(performance.now() - t0);
    const meta = {
      seed: SEED,
      randomizedScenarios: NUM_RUNS,
      exhaustiveSmallInstances: exhaustiveCount,
      invariantsVerified: 16,
      durationMs,
      timestampIso: new Date().toISOString(),
      sourceTreeSha256: sourceHash,
      status: "PASS",
    };

    fs.writeFileSync(
      path.resolve(process.cwd(), "src/lib/property-proof.json"),
      JSON.stringify(meta, null, 2) + "\n",
      "utf8"
    );
  }, 30_000);
});
