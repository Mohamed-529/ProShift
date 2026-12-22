import { createHash, randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import { extractWithReliableGeminiCache } from "./extraction-cache-service.js";
import { extractEvidenceOffline } from "../../ai/offline-adapter.js";
import { PROMPT_VERSION } from "../../ai/prompts.js";
import type { DocumentType, ExtractionOutput } from "../../ai/schemas.js";
import { validateExtractionOutput } from "../../ai/validator.js";
import { buildCaseDependencyGraph } from "../../domain/dependency-graph.js";
import { processEvidenceUpdate } from "../../domain/invalidation.js";
import { diffHoursIso } from "../../domain/inventory.js";
import { Decimal } from "../../domain/money.js";
import type { RecoveryCaseState } from "../../domain/state-machine.js";
import type { Actor } from "../../domain/types.js";
import { toDomainActor, type AuthenticatedSession } from "../auth.js";
import { getConfig } from "../config.js";
import { parseUploadedDocument } from "../doc-parser.js";
import { getMongoClient, withTransactionOrAtomic } from "../db.js";
import { ApiError } from "../errors.js";
import {
  MongoRepository,
  type StoredEvidence,
  type StoredSupplier,
} from "../repositories.js";

export type ExtractionModeLabel =
  | "LIVE_GEMINI"
  | "GEMINI_FALLBACK"
  | "VALIDATED_CACHE"
  | "OFFLINE_DETERMINISTIC"
  | "HUMAN_REVIEW_REQUIRED"
  | "PROVIDER_UNAVAILABLE";

export async function ingestDocumentOrEmail(
  db: Db,
  session: AuthenticatedSession,
  params: {
    caseId: string;
    filename: string;
    buffer: Buffer;
    declaredType?: DocumentType | undefined;
    useLiveGemini?: boolean | undefined;
    elapsedHours?: number | undefined;
    timestampIso?: string | undefined;
  }
): Promise<{
  documentId: string;
  deduplicated: boolean;
  parseStatus: string;
  extractionMode: ExtractionModeLabel;
  extracted: ExtractionOutput | null;
  createdEvidence: StoredEvidence[];
  humanReviewRequired: boolean;
  contradictionsDetected: number;
}> {
  const repo = new MongoRepository(db);
  const cfg = getConfig();
  const c = await repo.getCase(session.orgId, params.caseId);
  const suppliers = await repo.listSuppliers(session.orgId, params.caseId);
  const registry: Record<string, string> = {};
  for (const s of suppliers) registry[s.id] = s.name;

  const parsed = parseUploadedDocument({
    filename: params.filename,
    buffer: params.buffer,
    maxBytes: cfg.maxUploadBytes,
    declaredType: params.declaredType,
  });

  const now = params.timestampIso ?? new Date().toISOString();
  const { doc: savedDoc, deduplicated } = await repo.saveSourceDocument({
    orgId: session.orgId,
    caseId: params.caseId,
    documentId: parsed.documentId,
    filename: parsed.sanitizedFilename,
    documentType: parsed.documentType,
    contentHash: parsed.contentHash,
    uploadedAtIso: now,
    parseStatus: parsed.parseStatus,
    extractorVersion: PROMPT_VERSION,
    locationNotes: parsed.locationNotes,
    rawText: parsed.extractedText,
  });

  if (deduplicated) {
    return {
      documentId: savedDoc.documentId,
      deduplicated: true,
      parseStatus: parsed.parseStatus,
      extractionMode: "OFFLINE_DETERMINISTIC",
      extracted: null,
      createdEvidence: [],
      humanReviewRequired: false,
      contradictionsDetected: 0,
    };
  }

  if (parsed.parseStatus !== "PARSED") {
    await repo.appendAuditEvents([
      {
        orgId: session.orgId,
        eventId: `EVT-${params.caseId}-${randomUUID().slice(0, 6)}`,
        caseId: params.caseId,
        timestampIso: now,
        actorId: session.userId,
        actorRole: "SUPPLY_CHAIN_ANALYST",
        action: "DOCUMENT_ROUTED_HUMAN_REVIEW",
        fromState: c.state,
        toState: c.state,
        version: c.version,
        evidenceIds: [],
        reason: `${parsed.sanitizedFilename}: ${parsed.locationNotes}`,
      },
    ]);
    return {
      documentId: savedDoc.documentId,
      deduplicated,
      parseStatus: parsed.parseStatus,
      extractionMode: "HUMAN_REVIEW_REQUIRED",
      extracted: null,
      createdEvidence: [],
      humanReviewRequired: true,
      contradictionsDetected: 0,
    };
  }

  let extractionMode: ExtractionModeLabel = "OFFLINE_DETERMINISTIC";
  let extracted: ExtractionOutput;

  const shouldTryLive = params.useLiveGemini === true && Boolean(cfg.geminiApiKey);
  if (shouldTryLive) {
    const gemRes = await extractWithReliableGeminiCache(
      db,
      {
        orgId: session.orgId,
        input: {
          source_id: savedDoc.documentId,
          document_type: parsed.documentType,
          supplier_registry: registry,
          required_fields: [
            "supplier_id",
            "component_id",
            "unit_price",
            "confirmed_capacity_units",
            "revised_lead_time_days",
          ],
          document: parsed.extractedText,
        },
      },
      {
        apiKey: cfg.geminiApiKey,
        model: cfg.geminiModel,
        fallbackModel: cfg.geminiFallbackModel,
      }
    );
    if (gemRes.status === "OK" && gemRes.validation?.data) {
      extractionMode = gemRes.extractionMode;
      extracted = gemRes.validation.data;
    } else {
      // Never silently present offline results as live AI; label explicitly
      extractionMode = "PROVIDER_UNAVAILABLE";
      extracted = extractEvidenceOffline({
        source_id: savedDoc.documentId,
        document_type: parsed.documentType,
        supplier_registry: registry,
        required_fields: [
          "supplier_id",
          "component_id",
          "unit_price",
          "confirmed_capacity_units",
          "revised_lead_time_days",
        ],
        document: parsed.extractedText,
      });
    }
  } else {
    extracted = extractEvidenceOffline({
      source_id: savedDoc.documentId,
      document_type: parsed.documentType,
      supplier_registry: registry,
      required_fields: [
        "supplier_id",
        "component_id",
        "unit_price",
        "confirmed_capacity_units",
        "revised_lead_time_days",
      ],
      document: parsed.extractedText,
    });
    const val = validateExtractionOutput(extracted, {
      sourceId: savedDoc.documentId,
      registry,
      rawDocument: parsed.extractedText,
    });
    if (!val.valid) {
      extractionMode = "HUMAN_REVIEW_REQUIRED";
    }
  }

  // Persist extracted supplier claims as UNVERIFIED (AI NEVER auto-verifies!)
  const createdEvidence: StoredEvidence[] = [];
  if (
    extracted.supplier_id !== null &&
    extracted.component_id !== null &&
    !extracted.suspicious_content_detected
  ) {
    const existingAll = await repo.listEvidence(session.orgId, params.caseId);
    const makeEv = (
      field: StoredEvidence["field"],
      value: string | number | boolean | null,
      unit: string | null,
      excerpt: string
    ): StoredEvidence => {
      const priorForField = existingAll.filter(
        (e) => e.supplierId === extracted.supplier_id && e.field === field
      );
      const maxVer = priorForField.reduce((m, e) => Math.max(m, e.version), 0);
      const nextVer = maxVer + 1;
      const fieldContradictionMap: Record<StoredEvidence["field"], readonly string[]> = {
        deliveryHours: ["lead_time_days", "revised_lead_time_days", "deliveryHours"],
        unitPrice: ["unit_price", "unitPrice"],
        capacityUnits: ["confirmed_capacity_units", "capacityUnits"],
        qualityCert: ["quality_certificate_claim", "qualityCert"],
        validityDate: ["validityDate"],
        other: ["other"],
      };
      const isFieldContradicted = extracted.contradictions.some((ct) =>
        fieldContradictionMap[field].includes(ct.field)
      );
      return {
        orgId: session.orgId,
        id: `EV-${savedDoc.documentId}-${field}-V${nextVer}`,
        caseId: params.caseId,
        supplierId: extracted.supplier_id as string,
        componentId: extracted.component_id as string,
        field,
        value,
        unit,
        status: isFieldContradicted ? "CONFLICT" : "UNVERIFIED",
        sourceDocumentId: savedDoc.documentId,
        sourceExcerpt: excerpt,
        observedAtIso: now,
        version: nextVer,
        contentHash: createHash("sha256")
          .update(`${savedDoc.documentId}|${field}|${String(value)}`)
          .digest("hex")
          .slice(0, 16),
        isSyntheticAssumption: false,
        extractionMode,
      };
    };

    if (extracted.revised_lead_time_days !== null) {
      const ex =
        extracted.evidence.find((e) => e.field === "revised_lead_time_days")?.source_excerpt ??
        "";
      const hrs = new Decimal(extracted.revised_lead_time_days).mul(24).toNumber();
      const ev = makeEv("deliveryHours", hrs, "hours", ex);
      await repo.saveEvidence(ev);
      createdEvidence.push(ev);
    }
    if (extracted.unit_price !== null && extracted.price_status === "CONFIRMED") {
      const ex =
        extracted.evidence.find((e) => e.field === "unit_price")?.source_excerpt ?? "";
      const ev = makeEv("unitPrice", extracted.unit_price, `${extracted.currency ?? "INR"}/unit`, ex);
      await repo.saveEvidence(ev);
      createdEvidence.push(ev);
    }
    if (extracted.confirmed_capacity_units !== null) {
      const ex =
        extracted.evidence.find((e) => e.field === "confirmed_capacity_units")?.source_excerpt ??
        "";
      const ev = makeEv("capacityUnits", extracted.confirmed_capacity_units, "units", ex);
      await repo.saveEvidence(ev);
      createdEvidence.push(ev);
    }
  }

  await repo.appendAuditEvents([
    {
      orgId: session.orgId,
      eventId: `EVT-${params.caseId}-${randomUUID().slice(0, 6)}`,
      caseId: params.caseId,
      timestampIso: now,
      actorId: session.userId,
      actorRole: toDomainActor(session).role,
      action: "DOCUMENT_INGESTED",
      fromState: c.state,
      toState: c.state,
      version: c.version,
      evidenceIds: createdEvidence.map((e) => e.id),
      reason: `Ingested ${savedDoc.filename} (${extractionMode}); contradictions=${extracted.contradictions.length}`,
    },
  ]);

  return {
    documentId: savedDoc.documentId,
    deduplicated,
    parseStatus: parsed.parseStatus,
    extractionMode,
    extracted,
    createdEvidence,
    humanReviewRequired: extracted.human_review_required || createdEvidence.length === 0,
    contradictionsDetected: extracted.contradictions.length,
  };
}

export async function verifyOrRejectEvidence(
  db: Db,
  session: AuthenticatedSession,
  params: {
    caseId: string;
    evidenceId: string;
    decision: "VERIFY" | "REJECT";
    reason: string;
    elapsedHours?: number | undefined;
    timestampIso?: string | undefined;
    idempotencyKey?: string | undefined;
  }
): Promise<{
  evidence: StoredEvidence;
  revalidationStatus: string | null;
  caseState: string;
  caseVersion: number;
  recalculatedImpact: Record<string, unknown> | null;
}> {
  const repo = new MongoRepository(db);
  const scope = `evidence_${params.decision.toLowerCase()}`;
  if (params.idempotencyKey) {
    const cached = await repo.checkIdempotency<{
      evidence: StoredEvidence;
      revalidationStatus: string | null;
      caseState: string;
      caseVersion: number;
      recalculatedImpact: Record<string, unknown> | null;
    }>(session.orgId, scope, params.idempotencyKey);
    if (cached) return cached;
  }

  const client = await getMongoClient();
  const now = params.timestampIso ?? new Date().toISOString();

  const { result } = await withTransactionOrAtomic(client, async (txSession) => {
    const c = await repo.getCase(session.orgId, params.caseId, txSession);
    const ev = await repo.getEvidence(session.orgId, params.caseId, params.evidenceId, txSession);
    const suppliers = await repo.listSuppliers(session.orgId, params.caseId, txSession);
    const allEv = await repo.listEvidence(session.orgId, params.caseId, txSession);
    const snapshots = await repo.listSnapshots(session.orgId, params.caseId, txSession);
    const audit = await repo.listAuditEvents(session.orgId, params.caseId);

    if (params.decision === "REJECT") {
      const rejected: StoredEvidence = {
        ...ev,
        status: "CONFLICT",
        rejectedReason: params.reason,
      };
      await repo.saveEvidence(rejected, txSession);
      await repo.appendAuditEvents(
        [
          {
            orgId: session.orgId,
            eventId: `EVT-${c.caseId}-${randomUUID().slice(0, 6)}`,
            caseId: c.caseId,
            timestampIso: now,
            actorId: session.userId,
            actorRole: toDomainActor(session).role,
            action: "EVIDENCE_REJECTED",
            fromState: c.state,
            toState: c.state,
            version: c.version,
            evidenceIds: [ev.id],
            reason: params.reason,
          },
        ],
        txSession
      );
      return {
        evidence: rejected,
        revalidationStatus: null,
        caseState: c.state,
        caseVersion: c.version,
        recalculatedImpact: null,
      };
    }

    // Validate scope, freshness, version, and materiality BEFORE mutating any evidence or supplier!
    const serverNow = new Date().toISOString();
    const allowOverride = c.inventory.isSyntheticAssumption || process.env["NODE_ENV"] === "test";
    const effectiveNow = allowOverride && params.timestampIso ? params.timestampIso : serverNow;

    if (ev.caseId !== c.caseId || ev.componentId !== c.inventory.componentId) {
      await repo.appendAuditEvents(
        [
          {
            orgId: session.orgId,
            eventId: `EVT-${c.caseId}-${randomUUID().slice(0, 6)}`,
            caseId: c.caseId,
            timestampIso: effectiveNow,
            actorId: session.userId,
            actorRole: toDomainActor(session).role,
            action: "EVIDENCE_UNRELATED_IGNORED",
            fromState: c.state,
            toState: c.state,
            version: c.version,
            evidenceIds: [ev.id],
            reason: `Component/case mismatch (${ev.componentId} != ${c.inventory.componentId}); supplier untouched.`,
          },
        ],
        txSession
      );
      return {
        evidence: ev,
        revalidationStatus: "UNRELATED_NO_CHANGE",
        caseState: c.state,
        caseVersion: c.version,
        recalculatedImpact: null,
      };
    }

    if (ev.expiresAtIso !== undefined && Date.parse(ev.expiresAtIso) <= Date.parse(effectiveNow)) {
      throw new ApiError(409, "EXPIRED_EVIDENCE", `Evidence "${ev.id}" expired at ${ev.expiresAtIso}.`);
    }

    const priorSameField = allEv
      .filter(
        (e) =>
          e.supplierId === ev.supplierId &&
          e.componentId === ev.componentId &&
          e.field === ev.field &&
          e.id !== ev.id &&
          e.rejectedReason === undefined
      )
      .sort((a, b) => b.version - a.version)[0];

    const verified: StoredEvidence = { ...ev, status: "VERIFIED" };
    const targetSup = suppliers.find((s) => s.id === verified.supplierId);
    const updatedSup: StoredSupplier | undefined = targetSup
      ? {
          ...targetSup,
          ...(verified.field === "deliveryHours" ? { deliveryHours: Number(verified.value) } : {}),
          ...(verified.field === "unitPrice" ? { unitPrice: Number(verified.value), priceStatus: "CONFIRMED" as const } : {}),
          ...(verified.field === "capacityUnits" ? { confirmedCapacityUnits: Number(verified.value) } : {}),
          ...(verified.field === "qualityCert" ? { qualityCertStatus: "VERIFIED" as const } : {}),
          evidenceStatus: "VERIFIED",
          missingEvidenceFields: targetSup.missingEvidenceFields.filter((f) => f !== verified.field),
          evidenceIds: Array.from(new Set([...targetSup.evidenceIds, verified.id])),
          updatedAtIso: effectiveNow,
        }
      : undefined;

    const activeSnap = snapshots.find((s) => s.status === "ACTIVE");
    const domainCase: RecoveryCaseState = {
      caseId: c.caseId,
      state: c.state,
      version: c.version,
      policyVersion: c.policyVersion,
      approvalSnapshots: snapshots.map((s) => Object.freeze({ ...s })),
      auditLog: audit,
      processedIdempotencyKeys: [],
    };

    const graph = buildCaseDependencyGraph({
      caseId: c.caseId,
      componentId: c.inventory.componentId,
      suppliers,
      evidenceRecords: allEv.map((e) => (e.id === verified.id ? verified : e)),
      recommendedSupplierId: activeSnap?.approvedSupplierId ?? suppliers[0]?.id ?? "SUP-B",
      approvedSupplierId: activeSnap?.approvedSupplierId,
      approvalSnapshotId: activeSnap?.snapshotId,
    });

    const derivedElapsed = Math.max(
      0,
      diffHoursIso(c.inventory.incidentTimestampIso, effectiveNow).toNumber()
    );
    const effectiveElapsed =
      allowOverride && params.elapsedHours !== undefined
        ? Math.max(0, params.elapsedHours)
        : derivedElapsed;

    const reval = processEvidenceUpdate({
      currentCase: domainCase,
      graph,
      inventory: c.inventory,
      timestampIso: effectiveNow,
      priorVersion: priorSameField?.version,
      priorObservedAtIso: priorSameField?.observedAtIso,
      update: {
        idempotencyKey: params.idempotencyKey ?? `verify-${verified.id}`,
        elapsedHours: effectiveElapsed,
        evidence: verified,
        updatedSupplier: updatedSup,
      },
    });

    if (reval.status === "STALE_IGNORED" || reval.status === "DUPLICATE_IGNORED") {
      await repo.appendAuditEvents(
        [
          {
            orgId: session.orgId,
            eventId: `EVT-${c.caseId}-${randomUUID().slice(0, 6)}`,
            caseId: c.caseId,
            timestampIso: effectiveNow,
            actorId: session.userId,
            actorRole: toDomainActor(session).role,
            action: `EVIDENCE_${reval.status}`,
            fromState: c.state,
            toState: c.state,
            version: c.version,
            evidenceIds: [ev.id],
            reason: reval.reason,
          },
        ],
        txSession
      );
      return {
        evidence: ev,
        revalidationStatus: reval.status,
        caseState: c.state,
        caseVersion: c.version,
        recalculatedImpact: null,
      };
    }

    // Only persist case, evidence, supplier, snapshot, and audit atomically after validation passes
    let finalState = c.state;
    let finalVersion = c.version;
    if (reval.nextCase.state !== c.state) {
      const updatedCase = await repo.updateCaseOptimistic(
        session.orgId,
        c.caseId,
        c.version,
        { state: reval.nextCase.state, updatedAtIso: effectiveNow },
        txSession
      );
      finalState = updatedCase.state;
      finalVersion = updatedCase.version;
      for (const snap of reval.nextCase.approvalSnapshots) {
        await repo.saveSnapshot({ ...snap, orgId: session.orgId }, txSession);
      }
    }

    await repo.saveEvidence(verified, txSession);
    if (updatedSup) {
      await repo.upsertSupplier(updatedSup, txSession);
    }

    const newAuditEvents = reval.nextCase.auditLog.slice(audit.length);
    if (newAuditEvents.length > 0) {
      await repo.appendAuditEvents(
        newAuditEvents.map((e) => ({ ...e, orgId: session.orgId })),
        txSession
      );
    } else {
      await repo.appendAuditEvents(
        [
          {
            orgId: session.orgId,
            eventId: `EVT-${c.caseId}-${randomUUID().slice(0, 6)}`,
            caseId: c.caseId,
            timestampIso: now,
            actorId: session.userId,
            actorRole: toDomainActor(session).role,
            action: "EVIDENCE_VERIFIED",
            fromState: c.state,
            toState: finalState,
            version: finalVersion,
            evidenceIds: [verified.id],
            reason: params.reason,
          },
        ],
        txSession
      );
    }

    const impactPayload = reval.recalculatedImpact
      ? {
          currency: reval.recalculatedImpact.currency,
          procurementCost: reval.recalculatedImpact.procurementCost.toFixed(2),
          downtimeCost: reval.recalculatedImpact.downtimeCost.toFixed(2),
          totalActualLoss: reval.recalculatedImpact.totalActualLoss.toFixed(2),
          revenueExposure: reval.recalculatedImpact.revenueExposure.toFixed(2),
          arrivalHours: reval.recalculatedImpact.arrivalHours.toString(),
          downtimeHours: reval.recalculatedImpact.downtimeHours.toString(),
          shortageUnits: reval.recalculatedImpact.shortageUnits,
        }
      : null;

    const out = {
      evidence: verified,
      revalidationStatus: reval.status,
      caseState: finalState,
      caseVersion: finalVersion,
      recalculatedImpact: impactPayload,
    };

    if (params.idempotencyKey) {
      await repo.saveIdempotency(session.orgId, scope, params.idempotencyKey, out, txSession);
    }
    return out;
  });

  return result;
}

export function mapActorForAudit(actor: Actor): Actor {
  return actor;
}

export function ensureCaseIdPresent(caseId: string): string {
  if (!caseId.trim()) {
    throw new ApiError(400, "INVALID_CASE_ID", "Case ID is required.");
  }
  return caseId;
}
