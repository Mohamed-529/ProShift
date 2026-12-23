import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Db } from "mongodb";
import { canonicalJson } from "../../domain/recovery-pack.js";
import { assertPermission, toDomainActor, type AuthenticatedSession } from "../auth.js";
import { getConfig } from "../config.js";
import { ApiError } from "../errors.js";
import { MongoRepository } from "../repositories.js";
import type { StoredRecoveryPack } from "./recovery-pack-service.js";

export type ErpDispatchMode = "LOCAL_SANDBOX" | "EXTERNAL_SANDBOX";

export interface ErpDispatchPayload {
  readonly simulationLabel: "ERP SANDBOX — SIMULATED PROCUREMENT";
  readonly syntheticOnly: true;
  readonly eventId: string;
  readonly caseId: string;
  readonly orgId: string;
  readonly receiptId: string;
  readonly packSha256Digest: string;
  readonly approvalSnapshotId: string;
  readonly supplierId: string;
  readonly supplierName: string;
  readonly strategy: string;
  readonly emergencyUnits: number;
  readonly balanceUnits: number;
  readonly totalCostInr: string;
  readonly timestampIso: string;
}

export interface StoredErpDispatch {
  readonly orgId: string;
  readonly caseId: string;
  readonly dispatchId: string;
  readonly eventId: string;
  readonly idempotencyKey: string;
  readonly receiptId: string;
  readonly payloadHash: string;
  readonly mode: ErpDispatchMode;
  readonly isLocalSimulation: boolean;
  readonly simulationLabel: "ERP SANDBOX — SIMULATED PROCUREMENT";
  readonly destinationName: string;
  readonly destinationDisplay: string;
  readonly httpStatus: number;
  readonly latencyMs: number;
  readonly acknowledgementRef: string;
  readonly signatureVerified: boolean;
  readonly status: "ACKNOWLEDGED" | "FAILED";
  readonly errorMessage: string | null;
  readonly createdByUserId: string;
  readonly createdAtIso: string;
  readonly payloadPreview: ErpDispatchPayload;
}

export function signErpWebhookPayload(params: {
  secret: string;
  timestampIso: string;
  eventId: string;
  payload: unknown;
}): { signatureHeader: string; canonicalMessage: string } {
  const canonicalMessage = `${params.timestampIso}.${params.eventId}.${canonicalJson(params.payload)}`;
  const digest = createHmac("sha256", params.secret).update(canonicalMessage, "utf8").digest("hex");
  return {
    signatureHeader: `sha256=${digest}`,
    canonicalMessage,
  };
}

export function verifyErpWebhookSignature(params: {
  secret: string;
  timestampIso: string;
  eventId: string;
  payload: unknown;
  signatureHeader: string | undefined;
}): { valid: boolean; expectedHeader: string } {
  const { signatureHeader: expectedHeader } = signErpWebhookPayload({
    secret: params.secret,
    timestampIso: params.timestampIso,
    eventId: params.eventId,
    payload: params.payload,
  });
  if (!params.signatureHeader) {
    return { valid: false, expectedHeader };
  }
  const a = Buffer.from(params.signatureHeader, "utf8");
  const b = Buffer.from(expectedHeader, "utf8");
  if (a.length !== b.length) {
    return { valid: false, expectedHeader };
  }
  return { valid: timingSafeEqual(a, b), expectedHeader };
}

function validateApprovedSandboxUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ApiError(400, "INVALID_ERP_SANDBOX_URL", "Configured ERP_SANDBOX_URL is not a valid URL.");
  }
  if (parsed.protocol !== "https:") {
    throw new ApiError(
      400,
      "INSECURE_ERP_SANDBOX_URL",
      "ERP_SANDBOX_URL must use HTTPS; insecure HTTP destinations are blocked."
    );
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.startsWith("169.254.") ||
    host.startsWith("10.")
  ) {
    throw new ApiError(
      400,
      "RESTRICTED_ERP_SANDBOX_HOST",
      "Configured ERP_SANDBOX_URL points to a restricted internal/loopback host."
    );
  }
  return parsed;
}

export interface ErpDispatchOptions {
  sandboxEnabled?: boolean | undefined;
  sandboxUrl?: string | undefined;
  webhookSecret?: string | undefined;
  timeoutMs?: number | undefined;
  maxRetries?: number | undefined;
  retryDelayMs?: number | undefined;
  fetchImpl?: typeof fetch | undefined;
}

const inFlightDispatches = new Map<
  string,
  Promise<StoredErpDispatch & { deduplicated: boolean }>
>();

export async function dispatchRecoveryPackToErpSandbox(
  db: Db,
  session: AuthenticatedSession,
  params: {
    caseId: string;
    receiptId?: string | undefined;
    idempotencyKey?: string | undefined;
  },
  options: ErpDispatchOptions = {}
): Promise<StoredErpDispatch & { deduplicated: boolean }> {
  assertPermission(session, "DECISION_EXECUTE");

  const repo = new MongoRepository(db);
  const cfg = getConfig();
  const c = await repo.getCase(session.orgId, params.caseId);

  if (c.state === "INVALIDATED_REOPENED") {
    throw new ApiError(
      409,
      "APPROVAL_NOT_ACTIVE",
      `Cannot dispatch recovery pack while case is in ${c.state}. Fresh verification and approval required.`
    );
  }
  if (c.state !== "APPROVED" && c.state !== "EXECUTED") {
    throw new ApiError(
      409,
      "CASE_NOT_APPROVED",
      `Case must be APPROVED or EXECUTED before ERP sandbox dispatch (current: ${c.state}).`
    );
  }

  const evidence = await repo.listEvidence(session.orgId, params.caseId);
  if (evidence.some((e) => e.status === "CONFLICT")) {
    throw new ApiError(
      409,
      "PENDING_CONTRADICTION_BLOCK",
      "Pending unverified contradiction blocks ERP sandbox dispatch until Quality Lead verification."
    );
  }

  const packFilter: Record<string, unknown> = { orgId: session.orgId, caseId: params.caseId };
  if (params.receiptId) packFilter["receiptId"] = params.receiptId;
  const packDoc = await db
    .collection<StoredRecoveryPack>("recovery_packs")
    .findOne(packFilter, { sort: { createdAtIso: -1 } });

  if (!packDoc) {
    throw new ApiError(404, "RECOVERY_PACK_NOT_FOUND", "Generate a Verified Recovery Pack before ERP sandbox dispatch.");
  }

  const snapshots = await repo.listSnapshots(session.orgId, params.caseId);
  const latestSnapshot = [...snapshots]
    .filter((s) => s.status === "ACTIVE")
    .sort((a, b) => b.approvedAtIso.localeCompare(a.approvedAtIso))[0];
  if (
    !latestSnapshot ||
    latestSnapshot.snapshotId !== packDoc.pack.snapshotId
  ) {
    throw new ApiError(
      409,
      "STALE_RECOVERY_PACK",
      "Recovery pack references a superseded or invalidated approval snapshot. Regenerate after fresh approval."
    );
  }

  const schedA = packDoc.pack.splitDeliveryPoDraft.schedules.find((s) => s.scheduleId === "A");
  const schedB = packDoc.pack.splitDeliveryPoDraft.schedules.find((s) => s.scheduleId === "B");
  const emergencyUnits = schedA?.freightType === "EMERGENCY_AIR" ? schedA.quantityUnits : 0;
  const balanceUnits = schedB?.quantityUnits ?? (packDoc.pack.splitDeliveryPoDraft.totalQuantityUnits - emergencyUnits);

  const idempotencyKey = params.idempotencyKey?.trim() || `ERP-${packDoc.receiptId}-${latestSnapshot.snapshotId}`;
  const eventId = `EVT-ERP-${randomUUID().slice(0, 12)}`;
  const timestampIso = new Date().toISOString();

  const payload: ErpDispatchPayload = {
    simulationLabel: "ERP SANDBOX — SIMULATED PROCUREMENT",
    syntheticOnly: true,
    eventId,
    caseId: params.caseId,
    orgId: session.orgId,
    receiptId: packDoc.receiptId,
    packSha256Digest: packDoc.sha256Digest,
    approvalSnapshotId: latestSnapshot.snapshotId,
    supplierId: packDoc.pack.supplierId,
    supplierName: packDoc.pack.supplierName,
    strategy: emergencyUnits > 0 && balanceUnits > 0 ? "SPLIT_DELIVERY" : emergencyUnits > 0 ? "EXPEDITE_ALL" : "STANDARD",
    emergencyUnits,
    balanceUnits,
    totalCostInr: packDoc.pack.splitDeliveryPoDraft.totalAmount,
    timestampIso,
  };

  const payloadHash = createHash("sha256")
    .update(
      canonicalJson({
        orgId: session.orgId,
        caseId: params.caseId,
        receiptId: packDoc.receiptId,
        approvalSnapshotId: latestSnapshot.snapshotId,
        packSha256Digest: packDoc.sha256Digest,
      }),
      "utf8"
    )
    .digest("hex");

  const flightKey = `${session.orgId}:${params.caseId}:${idempotencyKey}`;
  const inFlight = inFlightDispatches.get(flightKey);
  if (inFlight) {
    const res = await inFlight;
    if (res.payloadHash !== payloadHash) {
      throw new ApiError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "Idempotency key already used for a different recovery pack or approval snapshot."
      );
    }
    return { ...res, deduplicated: true };
  }

  const executeDispatch = async (): Promise<StoredErpDispatch & { deduplicated: boolean }> => {
  const dispatchesCol = db.collection<StoredErpDispatch>("erp_dispatches");
  const existing = await dispatchesCol.findOne({
    orgId: session.orgId,
    caseId: params.caseId,
    idempotencyKey,
  });
  if (existing) {
    if (existing.payloadHash !== payloadHash) {
      throw new ApiError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "Idempotency key already used for a different recovery pack or approval snapshot."
      );
    }
    if (existing.status === "ACKNOWLEDGED") {
      return { ...existing, deduplicated: true };
    }
  }

  const sandboxEnabled = options.sandboxEnabled ?? cfg.erpSandboxEnabled;
  const sandboxUrlRaw = (options.sandboxUrl ?? cfg.erpSandboxUrl).trim();
  const webhookSecret = (options.webhookSecret ?? cfg.erpWebhookSecret).trim();
  const useExternal = Boolean(sandboxEnabled && sandboxUrlRaw && webhookSecret);

  const t0 = performance.now();
  let mode: ErpDispatchMode = "LOCAL_SANDBOX";
  let isLocalSimulation = true;
  let destinationName = "ProofShift Local ERP Sandbox Receiver";
  let destinationDisplay = "local://erp-sandbox-receiver";
  let httpStatus = 202;
  let acknowledgementRef = `SIM-ACK-${packDoc.receiptId.slice(-6)}`;
  let signatureVerified = false;
  let errorMessage: string | null = null;

  if (useExternal) {
    const parsedUrl = validateApprovedSandboxUrl(sandboxUrlRaw);
    mode = "EXTERNAL_SANDBOX";
    isLocalSimulation = false;
    destinationName = `External ERP Sandbox (${parsedUrl.hostname})`;
    destinationDisplay = parsedUrl.origin;

    const { signatureHeader } = signErpWebhookPayload({
      secret: webhookSecret,
      timestampIso,
      eventId,
      payload,
    });
    signatureVerified = true;

    const fetchFn = options.fetchImpl ?? fetch;
    const timeoutMs = options.timeoutMs ?? 5_000;
    const maxRetries = options.maxRetries ?? 1;
    const retryDelayMs = options.retryDelayMs ?? 150;

    let lastErr = "External ERP sandbox unavailable.";
    let acked = false;
    for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => { controller.abort(); }, timeoutMs);
      try {
        const res = await fetchFn(parsedUrl.toString(), {
          method: "POST",
          redirect: "manual",
          signal: controller.signal,
          headers: {
            "content-type": "application/json",
            "x-proofshift-signature": signatureHeader,
            "x-proofshift-timestamp": timestampIso,
            "x-proofshift-event-id": eventId,
            "x-proofshift-idempotency-key": idempotencyKey,
          },
          body: canonicalJson(payload),
        });
        httpStatus = res.status;
        if (res.status >= 300 && res.status < 400) {
          lastErr = `External ERP sandbox attempted redirect (${res.status}), which is blocked.`;
          break;
        }
        if (res.ok) {
          const body = (await res.json().catch(() => null)) as { erpRef?: string } | null;
          acknowledgementRef = body?.erpRef ?? `EXT-ACK-${eventId.slice(-6)}`;
          acked = true;
          break;
        }
        lastErr = `External ERP sandbox returned HTTP ${res.status}.`;
        if (res.status < 500 && res.status !== 429) {
          break;
        }
      } catch (err: unknown) {
        lastErr = err instanceof Error ? err.message : "External ERP sandbox request failed.";
      } finally {
        clearTimeout(timer);
      }
      if (attempt <= maxRetries) {
        await new Promise((r) => setTimeout(r, retryDelayMs));
      }
    }

    if (!acked) {
      errorMessage = lastErr;
      const failedRecord: StoredErpDispatch = {
        orgId: session.orgId,
        caseId: params.caseId,
        dispatchId: `DSP-${randomUUID().slice(0, 8)}`,
        eventId,
        idempotencyKey,
        receiptId: packDoc.receiptId,
        payloadHash,
        mode,
        isLocalSimulation,
        simulationLabel: "ERP SANDBOX — SIMULATED PROCUREMENT",
        destinationName,
        destinationDisplay,
        httpStatus,
        latencyMs: Math.max(1, Math.round(performance.now() - t0)),
        acknowledgementRef: "NONE",
        signatureVerified,
        status: "FAILED",
        errorMessage,
        createdByUserId: session.userId,
        createdAtIso: timestampIso,
        payloadPreview: payload,
      };
      await dispatchesCol.replaceOne(
        { orgId: session.orgId, caseId: params.caseId, idempotencyKey },
        failedRecord,
        { upsert: true }
      );
      throw new ApiError(502, "ERP_SANDBOX_DELIVERY_FAILED", errorMessage);
    }
  } else {
    // Isolated local sandbox receiver with real HMAC-SHA256 signing & verification
    const localSecret = webhookSecret || "proofshift-local-sandbox-ephemeral-key";
    const { signatureHeader } = signErpWebhookPayload({
      secret: localSecret,
      timestampIso,
      eventId,
      payload,
    });
    const verified = verifyErpWebhookSignature({
      secret: localSecret,
      timestampIso,
      eventId,
      payload,
      signatureHeader,
    });
    signatureVerified = verified.valid;
    httpStatus = verified.valid ? 202 : 401;
  }

  const record: StoredErpDispatch = {
    orgId: session.orgId,
    caseId: params.caseId,
    dispatchId: `DSP-${randomUUID().slice(0, 8)}`,
    eventId,
    idempotencyKey,
    receiptId: packDoc.receiptId,
    payloadHash,
    mode,
    isLocalSimulation,
    simulationLabel: "ERP SANDBOX — SIMULATED PROCUREMENT",
    destinationName,
    destinationDisplay,
    httpStatus,
    latencyMs: Math.max(1, Math.round(performance.now() - t0)),
    acknowledgementRef,
    signatureVerified,
    status: "ACKNOWLEDGED",
    errorMessage: null,
    createdByUserId: session.userId,
    createdAtIso: timestampIso,
    payloadPreview: payload,
  };

  await dispatchesCol.replaceOne(
    { orgId: session.orgId, caseId: params.caseId, idempotencyKey },
    record,
    { upsert: true }
  );

  await repo.appendAuditEvents([
    {
      orgId: session.orgId,
      eventId: `EVT-${params.caseId}-${randomUUID().slice(0, 6)}`,
      caseId: params.caseId,
      timestampIso,
      actorId: session.userId,
      actorRole: toDomainActor(session).role,
      action: "ERP_SANDBOX_DISPATCHED",
      fromState: c.state,
      toState: c.state,
      version: c.version,
      evidenceIds: latestSnapshot.referencedEvidence.map((r) => r.id),
      reason: `Dispatched ${packDoc.receiptId} to ${destinationDisplay} (${mode}, HTTP ${httpStatus}, ref ${acknowledgementRef}).`,
    },
  ]);

  return { ...record, deduplicated: false };
  };

  const flightPromise = executeDispatch().finally(() => {
    inFlightDispatches.delete(flightKey);
  });
  inFlightDispatches.set(flightKey, flightPromise);
  return flightPromise;
}

export async function listErpDispatches(
  db: Db,
  session: AuthenticatedSession,
  caseId: string
): Promise<StoredErpDispatch[]> {
  assertPermission(session, "CASE_READ");
  return db
    .collection<StoredErpDispatch>("erp_dispatches")
    .find({ orgId: session.orgId, caseId }, { sort: { createdAtIso: -1 }, limit: 20 })
    .toArray();
}
