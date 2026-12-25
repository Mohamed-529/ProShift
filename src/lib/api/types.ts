export type PlatformRole =
  | "ADMIN"
  | "PROCUREMENT_MANAGER"
  | "QUALITY_LEAD"
  | "ANALYST"
  | "AUDITOR";

export interface SessionUser {
  userId: string;
  orgId: string;
  email: string;
  name: string;
  role: PlatformRole;
  expiresAtIso?: string;
}

export interface CaseInventory {
  componentId: string;
  availableInventoryUnits: number;
  dailyConsumptionUnits: number;
  operatingHoursPerDay: number;
  requiredQuantityUnits: number;
  approvalDurationHours: number;
  safetyBufferHours: number;
  incidentTimestampIso: string;
  downtimeCostPerHour: number;
  revenueExposurePerUnit: number;
  currency: string;
  isSyntheticAssumption: boolean;
  plantCity?: string;
}

export interface StoredBomSku {
  skuId: string;
  skuName: string;
  componentsPerSku: number;
  dailyDemandSkus: number;
  contributionMarginPerSku: number;
  revenuePerSku: number;
  contractPenaltyPerUnservedSku: number;
  priorityOverride: "CRITICAL" | "STANDARD";
}

export interface CaseDocument {
  orgId: string;
  caseId: string;
  title: string;
  state: string;
  version: number;
  policyVersion: string;
  inventory: CaseInventory;
  bomSkus?: StoredBomSku[];
  createdAtIso: string;
  updatedAtIso: string;
  createdByUserId: string;
}

export interface StoredSupplier {
  id: string;
  name: string;
  currency: string;
  unitPrice: number;
  deliveryHours: number;
  expeditingCost?: number;
  confirmedCapacityUnits: number | null;
  qualityCertStatus: string;
  priceStatus: string;
  evidenceStatus: string;
  missingEvidenceFields: string[];
  evidenceIds: string[];
  moqUnits?: number;
  lotSizeUnits?: number;
  toolingSetupCost?: number;
  freightPerUnit?: number;
  dutyTaxPct?: number;
  originCity?: string;
  corridorMode?: "SEA" | "AIR" | "ROAD";
}

export interface StoredEvidence {
  id: string;
  caseId: string;
  supplierId: string;
  componentId: string;
  field: string;
  value: string | number | boolean | null;
  unit: string | null;
  status: string;
  sourceDocumentId: string;
  sourceExcerpt: string;
  observedAtIso: string;
  version: number;
  contentHash: string;
  isSyntheticAssumption: boolean;
  extractionMode?: string;
  rejectedReason?: string;
}

export interface StoredSourceDocument {
  documentId: string;
  filename: string;
  documentType: string;
  contentHash: string;
  uploadedAtIso: string;
  parseStatus: string;
  locationNotes: string;
  rawText: string;
}

export interface GraphNode {
  id: string;
  type: "EVIDENCE" | "ELIGIBILITY" | "FINANCIAL_IMPACT" | "RECOMMENDATION" | "APPROVAL_SNAPSHOT";
  label: string;
  status: string;
  caseId: string;
  componentId: string;
  supplierId?: string;
  field?: string;
  evidenceVersion?: number;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface GraphEdge {
  from: string;
  to: string;
  relation: string;
}

export interface SupplierImpactProjection {
  arrivalHours: string;
  downtimeHours: string;
  shortageUnits: number;
  procurementCost: string;
  downtimeCost: string;
  totalActualLoss: string;
  revenueExposure: string;
}

export interface SupplierImpactItem {
  supplierId: string;
  eligibility: string;
  immediate: SupplierImpactProjection;
  withFreshApproval: SupplierImpactProjection;
}

export interface VoIRankedRequest {
  requestId: string;
  supplierId: string;
  missingField: string;
  responseHours: string;
  feasibleInWindow: boolean;
  netVoI: string;
  postEvidenceExpectedLoss: string;
  acquisitionCost: string;
  rank: number;
  explanation: string;
  isSyntheticAssumption: boolean;
}

export interface CaseAnalysisPayload {
  caseId: string;
  caseState: string;
  caseVersion: number;
  inventoryRunway: {
    hourlyConsumption: string;
    coverageHours: string;
    stockoutTimestampIso: string;
  };
  eligibility: {
    results: Array<{
      supplierId: string;
      supplierName?: string;
      status: string;
      blockers?: string[];
      conditionalReasons?: string[];
      missingEvidenceFields?: string[];
    }>;
  };
  deadline: {
    status: string;
    action: string;
    totalDecisionWindowHours: string | null;
    remainingDecisionHours: string | null;
    latestSafeDecisionTimestampIso: string | null;
    fallbackSupplierId: string | null;
    reason: string;
  };
  voi: {
    baselineSupplierId: string | null;
    baselineLoss: string | null;
    recommendedAction: string;
    rankedRequests: VoIRankedRequest[];
  };
  impacts: SupplierImpactItem[];
  recommendedSupplierId: string | null;
  dependencyGraph: {
    nodes: GraphNode[];
    edges: GraphEdge[];
  };
}

export interface ApprovalSnapshot {
  snapshotId: string;
  caseId: string;
  approvedSupplierId: string;
  approverId: string;
  approverRole: string;
  approvedAtIso: string;
  policyVersion: string;
  caseVersion: number;
  status: "ACTIVE" | "INVALIDATED" | "EXECUTED";
  approvedStrategy?: "ACCEPT_DELAY" | "EXPEDITE_ALL" | "MINIMUM_SAFE_BRIDGE" | "CUSTOM_QUANTITY";
  approvedExpediteUnits?: number;
  referencedEvidence: Array<{
    id: string;
    supplierId: string;
    field: string;
    value: string | number | boolean | null;
    version: number;
    status: string;
  }>;
  financialSnapshot: {
    currency: string;
    procurementCost: string;
    expeditingCost: string;
    operationalLoss: string;
    totalActualLoss: string;
    revenueExposure: string;
    arrivalHours: string;
    downtimeHours: string;
    shortageUnits: number;
  };
}

export interface AuditEvent {
  eventId: string;
  caseId: string;
  timestampIso: string;
  actorId: string;
  actorRole: string;
  action: string;
  fromState: string | null;
  toState: string;
  version: number;
  evidenceIds: string[];
  reason: string;
  financialImpact?: string;
}

export interface EvidenceRequestDraft {
  requestId: string;
  supplierId: string;
  supplierName: string;
  componentId: string;
  missingField: string;
  subject: string;
  body: string;
  responseDeadlineIso: string | null;
  status: "DRAFT_ONLY";
  language: "EN" | "TA";
  tamilQuestion?: string;
}

export interface SerializedRescueStrategy {
  strategy: "ACCEPT_DELAY" | "EXPEDITE_ALL" | "MINIMUM_SAFE_BRIDGE" | "CUSTOM_QUANTITY";
  expeditedUnits: number;
  balanceUnits: number;
  expeditedUnitPrice: string;
  baseProcurementCost: string;
  freightPremiumCost: string;
  fixedExpediteCost: string;
  totalProcurementCost: string;
  residualDowntimeHours: string;
  residualDowntimeCost: string;
  totalOperationalCost: string;
  projectedSavingsVsDelay: string;
  breakEvenFreightPremiumPerUnit: string | null;
  maxTwoDecimalNonLossPremium: string | null;
  timingFlexibilityMinutes: number | null;
  meetsSafetyBuffer: boolean;
  feasibleCapacity: boolean;
  timeline: Array<{
    hour: string;
    label: string;
    inventoryUnits: string;
    event: string;
  }>;
}

export interface SerializedRescuePlan {
  caseId: string;
  caseState: string;
  supplierId: string;
  supplierName: string;
  isSimulationOnly: boolean;
  currency: string;
  hourlyBurn: string;
  coverageHours: string;
  shortageHours: string;
  rawBridgeUnits: number;
  minimumSafeBridgeUnits: number;
  shortfallUnits: number;
  emergencyArrivalWithinRunway: boolean;
  latestSafeConfirmationTimestampIso: string | null;
  status: string;
  statusReason: string;
  targetedEvidenceQuestions: string[];
  strategies: SerializedRescueStrategy[];
  recommendedStrategy: SerializedRescueStrategy;
  engineLatencyMs: number;
}

export interface StoredRecoveryPack {
  receiptId: string;
  sha256Digest: string;
  pack: {
    watermark: string;
    receiptId: string;
    caseId: string;
    componentId: string;
    supplierId: string;
    supplierName: string;
    generatedAtIso: string;
    policyVersion: string;
    approvalVersion: number | null;
    snapshotId: string | null;
    isSimulationOnly: boolean;
    splitDeliveryPoDraft: {
      poDraftId: string;
      status: string;
      totalQuantityUnits: number;
      totalAmount: string;
      currency: string;
      schedules: Array<{
        scheduleId: "A" | "B";
        label: string;
        quantityUnits: number;
        unitPrice: string;
        subtotal: string;
        arrivalHours: string;
      }>;
    };
    supplierDispatchDraft: {
      status: string;
      subject: string;
      body: string;
    };
    financialJustification: {
      acceptDelayTotal: string;
      expediteAllTotal: string;
      safeBridgeTotal: string;
      freightPremiumCost: string;
      projectedSavingsVsDelay: string;
      projectedSavingsVsExpediteAll: string;
      downtimeAvoidedHours: string;
      expeditedQuantityReductionPct: string;
    };
  };
}

export interface BomBlastRadiusPayload {
  caseId: string;
  componentId: string;
  source: "CONFIGURED_CASE_BOM" | "DERIVED_INVENTORY_BASELINE";
  currency: string;
  availableComponentUnits: number;
  planningHorizonHours: string;
  unrationedDailyComponentBurn: string;
  unrationedRunwayHours: string;
  topPriorityDailyComponentBurn: string;
  topPriorityOnlyRunwayHours: string;
  runwayExtensionHours: string;
  totalHorizonComponentDemand: number;
  totalAllocatedComponents: number;
  unusedComponentUnits: number;
  totalProtectedMargin: string;
  totalProtectedRevenue: string;
  totalUnservedPenalty: string;
  netEconomicGainVsUniformCut: string;
  skus: StoredBomSku[];
  allocations: Array<{
    skuId: string;
    skuName: string;
    priorityOverride: "CRITICAL" | "STANDARD";
    componentsPerSku: number;
    dailyDemandSkus: number;
    horizonDemandSkus: number;
    allocatedSkus: number;
    unservedSkus: number;
    allocatedComponents: number;
    fillRatePct: string;
    economicYieldPerComponent: string;
    protectedMargin: string;
    protectedRevenue: string;
    unservedPenalty: string;
    action: "FULL_RATE" | "THROTTLE" | "PAUSE_LINE";
  }>;
}

export interface MultiSupplierPlanPayload {
  caseId: string;
  componentId: string;
  currency: string;
  onlyEligible: boolean;
  includeCorridorWeatherDelay: boolean;
  status:
    | "OPTIMAL_MULTI_SUPPLIER_SPLIT"
    | "OPTIMAL_SINGLE_SUPPLIER"
    | "PARTIAL_CAPACITY_SHORTFALL"
    | "NO_ELIGIBLE_SUPPLIERS";
  requiredQuantityUnits: number;
  totalAllocatedUnits: number;
  unfilledShortfallUnits: number;
  activeSupplierCount: number;
  totalLandedProcurementCost: string;
  residualDowntimeHours: string;
  residualDowntimeCost: string;
  totalPortfolioOperationalCost: string;
  bestSingleSupplierId: string | null;
  bestSingleSupplierOperationalCost: string | null;
  savingsVsBestSingleSupplier: string | null;
  meetsSafetyBuffer: boolean;
  allocations: Array<{
    supplierId: string;
    supplierName: string;
    eligibilityStatus: string;
    allocatedUnits: number;
    sharePct: string;
    arrivalHours: string;
    baseUnitPrice: string;
    landedUnitCost: string;
    baseMerchandiseCost: string;
    dutyTaxCost: string;
    freightCost: string;
    fixedSetupCost: string;
    totalSupplierLandedCost: string;
    role: "FAST_BRIDGE" | "PRIMARY_BULK" | "SECONDARY_CAPACITY";
  }>;
}

export interface CorridorRiskPayload {
  caseId: string;
  plantCity: string;
  baseSafeCutoffHours: string | null;
  worstShockDelayHours: string;
  corridors: Array<{
    supplierId: string;
    supplierName: string;
    originCity: string;
    destinationCity: string;
    corridorMode: "SEA" | "AIR" | "ROAD";
    weatherSource: "OPEN_METEO_LIVE" | "DETERMINISTIC_FALLBACK";
    originWeather: {
      temperatureC: number;
      windSpeedKmh: number;
      windGustsKmh: number;
      precipitationMm: number;
    };
    destinationWeather: {
      temperatureC: number;
      windSpeedKmh: number;
      windGustsKmh: number;
      precipitationMm: number;
    };
    distanceKm: string;
    severity: "NOMINAL" | "MODERATE_DISRUPTION" | "SEVERE_CORRIDOR_SHOCK";
    baseDeliveryHours: string;
    weatherDelayHours: string;
    delayStdDevHours: string;
    adjustedDeliveryHours: string;
    baseSafeCutoffHours: string | null;
    shockedSafeCutoffHours: string | null;
    cutoffCompressionHours: string;
    advisorySummary: string;
  }>;
}

export interface SupplierQuoteLinkItem {
  tokenPreview: string;
  supplierId: string;
  supplierName: string;
  componentId: string;
  status: "OPEN" | "SUBMITTED" | "REVOKED";
  createdAtIso: string;
  expiresAtIso: string;
  submittedAtIso: string | null;
  submittedQuote: {
    unitPrice: number;
    confirmedCapacityUnits: number;
    deliveryHours: number;
    qualityCertConfirmed: boolean;
    notes: string;
    extractionMode: string;
    contradictionsDetected: number;
    createdEvidenceIds: string[];
  } | null;
  buyerGuardrails: {
    maxWalkAwayUnitPrice: string;
    maxSafeDeliveryHours: string;
    evaluationStatus: string;
    projectedSavingsVsBaseline: string | null;
  };
}

export interface CreatedSupplierQuoteLink {
  token: string;
  portalPath: string;
  tokenPreview: string;
  supplierId: string;
  supplierName: string;
  expiresAtIso: string;
  buyerInternalGuardrails: {
    maxWalkAwayUnitPrice: string;
    maxSafeDeliveryHours: string;
    baselineTotalLoss: string;
  };
}

export interface PublicSupplierQuoteContext {
  caseId: string;
  supplierId: string;
  supplierName: string;
  componentId: string;
  requiredQuantityUnits: number;
  currency: string;
  status: "OPEN" | "SUBMITTED" | "REVOKED";
  expiresAtIso: string;
  submittedAtIso: string | null;
}
