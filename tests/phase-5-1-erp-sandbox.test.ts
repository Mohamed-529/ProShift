import { randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getConfig } from "../src/backend/config.js";
import { closeAllMongoClients, getDb } from "../src/backend/db.js";
import type { AuthenticatedSession } from "../src/backend/auth.js";
import { seedSyntheticDemoWorkspace } from "../src/backend/services/case-service.js";
import { analyzeCase } from "../src/backend/services/decision-service.js";
import { approveCaseDecision, executeCaseDecision } from "../src/backend/services/approval-service.js";
import { generateRecoveryPack } from "../src/backend/services/recovery-pack-service.js";
import { ingestDocumentOrEmail, verifyOrRejectEvidence } from "../src/backend/services/evidence-service.js";
import {
  dispatchRecoveryPackToErpSandbox,
  listErpDispatches,
  verifyErpWebhookSignature,
} from "../src/backend/services/erp-dispatch-service.js";

describe("Phase 5.1 — Signed ERP Sandbox Dispatch", () => {
  const cfg = getConfig();
  const hasMongo = Boolean(cfg.mongoUri);
  const orgId = `ORG-ERP-${randomUUID().slice(0, 8)}`;
  const dbName = `${cfg.dbName}_erp_${randomUUID().slice(0, 6)}`;
  let db: Db;

  const pm: AuthenticatedSession = {
    sessionId: "SESS-ERP-PM",
    userId: "USR-ERP-PM",
    orgId,
    email: "pm@erp.local",
    name: "ERP PM",
    role: "PROCUREMENT_MANAGER",
    expiresAt: new Date("2027-01-01T00:00:00.000Z"),
  };
  const analyst: AuthenticatedSession = {
    sessionId: "SESS-ERP-AN",
    userId: "USR-ERP-AN",
    orgId,
    email: "analyst@erp.local",
    name: "ERP Analyst",
    role: "ANALYST",
    expiresAt: new Date("2027-01-01T00:00:00.000Z"),
  };
  const quality: AuthenticatedSession = {
    sessionId: "SESS-ERP-QL",
    userId: "USR-ERP-QL",
    orgId,
    email: "ql@erp.local",
    name: "ERP Quality",
    role: "QUALITY_LEAD",
    expiresAt: new Date("2027-01-01T00:00:00.000Z"),
  };

  beforeAll(async () => {
    if (!hasMongo) return;
    db = await getDb(dbName);
    await seedSyntheticDemoWorkspace(db, { orgId, demoPassword: "TestPassword#51!", resetExisting: true });
    await analyzeCase(db, analyst, "CASE-ECU-BRK-884");
    await approveCaseDecision(db, pm, {
      caseId: "CASE-ECU-BRK-884",
      supplierId: "SUP-B",
      reason: "Approve SUP-B before ERP dispatch test",
      expectedVersion: 2,
    });
    await executeCaseDecision(db, pm, {
      caseId: "CASE-ECU-BRK-884",
      reason: "Execute SUP-B before ERP dispatch test",
      expectedVersion: 3,
    });
  }, 120_000);

  afterAll(async () => {
    if (!hasMongo) return;
    await (db as Db | undefined)?.dropDatabase();
    await closeAllMongoClients();
  }, 60_000);

  it("verifies HMAC-SHA256 webhook signature and rejects tampered payload or wrong secret", () => {
    const secret = "test-erp-secret-0123456789";
    const ts = "2026-12-22T12:00:00.000Z";
    const eventId = "EVT-123";
    const payload = { caseId: "CASE-ECU-BRK-884", units: 2334 };
    const sig = verifyErpWebhookSignature({
      secret,
      timestampIso: ts,
      eventId,
      payload,
      signatureHeader: undefined,
    });
    expect(sig.valid).toBe(false);

    const ok = verifyErpWebhookSignature({
      secret,
      timestampIso: ts,
      eventId,
      payload,
      signatureHeader: sig.expectedHeader,
    });
    expect(ok.valid).toBe(true);

    const tampered = verifyErpWebhookSignature({
      secret,
      timestampIso: ts,
      eventId,
      payload: { caseId: "CASE-ECU-BRK-884", units: 9999 },
      signatureHeader: sig.expectedHeader,
    });
    expect(tampered.valid).toBe(false);

    const wrongSecret = verifyErpWebhookSignature({
      secret: "wrong-secret",
      timestampIso: ts,
      eventId,
      payload,
      signatureHeader: sig.expectedHeader,
    });
    expect(wrongSecret.valid).toBe(false);
  });

  it.skipIf(!hasMongo)("dispatches to isolated local sandbox when external webhook is disabled, enforces idempotency, and blocks unauthorized roles", async () => {
    const pack = await generateRecoveryPack(db, pm, {
      caseId: "CASE-ECU-BRK-884",
      isSimulationOnly: true,
    });

    await expect(
      dispatchRecoveryPackToErpSandbox(db, analyst, {
        caseId: "CASE-ECU-BRK-884",
        receiptId: pack.receiptId,
        idempotencyKey: "IDEMP-UNAUTH-1",
      })
    ).rejects.toMatchObject({ status: 403 });

    const first = await dispatchRecoveryPackToErpSandbox(
      db,
      pm,
      {
        caseId: "CASE-ECU-BRK-884",
        receiptId: pack.receiptId,
        idempotencyKey: "IDEMP-LOCAL-1",
      },
      { sandboxEnabled: false }
    );
    expect(first.mode).toBe("LOCAL_SANDBOX");
    expect(first.isLocalSimulation).toBe(true);
    expect(first.simulationLabel).toBe("ERP SANDBOX — SIMULATED PROCUREMENT");
    expect(first.httpStatus).toBe(202);
    expect(first.signatureVerified).toBe(true);
    expect(first.deduplicated).toBe(false);

    const dup = await dispatchRecoveryPackToErpSandbox(
      db,
      pm,
      {
        caseId: "CASE-ECU-BRK-884",
        receiptId: pack.receiptId,
        idempotencyKey: "IDEMP-LOCAL-1",
      },
      { sandboxEnabled: false }
    );
    expect(dup.deduplicated).toBe(true);
    expect(dup.dispatchId).toBe(first.dispatchId);

    const history = await listErpDispatches(db, pm, "CASE-ECU-BRK-884");
    expect(history.length).toBeGreaterThanOrEqual(1);
  }, 120_000);

  it.skipIf(!hasMongo)("dispatches signed HTTPS payload to configured external sandbox, rejects redirects/non-HTTPS, and handles timeout/503", async () => {
    const pack = await generateRecoveryPack(db, pm, {
      caseId: "CASE-ECU-BRK-884",
      isSimulationOnly: true,
    });

    await expect(
      dispatchRecoveryPackToErpSandbox(
        db,
        pm,
        { caseId: "CASE-ECU-BRK-884", receiptId: pack.receiptId, idempotencyKey: "IDEMP-HTTP-BAD" },
        {
          sandboxEnabled: true,
          sandboxUrl: "http://insecure.example.com/webhook",
          webhookSecret: "sec-123",
        }
      )
    ).rejects.toMatchObject({ status: 400 });

    let capturedHeaders: Record<string, string> = {};
    let fetchCalls = 0;
    const ext = await dispatchRecoveryPackToErpSandbox(
      db,
      pm,
      { caseId: "CASE-ECU-BRK-884", receiptId: pack.receiptId, idempotencyKey: "IDEMP-EXT-OK" },
      {
        sandboxEnabled: true,
        sandboxUrl: "https://erp-sandbox.example.com/api/hooks/po?token=secret-query",
        webhookSecret: "sec-123",
        fetchImpl: (_url, init) => {
          fetchCalls += 1;
          expect(init?.redirect).toBe("manual");
          capturedHeaders = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
          return Promise.resolve(new Response(JSON.stringify({ accepted: true, erpRef: "SAP-SIM-771" }), { status: 202 }));
        },
      }
    );
    expect(fetchCalls).toBe(1);
    expect(ext.mode).toBe("EXTERNAL_SANDBOX");
    expect(ext.isLocalSimulation).toBe(false);
    expect(ext.destinationDisplay).toBe("https://erp-sandbox.example.com");
    expect(ext.httpStatus).toBe(202);
    expect(capturedHeaders["x-proofshift-signature"]).toMatch(/^sha256=[a-f0-9]{64}$/);

    // Invalid URL & restricted internal host rejected (400)
    await expect(
      dispatchRecoveryPackToErpSandbox(
        db,
        pm,
        { caseId: "CASE-ECU-BRK-884", receiptId: pack.receiptId, idempotencyKey: "IDEMP-BAD-URL" },
        { sandboxEnabled: true, sandboxUrl: "not-a-url", webhookSecret: "sec-123" }
      )
    ).rejects.toMatchObject({ status: 400 });

    await expect(
      dispatchRecoveryPackToErpSandbox(
        db,
        pm,
        { caseId: "CASE-ECU-BRK-884", receiptId: pack.receiptId, idempotencyKey: "IDEMP-LOOPBACK" },
        { sandboxEnabled: true, sandboxUrl: "https://127.0.0.1/hook", webhookSecret: "sec-123" }
      )
    ).rejects.toMatchObject({ status: 400 });

    // Missing receiptId -> 404
    await expect(
      dispatchRecoveryPackToErpSandbox(db, pm, {
        caseId: "CASE-ECU-BRK-884",
        receiptId: "RCP-DOES-NOT-EXIST",
        idempotencyKey: "IDEMP-MISSING-RCP",
      })
    ).rejects.toMatchObject({ status: 404 });

    // 4xx from external receiver -> no retry, fails 502
    let fourXxCalls = 0;
    await expect(
      dispatchRecoveryPackToErpSandbox(
        db,
        pm,
        { caseId: "CASE-ECU-BRK-884", receiptId: pack.receiptId, idempotencyKey: "IDEMP-EXT-422" },
        {
          sandboxEnabled: true,
          sandboxUrl: "https://erp-sandbox.example.com/hook",
          webhookSecret: "sec-123",
          maxRetries: 2,
          fetchImpl: () => {
            fourXxCalls += 1;
            return Promise.resolve(new Response("bad payload", { status: 422 }));
          },
        }
      )
    ).rejects.toMatchObject({ status: 502 });
    expect(fourXxCalls).toBe(1);

    // Timeout / network error persisted as FAILED
    await expect(
      dispatchRecoveryPackToErpSandbox(
        db,
        pm,
        { caseId: "CASE-ECU-BRK-884", receiptId: pack.receiptId, idempotencyKey: "IDEMP-EXT-NETERR" },
        {
          sandboxEnabled: true,
          sandboxUrl: "https://erp-sandbox.example.com/hook",
          webhookSecret: "sec-123",
          maxRetries: 0,
          fetchImpl: () => Promise.reject(new Error("network timeout")),
        }
      )
    ).rejects.toMatchObject({ status: 502 });

    // Idempotency conflict when reusing key with a different pack
    const pack2 = await generateRecoveryPack(db, pm, {
      caseId: "CASE-ECU-BRK-884",
      strategy: "EXPEDITE_ALL",
      isSimulationOnly: true,
    });
    await expect(
      dispatchRecoveryPackToErpSandbox(db, pm, {
        caseId: "CASE-ECU-BRK-884",
        receiptId: pack2.receiptId,
        idempotencyKey: "IDEMP-EXT-OK",
      })
    ).rejects.toMatchObject({ status: 409 });

    // Redirect 302 rejected
    await expect(
      dispatchRecoveryPackToErpSandbox(
        db,
        pm,
        { caseId: "CASE-ECU-BRK-884", receiptId: pack.receiptId, idempotencyKey: "IDEMP-EXT-REDIR" },
        {
          sandboxEnabled: true,
          sandboxUrl: "https://erp-sandbox.example.com/hook",
          webhookSecret: "sec-123",
          maxRetries: 0,
          fetchImpl: () => Promise.resolve(new Response("", { status: 302 })),
        }
      )
    ).rejects.toMatchObject({ status: 502 });

    // Timeout / 503 failure persisted
    await expect(
      dispatchRecoveryPackToErpSandbox(
        db,
        pm,
        { caseId: "CASE-ECU-BRK-884", receiptId: pack.receiptId, idempotencyKey: "IDEMP-EXT-503" },
        {
          sandboxEnabled: true,
          sandboxUrl: "https://erp-sandbox.example.com/hook",
          webhookSecret: "sec-123",
          maxRetries: 1,
          retryDelayMs: 5,
          fetchImpl: () => Promise.resolve(new Response("unavailable", { status: 503 })),
        }
      )
    ).rejects.toMatchObject({ status: 502 });
  }, 120_000);

  it.skipIf(!hasMongo)("rejects dispatch when approval is in REVIEW_HOLD or invalidated", async () => {
    const pack = await generateRecoveryPack(db, pm, {
      caseId: "CASE-ECU-BRK-884",
      isSimulationOnly: true,
    });

    const lateEmail =
      "From: Bharat Precision Systems (SUP-B)\nSubject: Urgent delivery revision – ECU-BRK-884\n\nDue to severe congestion at Ennore Port, our previously committed delivery lead time of 4 days for ECU-BRK-884 has been revised to 7 days.";
    const ing = await ingestDocumentOrEmail(db, analyst, {
      caseId: "CASE-ECU-BRK-884",
      filename: "late-erp-test.txt",
      buffer: Buffer.from(lateEmail, "utf8"),
      declaredType: "SUPPLIER_EMAIL",
    });
    expect(ing.contradictionsDetected).toBeGreaterThan(0);

    await expect(
      dispatchRecoveryPackToErpSandbox(db, pm, {
        caseId: "CASE-ECU-BRK-884",
        receiptId: pack.receiptId,
        idempotencyKey: "IDEMP-HOLD-1",
      })
    ).rejects.toMatchObject({ status: 409 });

    // Verify contradiction -> INVALIDATED_REOPENED -> still rejected
    const leadEv = ing.createdEvidence.find((e) => e.field === "deliveryHours");
    if (leadEv) {
      await verifyOrRejectEvidence(db, quality, {
        caseId: "CASE-ECU-BRK-884",
        evidenceId: leadEv.id,
        decision: "VERIFY",
        reason: "Quality Lead verified contradiction",
      });
    }
    await expect(
      dispatchRecoveryPackToErpSandbox(db, pm, {
        caseId: "CASE-ECU-BRK-884",
        receiptId: pack.receiptId,
        idempotencyKey: "IDEMP-INVAL-1",
      })
    ).rejects.toMatchObject({ status: 409 });
  }, 120_000);

  it.skipIf(!hasMongo)("enforces ordinary-test isolation when ERP_SANDBOX_ENABLED=false even if URL/secret exist", async () => {
    await seedSyntheticDemoWorkspace(db, { orgId, demoPassword: "TestPassword#51!", resetExisting: true });
    await analyzeCase(db, analyst, "CASE-ECU-BRK-884");
    await approveCaseDecision(db, pm, {
      caseId: "CASE-ECU-BRK-884",
      supplierId: "SUP-B",
      expectedVersion: 2,
      reason: "Isolation verification",
    });
    const pack = await generateRecoveryPack(db, pm, { caseId: "CASE-ECU-BRK-884", strategy: "ACCEPT_DELAY" });
    let outboundCalls = 0;
    const prevEnabled = process.env.ERP_SANDBOX_ENABLED;
    const prevUrl = process.env.ERP_SANDBOX_URL;
    const prevSec = process.env.ERP_WEBHOOK_SECRET;
    process.env.ERP_SANDBOX_ENABLED = "false";
    process.env.ERP_SANDBOX_URL = "https://example.invalid/webhook";
    process.env.ERP_WEBHOOK_SECRET = "test-secret-012345678901234567890123";
    try {
      const res = await dispatchRecoveryPackToErpSandbox(
        db,
        pm,
        {
          caseId: "CASE-ECU-BRK-884",
          receiptId: pack.receiptId,
          idempotencyKey: "IDEMP-ISOLATION-1",
        },
        {
          fetchImpl: () => {
            outboundCalls += 1;
            return Promise.resolve(new Response("should-not-be-called", { status: 500 }));
          },
        }
      );
      expect(res.mode).toBe("LOCAL_SANDBOX");
      expect(res.isLocalSimulation).toBe(true);
      expect(outboundCalls).toBe(0);
    } finally {
      if (prevEnabled === undefined) delete process.env.ERP_SANDBOX_ENABLED;
      else process.env.ERP_SANDBOX_ENABLED = prevEnabled;
      if (prevUrl === undefined) delete process.env.ERP_SANDBOX_URL;
      else process.env.ERP_SANDBOX_URL = prevUrl;
      if (prevSec === undefined) delete process.env.ERP_WEBHOOK_SECRET;
      else process.env.ERP_WEBHOOK_SECRET = prevSec;
    }
  }, 60_000);
});
