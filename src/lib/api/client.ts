import type { CaseWorkspaceData } from "@/hooks/useCaseWorkspace";
import type {
  ApprovalSnapshot,
  AuditEvent,
  BomBlastRadiusPayload,
  CaseAnalysisPayload,
  CaseDocument,
  CorridorRiskPayload,
  CreatedSupplierQuoteLink,
  EvidenceRequestDraft,
  MultiSupplierPlanPayload,
  PlatformRole,
  PublicSupplierQuoteContext,
  SerializedRescuePlan,
  SessionUser,
  StoredBomSku,
  StoredEvidence,
  StoredRecoveryPack,
  StoredSourceDocument,
  StoredSupplier,
  SupplierQuoteLinkItem,
} from "./types";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string | undefined;

  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const isForm = typeof FormData !== "undefined" && init?.body instanceof FormData;
  const headers: Record<string, string> = {};
  if (!isForm && init?.body !== undefined) {
    headers["content-type"] = "application/json";
  }
  const res = await fetch(url, {
    ...init,
    credentials: "include",
    headers: {
      ...headers,
      ...(init?.headers as Record<string, string> | undefined),
    },
  });

  const payload = (await res.json().catch(() => null)) as
    | { ok: true; data: T; requestId?: string }
    | { ok: false; error?: { code?: string; message?: string }; requestId?: string }
    | null;

  if (!res.ok || !payload || !payload.ok) {
    const errObj = payload && !payload.ok ? payload.error : undefined;
    throw new ApiClientError(
      res.status,
      errObj?.code ?? `HTTP_${res.status}`,
      errObj?.message ?? `Request failed (${res.status})`,
      payload?.requestId
    );
  }
  return payload.data;
}

function clockQs(opts?: { currentTimestampIso?: string; elapsedHours?: number }): string {
  const p = new URLSearchParams();
  if (opts?.currentTimestampIso) p.set("currentTimestampIso", opts.currentTimestampIso);
  if (opts?.elapsedHours !== undefined) p.set("elapsedHours", String(opts.elapsedHours));
  const s = p.toString();
  return s ? `?${s}` : "";
}

export const api = {
  // System & Auth
  getReady: () =>
    apiFetch<{ status: string; mongoConnected: boolean; geminiConfigured: boolean }>("/api/v1/ready"),
  getMe: () => apiFetch<SessionUser>("/api/v1/auth/me"),
  login: (email: string, password: string) =>
    apiFetch<SessionUser>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  logout: () => apiFetch<{ loggedOut: boolean }>("/api/v1/auth/logout", { method: "POST" }),

  // Isolated Guided Demo Controls
  startDemoSession: (opts?: { persona?: Exclude<PlatformRole, "ADMIN">; resetExisting?: boolean }) =>
    apiFetch<{
      userId: string;
      orgId: string;
      caseId: string;
      role: PlatformRole;
      email: string;
      name: string;
      simulationClockIso?: string;
      simulationMode: boolean;
      initialWorkspace?: CaseWorkspaceData;
    }>("/api/v1/demo/session", {
      method: "POST",
      body: JSON.stringify(opts ?? {}),
    }),
  switchDemoRole: (role: Exclude<PlatformRole, "ADMIN">) =>
    apiFetch<{ userId: string; orgId: string; role: PlatformRole; email: string; name: string }>("/api/v1/demo/switch-role", {
      method: "POST",
      body: JSON.stringify({ role }),
    }),
  resetDemoWorkspace: () =>
    apiFetch<{ orgId: string; caseId: string; incidentTimestampIso: string }>("/api/v1/demo/reset", {
      method: "POST",
    }),
  simulateLateEmail: (caseId: string, useLiveGemini = false) =>
    apiFetch<{
      documentId: string;
      extractionMode: string;
      createdEvidence: StoredEvidence[];
      humanReviewRequired: boolean;
      contradictionsDetected: number;
    }>("/api/v1/demo/simulate-late-email", {
      method: "POST",
      body: JSON.stringify({ caseId, useLiveGemini }),
    }),

  // Cases & Suppliers
  listCases: () => apiFetch<{ items: CaseDocument[]; total: number }>("/api/v1/cases?limit=50"),
  getCase: (caseId: string) => apiFetch<CaseDocument>(`/api/v1/cases/${encodeURIComponent(caseId)}`),
  createCase: (input: {
    title: string;
    inventory: {
      componentId: string;
      availableInventoryUnits: number;
      dailyConsumptionUnits: number;
      operatingHoursPerDay?: number;
      requiredQuantityUnits: number;
      approvalDurationHours?: number;
      safetyBufferHours?: number;
      incidentTimestampIso: string;
      downtimeCostPerHour: number;
      revenueExposurePerUnit: number;
      currency?: string;
      isSyntheticAssumption?: boolean;
      plantCity?: string;
    };
    bomSkus?: StoredBomSku[];
  }) =>
    apiFetch<CaseDocument>("/api/v1/cases", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  patchCaseTitle: (caseId: string, expectedVersion: number, title: string) =>
    apiFetch<CaseDocument>(`/api/v1/cases/${encodeURIComponent(caseId)}`, {
      method: "PATCH",
      body: JSON.stringify({ expectedVersion, title }),
    }),
  listSuppliers: (caseId: string) =>
    apiFetch<{ items: StoredSupplier[] }>(`/api/v1/cases/${encodeURIComponent(caseId)}/suppliers`),
  upsertSupplier: (caseId: string, supplier: StoredSupplier) =>
    apiFetch<StoredSupplier>(`/api/v1/cases/${encodeURIComponent(caseId)}/suppliers`, {
      method: "POST",
      body: JSON.stringify(supplier),
    }),

  // Evidence & Intake
  listEvidence: (caseId: string) =>
    apiFetch<{ items: StoredEvidence[]; sourceDocuments: StoredSourceDocument[] }>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/evidence`
    ),
  ingestEmail: (
    caseId: string,
    input: {
      filename?: string;
      content: string;
      useLiveGemini?: boolean;
      elapsedHours?: number;
      timestampIso?: string;
    }
  ) =>
    apiFetch<{
      documentId: string;
      deduplicated: boolean;
      parseStatus: string;
      extractionMode: string;
      extracted: Record<string, unknown> | null;
      createdEvidence: StoredEvidence[];
      humanReviewRequired: boolean;
      contradictionsDetected: number;
    }>(`/api/v1/cases/${encodeURIComponent(caseId)}/evidence/email`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  ingestDocument: (caseId: string, formData: FormData) =>
    apiFetch<{
      documentId: string;
      deduplicated: boolean;
      parseStatus: string;
      extractionMode: string;
      extracted: Record<string, unknown> | null;
      createdEvidence: StoredEvidence[];
      humanReviewRequired: boolean;
      contradictionsDetected: number;
    }>(`/api/v1/cases/${encodeURIComponent(caseId)}/evidence/document`, {
      method: "POST",
      body: formData,
    }),
  verifyEvidence: (
    caseId: string,
    evidenceId: string,
    body: { reason: string; elapsedHours?: number; timestampIso?: string; idempotencyKey?: string }
  ) =>
    apiFetch<{
      evidence: StoredEvidence;
      revalidationStatus: string | null;
      caseState: string;
      caseVersion: number;
      recalculatedImpact: Record<string, unknown> | null;
    }>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/evidence/${encodeURIComponent(evidenceId)}/verify`,
      { method: "POST", body: JSON.stringify(body) }
    ),
  rejectEvidence: (
    caseId: string,
    evidenceId: string,
    body: { reason: string; idempotencyKey?: string }
  ) =>
    apiFetch<{
      evidence: StoredEvidence;
      revalidationStatus: string | null;
      caseState: string;
      caseVersion: number;
    }>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/evidence/${encodeURIComponent(evidenceId)}/reject`,
      { method: "POST", body: JSON.stringify(body) }
    ),

  // Pure Read-Only Analysis GETs + Explicit POST /analyze
  getDeadline: (caseId: string, clock?: { currentTimestampIso?: string; elapsedHours?: number }) =>
    apiFetch<{ inventoryRunway: CaseAnalysisPayload["inventoryRunway"]; deadline: CaseAnalysisPayload["deadline"] }>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/deadline${clockQs(clock)}`
    ),
  getRecommendation: (caseId: string, clock?: { currentTimestampIso?: string; elapsedHours?: number }) =>
    apiFetch<{
      caseId: string;
      caseState: string;
      recommendedSupplierId: string | null;
      eligibility: CaseAnalysisPayload["eligibility"];
    }>(`/api/v1/cases/${encodeURIComponent(caseId)}/recommendation${clockQs(clock)}`),
  getVoI: (caseId: string, clock?: { currentTimestampIso?: string; elapsedHours?: number }) =>
    apiFetch<CaseAnalysisPayload["voi"]>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/voi${clockQs(clock)}`
    ),
  getImpact: (caseId: string, elapsedHours?: number) =>
    apiFetch<{ impacts: CaseAnalysisPayload["impacts"] }>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/impact${elapsedHours !== undefined ? `?elapsedHours=${elapsedHours}` : ""}`
    ),
  getDependencyGraph: (caseId: string, clock?: { currentTimestampIso?: string; elapsedHours?: number }) =>
    apiFetch<CaseAnalysisPayload["dependencyGraph"]>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/dependency-graph${clockQs(clock)}`
    ),
  analyzeCase: (caseId: string, body?: { currentTimestampIso?: string; elapsedHours?: number }) =>
    apiFetch<CaseAnalysisPayload>(`/api/v1/cases/${encodeURIComponent(caseId)}/analyze`, {
      method: "POST",
      body: JSON.stringify(body ?? {}),
    }),
  draftEvidenceRequest: (caseId: string, language: "EN" | "TA" = "EN") =>
    apiFetch<{ draft: EvidenceRequestDraft | null }>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/evidence-request`,
      { method: "POST", body: JSON.stringify({ language }) }
    ),

  // Approval, Execution & Audit
  approveCase: (
    caseId: string,
    body: {
      supplierId: string;
      expectedVersion: number;
      reason: string;
      elapsedHours?: number;
      timestampIso?: string;
      approvedStrategy?: "ACCEPT_DELAY" | "EXPEDITE_ALL" | "MINIMUM_SAFE_BRIDGE" | "CUSTOM_QUANTITY";
      approvedExpediteUnits?: number;
      idempotencyKey?: string;
    }
  ) =>
    apiFetch<{ caseId: string; state: string; version: number; snapshot: ApprovalSnapshot }>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/approve`,
      { method: "POST", body: JSON.stringify(body) }
    ),
  rejectCase: (
    caseId: string,
    body: { expectedVersion: number; reason: string; timestampIso?: string }
  ) =>
    apiFetch<{ caseId: string; state: string; version: number }>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/reject`,
      { method: "POST", body: JSON.stringify(body) }
    ),
  executeCase: (
    caseId: string,
    body: { expectedVersion: number; reason: string; timestampIso?: string; idempotencyKey?: string }
  ) =>
    apiFetch<{ caseId: string; state: string; version: number; simulatedExecutionOnly: boolean }>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/execute`,
      { method: "POST", body: JSON.stringify(body) }
    ),
  getApprovalHistory: (caseId: string) =>
    apiFetch<{ snapshots: ApprovalSnapshot[] }>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/approval-history`
    ),
  getAudit: (caseId: string) =>
    apiFetch<{ events: AuditEvent[] }>(`/api/v1/cases/${encodeURIComponent(caseId)}/audit`),
  getTimeline: (caseId: string) =>
    apiFetch<{ timeline: AuditEvent[] }>(`/api/v1/cases/${encodeURIComponent(caseId)}/timeline`),

  // Pillar 4 & 5: Rescue Planner, Recovery Pack & Scenario Presets
  switchDemoPreset: (preset: "A_CHENNAI_ECU" | "B_EV_BATTERY" | "C_ZERO_BUFFER") =>
    apiFetch<{ preset: string; caseId: string; incidentTimestampIso: string; initialWorkspace?: unknown }>("/api/v1/demo/preset", {
      method: "POST",
      body: JSON.stringify({ preset }),
    }),
  getRescuePlan: (
    caseId: string,
    opts?: {
      supplierId?: string;
      overrideExpediteQty?: number;
      expeditePremiumPerUnit?: number;
      expeditedArrivalHours?: number;
      fixedExpediteCost?: number;
      additionalWaitingMinutes?: number;
      availableEmergencyCapacityUnits?: number;
      revisedArrivalHours?: number;
      supplierLeadTimeHours?: number;
      elapsedHours?: number;
    }
  ) => {
    const p = new URLSearchParams();
    if (opts?.supplierId) p.set("supplierId", opts.supplierId);
    if (opts?.overrideExpediteQty !== undefined) p.set("overrideExpediteQty", String(opts.overrideExpediteQty));
    if (opts?.expeditePremiumPerUnit !== undefined) p.set("expeditePremiumPerUnit", String(opts.expeditePremiumPerUnit));
    if (opts?.expeditedArrivalHours !== undefined) p.set("expeditedArrivalHours", String(opts.expeditedArrivalHours));
    if (opts?.fixedExpediteCost !== undefined) p.set("fixedExpediteCost", String(opts.fixedExpediteCost));
    if (opts?.additionalWaitingMinutes !== undefined) p.set("additionalWaitingMinutes", String(opts.additionalWaitingMinutes));
    if (opts?.availableEmergencyCapacityUnits !== undefined) p.set("availableEmergencyCapacityUnits", String(opts.availableEmergencyCapacityUnits));
    if (opts?.revisedArrivalHours !== undefined) p.set("revisedArrivalHours", String(opts.revisedArrivalHours));
    if (opts?.supplierLeadTimeHours !== undefined) p.set("supplierLeadTimeHours", String(opts.supplierLeadTimeHours));
    if (opts?.elapsedHours !== undefined) p.set("elapsedHours", String(opts.elapsedHours));
    const qs = p.toString();
    return apiFetch<SerializedRescuePlan>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/rescue-plan${qs ? `?${qs}` : ""}`
    );
  },
  listRecoveryPacks: (caseId: string) =>
    apiFetch<{ items: StoredRecoveryPack[] }>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/recovery-pack`
    ),
  getRecoveryPack: (caseId: string, receiptId: string) =>
    apiFetch<StoredRecoveryPack>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/recovery-pack/${encodeURIComponent(receiptId)}`
    ),
  generateRecoveryPack: (
    caseId: string,
    body: {
      supplierId?: string;
      strategy?: "ACCEPT_DELAY" | "EXPEDITE_ALL" | "MINIMUM_SAFE_BRIDGE" | "CUSTOM_QUANTITY";
      customExpediteQty?: number;
      expeditePremiumPerUnit?: number;
      expeditedArrivalHours?: number;
      elapsedHours?: number;
      isSimulationOnly?: boolean;
    }
  ) =>
    apiFetch<StoredRecoveryPack>(`/api/v1/cases/${encodeURIComponent(caseId)}/recovery-pack`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  verifyRecoveryPack: (caseId: string, receiptId: string, providedDigest?: string) =>
    apiFetch<{ verified: boolean; label: string; storedDigest: string; computedDigest: string }>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/recovery-pack/verify`,
      {
        method: "POST",
        body: JSON.stringify({ receiptId, ...(providedDigest ? { providedDigest } : {}) }),
      }
    ),
  listErpDispatches: (caseId: string) =>
    apiFetch<ErpDispatchResult[]>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/recovery-pack/dispatch`
    ),
  dispatchRecoveryPack: (
    caseId: string,
    body: { receiptId?: string; idempotencyKey?: string }
  ) =>
    apiFetch<ErpDispatchResult & { deduplicated: boolean }>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/recovery-pack/dispatch`,
      {
        method: "POST",
        body: JSON.stringify(body),
      }
    ),
  simulateFragility: (
    caseId: string,
    body: {
      supplierId?: string;
      elapsedHours?: number;
      perturbations: {
        delayDeltaHours?: number;
        capacityDeltaPct?: number;
        freightPremiumDelta?: number;
        consumptionDeltaPct?: number;
        approvalDeltaHours?: number;
        overrideExpediteUnits?: number;
        simulateCertExpiry?: boolean;
        simulateContradiction?: boolean;
        simulateDowntimeRatePerHour?: number;
      };
    }
  ) =>
    apiFetch<FragilitySimulationResult>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/fragility`,
      {
        method: "POST",
        body: JSON.stringify(body),
      }
    ),

  // Enterprise Dynamic Expansions (All Cases & All Suppliers)
  getCaseBom: (caseId: string, planningHorizonHours?: number) =>
    apiFetch<BomBlastRadiusPayload>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/bom${
        planningHorizonHours !== undefined ? `?planningHorizonHours=${planningHorizonHours}` : ""
      }`
    ),
  updateCaseBom: (
    caseId: string,
    body: { skus?: StoredBomSku[]; csvContent?: string; planningHorizonHours?: number }
  ) =>
    apiFetch<BomBlastRadiusPayload>(`/api/v1/cases/${encodeURIComponent(caseId)}/bom`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  getMultiSupplierPlan: (
    caseId: string,
    opts?: { onlyEligible?: boolean; includeCorridorWeatherDelay?: boolean }
  ) => {
    const p = new URLSearchParams();
    if (opts?.onlyEligible !== undefined) p.set("onlyEligible", String(opts.onlyEligible));
    if (opts?.includeCorridorWeatherDelay !== undefined) {
      p.set("includeCorridorWeatherDelay", String(opts.includeCorridorWeatherDelay));
    }
    const qs = p.toString();
    return apiFetch<MultiSupplierPlanPayload>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/multi-supplier-plan${qs ? `?${qs}` : ""}`
    );
  },
  getCorridorRisk: (caseId: string, opts?: { simulateStormShock?: boolean }) =>
    apiFetch<CorridorRiskPayload>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/corridor-risk${
        opts?.simulateStormShock ? "?simulateStormShock=true" : ""
      }`
    ),
  listQuoteLinks: (caseId: string) =>
    apiFetch<{ items: SupplierQuoteLinkItem[] }>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/quote-links`
    ),
  createQuoteLink: (caseId: string, body: { supplierId: string; expiresInHours?: number }) =>
    apiFetch<CreatedSupplierQuoteLink>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/quote-links`,
      {
        method: "POST",
        body: JSON.stringify(body),
      }
    ),
  getPublicQuoteContext: (token: string) =>
    apiFetch<PublicSupplierQuoteContext>(`/api/v1/public/supplier-quote/${encodeURIComponent(token)}`),
  submitPublicQuote: (
    token: string,
    body: {
      unitPrice: number;
      confirmedCapacityUnits: number;
      deliveryHours: number;
      qualityCertConfirmed: boolean;
      notes: string;
    }
  ) =>
    apiFetch<{
      submitted: boolean;
      caseId: string;
      supplierId: string;
      submittedAtIso: string;
      createdEvidenceCount: number;
      contradictionsDetected: number;
      reviewHoldQueued: boolean;
    }>(`/api/v1/public/supplier-quote/${encodeURIComponent(token)}`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
};

export interface FragilitySimulationResult {
  classification:
    | "SAFE"
    | "BUFFER_VIOLATED"
    | "PHYSICAL_STOCKOUT"
    | "ECONOMICALLY_DISADVANTAGEOUS"
    | "WOULD_INVALIDATE"
    | "CAPACITY_INFEASIBLE"
    | "INSUFFICIENT_EVIDENCE";
  reasons: string[];
  timeline: {
    runwayHours: string;
    originalFallbackCutoffHours: string;
    emergencyConfirmationCutoffHours: string;
    standardArrivalHours: string;
    emergencyArrivalHours: string;
  };
  requiredSplit: {
    emergencyUnits: number;
    balanceUnits: number;
    minimumSafeBridgeUnits: number;
  };
  margins: {
    bufferMarginMinutes: string;
    bufferMarginSeconds: string;
    physicalStockoutMarginHours: string;
    residualDowntimeHours: string;
  };
  economics: {
    acceptDelayTotalInr: string;
    bridgeTotalInr: string;
    savingsVsDelayInr: string;
    incrementalSpendInr: string;
    isEconomicallyTie: boolean;
  };
  boundaries: {
    maxSupplierDelayHours: string | null;
    maxDailyConsumptionRate: string | null;
    minEmergencyCapacityUnits: number;
    maxApprovalDelayHours: string | null;
    breakEvenFreightPremiumPerUnit: string | null;
    nearestUnsafeAllocationUnits: number | null;
  };
  insights: {
    unitCliffMessage: string | null;
    incrementalProtectionMessage: string | null;
  };
}

export interface ErpDispatchResult {
  dispatchId: string;
  eventId: string;
  idempotencyKey: string;
  receiptId: string;
  mode: "LOCAL_SANDBOX" | "EXTERNAL_SANDBOX";
  isLocalSimulation: boolean;
  simulationLabel: "ERP SANDBOX — SIMULATED PROCUREMENT";
  destinationName: string;
  destinationDisplay: string;
  httpStatus: number;
  latencyMs: number;
  acknowledgementRef: string;
  signatureVerified: boolean;
  status: "ACKNOWLEDGED" | "FAILED";
  errorMessage: string | null;
  createdAtIso: string;
  payloadPreview: {
    supplierId: string;
    supplierName: string;
    strategy: string;
    emergencyUnits: number;
    balanceUnits: number;
    totalCostInr: string;
  };
}
