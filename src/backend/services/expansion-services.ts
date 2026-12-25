import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import { extractEvidenceOffline } from "../../ai/offline-adapter.js";
import { PROMPT_VERSION } from "../../ai/prompts.js";
import {
  evaluateBomBlastRadius,
  parseBomCsv,
  type BomSkuLine,
} from "../../domain/bom-rationing.js";
import { evaluateAllSuppliers } from "../../domain/eligibility.js";
import { Decimal, formatMoney } from "../../domain/money.js";
import {
  optimizeMultiSupplierSplit,
  type OptimizableSupplier,
} from "../../domain/multi-supplier-optimizer.js";
import { computeSupplierQuoteGuardrails } from "../../domain/quote-guardrails.js";
import { toDomainActor, type AuthenticatedSession } from "../auth.js";
import { getConfig } from "../config.js";
import { ApiError } from "../errors.js";
import {
  MongoRepository,
  type CaseDocument,
  type StoredBomSku,
  type StoredEvidence,
  type StoredQuoteToken,
} from "../repositories.js";
import { evaluateCaseCorridors } from "./corridor-service.js";
import { computeCaseAnalysis } from "./decision-service.js";
import { extractWithReliableGeminiCache } from "./extraction-cache-service.js";

function serializeBomResult(
  caseId: string,
  componentId: string,
  source: "CONFIGURED_CASE_BOM" | "DERIVED_INVENTORY_BASELINE",
  skus: readonly StoredBomSku[],
  res: ReturnType<typeof evaluateBomBlastRadius>
) {
  return {
    caseId,
    componentId,
    source,
    currency: res.currency,
    availableComponentUnits: res.availableComponentUnits,
    planningHorizonHours: res.planningHorizonHours.toString(),
    unrationedDailyComponentBurn: res.unrationedDailyComponentBurn.toString(),
    unrationedRunwayHours: res.unrationedRunwayHours.toFixed(1),
    topPriorityDailyComponentBurn: res.topPriorityDailyComponentBurn.toString(),
    topPriorityOnlyRunwayHours: res.topPriorityOnlyRunwayHours.toFixed(1),
    runwayExtensionHours: res.runwayExtensionHours.toFixed(1),
    totalHorizonComponentDemand: res.totalHorizonComponentDemand,
    totalAllocatedComponents: res.totalAllocatedComponents,
    unusedComponentUnits: res.unusedComponentUnits,
    totalProtectedMargin: formatMoney(res.totalProtectedMargin),
    totalProtectedRevenue: formatMoney(res.totalProtectedRevenue),
    totalUnservedPenalty: formatMoney(res.totalUnservedPenalty),
    netEconomicGainVsUniformCut: formatMoney(res.netEconomicGainVsUniformCut),
    skus,
    allocations: res.allocations.map((a) => ({
      skuId: a.skuId,
      skuName: a.skuName,
      priorityOverride: a.priorityOverride,
      componentsPerSku: a.componentsPerSku,
      dailyDemandSkus: a.dailyDemandSkus,
      horizonDemandSkus: a.horizonDemandSkus,
      allocatedSkus: a.allocatedSkus,
      unservedSkus: a.unservedSkus,
      allocatedComponents: a.allocatedComponents,
      fillRatePct: a.fillRatePct.toFixed(1),
      economicYieldPerComponent: formatMoney(a.economicYieldPerComponent),
      protectedMargin: formatMoney(a.protectedMargin),
      protectedRevenue: formatMoney(a.protectedRevenue),
      unservedPenalty: formatMoney(a.unservedPenalty),
      action: a.action,
    })),
  };
}

function buildDerivedBaselineSkus(caseDoc: CaseDocument): StoredBomSku[] {
  const inv = caseDoc.inventory;
  const rev = Number(inv.revenueExposurePerUnit);
  const margin = Math.max(100, Math.round(rev * 0.35));
  return [
    {
      skuId: `${inv.componentId}-PRIMARY`,
      skuName: `${caseDoc.title.slice(0, 48)} — Primary Line`,
      componentsPerSku: 1,
      dailyDemandSkus: Number(inv.dailyConsumptionUnits),
      contributionMarginPerSku: margin,
      revenuePerSku: rev,
      contractPenaltyPerUnservedSku: Math.round(Number(inv.downtimeCostPerHour) * 0.05),
      priorityOverride: "CRITICAL",
    },
  ];
}

export async function getCaseBomBlastRadius(
  db: Db,
  session: AuthenticatedSession,
  caseId: string,
  planningHorizonHours?: number
) {
  const repo = new MongoRepository(db);
  const c = await repo.getCase(session.orgId, caseId);
  const hasConfigured = Boolean(c.bomSkus && c.bomSkus.length > 0);
  const skus: readonly StoredBomSku[] = hasConfigured ? (c.bomSkus as readonly StoredBomSku[]) : buildDerivedBaselineSkus(c);
  const defaultHorizon = Math.max(
    24,
    Math.round((Number(c.inventory.requiredQuantityUnits) / Number(c.inventory.dailyConsumptionUnits)) * 24)
  );
  const horizon = planningHorizonHours ?? defaultHorizon;

  const evaluated = evaluateBomBlastRadius({
    currency: c.inventory.currency,
    availableComponentUnits: c.inventory.availableInventoryUnits,
    planningHorizonHours: horizon,
    skus,
  });

  return serializeBomResult(
    c.caseId,
    c.inventory.componentId,
    hasConfigured ? "CONFIGURED_CASE_BOM" : "DERIVED_INVENTORY_BASELINE",
    skus,
    evaluated
  );
}

export async function updateCaseBom(
  db: Db,
  session: AuthenticatedSession,
  caseId: string,
  input: {
    skus?: readonly StoredBomSku[] | undefined;
    csvContent?: string | undefined;
    planningHorizonHours?: number | undefined;
  }
) {
  const repo = new MongoRepository(db);
  const c = await repo.getCase(session.orgId, caseId);

  let parsedSkus: StoredBomSku[];
  if (input.csvContent && input.csvContent.trim().length > 0) {
    let fromCsv: BomSkuLine[];
    try {
      fromCsv = parseBomCsv(input.csvContent);
    } catch (err) {
      throw new ApiError(400, "INVALID_BOM_CSV", err instanceof Error ? err.message : "Invalid BOM CSV.");
    }
    parsedSkus = fromCsv.map((s) => ({
      skuId: s.skuId,
      skuName: s.skuName,
      componentsPerSku: Number(s.componentsPerSku),
      dailyDemandSkus: Number(s.dailyDemandSkus),
      contributionMarginPerSku: Number(s.contributionMarginPerSku),
      revenuePerSku: Number(s.revenuePerSku),
      contractPenaltyPerUnservedSku: Number(s.contractPenaltyPerUnservedSku),
      priorityOverride: s.priorityOverride === "CRITICAL" ? "CRITICAL" : "STANDARD",
    }));
  } else if (input.skus && input.skus.length > 0) {
    parsedSkus = [...input.skus];
  } else {
    throw new ApiError(400, "MISSING_BOM_PAYLOAD", "Provide either skus[] or csvContent.");
  }

  const defaultHorizon = Math.max(
    24,
    Math.round((Number(c.inventory.requiredQuantityUnits) / Number(c.inventory.dailyConsumptionUnits)) * 24)
  );
  const horizon = input.planningHorizonHours ?? defaultHorizon;

  let evaluated: ReturnType<typeof evaluateBomBlastRadius>;
  try {
    evaluated = evaluateBomBlastRadius({
      currency: c.inventory.currency,
      availableComponentUnits: c.inventory.availableInventoryUnits,
      planningHorizonHours: horizon,
      skus: parsedSkus,
    });
  } catch (err) {
    throw new ApiError(422, "BOM_VALIDATION_FAILED", err instanceof Error ? err.message : "Invalid BOM parameters.");
  }

  const now = new Date().toISOString();
  await db.collection("recovery_cases").updateOne(
    { orgId: session.orgId, caseId: c.caseId },
    { $set: { bomSkus: parsedSkus, updatedAtIso: now } }
  );

  await repo.appendAuditEvents([
    {
      orgId: session.orgId,
      eventId: `EVT-${c.caseId}-BOM-${randomUUID().slice(0, 6)}`,
      caseId: c.caseId,
      timestampIso: now,
      actorId: session.userId,
      actorRole: toDomainActor(session).role,
      action: "BOM_RATIONING_UPDATED",
      fromState: c.state,
      toState: c.state,
      version: c.version,
      evidenceIds: [],
      reason: `Updated multi-SKU BOM (${parsedSkus.length} SKU lines; protected margin ${formatMoney(evaluated.totalProtectedMargin)} ${c.inventory.currency})`,
    },
  ]);

  return serializeBomResult(
    c.caseId,
    c.inventory.componentId,
    "CONFIGURED_CASE_BOM",
    parsedSkus,
    evaluated
  );
}

export async function computeCaseMultiSupplierPlan(
  db: Db,
  session: AuthenticatedSession,
  caseId: string,
  opts?: {
    onlyEligible?: boolean | undefined;
    includeCorridorWeatherDelay?: boolean | undefined;
  }
) {
  const repo = new MongoRepository(db);
  const [c, suppliers] = await Promise.all([
    repo.getCase(session.orgId, caseId),
    repo.listSuppliers(session.orgId, caseId),
  ]);

  const elig = evaluateAllSuppliers(
    suppliers,
    c.inventory.requiredQuantityUnits,
    c.inventory.currency
  );

  const weatherDelays = new Map<string, number>();
  if (opts?.includeCorridorWeatherDelay) {
    const corr = await evaluateCaseCorridors(db, session, caseId);
    for (const item of corr.corridors) {
      weatherDelays.set(item.supplierId, Number(item.weatherDelayHours));
    }
  }

  // Note: For split-award optimization across capacity-constrained suppliers, a supplier whose ONLY
  // single-vendor blocker is partial capacity (< full requiredQuantityUnits) IS eligible for a partial split award
  // when priceStatus === "CONFIRMED", qualityCertStatus === "VERIFIED", and evidenceStatus === "VERIFIED"!
  const optimizable: OptimizableSupplier[] = suppliers.map((s) => {
    const baseElig = elig.results.find((r) => r.supplierId === s.id)?.status ?? "BLOCKED";
    const isVerifiedPartialCandidate =
      s.confirmedCapacityUnits !== null &&
      Number(s.confirmedCapacityUnits) > 0 &&
      s.priceStatus === "CONFIRMED" &&
      s.qualityCertStatus === "VERIFIED" &&
      s.evidenceStatus === "VERIFIED" &&
      !s.freshnessExpired;
    const effectiveElig = baseElig === "ELIGIBLE" || isVerifiedPartialCandidate ? "ELIGIBLE" : baseElig;

    return {
      id: s.id,
      name: s.name,
      currency: s.currency,
      unitPrice: s.unitPrice,
      deliveryHours: s.deliveryHours,
      weatherDelayHours: weatherDelays.get(s.id) ?? 0,
      confirmedCapacityUnits: s.confirmedCapacityUnits,
      moqUnits: s.moqUnits ?? 0,
      lotSizeUnits: s.lotSizeUnits ?? 1,
      toolingSetupCost: s.toolingSetupCost ?? 0,
      freightPerUnit: s.freightPerUnit ?? 0,
      dutyTaxPct: s.dutyTaxPct ?? 0,
      expeditingCost: s.expeditingCost ?? 0,
      fixedExpediteCost: s.fixedExpediteCost ?? 0,
      eligibilityStatus: effectiveElig,
    };
  });

  const onlyEligible = opts?.onlyEligible ?? true;
  const plan = optimizeMultiSupplierSplit({
    currency: c.inventory.currency,
    requiredQuantityUnits: c.inventory.requiredQuantityUnits,
    availableInventoryUnits: c.inventory.availableInventoryUnits,
    dailyConsumptionUnits: c.inventory.dailyConsumptionUnits,
    approvalDurationHours: c.inventory.approvalDurationHours,
    safetyBufferHours: c.inventory.safetyBufferHours,
    downtimeCostPerHour: c.inventory.downtimeCostPerHour,
    suppliers: optimizable,
    onlyEligible,
  });

  return {
    caseId: c.caseId,
    componentId: c.inventory.componentId,
    currency: plan.currency,
    onlyEligible,
    includeCorridorWeatherDelay: Boolean(opts?.includeCorridorWeatherDelay),
    status: plan.status,
    requiredQuantityUnits: plan.requiredQuantityUnits,
    totalAllocatedUnits: plan.totalAllocatedUnits,
    unfilledShortfallUnits: plan.unfilledShortfallUnits,
    activeSupplierCount: plan.activeSupplierCount,
    totalLandedProcurementCost: formatMoney(plan.totalLandedProcurementCost),
    residualDowntimeHours: plan.residualDowntimeHours.toFixed(1),
    residualDowntimeCost: formatMoney(plan.residualDowntimeCost),
    totalPortfolioOperationalCost: formatMoney(plan.totalPortfolioOperationalCost),
    bestSingleSupplierId: plan.bestSingleSupplierId,
    bestSingleSupplierOperationalCost: plan.bestSingleSupplierOperationalCost
      ? formatMoney(plan.bestSingleSupplierOperationalCost)
      : null,
    savingsVsBestSingleSupplier: plan.savingsVsBestSingleSupplier
      ? formatMoney(plan.savingsVsBestSingleSupplier)
      : null,
    meetsSafetyBuffer: plan.meetsSafetyBuffer,
    allocations: plan.allocations.map((a) => ({
      supplierId: a.supplierId,
      supplierName: a.supplierName,
      eligibilityStatus: a.eligibilityStatus,
      allocatedUnits: a.allocatedUnits,
      sharePct: a.sharePct.toFixed(1),
      arrivalHours: a.arrivalHours.toFixed(1),
      baseUnitPrice: formatMoney(a.baseUnitPrice),
      landedUnitCost: formatMoney(a.landedUnitCost),
      baseMerchandiseCost: formatMoney(a.baseMerchandiseCost),
      dutyTaxCost: formatMoney(a.dutyTaxCost),
      freightCost: formatMoney(a.freightCost),
      fixedSetupCost: formatMoney(a.fixedSetupCost),
      totalSupplierLandedCost: formatMoney(a.totalSupplierLandedCost),
      role: a.role,
    })),
  };
}

function hashQuoteToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export async function createSupplierQuoteLink(
  db: Db,
  session: AuthenticatedSession,
  caseId: string,
  input: { supplierId: string; expiresInHours?: number | undefined }
) {
  const repo = new MongoRepository(db);
  const [c, sup, computed] = await Promise.all([
    repo.getCase(session.orgId, caseId),
    repo.getSupplier(session.orgId, caseId, input.supplierId),
    computeCaseAnalysis(db, session, caseId),
  ]);

  const rawToken = `sqt_${randomBytes(24).toString("hex")}`;
  const tokenHash = hashQuoteToken(rawToken);
  const now = new Date();
  const expiresHours = input.expiresInHours ?? 24;
  const expiresAtIso = new Date(now.getTime() + expiresHours * 3_600_000).toISOString();

  const baselineLoss = Number(
    computed.analysisResult.voi.baselineLoss ??
      new Decimal(c.inventory.requiredQuantityUnits).mul(sup.unitPrice).toFixed(2)
  );

  const guardrails = computeSupplierQuoteGuardrails({
    currency: c.inventory.currency,
    requiredQuantityUnits: c.inventory.requiredQuantityUnits,
    availableInventoryUnits: c.inventory.availableInventoryUnits,
    dailyConsumptionUnits: c.inventory.dailyConsumptionUnits,
    approvalDurationHours: c.inventory.approvalDurationHours,
    safetyBufferHours: c.inventory.safetyBufferHours,
    downtimeCostPerHour: c.inventory.downtimeCostPerHour,
    baselineTotalLoss: baselineLoss,
    candidateDeliveryHours: sup.deliveryHours,
  });

  const doc: StoredQuoteToken = {
    orgId: session.orgId,
    caseId: c.caseId,
    supplierId: sup.id,
    supplierName: sup.name,
    componentId: c.inventory.componentId,
    requiredQuantityUnits: Number(c.inventory.requiredQuantityUnits),
    currency: c.inventory.currency,
    tokenHash,
    tokenPreview: `${rawToken.slice(0, 10)}...${rawToken.slice(-4)}`,
    status: "OPEN",
    createdByUserId: session.userId,
    createdAtIso: now.toISOString(),
    expiresAtIso,
  };

  await repo.createQuoteToken(doc);
  await repo.appendAuditEvents([
    {
      orgId: session.orgId,
      eventId: `EVT-${c.caseId}-SQT-${randomUUID().slice(0, 6)}`,
      caseId: c.caseId,
      timestampIso: doc.createdAtIso,
      actorId: session.userId,
      actorRole: toDomainActor(session).role,
      action: "SUPPLIER_QUOTE_PORTAL_ISSUED",
      fromState: c.state,
      toState: c.state,
      version: c.version,
      evidenceIds: [],
      reason: `Issued live supplier counter-quote portal token (${doc.tokenPreview}) for ${sup.name} (${sup.id})`,
    },
  ]);

  return {
    token: rawToken,
    portalPath: `/supplier-quote/${rawToken}`,
    tokenPreview: doc.tokenPreview,
    supplierId: sup.id,
    supplierName: sup.name,
    expiresAtIso,
    buyerInternalGuardrails: {
      maxWalkAwayUnitPrice: formatMoney(guardrails.maxWalkAwayUnitPrice),
      maxSafeDeliveryHours: guardrails.maxSafeDeliveryHours.toFixed(1),
      baselineTotalLoss: formatMoney(baselineLoss),
    },
  };
}

export async function listSupplierQuoteLinks(
  db: Db,
  session: AuthenticatedSession,
  caseId: string
) {
  const repo = new MongoRepository(db);
  const [c, suppliers, tokens, computed] = await Promise.all([
    repo.getCase(session.orgId, caseId),
    repo.listSuppliers(session.orgId, caseId),
    repo.listQuoteTokensForCase(session.orgId, caseId),
    computeCaseAnalysis(db, session, caseId),
  ]);

  const defaultPrice = suppliers[0]?.unitPrice ?? 500;
  const baselineLoss = Number(
    computed.analysisResult.voi.baselineLoss ??
      new Decimal(c.inventory.requiredQuantityUnits).mul(defaultPrice).toFixed(2)
  );

  return tokens.map((t) => {
    const sup = suppliers.find((s) => s.id === t.supplierId);
    const candidateHrs = t.submittedQuote?.deliveryHours ?? Number(sup?.deliveryHours ?? 72);
    const g = computeSupplierQuoteGuardrails({
      currency: c.inventory.currency,
      requiredQuantityUnits: c.inventory.requiredQuantityUnits,
      availableInventoryUnits: c.inventory.availableInventoryUnits,
      dailyConsumptionUnits: c.inventory.dailyConsumptionUnits,
      approvalDurationHours: c.inventory.approvalDurationHours,
      safetyBufferHours: c.inventory.safetyBufferHours,
      downtimeCostPerHour: c.inventory.downtimeCostPerHour,
      baselineTotalLoss: baselineLoss,
      candidateDeliveryHours: candidateHrs,
      quotedUnitPrice: t.submittedQuote?.unitPrice ?? null,
      quotedCapacityUnits: t.submittedQuote?.confirmedCapacityUnits ?? null,
    });

    return {
      tokenPreview: t.tokenPreview,
      supplierId: t.supplierId,
      supplierName: t.supplierName,
      componentId: t.componentId,
      status: t.status,
      createdAtIso: t.createdAtIso,
      expiresAtIso: t.expiresAtIso,
      submittedAtIso: t.submittedAtIso ?? null,
      submittedQuote: t.submittedQuote ?? null,
      buyerGuardrails: {
        maxWalkAwayUnitPrice: formatMoney(g.maxWalkAwayUnitPrice),
        maxSafeDeliveryHours: g.maxSafeDeliveryHours.toFixed(1),
        evaluationStatus: g.evaluationStatus,
        projectedSavingsVsBaseline: g.projectedSavingsVsBaseline
          ? formatMoney(g.projectedSavingsVsBaseline)
          : null,
      },
    };
  });
}

export async function getPublicSupplierQuoteContext(db: Db, rawToken: string) {
  if (!rawToken.startsWith("sqt_") || rawToken.length < 20) {
    throw new ApiError(404, "QUOTE_TOKEN_NOT_FOUND", "Supplier quote link is invalid.");
  }
  const repo = new MongoRepository(db);
  const doc = await repo.getQuoteTokenByHash(hashQuoteToken(rawToken));
  if (!doc) {
    throw new ApiError(404, "QUOTE_TOKEN_NOT_FOUND", "Supplier quote link was not found.");
  }
  if (doc.status === "REVOKED" || Date.parse(doc.expiresAtIso) <= Date.now()) {
    throw new ApiError(410, "QUOTE_TOKEN_EXPIRED", "This supplier quote link has expired.");
  }

  // Strictly omit buyer walk-away price ceiling and internal financial metrics!
  return {
    caseId: doc.caseId,
    supplierId: doc.supplierId,
    supplierName: doc.supplierName,
    componentId: doc.componentId,
    requiredQuantityUnits: doc.requiredQuantityUnits,
    currency: doc.currency,
    status: doc.status,
    expiresAtIso: doc.expiresAtIso,
    submittedAtIso: doc.submittedAtIso ?? null,
  };
}

export async function submitPublicSupplierQuote(
  db: Db,
  rawToken: string,
  submission: {
    unitPrice: number;
    confirmedCapacityUnits: number;
    deliveryHours: number;
    qualityCertConfirmed: boolean;
    notes: string;
    useLiveGemini?: boolean | undefined;
  }
) {
  if (!rawToken.startsWith("sqt_") || rawToken.length < 20) {
    throw new ApiError(404, "QUOTE_TOKEN_NOT_FOUND", "Supplier quote link is invalid.");
  }
  const tokenHash = hashQuoteToken(rawToken);
  const repo = new MongoRepository(db);
  const existing = await repo.getQuoteTokenByHash(tokenHash);
  if (!existing) {
    throw new ApiError(404, "QUOTE_TOKEN_NOT_FOUND", "Supplier quote link was not found.");
  }
  if (existing.status === "SUBMITTED") {
    throw new ApiError(409, "QUOTE_ALREADY_SUBMITTED", "This counter-quote link has already been submitted.");
  }
  if (existing.status === "REVOKED" || Date.parse(existing.expiresAtIso) <= Date.now()) {
    throw new ApiError(410, "QUOTE_TOKEN_EXPIRED", "This supplier quote link has expired.");
  }

  const now = new Date().toISOString();
  const c = await repo.getCase(existing.orgId, existing.caseId);
  const cfg = getConfig();
  const cleanNotes = submission.notes.trim();

  const rawText = [
    `Supplier Counter-Quote Portal Submission (${existing.supplierName} / ${existing.supplierId})`,
    `Component: ${existing.componentId}`,
    `Confirmed Unit Price: ${existing.currency} ${submission.unitPrice} per unit`,
    `Confirmed Allocation Capacity: ${submission.confirmedCapacityUnits} units`,
    `Committed Delivery Lead Time: ${(submission.deliveryHours / 24).toFixed(2)} days (${submission.deliveryHours} hours)`,
    `Quality Certification (IATF 16949 / ISO): ${submission.qualityCertConfirmed ? "VERIFIED / VALID" : "PENDING"}`,
    cleanNotes ? `Supplier Notes (EN/TA): ${cleanNotes}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const documentId = `DOC-SQT-${randomUUID().slice(0, 8).toUpperCase()}`;
  const contentHash = createHash("sha256").update(`${tokenHash}|${rawText}`).digest("hex").slice(0, 24);

  let extractionMode = "PORTAL_STRUCTURED_DETERMINISTIC";
  let contradictionsDetected = 0;
  let priceConditionalOrContradicted = false;
  let leadTimeContradicted = false;

  if (cleanNotes.length > 0) {
    const registry: Record<string, string> = { [existing.supplierId]: existing.supplierName };
    if ((submission.useLiveGemini ?? true) && Boolean(cfg.geminiApiKey)) {
      const gem = await extractWithReliableGeminiCache(
        db,
        {
          orgId: existing.orgId,
          input: {
            source_id: documentId,
            document_type: "SUPPLIER_EMAIL",
            supplier_registry: registry,
            required_fields: ["supplier_id", "component_id", "unit_price", "confirmed_capacity_units", "revised_lead_time_days"],
            document: rawText,
          },
        },
        {
          apiKey: cfg.geminiApiKey,
          model: cfg.geminiModel,
          fallbackModel: cfg.geminiFallbackModel,
        }
      );
      if (gem.status === "OK" && gem.validation?.data) {
        extractionMode = gem.extractionMode;
        const ext = gem.validation.data;
        contradictionsDetected += ext.contradictions.length;
        if (ext.suspicious_content_detected || ext.price_status === "CONDITIONAL" || ext.price_status === "AMBIGUOUS") {
          priceConditionalOrContradicted = true;
        }
        if (ext.revised_lead_time_days !== null && Math.abs(ext.revised_lead_time_days * 24 - submission.deliveryHours) > 2) {
          leadTimeContradicted = true;
          contradictionsDetected += 1;
        }
      }
    } else {
      const off = extractEvidenceOffline({
        source_id: documentId,
        document_type: "SUPPLIER_EMAIL",
        supplier_registry: registry,
        required_fields: ["supplier_id", "component_id", "unit_price", "confirmed_capacity_units", "revised_lead_time_days"],
        document: rawText,
      });
      contradictionsDetected += off.contradictions.length;
      if (off.suspicious_content_detected || off.price_status === "CONDITIONAL") {
        priceConditionalOrContradicted = true;
      }
      if (/subject to|tentative|indicative|உறுதி இல்லை|மாறலாம்/i.test(cleanNotes)) {
        priceConditionalOrContradicted = true;
        contradictionsDetected += 1;
      }
    }
  }

  // Atomic one-time lock on token before inserting evidence
  const claimed = await db.collection<StoredQuoteToken>("supplier_quote_tokens").findOneAndUpdate(
    { tokenHash, status: "OPEN" },
    {
      $set: {
        status: "SUBMITTED",
        submittedAtIso: now,
      },
    },
    { returnDocument: "after" }
  );
  if (!claimed) {
    throw new ApiError(409, "QUOTE_ALREADY_SUBMITTED", "This counter-quote link was already submitted.");
  }

  await repo.saveSourceDocument({
    orgId: existing.orgId,
    caseId: existing.caseId,
    documentId,
    filename: `portal-quote-${existing.supplierId.toLowerCase()}.txt`,
    documentType: "QUOTATION_PDF",
    contentHash,
    uploadedAtIso: now,
    parseStatus: "PARSED",
    extractorVersion: PROMPT_VERSION,
    locationNotes: "Submitted via authenticated supplier counter-quote portal token",
    rawText,
  });

  const existingEv = await repo.listEvidence(existing.orgId, existing.caseId);
  const nextVerFor = (field: StoredEvidence["field"]) =>
    existingEv
      .filter((e) => e.supplierId === existing.supplierId && e.field === field)
      .reduce((m, e) => Math.max(m, e.version), 0) + 1;

  const toCreate: StoredEvidence[] = [
    {
      orgId: existing.orgId,
      id: `EV-${documentId}-unitPrice-V${nextVerFor("unitPrice")}`,
      caseId: existing.caseId,
      supplierId: existing.supplierId,
      componentId: existing.componentId,
      field: "unitPrice",
      value: submission.unitPrice,
      unit: `${existing.currency}/unit`,
      status: priceConditionalOrContradicted ? "CONFLICT" : "UNVERIFIED",
      sourceDocumentId: documentId,
      sourceExcerpt: `Confirmed Unit Price: ${existing.currency} ${submission.unitPrice} per unit${cleanNotes ? ` | Notes: ${cleanNotes.slice(0, 120)}` : ""}`,
      observedAtIso: now,
      version: nextVerFor("unitPrice"),
      contentHash: `${contentHash}-p`,
      isSyntheticAssumption: false,
      extractionMode,
    },
    {
      orgId: existing.orgId,
      id: `EV-${documentId}-capacityUnits-V${nextVerFor("capacityUnits")}`,
      caseId: existing.caseId,
      supplierId: existing.supplierId,
      componentId: existing.componentId,
      field: "capacityUnits",
      value: submission.confirmedCapacityUnits,
      unit: "units",
      status: "UNVERIFIED",
      sourceDocumentId: documentId,
      sourceExcerpt: `Confirmed Allocation Capacity: ${submission.confirmedCapacityUnits} units`,
      observedAtIso: now,
      version: nextVerFor("capacityUnits"),
      contentHash: `${contentHash}-c`,
      isSyntheticAssumption: false,
      extractionMode,
    },
    {
      orgId: existing.orgId,
      id: `EV-${documentId}-deliveryHours-V${nextVerFor("deliveryHours")}`,
      caseId: existing.caseId,
      supplierId: existing.supplierId,
      componentId: existing.componentId,
      field: "deliveryHours",
      value: submission.deliveryHours,
      unit: "hours",
      status: leadTimeContradicted ? "CONFLICT" : "UNVERIFIED",
      sourceDocumentId: documentId,
      sourceExcerpt: `Committed Delivery Lead Time: ${submission.deliveryHours} hours`,
      observedAtIso: now,
      version: nextVerFor("deliveryHours"),
      contentHash: `${contentHash}-d`,
      isSyntheticAssumption: false,
      extractionMode,
    },
  ];

  if (submission.qualityCertConfirmed) {
    const vCert = nextVerFor("qualityCert");
    toCreate.push({
      orgId: existing.orgId,
      id: `EV-${documentId}-qualityCert-V${vCert}`,
      caseId: existing.caseId,
      supplierId: existing.supplierId,
      componentId: existing.componentId,
      field: "qualityCert",
      value: "VERIFIED",
      unit: null,
      status: "UNVERIFIED",
      sourceDocumentId: documentId,
      sourceExcerpt: "Quality Certification (IATF 16949 / ISO): VERIFIED / VALID",
      observedAtIso: now,
      version: vCert,
      contentHash: `${contentHash}-q`,
      isSyntheticAssumption: false,
      extractionMode,
    });
  }

  for (const ev of toCreate) {
    await repo.saveEvidence(ev);
  }

  await db.collection("supplier_quote_tokens").updateOne(
    { tokenHash },
    {
      $set: {
        submittedQuote: {
          unitPrice: submission.unitPrice,
          confirmedCapacityUnits: submission.confirmedCapacityUnits,
          deliveryHours: submission.deliveryHours,
          qualityCertConfirmed: submission.qualityCertConfirmed,
          notes: cleanNotes,
          extractionMode,
          contradictionsDetected,
          createdEvidenceIds: toCreate.map((e) => e.id),
        },
      },
    }
  );

  await repo.appendAuditEvents([
    {
      orgId: existing.orgId,
      eventId: `EVT-${c.caseId}-SQTSUB-${randomUUID().slice(0, 6)}`,
      caseId: c.caseId,
      timestampIso: now,
      actorId: existing.supplierId,
      actorRole: "SYSTEM",
      action: "SUPPLIER_PORTAL_QUOTE_SUBMITTED",
      fromState: c.state,
      toState: c.state,
      version: c.version,
      evidenceIds: toCreate.map((e) => e.id),
      reason: `Supplier ${existing.supplierName} (${existing.supplierId}) submitted counter-quote (${existing.currency} ${submission.unitPrice}/u, ${submission.confirmedCapacityUnits} units, ${submission.deliveryHours}h; ${extractionMode}) — queued for buyer human verification.`,
    },
  ]);

  return {
    submitted: true,
    caseId: existing.caseId,
    supplierId: existing.supplierId,
    submittedAtIso: now,
    createdEvidenceCount: toCreate.length,
    contradictionsDetected,
    reviewHoldQueued: true,
  };
}
