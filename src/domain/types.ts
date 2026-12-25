import type Decimal from "decimal.js";

export type CurrencyCode = "INR" | "USD" | "EUR" | (string & {});

export type EvidenceStatus =
  | "VERIFIED"
  | "UNVERIFIED"
  | "CONFLICT"
  | "MISSING"
  | "EXPIRED"
  | "SUPERSEDED";

export type EligibilityStatus =
  | "ELIGIBLE"
  | "CONDITIONAL"
  | "BLOCKED"
  | "ESCALATION_REQUIRED";

export type WorkflowState =
  | "DRAFT"
  | "INVESTIGATING"
  | "EVIDENCE_PENDING"
  | "RECOMMENDATION_READY"
  | "AWAITING_APPROVAL"
  | "APPROVED"
  | "INVALIDATED_REOPENED"
  | "REJECTED"
  | "EXECUTED"
  | "ESCALATED";

export type ActorRole =
  | "SYSTEM"
  | "AI"
  | "PROCUREMENT_MANAGER"
  | "SUPPLY_CHAIN_ANALYST"
  | "QUALITY_LEAD";

export interface Actor {
  id: string;
  name: string;
  role: ActorRole;
  authenticated: boolean;
}

export interface EvidenceRecord {
  readonly id: string;
  readonly caseId: string;
  readonly supplierId: string;
  readonly componentId: string;
  readonly field:
    | "unitPrice"
    | "deliveryHours"
    | "capacityUnits"
    | "qualityCert"
    | "validityDate"
    | "other";
  readonly value: string | number | boolean | null;
  readonly unit: string | null;
  readonly status: EvidenceStatus;
  readonly sourceDocumentId: string;
  readonly sourceExcerpt: string;
  readonly observedAtIso: string;
  readonly version: number;
  readonly supersedesId?: string | undefined;
  readonly expiresAtIso?: string | undefined;
  readonly contentHash: string;
  readonly isSyntheticAssumption: boolean;
  readonly rejectedReason?: string | undefined;
}

export interface SupplierProfile {
  readonly id: string;
  readonly name: string;
  readonly currency: CurrencyCode;
  readonly unitPrice: Decimal.Value;
  readonly deliveryHours: Decimal.Value;
  readonly expeditingCost?: Decimal.Value | undefined;
  readonly expeditePremiumPerUnit?: Decimal.Value | undefined;
  readonly expeditedArrivalHours?: Decimal.Value | undefined;
  readonly fixedExpediteCost?: Decimal.Value | undefined;
  readonly confirmedCapacityUnits: Decimal.Value | null;
  readonly qualityCertStatus: EvidenceStatus;
  readonly priceStatus: "CONFIRMED" | "INDICATIVE" | "CONDITIONAL" | "AMBIGUOUS";
  readonly evidenceStatus: EvidenceStatus;
  readonly missingEvidenceFields: readonly string[];
  readonly evidenceIds: readonly string[];
  readonly freshnessExpired?: boolean | undefined;
  readonly moqUnits?: number | undefined;
  readonly lotSizeUnits?: number | undefined;
  readonly toolingSetupCost?: Decimal.Value | undefined;
  readonly freightPerUnit?: Decimal.Value | undefined;
  readonly dutyTaxPct?: Decimal.Value | undefined;
  readonly originCity?: string | undefined;
  readonly corridorMode?: "SEA" | "AIR" | "ROAD" | undefined;
}

export interface InventoryParams {
  readonly componentId: string;
  readonly availableInventoryUnits: Decimal.Value;
  readonly dailyConsumptionUnits: Decimal.Value;
  readonly operatingHoursPerDay: Decimal.Value;
  readonly requiredQuantityUnits: Decimal.Value;
  readonly approvalDurationHours: Decimal.Value;
  readonly safetyBufferHours: Decimal.Value;
  readonly incidentTimestampIso: string;
  readonly downtimeCostPerHour: Decimal.Value;
  readonly revenueExposurePerUnit: Decimal.Value;
  readonly currency: CurrencyCode;
  readonly isSyntheticAssumption: boolean;
  readonly plantCity?: string | undefined;
}

export interface EvidenceOutcome {
  readonly label: string;
  readonly probability: Decimal.Value;
  readonly isInconclusive?: boolean | undefined;
  readonly updatedSupplier?: SupplierProfile | undefined;
}

export interface EvidenceRequestCandidate {
  readonly requestId: string;
  readonly supplierId: string;
  readonly missingField: string;
  readonly responseHours: Decimal.Value;
  readonly evidenceAcquisitionCost: Decimal.Value;
  readonly outcomes: readonly EvidenceOutcome[];
  readonly isSyntheticAssumption: boolean;
}

export interface AuditEvent {
  readonly eventId: string;
  readonly caseId: string;
  readonly timestampIso: string;
  readonly actorId: string;
  readonly actorRole: ActorRole;
  readonly action: string;
  readonly fromState: WorkflowState | null;
  readonly toState: WorkflowState;
  readonly version: number;
  readonly evidenceIds: readonly string[];
  readonly reason: string;
  readonly financialImpact?: string | undefined;
  readonly idempotencyKey?: string | undefined;
}

export interface ApprovalSnapshot {
  readonly snapshotId: string;
  readonly caseId: string;
  readonly approvedSupplierId: string;
  readonly approverId: string;
  readonly approverRole: ActorRole;
  readonly approvedAtIso: string;
  readonly policyVersion: string;
  readonly caseVersion: number;
  readonly referencedEvidence: ReadonlyArray<{
    readonly id: string;
    readonly supplierId: string;
    readonly field: string;
    readonly value: string | number | boolean | null;
    readonly version: number;
    readonly status: EvidenceStatus;
  }>;
  readonly financialSnapshot: {
    readonly currency: CurrencyCode;
    readonly procurementCost: string;
    readonly expeditingCost: string;
    readonly operationalLoss: string;
    readonly totalActualLoss: string;
    readonly revenueExposure: string;
    readonly arrivalHours: string;
    readonly downtimeHours: string;
    readonly shortageUnits: number;
  };
  readonly status: "ACTIVE" | "INVALIDATED" | "ESCALATED";
  readonly approvedStrategy?: "ACCEPT_DELAY" | "EXPEDITE_ALL" | "MINIMUM_SAFE_BRIDGE" | "CUSTOM_QUANTITY" | undefined;
  readonly approvedExpediteUnits?: number | undefined;
  readonly invalidatedReason?: string | undefined;
  readonly invalidatedAtIso?: string | undefined;
}

export class DomainError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "DomainError";
    this.code = code;
  }
}
