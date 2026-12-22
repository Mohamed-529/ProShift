import { createHash, randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import {
  buildRecoveryPackDocument,
  canonicalJson,
  computeRecoveryPackDigest,
  renderRecoveryPackPdf,
  type RecoveryPackDocument,
} from "../../domain/recovery-pack.js";
import {
  evaluateRescuePlan,
  type RescueStrategyType,
} from "../../domain/rescue-planner.js";
import type { AuthenticatedSession } from "../auth.js";
import { withTransactionOrAtomic } from "../db.js";
import { ApiError } from "../errors.js";
import { MongoRepository } from "../repositories.js";

export interface StoredRecoveryPack {
  readonly orgId: string;
  readonly caseId: string;
  readonly receiptId: string;
  readonly sha256Digest: string;
  readonly pack: RecoveryPackDocument;
  readonly createdByUserId: string;
  readonly createdAtIso: string;
}

export type ReceiptVerificationLabel =
  | "Integrity verified against stored receipt"
  | "Historical receipt — approval superseded"
  | "Document differs from stored receipt"
  | "Verification unavailable";

export async function generateRecoveryPack(
  db: Db,
  session: AuthenticatedSession,
  params: {
    caseId: string;
    supplierId?: string | undefined;
    strategy?: RescueStrategyType | undefined;
    customExpediteQty?: number | undefined;
    expeditePremiumPerUnit?: number | undefined;
    expeditedArrivalHours?: number | undefined;
    fixedExpediteCost?: number | undefined;
    elapsedHours?: number | undefined;
    isSimulationOnly?: boolean | undefined;
    idempotencyKey?: string | undefined;
  }
): Promise<StoredRecoveryPack> {
  const repo = new MongoRepository(db);
  const isSimulationOnly = Boolean(params.isSimulationOnly);

  const payloadHash = createHash("sha256")
    .update(
      canonicalJson({
        orgId: session.orgId,
        actorId: session.userId,
        caseId: params.caseId,
        supplierId: params.supplierId ?? null,
        strategy: params.strategy ?? null,
        customExpediteQty: params.customExpediteQty ?? null,
        expeditePremiumPerUnit: params.expeditePremiumPerUnit ?? null,
        expeditedArrivalHours: params.expeditedArrivalHours ?? null,
        fixedExpediteCost: params.fixedExpediteCost ?? null,
        isSimulationOnly,
      }),
      "utf8"
    )
    .digest("hex");

  const tx = await withTransactionOrAtomic(db.client, async (mongoSession) => {
    if (params.idempotencyKey) {
      const existing = await db.collection<{
        orgId: string;
        scope: string;
        key: string;
        payloadHash: string;
        responseBody: StoredRecoveryPack;
      }>("idempotency_records").findOne(
        {
          orgId: session.orgId,
          scope: `RECOVERY_PACK_GENERATE:${session.userId}:${params.caseId}`,
          key: params.idempotencyKey,
        },
        mongoSession ? { session: mongoSession } : undefined
      );
      if (existing) {
        if (existing.payloadHash !== payloadHash) {
          throw new ApiError(
            409,
            "IDEMPOTENCY_CONFLICT",
            "Idempotency key already used with a different recovery pack payload."
          );
        }
        return existing.responseBody;
      }
    }

    const c = await repo.getCase(session.orgId, params.caseId, mongoSession);
    const suppliers = await repo.listSuppliers(session.orgId, params.caseId, mongoSession);
    const allEv = await repo.listEvidence(session.orgId, params.caseId, mongoSession);
    const snapshots = await repo.listSnapshots(session.orgId, params.caseId, mongoSession);

    const activeSnap = snapshots.find((s) => s.status === "ACTIVE") ?? null;
    const authoritativeSnap = activeSnap;

    if (!isSimulationOnly) {
      if (
        params.expeditePremiumPerUnit !== undefined ||
        params.expeditedArrivalHours !== undefined ||
        params.fixedExpediteCost !== undefined ||
        params.customExpediteQty !== undefined
      ) {
        throw new ApiError(
          422,
          "CLIENT_FINANCIAL_OVERRIDE_FORBIDDEN",
          "Authoritative recovery packs must use server-verified financial inputs; set isSimulationOnly=true for hypothetical overrides."
        );
      }

      const unresolved = allEv.filter(
        (e) =>
          e.componentId === c.inventory.componentId &&
          e.rejectedReason === undefined &&
          (e.status === "CONFLICT" || e.status === "UNVERIFIED")
      );
      if (unresolved.length > 0 || c.state === "INVALIDATED_REOPENED") {
        throw new ApiError(
          409,
          "REVIEW_HOLD_CONTRADICTION",
          "Cannot generate authoritative recovery pack while unresolved contradictions or reopened approval exist."
        );
      }
      if ((c.state !== "APPROVED" && c.state !== "EXECUTED") || !authoritativeSnap) {
        throw new ApiError(
          409,
          "APPROVAL_SNAPSHOT_REQUIRED",
          "Authoritative recovery pack requires a valid APPROVED or EXECUTED case state with a matching approval snapshot."
        );
      }
      if (params.supplierId !== undefined && params.supplierId !== authoritativeSnap.approvedSupplierId) {
        throw new ApiError(
          409,
          "APPROVED_SUPPLIER_MISMATCH",
          `Requested supplier "${params.supplierId}" does not match approved supplier "${authoritativeSnap.approvedSupplierId}".`
        );
      }
      if (
        authoritativeSnap.approvedStrategy !== undefined &&
        params.strategy !== undefined &&
        params.strategy !== authoritativeSnap.approvedStrategy
      ) {
        throw new ApiError(
          409,
          "APPROVED_PLAN_MISMATCH",
          `Requested strategy "${params.strategy}" does not match approved strategy "${authoritativeSnap.approvedStrategy}".`
        );
      }
    }

    const targetSupId = params.supplierId ?? authoritativeSnap?.approvedSupplierId ?? null;
    if (!targetSupId) {
      throw new ApiError(422, "INCOMPLETE_RECOVERY_EVIDENCE", "Supplier ID is required for recovery pack.");
    }
    const targetSup = suppliers.find((s) => s.id === targetSupId);
    if (!targetSup) {
      throw new ApiError(422, "INCOMPLETE_RECOVERY_EVIDENCE", `Unknown supplier "${targetSupId}" for case "${params.caseId}".`);
    }

    // Authoritative non-synthetic cases must have verified emergency freight & arrival terms on server records
    if (!isSimulationOnly && !c.inventory.isSyntheticAssumption) {
      if (targetSup.expeditePremiumPerUnit === undefined || targetSup.expeditedArrivalHours === undefined) {
        throw new ApiError(
          422,
          "EVIDENCE_REQUIRED",
          "Verified emergency freight premium and expedited arrival terms are required for authoritative recovery pack."
        );
      }
    }

    const allowClockOverride = c.inventory.isSyntheticAssumption || process.env["NODE_ENV"] === "test";
    const derivedElapsed = allowClockOverride
      ? 0
      : Math.max(0, (Date.now() - Date.parse(c.inventory.incidentTimestampIso)) / 3_600_000);
    const effectiveElapsed =
      allowClockOverride && params.elapsedHours !== undefined
        ? Math.max(0, params.elapsedHours)
        : Number.isFinite(derivedElapsed)
          ? derivedElapsed
          : 0;
    const defaultRevisedArrival =
      Number(targetSup.deliveryHours) + effectiveElapsed + Number(c.inventory.approvalDurationHours);

    const expeditePremium = isSimulationOnly
      ? (params.expeditePremiumPerUnit ?? Number(targetSup.expeditePremiumPerUnit ?? 100))
      : Number(targetSup.expeditePremiumPerUnit ?? 100);
    const expeditedArrival = isSimulationOnly
      ? (params.expeditedArrivalHours ?? Number(targetSup.expeditedArrivalHours ?? 100))
      : Number(targetSup.expeditedArrivalHours ?? 100);
    const fixedCost = isSimulationOnly
      ? (params.fixedExpediteCost ?? Number(targetSup.fixedExpediteCost ?? 0))
      : Number(targetSup.fixedExpediteCost ?? 0);

    const effectiveCustomQty = isSimulationOnly
      ? params.customExpediteQty
      : authoritativeSnap?.approvedExpediteUnits;

    const plan = evaluateRescuePlan({
      currency: c.inventory.currency,
      availableInventoryUnits: c.inventory.availableInventoryUnits,
      dailyConsumptionUnits: c.inventory.dailyConsumptionUnits,
      orderQuantityUnits: c.inventory.requiredQuantityUnits,
      baseUnitPrice: targetSup.unitPrice,
      expeditePremiumPerUnit: expeditePremium,
      fixedExpediteCost: fixedCost,
      downtimeCostPerHour: c.inventory.downtimeCostPerHour,
      revisedArrivalHours: defaultRevisedArrival,
      expeditedArrivalHours: expeditedArrival,
      safetyBufferHours: c.inventory.safetyBufferHours,
      availableEmergencyCapacityUnits: targetSup.confirmedCapacityUnits,
      customExpediteUnits: effectiveCustomQty,
      incidentTimestampIso: c.inventory.incidentTimestampIso,
      approvalDurationHours: c.inventory.approvalDurationHours,
    });

    if (!isSimulationOnly && (plan.status === "INFEASIBLE" || plan.status === "INFEASIBLE_UNDER_SAFETY_BUFFER")) {
      throw new ApiError(422, "INFEASIBLE_RESCUE_PLAN", plan.statusReason);
    }

    const effectiveStrategy =
      params.strategy ??
      (!isSimulationOnly ? authoritativeSnap?.approvedStrategy : undefined);
    const selectedStrategy = effectiveStrategy
      ? plan.strategies.find((s) => s.strategy === effectiveStrategy)
      : undefined;

    const evidenceVersions: Record<string, number> = {};
    for (const ev of allEv) {
      if (ev.supplierId === targetSup.id && ev.status === "VERIFIED") {
        evidenceVersions[ev.id] = ev.version;
      }
    }

    const receiptId = `RCP-${c.caseId}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();
    const pack = buildRecoveryPackDocument({
      receiptId,
      orgId: session.orgId,
      caseId: c.caseId,
      componentId: c.inventory.componentId,
      supplierId: targetSup.id,
      supplierName: targetSup.name,
      generatedAtIso: now,
      policyVersion: c.policyVersion,
      approvalVersion: activeSnap?.caseVersion ?? null,
      snapshotId: activeSnap?.snapshotId ?? null,
      evidenceVersions,
      isSimulationOnly,
      baseUnitPrice: targetSup.unitPrice,
      expeditePremiumPerUnit: expeditePremium,
      expeditedArrivalHours: expeditedArrival,
      revisedArrivalHours: defaultRevisedArrival,
      plan,
      selectedStrategy,
    });

    const sha256Digest = computeRecoveryPackDigest(pack);
    const stored: StoredRecoveryPack = {
      orgId: session.orgId,
      caseId: c.caseId,
      receiptId,
      sha256Digest,
      pack,
      createdByUserId: session.userId,
      createdAtIso: now,
    };

    await db
      .collection("recovery_packs")
      .insertOne(stored, mongoSession ? { session: mongoSession } : undefined);
    await repo.appendAuditEvents(
      [
        {
          orgId: session.orgId,
          eventId: `EVT-${c.caseId}-${randomUUID().slice(0, 6)}`,
          caseId: c.caseId,
          timestampIso: now,
          actorId: session.userId,
          actorRole: session.role === "PROCUREMENT_MANAGER" ? "PROCUREMENT_MANAGER" : "SUPPLY_CHAIN_ANALYST",
          action: isSimulationOnly ? "RECOVERY_PACK_PREVIEW_GENERATED" : "RECOVERY_PACK_GENERATED",
          fromState: c.state,
          toState: c.state,
          version: c.version,
          evidenceIds: Object.keys(evidenceVersions),
          reason: `Generated ${pack.watermark} (${receiptId}, sha256=${sha256Digest.slice(0, 12)})`,
        },
      ],
      mongoSession
    );
    if (params.idempotencyKey) {
      await db.collection("idempotency_records").insertOne(
        {
          orgId: session.orgId,
          scope: `RECOVERY_PACK_GENERATE:${session.userId}:${params.caseId}`,
          key: params.idempotencyKey,
          payloadHash,
          responseStatus: 201,
          responseBody: stored,
          createdAtIso: now,
        },
        mongoSession ? { session: mongoSession } : undefined
      );
    }

    return stored;
  });
  return tx.result;
}

export async function getStoredRecoveryPack(
  db: Db,
  orgId: string,
  caseId: string,
  receiptId: string
): Promise<StoredRecoveryPack> {
  const found = await db
    .collection<StoredRecoveryPack>("recovery_packs")
    .findOne({ orgId, caseId, receiptId });
  if (!found) {
    throw new ApiError(404, "RECEIPT_NOT_FOUND", `Recovery pack receipt "${receiptId}" not found.`);
  }
  return found;
}

export async function listRecoveryPacksForCase(
  db: Db,
  orgId: string,
  caseId: string
): Promise<StoredRecoveryPack[]> {
  return db
    .collection<StoredRecoveryPack>("recovery_packs")
    .find({ orgId, caseId })
    .sort({ createdAtIso: -1 })
    .limit(20)
    .toArray();
}

export async function exportRecoveryPackPdf(stored: StoredRecoveryPack): Promise<Buffer> {
  return renderRecoveryPackPdf(stored.pack, stored.sha256Digest);
}

export async function verifyRecoveryPackReceipt(
  db: Db,
  orgId: string,
  caseId: string,
  params: {
    receiptId: string;
    document?: RecoveryPackDocument | undefined;
    providedDigest?: string | undefined;
  }
): Promise<{
  verified: boolean;
  label: ReceiptVerificationLabel;
  storedDigest: string;
  computedDigest: string;
}> {
  const stored = await db
    .collection<StoredRecoveryPack>("recovery_packs")
    .findOne({ orgId, caseId, receiptId: params.receiptId });

  if (!stored) {
    return {
      verified: false,
      label: "Verification unavailable",
      storedDigest: "",
      computedDigest: "",
    };
  }

  const targetDoc = params.document ?? stored.pack;
  const computedDigest = computeRecoveryPackDigest(targetDoc);
  const digestMatches =
    computedDigest === stored.sha256Digest &&
    (params.providedDigest === undefined || params.providedDigest === stored.sha256Digest);

  if (!digestMatches) {
    return {
      verified: false,
      label: "Document differs from stored receipt",
      storedDigest: stored.sha256Digest,
      computedDigest,
    };
  }

  const repo = new MongoRepository(db);
  const snapshots = await repo.listSnapshots(orgId, caseId);
  if (stored.pack.snapshotId) {
    const snap = snapshots.find((s) => s.snapshotId === stored.pack.snapshotId);
    if (!snap || snap.status !== "ACTIVE") {
      return {
        verified: false,
        label: "Historical receipt — approval superseded",
        storedDigest: stored.sha256Digest,
        computedDigest,
      };
    }
  }

  return {
    verified: true,
    label: "Integrity verified against stored receipt",
    storedDigest: stored.sha256Digest,
    computedDigest,
  };
}
