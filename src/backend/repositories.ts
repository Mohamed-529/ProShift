import type { ClientSession, Db } from "mongodb";
import type {
  ApprovalSnapshot,
  AuditEvent,
  EvidenceRecord,
  InventoryParams,
  SupplierProfile,
  WorkflowState,
} from "../domain/types.js";
import { ApiError } from "./errors.js";

export interface PolicyAssumptions {
  readonly capacityResponseHours: number;
  readonly capacityAcquisitionCost: number;
  readonly capacityConfirmProbability: string;
  readonly qualityCertResponseHours: number;
  readonly qualityCertAcquisitionCost: number;
  readonly qualityCertConfirmProbability: string;
}

export interface StoredBomSku {
  readonly skuId: string;
  readonly skuName: string;
  readonly componentsPerSku: number;
  readonly dailyDemandSkus: number;
  readonly contributionMarginPerSku: number;
  readonly revenuePerSku: number;
  readonly contractPenaltyPerUnservedSku: number;
  readonly priorityOverride: "CRITICAL" | "STANDARD";
}

export interface StoredQuoteToken {
  readonly orgId: string;
  readonly caseId: string;
  readonly supplierId: string;
  readonly supplierName: string;
  readonly componentId: string;
  readonly requiredQuantityUnits: number;
  readonly currency: string;
  readonly tokenHash: string;
  readonly tokenPreview: string;
  readonly status: "OPEN" | "SUBMITTED" | "REVOKED";
  readonly createdByUserId: string;
  readonly createdAtIso: string;
  readonly expiresAtIso: string;
  readonly submittedAtIso?: string | undefined;
  readonly submittedQuote?: {
    readonly unitPrice: number;
    readonly confirmedCapacityUnits: number;
    readonly deliveryHours: number;
    readonly qualityCertConfirmed: boolean;
    readonly notes: string;
    readonly extractionMode: string;
    readonly contradictionsDetected: number;
    readonly createdEvidenceIds: readonly string[];
  } | undefined;
}

export interface CaseDocument {
  readonly orgId: string;
  readonly caseId: string;
  readonly title: string;
  readonly state: WorkflowState;
  readonly version: number;
  readonly policyVersion: string;
  readonly inventory: InventoryParams;
  readonly policyAssumptions?: PolicyAssumptions | undefined;
  readonly bomSkus?: readonly StoredBomSku[] | undefined;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
  readonly createdByUserId: string;
}

export interface StoredSupplier extends SupplierProfile {
  readonly orgId: string;
  readonly caseId: string;
  readonly updatedAtIso: string;
}

export interface StoredEvidence extends EvidenceRecord {
  readonly orgId: string;
  readonly extractionMode?: string | undefined;
  readonly rejectedReason?: string | undefined;
}

export interface StoredSourceDocument {
  readonly orgId: string;
  readonly caseId: string;
  readonly documentId: string;
  readonly filename: string;
  readonly documentType: string;
  readonly contentHash: string;
  readonly uploadedAtIso: string;
  readonly parseStatus: string;
  readonly extractorVersion: string;
  readonly locationNotes: string;
  readonly rawText: string;
}

export interface StoredSnapshot extends ApprovalSnapshot {
  readonly orgId: string;
}

export interface StoredAuditEvent extends AuditEvent {
  readonly orgId: string;
}

function sessionOpt(session?: ClientSession): { session: ClientSession } | Record<string, never> {
  return session ? { session } : {};
}

function stripId<T extends object>(doc: T): Omit<T, "_id"> {
  const copy = { ...doc } as Record<string, unknown>;
  delete copy["_id"];
  return copy as Omit<T, "_id">;
}

export class MongoRepository {
  constructor(private readonly db: Db) {}

  async createCase(doc: CaseDocument, session?: ClientSession): Promise<CaseDocument> {
    await this.db.collection("recovery_cases").insertOne(doc, sessionOpt(session));
    return doc;
  }

  async getCase(orgId: string, caseId: string, session?: ClientSession): Promise<CaseDocument> {
    const found = await this.db
      .collection<CaseDocument>("recovery_cases")
      .findOne({ orgId, caseId }, sessionOpt(session));
    if (!found) {
      throw new ApiError(404, "CASE_NOT_FOUND", `Recovery case "${caseId}" not found.`);
    }
    return found;
  }

  async listCases(
    orgId: string,
    page = 1,
    limit = 20
  ): Promise<{ items: CaseDocument[]; total: number }> {
    const skip = (page - 1) * limit;
    const col = this.db.collection<CaseDocument>("recovery_cases");
    const [items, total] = await Promise.all([
      col.find({ orgId }).sort({ updatedAtIso: -1 }).skip(skip).limit(limit).toArray(),
      col.countDocuments({ orgId }),
    ]);
    return { items, total };
  }

  async updateCaseOptimistic(
    orgId: string,
    caseId: string,
    expectedVersion: number,
    patch: Partial<CaseDocument>,
    session?: ClientSession
  ): Promise<CaseDocument> {
    const nextVersion = expectedVersion + 1;
    const res = await this.db.collection<CaseDocument>("recovery_cases").findOneAndUpdate(
      { orgId, caseId, version: expectedVersion },
      { $set: { ...patch, version: nextVersion } },
      { returnDocument: "after", ...sessionOpt(session) }
    );
    if (!res) {
      const exists = await this.db
        .collection("recovery_cases")
        .findOne({ orgId, caseId }, sessionOpt(session));
      if (!exists) {
        throw new ApiError(404, "CASE_NOT_FOUND", `Recovery case "${caseId}" not found.`);
      }
      throw new ApiError(
        409,
        "VERSION_CONFLICT",
        `Concurrent update conflict on case "${caseId}" (expected version ${expectedVersion}).`
      );
    }
    return res;
  }

  async upsertSupplier(supplier: StoredSupplier, session?: ClientSession): Promise<StoredSupplier> {
    const clean = stripId(supplier);
    await this.db.collection("suppliers").updateOne(
      { orgId: supplier.orgId, caseId: supplier.caseId, id: supplier.id },
      { $set: { ...clean, supplierId: supplier.id } },
      { upsert: true, ...sessionOpt(session) }
    );
    return supplier;
  }

  async listSuppliers(orgId: string, caseId: string, session?: ClientSession): Promise<StoredSupplier[]> {
    return this.db
      .collection<StoredSupplier>("suppliers")
      .find({ orgId, caseId }, sessionOpt(session))
      .sort({ id: 1 })
      .toArray();
  }

  async getSupplier(
    orgId: string,
    caseId: string,
    supplierId: string,
    session?: ClientSession
  ): Promise<StoredSupplier> {
    const sup = await this.db
      .collection<StoredSupplier>("suppliers")
      .findOne({ orgId, caseId, id: supplierId }, sessionOpt(session));
    if (!sup) {
      throw new ApiError(404, "SUPPLIER_NOT_FOUND", `Supplier "${supplierId}" not found.`);
    }
    return sup;
  }

  async saveSourceDocument(
    doc: StoredSourceDocument,
    session?: ClientSession
  ): Promise<{ doc: StoredSourceDocument; deduplicated: boolean }> {
    const existing = await this.db
      .collection<StoredSourceDocument>("source_documents")
      .findOne({ orgId: doc.orgId, caseId: doc.caseId, contentHash: doc.contentHash }, sessionOpt(session));
    if (existing) return { doc: existing, deduplicated: true };
    await this.db.collection("source_documents").insertOne(doc, sessionOpt(session));
    return { doc, deduplicated: false };
  }

  async listSourceDocuments(
    orgId: string,
    caseId: string,
    session?: ClientSession
  ): Promise<StoredSourceDocument[]> {
    return this.db
      .collection<StoredSourceDocument>("source_documents")
      .find({ orgId, caseId }, sessionOpt(session))
      .sort({ uploadedAtIso: -1 })
      .toArray();
  }

  async saveEvidence(ev: StoredEvidence, session?: ClientSession): Promise<StoredEvidence> {
    const clean = stripId(ev);
    await this.db.collection("evidence_records").updateOne(
      { orgId: ev.orgId, caseId: ev.caseId, evidenceId: ev.id },
      { $set: { ...clean, evidenceId: ev.id } },
      { upsert: true, ...sessionOpt(session) }
    );
    await this.db.collection("evidence_versions").updateOne(
      { orgId: ev.orgId, caseId: ev.caseId, evidenceId: ev.id, version: ev.version },
      { $set: { ...clean, evidenceId: ev.id } },
      { upsert: true, ...sessionOpt(session) }
    );
    return ev;
  }

  async listEvidence(orgId: string, caseId: string, session?: ClientSession): Promise<StoredEvidence[]> {
    return this.db
      .collection<StoredEvidence>("evidence_records")
      .find({ orgId, caseId }, sessionOpt(session))
      .sort({ observedAtIso: 1, id: 1 })
      .toArray();
  }

  async getEvidence(
    orgId: string,
    caseId: string,
    evidenceId: string,
    session?: ClientSession
  ): Promise<StoredEvidence> {
    const ev = await this.db
      .collection<StoredEvidence>("evidence_records")
      .findOne({ orgId, caseId, id: evidenceId }, sessionOpt(session));
    if (!ev) {
      throw new ApiError(404, "EVIDENCE_NOT_FOUND", `Evidence "${evidenceId}" not found.`);
    }
    return ev;
  }

  async saveSnapshot(snap: StoredSnapshot, session?: ClientSession): Promise<void> {
    const clean = stripId(snap);
    await this.db.collection("approval_snapshots").updateOne(
      { orgId: snap.orgId, caseId: snap.caseId, snapshotId: snap.snapshotId },
      { $set: clean },
      { upsert: true, ...sessionOpt(session) }
    );
  }

  async listSnapshots(orgId: string, caseId: string, session?: ClientSession): Promise<StoredSnapshot[]> {
    return this.db
      .collection<StoredSnapshot>("approval_snapshots")
      .find({ orgId, caseId }, sessionOpt(session))
      .sort({ caseVersion: 1 })
      .toArray();
  }

  async appendAuditEvents(events: readonly StoredAuditEvent[], session?: ClientSession): Promise<void> {
    if (events.length === 0) return;
    await this.db.collection("audit_events").insertMany([...events], sessionOpt(session));
  }

  async listAuditEvents(orgId: string, caseId: string): Promise<StoredAuditEvent[]> {
    return this.db
      .collection<StoredAuditEvent>("audit_events")
      .find({ orgId, caseId })
      .sort({ version: 1, timestampIso: 1 })
      .toArray();
  }

  async saveRecommendation(
    orgId: string,
    caseId: string,
    payload: Record<string, unknown>,
    session?: ClientSession
  ): Promise<void> {
    await this.db.collection("recommendations").insertOne(
      { orgId, caseId, createdAt: new Date(), ...payload },
      sessionOpt(session)
    );
  }

  async getLatestRecommendation(
    orgId: string,
    caseId: string
  ): Promise<Record<string, unknown> | null> {
    return this.db
      .collection<Record<string, unknown>>("recommendations")
      .findOne({ orgId, caseId }, { sort: { createdAt: -1 } });
  }

  async checkIdempotency<T>(
    orgId: string,
    scope: string,
    key: string,
    session?: ClientSession
  ): Promise<T | null> {
    const rec = await this.db
      .collection<{ response: T }>("idempotency_records")
      .findOne({ orgId, scope, key }, sessionOpt(session));
    return rec ? rec.response : null;
  }

  async saveIdempotency(
    orgId: string,
    scope: string,
    key: string,
    response: unknown,
    session?: ClientSession
  ): Promise<void> {
    await this.db.collection("idempotency_records").updateOne(
      { orgId, scope, key },
      { $setOnInsert: { orgId, scope, key, response, createdAt: new Date() } },
      { upsert: true, ...sessionOpt(session) }
    );
  }

  async createQuoteToken(doc: StoredQuoteToken, session?: ClientSession): Promise<StoredQuoteToken> {
    await this.db.collection("supplier_quote_tokens").insertOne(doc, sessionOpt(session));
    return doc;
  }

  async listQuoteTokensForCase(orgId: string, caseId: string): Promise<StoredQuoteToken[]> {
    return this.db
      .collection<StoredQuoteToken>("supplier_quote_tokens")
      .find({ orgId, caseId })
      .sort({ createdAtIso: -1 })
      .limit(30)
      .toArray();
  }

  async getQuoteTokenByHash(tokenHash: string): Promise<StoredQuoteToken | null> {
    return this.db
      .collection<StoredQuoteToken>("supplier_quote_tokens")
      .findOne({ tokenHash });
  }
}
