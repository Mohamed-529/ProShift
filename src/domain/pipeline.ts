import { createHash } from "node:crypto";
import { extractEvidenceOffline } from "../ai/offline-adapter.js";
import type { ExtractionOutput } from "../ai/schemas.js";
import { validateExtractionOutput, type SupplierRegistry } from "../ai/validator.js";
import { EvidenceDependencyGraph } from "./dependency-graph.js";
import { evaluateSupplierEligibility } from "./eligibility.js";
import { calculateFinancialImpact } from "./financial.js";
import { processEvidenceUpdate, type RevalidationOutcome } from "./invalidation.js";
import { Decimal } from "./money.js";
import type { RecoveryCaseState } from "./state-machine.js";
import type { EvidenceRecord, InventoryParams, SupplierProfile } from "./types.js";

export interface RawEmailPipelineResult {
  readonly extracted: ExtractionOutput;
  readonly groundingValid: boolean;
  readonly validationIssues: readonly string[];
  readonly normalizedEvidence: EvidenceRecord | null;
  readonly contradictionDetected: boolean;
  readonly humanVerificationApplied: boolean;
  readonly revalidation: RevalidationOutcome | null;
  readonly rerankedSuppliers: ReadonlyArray<{
    readonly supplierId: string;
    readonly eligibilityStatus: string;
    readonly totalActualLoss: Decimal;
    readonly downtimeHours: Decimal;
  }>;
  readonly recommendedRecoverySupplierId: string | null;
}

function rerankSuppliers(
  suppliers: readonly SupplierProfile[],
  inventory: InventoryParams,
  elapsedHours: Decimal.Value,
  alreadyApprovedSupplierId: string | null
): Array<{
  supplierId: string;
  eligibilityStatus: string;
  totalActualLoss: Decimal;
  downtimeHours: Decimal;
}> {
  return suppliers
    .map((sup) => {
      const elig = evaluateSupplierEligibility(
        sup,
        inventory.requiredQuantityUnits,
        inventory.currency
      );
      // Already-approved/in-flight supplier has 0 additional approval delay for immediate impact;
      // new post-invalidation recovery candidates include fresh human approvalDurationHours.
      const includeApprovalDelay = sup.id !== alreadyApprovedSupplierId;
      const impact = calculateFinancialImpact({
        inventory,
        supplier: sup,
        elapsedHours,
        includeApprovalDelay,
      });
      return {
        supplierId: sup.id,
        eligibilityStatus: elig.status,
        totalActualLoss: impact.totalActualLoss,
        downtimeHours: impact.downtimeHours,
      };
    })
    .sort((a, b) => {
      if (a.eligibilityStatus === "ELIGIBLE" && b.eligibilityStatus !== "ELIGIBLE") return -1;
      if (b.eligibilityStatus === "ELIGIBLE" && a.eligibilityStatus !== "ELIGIBLE") return 1;
      return a.totalActualLoss.cmp(b.totalActualLoss);
    });
}

/**
 * End-to-end deterministic raw-email recovery pipeline.
 * - Missing or ambiguous component_id enters human review without fallback.
 * - Rejected/stale/duplicate/unrelated updates never alter authoritative supplier state or rankings.
 */
export function processIncomingSupplierEmail(params: {
  sourceId: string;
  rawEmail: string;
  supplierRegistry: SupplierRegistry;
  currentCase: RecoveryCaseState;
  graph: EvidenceDependencyGraph;
  inventory: InventoryParams;
  suppliers: readonly SupplierProfile[];
  elapsedHours: Decimal.Value;
  timestampIso: string;
  idempotencyKey: string;
  priorVersion: number;
  priorObservedAtIso: string;
  simulatedHumanVerified: boolean;
}): RawEmailPipelineResult {
  // 1. Extract structured facts from raw email text
  const extracted = extractEvidenceOffline({
    source_id: params.sourceId,
    document_type: "SUPPLIER_EMAIL",
    supplier_registry: params.supplierRegistry,
    required_fields: ["supplier_id", "component_id", "revised_lead_time_days"],
    document: params.rawEmail,
  });

  // 2. Grounding & provenance validation
  const validation = validateExtractionOutput(extracted, {
    sourceId: params.sourceId,
    registry: params.supplierRegistry,
    rawDocument: params.rawEmail,
  });

  const contradictionDetected = extracted.contradictions.length > 0;
  const validationIssues = validation.issues.map((i) => `${i.field}: ${i.message}`);

  // 3. Require valid grounding, no injection, explicit supplier_id, explicit component_id (NO fallback!), and revised_lead_time_days
  if (
    !validation.valid ||
    extracted.suspicious_content_detected ||
    extracted.supplier_id === null ||
    extracted.component_id === null ||
    extracted.revised_lead_time_days === null
  ) {
    return {
      extracted,
      groundingValid: validation.valid,
      validationIssues,
      normalizedEvidence: null,
      contradictionDetected,
      humanVerificationApplied: false,
      revalidation: null,
      rerankedSuppliers: [],
      recommendedRecoverySupplierId: null,
    };
  }

  // 4. Normalize extracted revised lead time (days -> hours deterministically via Decimal)
  const revisedHours = new Decimal(extracted.revised_lead_time_days).mul(24).toNumber();
  const excerpt =
    extracted.evidence.find((e) => e.field === "revised_lead_time_days")?.source_excerpt ??
    extracted.contradictions[0]?.source_excerpt ??
    "";
  const contentHash = createHash("sha256")
    .update(`${params.sourceId}|${extracted.supplier_id}|${extracted.component_id}|deliveryHours|${revisedHours}`)
    .digest("hex")
    .slice(0, 16);

  const normalizedEvidence: EvidenceRecord = {
    id: `EV-${params.sourceId}-DEL-V${params.priorVersion + 1}`,
    caseId: params.currentCase.caseId,
    supplierId: extracted.supplier_id,
    componentId: extracted.component_id,
    field: "deliveryHours",
    value: revisedHours,
    unit: "hours",
    status: params.simulatedHumanVerified ? "VERIFIED" : "UNVERIFIED",
    sourceDocumentId: params.sourceId,
    sourceExcerpt: excerpt,
    observedAtIso: params.timestampIso,
    version: params.priorVersion + 1,
    contentHash,
    isSyntheticAssumption: true,
  };

  if (!params.simulatedHumanVerified) {
    return {
      extracted,
      groundingValid: true,
      validationIssues: [],
      normalizedEvidence,
      contradictionDetected,
      humanVerificationApplied: false,
      revalidation: null,
      rerankedSuppliers: [],
      recommendedRecoverySupplierId: null,
    };
  }

  // 5. Build candidate updated supplier only for revalidation; commit to reranking ONLY if revalidation accepts it!
  const candidateUpdatedTarget = params.suppliers.find((s) => s.id === extracted.supplier_id);
  const revalidation = processEvidenceUpdate({
    currentCase: params.currentCase,
    graph: params.graph,
    inventory: params.inventory,
    timestampIso: params.timestampIso,
    priorVersion: params.priorVersion,
    priorObservedAtIso: params.priorObservedAtIso,
    update: {
      idempotencyKey: params.idempotencyKey,
      elapsedHours: params.elapsedHours,
      evidence: normalizedEvidence,
      updatedSupplier: candidateUpdatedTarget
        ? { ...candidateUpdatedTarget, deliveryHours: revisedHours }
        : undefined,
    },
  });

  const acceptedChange =
    revalidation.status === "INVALIDATED_REOPENED" ||
    revalidation.status === "EXECUTED_ESCALATED";

  // Atomically preserve prior valid suppliers if update was stale, duplicate, unrelated, or non-material!
  const authoritativeSuppliers = acceptedChange
    ? params.suppliers.map((s) =>
        s.id === extracted.supplier_id ? { ...s, deliveryHours: revisedHours } : s
      )
    : params.suppliers;

  // Post-invalidation recovery options must model fresh approvalDurationHours (includeApprovalDelay = true)
  const activeApprovedId = acceptedChange
    ? null
    : (params.currentCase.approvalSnapshots.find((s) => s.status === "ACTIVE")
        ?.approvedSupplierId ?? null);

  const reranked = rerankSuppliers(
    authoritativeSuppliers,
    params.inventory,
    params.elapsedHours,
    activeApprovedId
  );

  const bestEligible = reranked.find((r) => r.eligibilityStatus === "ELIGIBLE") ?? null;

  return {
    extracted,
    groundingValid: true,
    validationIssues: [],
    normalizedEvidence,
    contradictionDetected,
    humanVerificationApplied: true,
    revalidation,
    rerankedSuppliers: reranked,
    recommendedRecoverySupplierId: bestEligible?.supplierId ?? null,
  };
}
