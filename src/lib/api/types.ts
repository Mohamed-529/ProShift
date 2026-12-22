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
}

export interface CaseDocument {
  orgId: string;
  caseId: string;
  title: string;
  state: string;
  version: number;
  policyVersion: string;
  inventory: CaseInventory;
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
