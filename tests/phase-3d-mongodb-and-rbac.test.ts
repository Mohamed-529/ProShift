import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db, MongoClient } from "mongodb";
import {
  assertCsrfOrigin,
  assertPermission,
  checkRateLimit,
  loginWithPassword,
  requireSession,
  resetRateLimiter,
  revokeSession,
} from "../src/backend/auth.js";
import { getConfig } from "../src/backend/config.js";
import { closeAllMongoClients, ensureIndexes, getMongoClient } from "../src/backend/db.js";
import { parseUploadedDocument } from "../src/backend/doc-parser.js";
import { MongoRepository } from "../src/backend/repositories.js";
import { approveCaseDecision, executeCaseDecision } from "../src/backend/services/approval-service.js";
import { seedSyntheticDemoWorkspace } from "../src/backend/services/case-service.js";
import { analyzeCase, generateCaseEvidenceRequest } from "../src/backend/services/decision-service.js";
import { ingestDocumentOrEmail, verifyOrRejectEvidence } from "../src/backend/services/evidence-service.js";

const TEST_DB_NAME = `proofshift_test_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
const ORG_A = "ORG-TEST-CHENNAI";
const ORG_B = "ORG-TEST-ISOLATED";
const DEMO_PWD = "TestPass#2026!";

let client: MongoClient;
let db: Db;

describe("Phase 3D.1 & 3D.4 — Isolated Real MongoDB, Concurrency, Persistence & RBAC", () => {
  beforeAll(async () => {
    const cfg = getConfig();
    client = await getMongoClient(cfg.mongoUri);
    db = client.db(TEST_DB_NAME);
    await ensureIndexes(db);
    await seedSyntheticDemoWorkspace(db, {
      orgId: ORG_A,
      demoPassword: DEMO_PWD,
      resetExisting: true,
    });
  }, 30_000);

  afterAll(async () => {
    await db.dropDatabase();
    const list = await client.db("admin").admin().listDatabases();
    const stillExists = list.databases.some((d) => d.name === TEST_DB_NAME);
    expect(stillExists).toBe(false);
    await closeAllMongoClients();
  }, 20_000);

  it("enforces password login, session expiry, revocation, RBAC least privilege, and rate limiting", async () => {
    resetRateLimiter();
    const mgrSession = await loginWithPassword(db, "manager@org-test-chennai.demo.proofshift.local", DEMO_PWD);
    expect(mgrSession.role).toBe("PROCUREMENT_MANAGER");

    // ADMIN does NOT get approval authority
    const adminSession = await loginWithPassword(db, "admin@org-test-chennai.demo.proofshift.local", DEMO_PWD);
    expect(() => {
      assertPermission(adminSession, "DECISION_APPROVE");
    }).toThrow(/lacks required permission/);

    // ANALYST cannot approve or verify quality evidence
    const analystSession = await loginWithPassword(db, "analyst@org-test-chennai.demo.proofshift.local", DEMO_PWD);
    expect(() => {
      assertPermission(analystSession, "DECISION_APPROVE");
    }).toThrow(/lacks required permission/);
    expect(() => {
      assertPermission(analystSession, "EVIDENCE_VERIFY");
    }).toThrow(/lacks required permission/);

    // AUDITOR is strictly read-only
    const auditorSession = await loginWithPassword(db, "auditor@org-test-chennai.demo.proofshift.local", DEMO_PWD);
    expect(() => {
      assertPermission(auditorSession, "CASE_WRITE");
    }).toThrow(/lacks required permission/);

    // Wrong password rejected
    await expect(
      loginWithPassword(db, "manager@org-test-chennai.demo.proofshift.local", "WrongPass123")
    ).rejects.toThrow(/Invalid email or password/);

    // Expired session rejected
    const expiredId = "expired-" + randomUUID();
    await db.collection("sessions").insertOne({
      sessionId: expiredId,
      userId: mgrSession.userId,
      orgId: ORG_A,
      email: mgrSession.email,
      name: mgrSession.name,
      role: mgrSession.role,
      expiresAt: new Date(Date.now() - 10_000),
    });
    const fakeReq = {
      cookies: { get: () => undefined },
      headers: new Headers({ authorization: `Bearer ${expiredId}` }),
    } as unknown as Parameters<typeof requireSession>[0];
    await expect(requireSession(fakeReq, db)).rejects.toThrow(/expired/);

    // Revocation
    await revokeSession(db, mgrSession.sessionId);
    const revokedReq = {
      cookies: { get: () => undefined },
      headers: new Headers({ authorization: `Bearer ${mgrSession.sessionId}` }),
    } as unknown as Parameters<typeof requireSession>[0];
    await expect(requireSession(revokedReq, db)).rejects.toThrow(/invalid or revoked/);

    // CSRF origin protection
    const badOriginReq = {
      headers: new Headers({ origin: "https://evil.example.com" }),
    } as unknown as Parameters<typeof assertCsrfOrigin>[0];
    expect(() => {
      assertCsrfOrigin(badOriginReq);
    }).toThrow(/origin is not permitted/);

    // Rate limiting
    for (let i = 0; i < 3; i += 1) checkRateLimit("test-rl", 3, 60_000);
    expect(() => {
      checkRateLimit("test-rl", 3, 60_000);
    }).toThrow(/Too many requests/);
  });

  it("enforces tenant isolation, optimistic concurrency, duplicate ingestion, and PDF/CSV intake boundaries", async () => {
    const repo = new MongoRepository(db);
    await expect(repo.getCase(ORG_B, "CASE-ECU-BRK-884")).rejects.toThrow(/not found/);

    const mgrSession = await loginWithPassword(db, "manager@org-test-chennai.demo.proofshift.local", DEMO_PWD);

    // Concurrent optimistic update conflict
    const c = await repo.getCase(ORG_A, "CASE-ECU-BRK-884");
    await expect(
      repo.updateCaseOptimistic(ORG_A, c.caseId, c.version + 99, { title: "Stale" })
    ).rejects.toThrow(/Concurrent update conflict/);

    // Unreadable / scanned PDF routes to OCR_REQUIRED cleanly
    const scannedPdf = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n%%EOF", "latin1");
    const parsedScan = parseUploadedDocument({ filename: "scan.pdf", buffer: scannedPdf });
    expect(parsedScan.parseStatus).toBe("OCR_REQUIRED");
    expect(parsedScan.humanReviewRequired).toBe(true);

    // Text-based PDF parses cleanly
    const textPdf = Buffer.from(
      "%PDF-1.4\nBT (Bharat Precision Systems ECU-BRK-884 Rs.650 per unit) Tj ET\n%%EOF",
      "latin1"
    );
    const parsedTextPdf = parseUploadedDocument({ filename: "quote.pdf", buffer: textPdf });
    expect(parsedTextPdf.parseStatus).toBe("PARSED");

    // Unsupported file extension rejected
    expect(() => {
      parseUploadedDocument({ filename: "malware.exe", buffer: Buffer.from("abc") });
    }).toThrow(/Unsupported file extension/);

    // CSV feed ingestion + duplicate deduplication
    const csvBuf = Buffer.from("supplier,component,price\nBharat Precision Systems,ECU-BRK-884,650", "utf8");
    const r1 = await ingestDocumentOrEmail(db, mgrSession, {
      caseId: c.caseId,
      filename: "quotes.csv",
      buffer: csvBuf,
    });
    const r2 = await ingestDocumentOrEmail(db, mgrSession, {
      caseId: c.caseId,
      filename: "quotes.csv",
      buffer: csvBuf,
    });
    expect(r1.deduplicated).toBe(false);
    expect(r2.deduplicated).toBe(true);
  });

  it("executes full transactional persistence, VoI analysis, EN/TA request draft, approval, late email -> invalidation, and reload", async () => {
    const mgrSession = await loginWithPassword(db, "manager@org-test-chennai.demo.proofshift.local", DEMO_PWD);
    const qlSession = await loginWithPassword(db, "quality@org-test-chennai.demo.proofshift.local", DEMO_PWD);
    const caseId = "CASE-ECU-BRK-884";

    const analysis = await analyzeCase(db, mgrSession, caseId, { elapsedHours: 0 });
    expect(analysis.inventoryRunway.coverageHours).toBe("120");
    expect(analysis.deadline.totalDecisionWindowHours).toBe("18");
    expect(analysis.voi.rankedRequests[0]?.supplierId).toBe("SUP-C");
    expect(analysis.voi.rankedRequests[0]?.netVoI).toBe("690000.00");
    expect(analysis.voi.rankedRequests[1]?.netVoI).toBe("360000.00");

    const draftTa = await generateCaseEvidenceRequest(db, mgrSession, caseId, "TA");
    expect(draftTa?.status).toBe("DRAFT_ONLY");
    expect("tamilQuestion" in (draftTa ?? {})).toBe(true);

    // Approve SUP-B
    const approved = await approveCaseDecision(db, mgrSession, {
      caseId,
      supplierId: "SUP-B",
      expectedVersion: analysis.caseVersion,
      reason: "Approve verified fallback SUP-B",
      idempotencyKey: "idem-approve-1",
    });
    expect(approved["state"]).toBe("APPROVED");

    // Duplicate approve idempotency returns same snapshot cleanly
    const dupApprove = await approveCaseDecision(db, mgrSession, {
      caseId,
      supplierId: "SUP-B",
      expectedVersion: Number(approved["version"]),
      reason: "Duplicate approve",
      idempotencyKey: "idem-approve-1",
    });
    expect(dupApprove["version"]).toBe(approved["version"]);

    // Submit raw supplier email revising 4 -> 7 days -> creates UNVERIFIED/CONFLICT evidence (hold!)
    const emailRes = await ingestDocumentOrEmail(db, mgrSession, {
      caseId,
      filename: "late-rev.eml",
      buffer: Buffer.from(
        "Subject: Urgent delivery revision – ECU-BRK-884\nFrom: Bharat Precision Systems\nDue to severe congestion at Ennore Port, our previously committed delivery lead time of 4 days for ECU-BRK-884 has been revised to 7 days.\nWe confirm the allocation of 5,000 units for your order.\nThe agreed unit price remains ₹650 per unit.",
        "utf8"
      ),
      declaredType: "SUPPLIER_EMAIL",
      useLiveGemini: false,
      elapsedHours: 2,
      timestampIso: "2026-12-21T02:00:00.000Z",
    });
    expect(emailRes.contradictionsDetected).toBeGreaterThanOrEqual(1);
    const delEv = emailRes.createdEvidence.find((e) => e.field === "deliveryHours");
    expect(delEv).toBeDefined();
    expect(delEv?.status).toBe("CONFLICT");
    if (!delEv) return;

    // Prior approval remains APPROVED until authorized human verifies the contradictory evidence!
    const repoBefore = new MongoRepository(db);
    expect((await repoBefore.getCase(ORG_A, caseId)).state).toBe("APPROVED");

    // Quality lead verifies -> automatic INVALIDATED_REOPENED + recalculation
    const verified = await verifyOrRejectEvidence(db, qlSession, {
      caseId,
      evidenceId: delEv.id,
      decision: "VERIFY",
      reason: "Verified Ennore Port revision notice",
      elapsedHours: 2,
      timestampIso: "2026-12-21T02:00:00.000Z",
      idempotencyKey: "idem-verify-del-2",
    });
    expect(verified.revalidationStatus).toBe("INVALIDATED_REOPENED");
    expect(verified.caseState).toBe("INVALIDATED_REOPENED");
    expect(verified.recalculatedImpact?.["downtimeHours"]).toBe("50");
    expect(verified.recalculatedImpact?.["totalActualLoss"]).toBe("5750000.00");
    expect(verified.recalculatedImpact?.["revenueExposure"]).toBe("31245000.00");

    // Simulated restart: fresh MongoRepository reads persisted state & audit trail
    const freshRepo = new MongoRepository(db);
    const reloaded = await freshRepo.getCase(ORG_A, caseId);
    const audit = await freshRepo.listAuditEvents(ORG_A, caseId);
    expect(reloaded.state).toBe("INVALIDATED_REOPENED");
    expect(audit.length).toBeGreaterThanOrEqual(4);

    // Attempting execute after invalidation must fail!
    await expect(
      executeCaseDecision(db, mgrSession, {
        caseId,
        expectedVersion: reloaded.version,
        reason: "Should fail",
      })
    ).rejects.toThrow();
  }, 25_000);
});
