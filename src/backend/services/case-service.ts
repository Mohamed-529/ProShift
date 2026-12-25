import { randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import { hashPassword, type AuthenticatedSession } from "../auth.js";
import { ApiError } from "../errors.js";
import {
  MongoRepository,
  type CaseDocument,
  type PolicyAssumptions,
  type StoredBomSku,
  type StoredEvidence,
  type StoredSupplier,
} from "../repositories.js";

export async function createCase(
  db: Db,
  session: AuthenticatedSession,
  input: {
    title: string;
    inventory: CaseDocument["inventory"];
    policyAssumptions?: PolicyAssumptions | undefined;
    bomSkus?: readonly StoredBomSku[] | undefined;
  }
): Promise<CaseDocument> {
  const repo = new MongoRepository(db);
  const now = new Date().toISOString();
  const caseId = `CASE-${randomUUID().slice(0, 8).toUpperCase()}`;
  const doc: CaseDocument = {
    orgId: session.orgId,
    caseId,
    title: input.title,
    state: "DRAFT",
    version: 1,
    policyVersion: "1.0.0",
    inventory: input.inventory,
    ...(input.policyAssumptions ? { policyAssumptions: input.policyAssumptions } : {}),
    ...(input.bomSkus && input.bomSkus.length > 0 ? { bomSkus: input.bomSkus } : {}),
    createdAtIso: now,
    updatedAtIso: now,
    createdByUserId: session.userId,
  };
  await repo.createCase(doc);
  await repo.appendAuditEvents([
    {
      orgId: session.orgId,
      eventId: `EVT-${caseId}-V1`,
      caseId,
      timestampIso: now,
      actorId: session.userId,
      actorRole: session.role === "PROCUREMENT_MANAGER" ? "PROCUREMENT_MANAGER" : "SUPPLY_CHAIN_ANALYST",
      action: "CASE_CREATED",
      fromState: null,
      toState: "DRAFT",
      version: 1,
      evidenceIds: [],
      reason: `Case "${input.title}" created`,
    },
  ]);
  return doc;
}

export async function addOrUpdateSupplier(
  db: Db,
  session: AuthenticatedSession,
  caseId: string,
  supplier: Omit<StoredSupplier, "orgId" | "caseId" | "updatedAtIso">
): Promise<StoredSupplier> {
  const repo = new MongoRepository(db);
  await repo.getCase(session.orgId, caseId);
  const stored: StoredSupplier = {
    ...supplier,
    orgId: session.orgId,
    caseId,
    updatedAtIso: new Date().toISOString(),
  };
  return repo.upsertSupplier(stored);
}

export async function seedSyntheticDemoWorkspace(
  db: Db,
  opts: {
    orgId: string;
    demoPassword?: string;
    resetExisting?: boolean;
    incidentTimestampIso?: string;
  }
): Promise<{
  orgId: string;
  caseId: string;
  incidentTimestampIso: string;
  users: Array<{ email: string; role: string }>;
}> {
  const now = opts.incidentTimestampIso ?? "2026-12-21T00:00:00.000Z";
  const repo = new MongoRepository(db);
  const caseId = "CASE-ECU-BRK-884";

  if (opts.resetExisting) {
    await Promise.all([
      db.collection("recovery_cases").deleteMany({ orgId: opts.orgId }),
      db.collection("suppliers").deleteMany({ orgId: opts.orgId }),
      db.collection("source_documents").deleteMany({ orgId: opts.orgId }),
      db.collection("evidence_records").deleteMany({ orgId: opts.orgId }),
      db.collection("evidence_versions").deleteMany({ orgId: opts.orgId }),
      db.collection("recommendations").deleteMany({ orgId: opts.orgId }),
      db.collection("approval_snapshots").deleteMany({ orgId: opts.orgId }),
      db.collection("audit_events").deleteMany({ orgId: opts.orgId }),
      db.collection("idempotency_records").deleteMany({ orgId: opts.orgId }),
    ]);
  }

  const pwd = opts.demoPassword ?? randomUUID();
  const emailSuffix =
    opts.orgId === "ORG-DEMO-CHENNAI"
      ? "demo.proofshift.local"
      : `${opts.orgId.toLowerCase()}.demo.proofshift.local`;
  const demoUsers = [
    { userId: "USR-MGR-01", email: `manager@${emailSuffix}`, name: "Meera Nair (Procurement Manager)", role: "PROCUREMENT_MANAGER" },
    { userId: "USR-QL-01", email: `quality@${emailSuffix}`, name: "Karthik R (Quality Lead)", role: "QUALITY_LEAD" },
    { userId: "USR-AN-01", email: `analyst@${emailSuffix}`, name: "Ananya S (Supply Analyst)", role: "ANALYST" },
    { userId: "USR-AUD-01", email: `auditor@${emailSuffix}`, name: "Raghav M (Auditor)", role: "AUDITOR" },
    { userId: "USR-ADM-01", email: `admin@${emailSuffix}`, name: "Demo Admin", role: "ADMIN" },
  ] as const;

  const pwdHash = hashPassword(pwd);
  const existingCase = opts.resetExisting
    ? null
    : await db.collection("recovery_cases").findOne({ orgId: opts.orgId, caseId });

  const orgAndUsersWrite = Promise.all([
    db.collection("organizations").updateOne(
      { orgId: opts.orgId },
      { $set: { orgId: opts.orgId, name: "Chennai Automotive Demo Plant (SYNTHETIC)", updatedAtIso: now } },
      { upsert: true }
    ),
    db.collection("users").bulkWrite(
      demoUsers.map((u) => ({
        updateOne: {
          filter: { email: u.email },
          update: {
            $set: {
              userId: u.userId,
              orgId: opts.orgId,
              email: u.email,
              name: u.name,
              role: u.role,
              passwordHash: pwdHash,
              active: true,
            },
          },
          upsert: true,
        },
      })),
      { ordered: false }
    ),
  ]);

  if (!existingCase) {
    const caseSeedPromise = repo.createCase({
      orgId: opts.orgId,
      caseId,
      title: "Chennai Automotive Plant — ECU-BRK-884 Shortage Recovery (SYNTHETIC)",
      state: "INVESTIGATING",
      version: 1,
      policyVersion: "1.0.0",
      inventory: {
        componentId: "ECU-BRK-884",
        availableInventoryUnits: 5000,
        dailyConsumptionUnits: 1000,
        operatingHoursPerDay: 24,
        requiredQuantityUnits: 5000,
        approvalDurationHours: 2,
        safetyBufferHours: 4,
        incidentTimestampIso: now,
        downtimeCostPerHour: 50000,
        revenueExposurePerUnit: 15000,
        currency: "INR",
        isSyntheticAssumption: true,
        plantCity: "Chennai",
      },
      bomSkus: [
        {
          skuId: "SKU-EV-ABS",
          skuName: "EV Regenerative Brake Module",
          componentsPerSku: 2,
          dailyDemandSkus: 200,
          contributionMarginPerSku: 9000,
          revenuePerSku: 28000,
          contractPenaltyPerUnservedSku: 3000,
          priorityOverride: "CRITICAL",
        },
        {
          skuId: "SKU-FLEET-STD",
          skuName: "Commercial Fleet Brake Assembly",
          componentsPerSku: 1,
          dailyDemandSkus: 400,
          contributionMarginPerSku: 3500,
          revenuePerSku: 12000,
          contractPenaltyPerUnservedSku: 500,
          priorityOverride: "STANDARD",
        },
        {
          skuId: "SKU-SPARE-AFT",
          skuName: "Aftermarket Service Kit",
          componentsPerSku: 1,
          dailyDemandSkus: 200,
          contributionMarginPerSku: 1000,
          revenuePerSku: 4500,
          contractPenaltyPerUnservedSku: 0,
          priorityOverride: "STANDARD",
        },
      ],
      createdAtIso: now,
      updatedAtIso: now,
      createdByUserId: "USR-AN-01",
    });

    const suppliers: StoredSupplier[] = [
      {
        orgId: opts.orgId,
        caseId,
        id: "SUP-A",
        name: "South India Auto Systems",
        currency: "INR",
        unitPrice: 500,
        deliveryHours: 72,
        confirmedCapacityUnits: 5000,
        qualityCertStatus: "MISSING",
        priceStatus: "CONFIRMED",
        evidenceStatus: "UNVERIFIED",
        missingEvidenceFields: ["qualityCert"],
        evidenceIds: ["EV-A-PRICE"],
        moqUnits: 500,
        lotSizeUnits: 100,
        freightPerUnit: 18,
        dutyTaxPct: 0,
        originCity: "Coimbatore",
        corridorMode: "ROAD",
        updatedAtIso: now,
      },
      {
        orgId: opts.orgId,
        caseId,
        id: "SUP-B",
        name: "Bharat Precision Systems",
        currency: "INR",
        unitPrice: 650,
        deliveryHours: 96,
        confirmedCapacityUnits: 5000,
        qualityCertStatus: "VERIFIED",
        priceStatus: "CONFIRMED",
        evidenceStatus: "VERIFIED",
        missingEvidenceFields: [],
        evidenceIds: ["EV-B-DEL", "EV-B-PRICE", "EV-B-CAP", "EV-B-CERT"],
        moqUnits: 1000,
        lotSizeUnits: 100,
        freightPerUnit: 25,
        dutyTaxPct: 0,
        originCity: "Pune",
        corridorMode: "ROAD",
        updatedAtIso: now,
      },
      {
        orgId: opts.orgId,
        caseId,
        id: "SUP-C",
        name: "Chennai Rapid Components",
        currency: "INR",
        unitPrice: 450,
        deliveryHours: 48,
        confirmedCapacityUnits: null,
        qualityCertStatus: "VERIFIED",
        priceStatus: "CONFIRMED",
        evidenceStatus: "UNVERIFIED",
        missingEvidenceFields: ["capacityUnits"],
        evidenceIds: ["EV-C-PRICE", "EV-C-CERT"],
        moqUnits: 250,
        lotSizeUnits: 50,
        freightPerUnit: 12,
        dutyTaxPct: 0,
        originCity: "Chennai",
        corridorMode: "ROAD",
        updatedAtIso: now,
      },
    ];
    const suppliersPromise = Promise.all(suppliers.map((sup) => repo.upsertSupplier(sup)));

    const baseEv: StoredEvidence[] = [
      {
        orgId: opts.orgId,
        id: "EV-B-DEL",
        caseId,
        supplierId: "SUP-B",
        componentId: "ECU-BRK-884",
        field: "deliveryHours",
        value: 96,
        unit: "hours",
        status: "VERIFIED",
        sourceDocumentId: "DOC-SEED-B",
        sourceExcerpt: "committed delivery lead time of 4 days",
        observedAtIso: now,
        version: 1,
        contentHash: "seed-b-del-96",
        isSyntheticAssumption: true,
      },
      {
        orgId: opts.orgId,
        id: "EV-B-PRICE",
        caseId,
        supplierId: "SUP-B",
        componentId: "ECU-BRK-884",
        field: "unitPrice",
        value: 650,
        unit: "INR/unit",
        status: "VERIFIED",
        sourceDocumentId: "DOC-SEED-B",
        sourceExcerpt: "₹650 per unit",
        observedAtIso: now,
        version: 1,
        contentHash: "seed-b-price-650",
        isSyntheticAssumption: true,
      },
      {
        orgId: opts.orgId,
        id: "EV-B-CAP",
        caseId,
        supplierId: "SUP-B",
        componentId: "ECU-BRK-884",
        field: "capacityUnits",
        value: 5000,
        unit: "units",
        status: "VERIFIED",
        sourceDocumentId: "DOC-SEED-B",
        sourceExcerpt: "allocation of 5,000 units",
        observedAtIso: now,
        version: 1,
        contentHash: "seed-b-cap-5000",
        isSyntheticAssumption: true,
      },
      {
        orgId: opts.orgId,
        id: "EV-B-CERT",
        caseId,
        supplierId: "SUP-B",
        componentId: "ECU-BRK-884",
        field: "qualityCert",
        value: "VERIFIED",
        unit: null,
        status: "VERIFIED",
        sourceDocumentId: "DOC-SEED-B-CERT",
        sourceExcerpt: "IATF 16949 valid",
        observedAtIso: now,
        version: 1,
        contentHash: "seed-b-cert-valid",
        isSyntheticAssumption: true,
      },
    ];
    const evidencePromise = Promise.all(baseEv.map((ev) => repo.saveEvidence(ev)));

    const auditPromise = repo.appendAuditEvents([
      {
        orgId: opts.orgId,
        eventId: `EVT-${caseId}-V1`,
        caseId,
        timestampIso: now,
        actorId: "USR-AN-01",
        actorRole: "SUPPLY_CHAIN_ANALYST",
        action: "DEMO_SCENARIO_SEEDED",
        fromState: null,
        toState: "INVESTIGATING",
        version: 1,
        evidenceIds: baseEv.map((e) => e.id),
        reason: "Seeded Chennai ECU-BRK-884 synthetic disruption scenario",
      },
    ]);

    const baseDocs = [
      {
        orgId: opts.orgId,
        caseId,
        documentId: "DOC-BASE-A",
        filename: "south-india-auto-quote.eml",
        documentType: "SUPPLIER_EMAIL",
        contentHash: "base-doc-a",
        uploadedAtIso: now,
        parseStatus: "PARSED",
        extractorVersion: "1.1.0",
        locationNotes: "Synthetic baseline supplier quotation",
        rawText: "South India Auto Systems — ECU-BRK-884\nUnit price: ₹500 per unit.\nDelivery lead time: 3 days (72 hours).\nQuality certificate renewal is pending.",
      },
      {
        orgId: opts.orgId,
        caseId,
        documentId: "DOC-BASE-B",
        filename: "bharat-precision-commitment.eml",
        documentType: "SUPPLIER_EMAIL",
        contentHash: "base-doc-b",
        uploadedAtIso: now,
        parseStatus: "PARSED",
        extractorVersion: "1.1.0",
        locationNotes: "Synthetic baseline verified fallback commitment",
        rawText: "Bharat Precision Systems — ECU-BRK-884\nConfirmed allocation: 5,000 units.\nCommitted delivery lead time: 4 days (96 hours).\nAgreed unit price: ₹650 per unit.\nIATF 16949 Quality Certificate: Verified.",
      },
      {
        orgId: opts.orgId,
        caseId,
        documentId: "DOC-BASE-C",
        filename: "chennai-rapid-indicative.eml",
        documentType: "SUPPLIER_EMAIL",
        contentHash: "base-doc-c",
        uploadedAtIso: now,
        parseStatus: "PARSED",
        extractorVersion: "1.1.0",
        locationNotes: "Synthetic baseline indicative offer",
        rawText: "Chennai Rapid Components — ECU-BRK-884\nIndicative unit price: ₹450 per unit.\nEstimated delivery: 2 days (48 hours).\nProduction capacity confirmation pending.",
      },
    ];
    await Promise.all([
      orgAndUsersWrite,
      caseSeedPromise,
      suppliersPromise,
      evidencePromise,
      auditPromise,
      Promise.all(baseDocs.map((d) => repo.saveSourceDocument(d))),
    ]);

    return {
      orgId: opts.orgId,
      caseId,
      incidentTimestampIso: now,
      users: demoUsers.map((u) => ({ email: u.email, role: u.role })),
    };
  }

  await orgAndUsersWrite;

  const existingInv = existingCase["inventory"] as { incidentTimestampIso?: string } | undefined;
  return {
    orgId: opts.orgId,
    caseId,
    incidentTimestampIso: existingInv?.incidentTimestampIso ?? now,
    users: demoUsers.map((u) => ({ email: u.email, role: u.role })),
  };
}

export function assertDemoEnabled(enabled: boolean): void {
  if (!enabled) {
    throw new ApiError(403, "DEMO_DISABLED", "Demo endpoints are disabled in production.");
  }
}
