import { Decimal, nonNegative, positive, roundMoney } from "./money.js";
import { DomainError, type CurrencyCode } from "./types.js";

export type SkuPriorityOverride = "CRITICAL" | "STANDARD";

export interface BomSkuLine {
  readonly skuId: string;
  readonly skuName: string;
  readonly componentsPerSku: Decimal.Value;
  readonly dailyDemandSkus: Decimal.Value;
  readonly contributionMarginPerSku: Decimal.Value;
  readonly revenuePerSku: Decimal.Value;
  readonly contractPenaltyPerUnservedSku: Decimal.Value;
  readonly priorityOverride?: SkuPriorityOverride | undefined;
}

export interface BomSkuAllocation {
  readonly skuId: string;
  readonly skuName: string;
  readonly priorityOverride: SkuPriorityOverride;
  readonly componentsPerSku: number;
  readonly dailyDemandSkus: number;
  readonly horizonDemandSkus: number;
  readonly allocatedSkus: number;
  readonly unservedSkus: number;
  readonly allocatedComponents: number;
  readonly fillRatePct: Decimal;
  readonly economicYieldPerComponent: Decimal;
  readonly protectedMargin: Decimal;
  readonly protectedRevenue: Decimal;
  readonly unservedPenalty: Decimal;
  readonly action: "FULL_RATE" | "THROTTLE" | "PAUSE_LINE";
}

export interface BomBlastRadiusResult {
  readonly currency: CurrencyCode;
  readonly availableComponentUnits: number;
  readonly planningHorizonHours: Decimal;
  readonly unrationedDailyComponentBurn: Decimal;
  readonly unrationedRunwayHours: Decimal;
  readonly topPriorityDailyComponentBurn: Decimal;
  readonly topPriorityOnlyRunwayHours: Decimal;
  readonly runwayExtensionHours: Decimal;
  readonly totalHorizonComponentDemand: number;
  readonly totalAllocatedComponents: number;
  readonly unusedComponentUnits: number;
  readonly totalProtectedMargin: Decimal;
  readonly totalProtectedRevenue: Decimal;
  readonly totalUnservedPenalty: Decimal;
  readonly netEconomicGainVsUniformCut: Decimal;
  readonly allocations: readonly BomSkuAllocation[];
}

export function parseBomCsv(csvText: string): BomSkuLine[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));

  if (lines.length < 2) {
    throw new DomainError("INVALID_BOM_CSV", "BOM CSV must include a header row and at least one SKU row.");
  }

  const headers = (lines[0] ?? "").split(",").map((h) => h.trim().toLowerCase());
  const idx = (names: string[]) => headers.findIndex((h) => names.includes(h));

  const skuIdIdx = idx(["skuid", "sku_id", "sku"]);
  const skuNameIdx = idx(["skuname", "sku_name", "name", "description"]);
  const compIdx = idx(["componentspersku", "components_per_sku", "qty_per_sku", "bom_qty"]);
  const demandIdx = idx(["dailydemandskus", "daily_demand_skus", "daily_demand"]);
  const marginIdx = idx(["contributionmarginpersku", "contribution_margin_per_sku", "margin_per_sku", "margin"]);
  const revIdx = idx(["revenuepersku", "revenue_per_sku", "price", "revenue"]);
  const penIdx = idx(["contractpenaltyperunservedsku", "penalty_per_sku", "penalty"]);
  const prioIdx = idx(["priorityoverride", "priority"]);

  if (skuIdIdx < 0 || compIdx < 0 || demandIdx < 0 || marginIdx < 0) {
    throw new DomainError(
      "INVALID_BOM_CSV_COLUMNS",
      "BOM CSV requires columns: skuId, componentsPerSku, dailyDemandSkus, contributionMarginPerSku."
    );
  }

  const out: BomSkuLine[] = [];
  for (let i = 1; i < lines.length; i++) {
    const row = (lines[i] ?? "").split(",").map((c) => c.trim().replace(/^["']|["']$/g, ""));
    const skuId = row[skuIdIdx] ?? "";
    if (!skuId) {
      throw new DomainError("INVALID_BOM_ROW", `Missing skuId on CSV line ${i + 1}.`);
    }
    const skuName = (skuNameIdx >= 0 ? row[skuNameIdx] : undefined) || skuId;
    const componentsPerSku = Number(row[compIdx]);
    const dailyDemandSkus = Number(row[demandIdx]);
    const contributionMarginPerSku = Number(row[marginIdx]);
    const revenuePerSku = revIdx >= 0 && row[revIdx] !== undefined && row[revIdx] !== "" ? Number(row[revIdx]) : contributionMarginPerSku;
    const contractPenaltyPerUnservedSku =
      penIdx >= 0 && row[penIdx] !== undefined && row[penIdx] !== "" ? Number(row[penIdx]) : 0;
    const rawPrio = (prioIdx >= 0 ? row[prioIdx] : "STANDARD")?.toUpperCase();
    const priorityOverride: SkuPriorityOverride = rawPrio === "CRITICAL" ? "CRITICAL" : "STANDARD";

    out.push({
      skuId,
      skuName,
      componentsPerSku,
      dailyDemandSkus,
      contributionMarginPerSku,
      revenuePerSku,
      contractPenaltyPerUnservedSku,
      priorityOverride,
    });
  }
  return out;
}

/**
 * Deterministic Decimal.js Multi-SKU BOM Blast-Radius & Line Rationing Engine.
 * Ranks SKUs by CRITICAL priority first, then marginal economic loss avoided per scarce component.
 */
export function evaluateBomBlastRadius(input: {
  readonly currency: CurrencyCode;
  readonly availableComponentUnits: Decimal.Value;
  readonly planningHorizonHours: Decimal.Value;
  readonly skus: readonly BomSkuLine[];
}): BomBlastRadiusResult {
  const available = nonNegative(input.availableComponentUnits, "availableComponentUnits")
    .toDecimalPlaces(0, Decimal.ROUND_FLOOR);
  const horizonHours = positive(input.planningHorizonHours, "planningHorizonHours");

  if (input.skus.length === 0) {
    throw new DomainError("EMPTY_BOM", "At least one BOM SKU line is required.");
  }

  const horizonDays = horizonHours.div(24);
  const seenIds = new Set<string>();

  const normalized = input.skus.map((s) => {
    const id = s.skuId.trim();
    if (!id) throw new DomainError("INVALID_SKU_ID", "SKU ID cannot be empty.");
    if (seenIds.has(id)) throw new DomainError("DUPLICATE_SKU_ID", `Duplicate SKU ID "${id}" in BOM.`);
    seenIds.add(id);

    const comps = positive(s.componentsPerSku, `componentsPerSku(${id})`);
    const dailySkus = positive(s.dailyDemandSkus, `dailyDemandSkus(${id})`);
    const margin = nonNegative(s.contributionMarginPerSku, `contributionMarginPerSku(${id})`);
    const revenue = nonNegative(s.revenuePerSku, `revenuePerSku(${id})`);
    const penalty = nonNegative(s.contractPenaltyPerUnservedSku, `contractPenaltyPerUnservedSku(${id})`);
    const priorityOverride: SkuPriorityOverride = s.priorityOverride === "CRITICAL" ? "CRITICAL" : "STANDARD";

    const horizonDemandSkus = dailySkus.mul(horizonDays).toDecimalPlaces(0, Decimal.ROUND_FLOOR);
    const dailyCompNeed = dailySkus.mul(comps);
    const horizonCompNeed = horizonDemandSkus.mul(comps);
    const yieldPerComp = margin.plus(penalty).div(comps);

    return {
      skuId: id,
      skuName: s.skuName.trim() || id,
      priorityOverride,
      comps,
      dailySkus,
      horizonDemandSkus,
      dailyCompNeed,
      horizonCompNeed,
      margin,
      revenue,
      penalty,
      yieldPerComp,
    };
  });

  const unrationedDailyBurn = normalized.reduce((acc, s) => acc.plus(s.dailyCompNeed), new Decimal(0));
  const unrationedHourlyBurn = unrationedDailyBurn.div(24);
  const unrationedRunwayHours = available.div(unrationedHourlyBurn);

  const sorted = [...normalized].sort((a, b) => {
    if (a.priorityOverride !== b.priorityOverride) {
      return a.priorityOverride === "CRITICAL" ? -1 : 1;
    }
    const cmp = b.yieldPerComp.cmp(a.yieldPerComp);
    if (cmp !== 0) return cmp;
    return a.skuId.localeCompare(b.skuId);
  });

  let remaining = available;
  let totalProtectedMargin = new Decimal(0);
  let totalProtectedRevenue = new Decimal(0);
  let totalUnservedPenalty = new Decimal(0);
  let totalHorizonComponentDemand = new Decimal(0);
  let totalAllocatedComponents = new Decimal(0);

  const allocations: BomSkuAllocation[] = [];

  for (const item of sorted) {
    totalHorizonComponentDemand = totalHorizonComponentDemand.plus(item.horizonCompNeed);
    const maxBuildable = remaining.div(item.comps).toDecimalPlaces(0, Decimal.ROUND_FLOOR);
    const allocSkus = Decimal.min(item.horizonDemandSkus, maxBuildable);
    const allocComps = allocSkus.mul(item.comps).toDecimalPlaces(0, Decimal.ROUND_CEIL);
    remaining = Decimal.max(0, remaining.minus(allocComps));
    totalAllocatedComponents = totalAllocatedComponents.plus(allocComps);

    const unserved = item.horizonDemandSkus.minus(allocSkus);
    const pMargin = roundMoney(allocSkus.mul(item.margin));
    const pRev = roundMoney(allocSkus.mul(item.revenue));
    const uPen = roundMoney(unserved.mul(item.penalty));

    totalProtectedMargin = totalProtectedMargin.plus(pMargin);
    totalProtectedRevenue = totalProtectedRevenue.plus(pRev);
    totalUnservedPenalty = totalUnservedPenalty.plus(uPen);

    const fillRatePct = item.horizonDemandSkus.gt(0)
      ? allocSkus.div(item.horizonDemandSkus).mul(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP)
      : new Decimal(100);

    const action: BomSkuAllocation["action"] =
      allocSkus.gte(item.horizonDemandSkus)
        ? "FULL_RATE"
        : allocSkus.gt(0)
          ? "THROTTLE"
          : "PAUSE_LINE";

    allocations.push({
      skuId: item.skuId,
      skuName: item.skuName,
      priorityOverride: item.priorityOverride,
      componentsPerSku: item.comps.toNumber(),
      dailyDemandSkus: item.dailySkus.toNumber(),
      horizonDemandSkus: item.horizonDemandSkus.toNumber(),
      allocatedSkus: allocSkus.toNumber(),
      unservedSkus: unserved.toNumber(),
      allocatedComponents: allocComps.toNumber(),
      fillRatePct,
      economicYieldPerComponent: roundMoney(item.yieldPerComp),
      protectedMargin: pMargin,
      protectedRevenue: pRev,
      unservedPenalty: uPen,
      action,
    });
  }

  // Compare against naive uniform proportional throttling across all SKUs
  const fillRatio = totalHorizonComponentDemand.gt(0)
    ? Decimal.min(1, available.div(totalHorizonComponentDemand))
    : new Decimal(1);

  let uniformNetValue = new Decimal(0);
  for (const item of sorted) {
    const uniformSkus = item.horizonDemandSkus.mul(fillRatio).toDecimalPlaces(0, Decimal.ROUND_FLOOR);
    const uniformUnserved = item.horizonDemandSkus.minus(uniformSkus);
    uniformNetValue = uniformNetValue
      .plus(uniformSkus.mul(item.margin))
      .minus(uniformUnserved.mul(item.penalty));
  }
  const optimalNetValue = totalProtectedMargin.minus(totalUnservedPenalty);
  const netEconomicGainVsUniformCut = roundMoney(optimalNetValue.minus(uniformNetValue));

  // Top-priority line preservation runway (all CRITICAL SKUs, or rank-1 highest-yield SKU)
  const criticalLines = sorted.filter((s) => s.priorityOverride === "CRITICAL");
  const topLines = criticalLines.length > 0 ? criticalLines : sorted.slice(0, 1);
  const topPriorityDailyBurn = topLines.reduce((acc, s) => acc.plus(s.dailyCompNeed), new Decimal(0));
  const topPriorityOnlyRunwayHours = available.div(topPriorityDailyBurn.div(24));
  const runwayExtensionHours = Decimal.max(0, topPriorityOnlyRunwayHours.minus(unrationedRunwayHours));

  return {
    currency: input.currency,
    availableComponentUnits: available.toNumber(),
    planningHorizonHours: horizonHours,
    unrationedDailyComponentBurn: unrationedDailyBurn,
    unrationedRunwayHours,
    topPriorityDailyComponentBurn: topPriorityDailyBurn,
    topPriorityOnlyRunwayHours,
    runwayExtensionHours,
    totalHorizonComponentDemand: totalHorizonComponentDemand.toNumber(),
    totalAllocatedComponents: totalAllocatedComponents.toNumber(),
    unusedComponentUnits: remaining.toNumber(),
    totalProtectedMargin: roundMoney(totalProtectedMargin),
    totalProtectedRevenue: roundMoney(totalProtectedRevenue),
    totalUnservedPenalty: roundMoney(totalUnservedPenalty),
    netEconomicGainVsUniformCut,
    allocations,
  };
}
