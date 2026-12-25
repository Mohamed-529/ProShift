import { assertSameCurrency, Decimal, nonNegative, positive, roundMoney } from "./money.js";
import { DomainError, type CurrencyCode, type EligibilityStatus } from "./types.js";

export interface OptimizableSupplier {
  readonly id: string;
  readonly name: string;
  readonly currency: CurrencyCode;
  readonly unitPrice: Decimal.Value;
  readonly deliveryHours: Decimal.Value;
  readonly weatherDelayHours?: Decimal.Value | undefined;
  readonly confirmedCapacityUnits: Decimal.Value | null;
  readonly moqUnits?: Decimal.Value | undefined;
  readonly lotSizeUnits?: Decimal.Value | undefined;
  readonly toolingSetupCost?: Decimal.Value | undefined;
  readonly freightPerUnit?: Decimal.Value | undefined;
  readonly dutyTaxPct?: Decimal.Value | undefined;
  readonly expeditingCost?: Decimal.Value | undefined;
  readonly fixedExpediteCost?: Decimal.Value | undefined;
  readonly eligibilityStatus: EligibilityStatus | (string & {});
}

export interface SupplierSplitAllocation {
  readonly supplierId: string;
  readonly supplierName: string;
  readonly eligibilityStatus: string;
  readonly allocatedUnits: number;
  readonly sharePct: Decimal;
  readonly arrivalHours: Decimal;
  readonly baseUnitPrice: Decimal;
  readonly landedUnitCost: Decimal;
  readonly baseMerchandiseCost: Decimal;
  readonly dutyTaxCost: Decimal;
  readonly freightCost: Decimal;
  readonly fixedSetupCost: Decimal;
  readonly totalSupplierLandedCost: Decimal;
  readonly role: "FAST_BRIDGE" | "PRIMARY_BULK" | "SECONDARY_CAPACITY";
}

export interface MultiSupplierSplitResult {
  readonly currency: CurrencyCode;
  readonly status:
    | "OPTIMAL_MULTI_SUPPLIER_SPLIT"
    | "OPTIMAL_SINGLE_SUPPLIER"
    | "PARTIAL_CAPACITY_SHORTFALL"
    | "NO_ELIGIBLE_SUPPLIERS";
  readonly requiredQuantityUnits: number;
  readonly totalAllocatedUnits: number;
  readonly unfilledShortfallUnits: number;
  readonly activeSupplierCount: number;
  readonly totalLandedProcurementCost: Decimal;
  readonly residualDowntimeHours: Decimal;
  readonly residualDowntimeCost: Decimal;
  readonly totalPortfolioOperationalCost: Decimal;
  readonly bestSingleSupplierId: string | null;
  readonly bestSingleSupplierOperationalCost: Decimal | null;
  readonly savingsVsBestSingleSupplier: Decimal | null;
  readonly meetsSafetyBuffer: boolean;
  readonly allocations: readonly SupplierSplitAllocation[];
}

interface NormalizedCandidate {
  id: string;
  name: string;
  eligibilityStatus: string;
  capacity: number;
  moq: number;
  lotSize: number;
  arrivalHours: Decimal;
  baseUnitPrice: Decimal;
  freightPerUnit: Decimal;
  dutyTaxPct: Decimal;
  landedUnitCost: Decimal;
  fixedSetupCost: Decimal;
}

function alignDownToLot(rawUnits: number, moq: number, lotSize: number, capacity: number): number {
  const capped = Math.min(rawUnits, capacity);
  const aligned = Math.floor(capped / lotSize) * lotSize;
  return aligned >= moq ? aligned : 0;
}

function alignUpToLotAndMoq(rawUnits: number, moq: number, lotSize: number, capacity: number): number {
  const qty = Math.ceil(Math.max(rawUnits, moq) / lotSize) * lotSize;
  return qty <= capacity ? qty : alignDownToLot(capacity, moq, lotSize, capacity);
}

function simulateMultiArrivalInventory(params: {
  availableInventory: Decimal;
  hourlyBurn: Decimal;
  safetyBufferHours: Decimal;
  shipments: ReadonlyArray<{ arrivalHours: Decimal; units: number }>;
}): { residualDowntimeHours: Decimal; meetsSafetyBuffer: boolean } {
  const active = [...params.shipments].sort((a, b) => a.arrivalHours.cmp(b.arrivalHours));
  const minBufferUnits = params.safetyBufferHours.mul(params.hourlyBurn);
  let currentHour = new Decimal(0);
  let stock = params.availableInventory;
  let downtime = new Decimal(0);
  let meetsBuffer = true;

  for (const ship of active) {
    const dt = Decimal.max(0, ship.arrivalHours.minus(currentHour));
    const burned = dt.mul(params.hourlyBurn);
    const preArrivalStock = stock.minus(burned);
    if (preArrivalStock.lt(minBufferUnits)) {
      meetsBuffer = false;
    }
    if (preArrivalStock.lt(0)) {
      downtime = downtime.plus(preArrivalStock.abs().div(params.hourlyBurn));
      stock = new Decimal(ship.units);
    } else {
      stock = preArrivalStock.plus(ship.units);
    }
    currentHour = ship.arrivalHours;
  }

  return { residualDowntimeHours: downtime, meetsSafetyBuffer: meetsBuffer };
}

/**
 * Deterministic Decimal.js N-Supplier Capacity + MOQ + Landed-Cost Split Award Optimizer.
 * Evaluates single-vendor awards, landed-cost greedy portfolios, and staggered time-bridge + bulk combinations.
 */
export function optimizeMultiSupplierSplit(input: {
  readonly currency: CurrencyCode;
  readonly requiredQuantityUnits: Decimal.Value;
  readonly availableInventoryUnits: Decimal.Value;
  readonly dailyConsumptionUnits: Decimal.Value;
  readonly approvalDurationHours: Decimal.Value;
  readonly safetyBufferHours: Decimal.Value;
  readonly downtimeCostPerHour: Decimal.Value;
  readonly suppliers: readonly OptimizableSupplier[];
  readonly onlyEligible?: boolean | undefined;
}): MultiSupplierSplitResult {
  const requiredQty = positive(input.requiredQuantityUnits, "requiredQuantityUnits")
    .toDecimalPlaces(0, Decimal.ROUND_CEIL)
    .toNumber();
  const availableInv = nonNegative(input.availableInventoryUnits, "availableInventoryUnits");
  const dailyBurn = positive(input.dailyConsumptionUnits, "dailyConsumptionUnits");
  const approvalHrs = nonNegative(input.approvalDurationHours, "approvalDurationHours");
  const safetyBufferHrs = nonNegative(input.safetyBufferHours, "safetyBufferHours");
  const downtimeRate = nonNegative(input.downtimeCostPerHour, "downtimeCostPerHour");
  const hourlyBurn = dailyBurn.div(24);
  const onlyEligible = input.onlyEligible ?? true;

  const candidates: NormalizedCandidate[] = [];
  for (const s of input.suppliers) {
    assertSameCurrency(input.currency, s.currency, `supplier ${s.id}`);
    if (onlyEligible && s.eligibilityStatus !== "ELIGIBLE") continue;

    const capRaw =
      s.confirmedCapacityUnits !== null
        ? nonNegative(s.confirmedCapacityUnits, `capacity(${s.id})`).toDecimalPlaces(0, Decimal.ROUND_FLOOR).toNumber()
        : onlyEligible
          ? 0
          : requiredQty;
    if (capRaw <= 0) continue;

    const moq = nonNegative(s.moqUnits ?? 0, `moq(${s.id})`).toDecimalPlaces(0, Decimal.ROUND_CEIL).toNumber();
    const lotSize = Math.max(
      1,
      nonNegative(s.lotSizeUnits ?? 1, `lotSize(${s.id})`).toDecimalPlaces(0, Decimal.ROUND_CEIL).toNumber()
    );
    if (capRaw < moq) continue;

    const basePrice = nonNegative(s.unitPrice, `unitPrice(${s.id})`);
    const freight = nonNegative(s.freightPerUnit ?? 0, `freight(${s.id})`);
    const dutyPct = nonNegative(s.dutyTaxPct ?? 0, `duty(${s.id})`);
    const landedUnit = basePrice.mul(new Decimal(1).plus(dutyPct.div(100))).plus(freight);
    const fixedSetup = roundMoney(
      nonNegative(s.toolingSetupCost ?? 0, "toolingSetupCost")
        .plus(nonNegative(s.fixedExpediteCost ?? 0, "fixedExpediteCost"))
        .plus(nonNegative(s.expeditingCost ?? 0, "expeditingCost"))
    );
    const delivery = nonNegative(s.deliveryHours, `deliveryHours(${s.id})`).plus(
      nonNegative(s.weatherDelayHours ?? 0, `weatherDelayHours(${s.id})`)
    );
    const arrivalHours = delivery.plus(approvalHrs);

    candidates.push({
      id: s.id,
      name: s.name,
      eligibilityStatus: s.eligibilityStatus,
      capacity: capRaw,
      moq,
      lotSize,
      arrivalHours,
      baseUnitPrice: basePrice,
      freightPerUnit: freight,
      dutyTaxPct: dutyPct,
      landedUnitCost: landedUnit,
      fixedSetupCost: fixedSetup,
    });
  }

  if (candidates.length === 0) {
    return {
      currency: input.currency,
      status: "NO_ELIGIBLE_SUPPLIERS",
      requiredQuantityUnits: requiredQty,
      totalAllocatedUnits: 0,
      unfilledShortfallUnits: requiredQty,
      activeSupplierCount: 0,
      totalLandedProcurementCost: new Decimal(0),
      residualDowntimeHours: new Decimal(0),
      residualDowntimeCost: new Decimal(0),
      totalPortfolioOperationalCost: new Decimal(0),
      bestSingleSupplierId: null,
      bestSingleSupplierOperationalCost: null,
      savingsVsBestSingleSupplier: null,
      meetsSafetyBuffer: false,
      allocations: [],
    };
  }

  const scoreAllocationMap = (qtyBySup: Map<string, number>) => {
    let totalUnits = 0;
    let totalLanded = new Decimal(0);
    const shipments: Array<{ arrivalHours: Decimal; units: number }> = [];

    for (const c of candidates) {
      const q = qtyBySup.get(c.id) ?? 0;
      if (q <= 0) continue;
      totalUnits += q;
      const merch = c.baseUnitPrice.mul(q);
      const duty = merch.mul(c.dutyTaxPct.div(100));
      const freight = c.freightPerUnit.mul(q);
      const supTotal = roundMoney(merch.plus(duty).plus(freight).plus(c.fixedSetupCost));
      totalLanded = totalLanded.plus(supTotal);
      shipments.push({ arrivalHours: c.arrivalHours, units: q });
    }

    if (totalUnits <= 0 || totalUnits > requiredQty) return null;

    const sim = simulateMultiArrivalInventory({
      availableInventory: availableInv,
      hourlyBurn,
      safetyBufferHours: safetyBufferHrs,
      shipments,
    });

    // Add unfulfilled shortage downtime penalty when totalUnits < requiredQty
    const unservedUnits = requiredQty - totalUnits;
    const unservedHours = unservedUnits > 0 ? new Decimal(unservedUnits).div(hourlyBurn) : new Decimal(0);
    const totalDowntimeHours = sim.residualDowntimeHours.plus(unservedHours);
    const downtimeCost = roundMoney(totalDowntimeHours.mul(downtimeRate));
    const totalOpCost = roundMoney(totalLanded.plus(downtimeCost));

    return {
      qtyBySup,
      totalUnits,
      totalLanded: roundMoney(totalLanded),
      residualDowntimeHours: sim.residualDowntimeHours,
      downtimeCost,
      totalOpCost,
      meetsSafetyBuffer: sim.meetsSafetyBuffer && unservedUnits === 0,
    };
  };

  type ScoredPlan = NonNullable<ReturnType<typeof scoreAllocationMap>>;
  const evaluatedPlans: ScoredPlan[] = [];

  // 1. Evaluate all single-supplier awards capable of full (or max partial) order
  let bestFullSingle: { id: string; cost: Decimal } | null = null;
  for (const c of candidates) {
    const fullQty = alignDownToLot(requiredQty, c.moq, c.lotSize, c.capacity);
    if (fullQty > 0) {
      const m = new Map<string, number>([[c.id, fullQty]]);
      const scored = scoreAllocationMap(m);
      if (scored) {
        evaluatedPlans.push(scored);
        if (fullQty === requiredQty) {
          if (!bestFullSingle || scored.totalOpCost.lt(bestFullSingle.cost)) {
            bestFullSingle = { id: c.id, cost: scored.totalOpCost };
          }
        }
      }
    }
  }

  // 2. Greedy Cheapest-Landed-Cost Portfolio across N suppliers
  const byCheapest = [...candidates].sort((a, b) => a.landedUnitCost.cmp(b.landedUnitCost));
  {
    const m = new Map<string, number>();
    let rem = requiredQty;
    for (const c of byCheapest) {
      if (rem <= 0) break;
      const take = alignDownToLot(rem, c.moq, c.lotSize, c.capacity);
      if (take > 0) {
        m.set(c.id, take);
        rem -= take;
      }
    }
    const scored = scoreAllocationMap(m);
    if (scored) evaluatedPlans.push(scored);
  }

  // 3. Greedy Fastest-Arrival Portfolio across N suppliers
  const byFastest = [...candidates].sort(
    (a, b) => a.arrivalHours.cmp(b.arrivalHours) || a.landedUnitCost.cmp(b.landedUnitCost)
  );
  {
    const m = new Map<string, number>();
    let rem = requiredQty;
    for (const c of byFastest) {
      if (rem <= 0) break;
      const take = alignDownToLot(rem, c.moq, c.lotSize, c.capacity);
      if (take > 0) {
        m.set(c.id, take);
        rem -= take;
      }
    }
    const scored = scoreAllocationMap(m);
    if (scored) evaluatedPlans.push(scored);
  }

  // 4. Staggered Time-Bridge + Low-Cost Bulk Portfolio for every anchor bulk supplier B
  for (const anchor of byCheapest) {
    const faster = candidates
      .filter((c) => c.id !== anchor.id && c.arrivalHours.lt(anchor.arrivalHours))
      .sort((a, b) => a.landedUnitCost.cmp(b.landedUnitCost) || a.arrivalHours.cmp(b.arrivalHours));

    if (faster.length === 0) continue;

    for (const bufferTarget of [safetyBufferHrs, new Decimal(0)]) {
      const neededBeforeAnchor = Decimal.max(
        0,
        anchor.arrivalHours.plus(bufferTarget).mul(hourlyBurn).minus(availableInv)
      )
        .toDecimalPlaces(0, Decimal.ROUND_CEIL)
        .toNumber();

      if (neededBeforeAnchor <= 0) continue;

      const m = new Map<string, number>();
      let bridgeRem = Math.min(requiredQty, neededBeforeAnchor);
      let totalTaken = 0;

      for (const f of faster) {
        if (bridgeRem <= 0) break;
        const maxAllowed = requiredQty - totalTaken;
        const desired = Math.min(bridgeRem, maxAllowed);
        const take =
          alignUpToLotAndMoq(desired, f.moq, f.lotSize, Math.min(f.capacity, maxAllowed)) ||
          alignDownToLot(maxAllowed, f.moq, f.lotSize, f.capacity);
        if (take > 0) {
          m.set(f.id, take);
          totalTaken += take;
          bridgeRem = Math.max(0, neededBeforeAnchor - totalTaken);
        }
      }

      // Fill remaining balance with cheapest bulk suppliers starting with anchor
      let remOrder = requiredQty - totalTaken;
      const bulkOrder = [anchor, ...byCheapest.filter((c) => c.id !== anchor.id && !m.has(c.id))];
      for (const b of bulkOrder) {
        if (remOrder <= 0) break;
        const take = alignDownToLot(remOrder, b.moq, b.lotSize, b.capacity);
        if (take > 0) {
          m.set(b.id, take);
          remOrder -= take;
          totalTaken += take;
        }
      }

      const scored = scoreAllocationMap(m);
      if (scored) evaluatedPlans.push(scored);
    }
  }

  evaluatedPlans.sort((a, b) => {
    if (b.totalUnits !== a.totalUnits) return b.totalUnits - a.totalUnits;
    const costCmp = a.totalOpCost.cmp(b.totalOpCost);
    if (costCmp !== 0) return costCmp;
    return a.residualDowntimeHours.cmp(b.residualDowntimeHours);
  });

  const winner = evaluatedPlans[0];
  if (!winner) {
    throw new DomainError("SPLIT_SOLVER_EMPTY", "No feasible supplier allocation could be constructed.");
  }

  const activeAllocs: SupplierSplitAllocation[] = [];
  const sortedWinnerSups = candidates
    .map((c) => ({ c, units: winner.qtyBySup.get(c.id) ?? 0 }))
    .filter((entry) => entry.units > 0)
    .sort((a, b) => a.c.arrivalHours.cmp(b.c.arrivalHours));

  sortedWinnerSups.forEach(({ c, units }, idx) => {
    const merch = roundMoney(c.baseUnitPrice.mul(units));
    const duty = roundMoney(c.baseUnitPrice.mul(units).mul(c.dutyTaxPct.div(100)));
    const freight = roundMoney(c.freightPerUnit.mul(units));
    const totalSup = roundMoney(merch.plus(duty).plus(freight).plus(c.fixedSetupCost));
    const sharePct = new Decimal(units)
      .div(winner.totalUnits)
      .mul(100)
      .toDecimalPlaces(1, Decimal.ROUND_HALF_UP);

    const role: SupplierSplitAllocation["role"] =
      sortedWinnerSups.length > 1 && idx === 0
        ? "FAST_BRIDGE"
        : idx <= 1
          ? "PRIMARY_BULK"
          : "SECONDARY_CAPACITY";

    activeAllocs.push({
      supplierId: c.id,
      supplierName: c.name,
      eligibilityStatus: c.eligibilityStatus,
      allocatedUnits: units,
      sharePct,
      arrivalHours: c.arrivalHours,
      baseUnitPrice: roundMoney(c.baseUnitPrice),
      landedUnitCost: roundMoney(c.landedUnitCost),
      baseMerchandiseCost: merch,
      dutyTaxCost: duty,
      freightCost: freight,
      fixedSetupCost: c.fixedSetupCost,
      totalSupplierLandedCost: totalSup,
      role,
    });
  });

  const shortfall = Math.max(0, requiredQty - winner.totalUnits);
  const status: MultiSupplierSplitResult["status"] =
    shortfall > 0
      ? "PARTIAL_CAPACITY_SHORTFALL"
      : activeAllocs.length > 1
        ? "OPTIMAL_MULTI_SUPPLIER_SPLIT"
        : "OPTIMAL_SINGLE_SUPPLIER";

  const savingsVsSingle =
    bestFullSingle && shortfall === 0
      ? roundMoney(bestFullSingle.cost.minus(winner.totalOpCost))
      : null;

  return {
    currency: input.currency,
    status,
    requiredQuantityUnits: requiredQty,
    totalAllocatedUnits: winner.totalUnits,
    unfilledShortfallUnits: shortfall,
    activeSupplierCount: activeAllocs.length,
    totalLandedProcurementCost: winner.totalLanded,
    residualDowntimeHours: winner.residualDowntimeHours,
    residualDowntimeCost: winner.downtimeCost,
    totalPortfolioOperationalCost: winner.totalOpCost,
    bestSingleSupplierId: bestFullSingle?.id ?? null,
    bestSingleSupplierOperationalCost: bestFullSingle?.cost ?? null,
    savingsVsBestSingleSupplier: savingsVsSingle,
    meetsSafetyBuffer: winner.meetsSafetyBuffer,
    allocations: activeAllocs,
  };
}
