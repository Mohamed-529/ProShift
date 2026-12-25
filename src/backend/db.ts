import { MongoClient, type ClientSession, type Db } from "mongodb";
import { getConfig } from "./config.js";
import { ApiError } from "./errors.js";

export interface DbMetrics {
  connectCount: number;
  connectTotalMs: number;
  indexInitCount: number;
  indexInitTotalMs: number;
}

const globalMongo = globalThis as unknown as {
  __proofshiftMongoClients?: Map<string, Promise<MongoClient>>;
  __proofshiftIndexPromises?: Map<string, Promise<void>>;
  __proofshiftDbMetrics?: DbMetrics;
};

function dbMetrics(): DbMetrics {
  if (!globalMongo.__proofshiftDbMetrics) {
    globalMongo.__proofshiftDbMetrics = {
      connectCount: 0,
      connectTotalMs: 0,
      indexInitCount: 0,
      indexInitTotalMs: 0,
    };
  }
  return globalMongo.__proofshiftDbMetrics;
}

export function getDbMetrics(): DbMetrics {
  return { ...dbMetrics() };
}

function clientCache(): Map<string, Promise<MongoClient>> {
  if (!globalMongo.__proofshiftMongoClients) {
    globalMongo.__proofshiftMongoClients = new Map();
  }
  return globalMongo.__proofshiftMongoClients;
}

function indexPromiseCache(): Map<string, Promise<void>> {
  if (!globalMongo.__proofshiftIndexPromises) {
    globalMongo.__proofshiftIndexPromises = new Map();
  }
  return globalMongo.__proofshiftIndexPromises;
}

export async function getMongoClient(uriOverride?: string): Promise<MongoClient> {
  const cfg = getConfig();
  const uri = uriOverride ?? cfg.mongoUri;
  if (!uri) {
    throw new ApiError(503, "DB_UNCONFIGURED", "MONGODB_URI is not configured.");
  }
  const cache = clientCache();
  let pending = cache.get(uri);
  if (!pending) {
    const t0 = performance.now();
    const isConstrainedContainer = Boolean(process.env["APP_NAME"]);
    const client = new MongoClient(uri, {
      maxPoolSize: isConstrainedContainer ? 4 : 10,
      minPoolSize: isConstrainedContainer ? 0 : 1,
      serverSelectionTimeoutMS: 8000,
    });
    pending = client
      .connect()
      .then((connected) => {
        const m = dbMetrics();
        m.connectCount += 1;
        m.connectTotalMs += Math.round(performance.now() - t0);
        return connected;
      })
      .catch((err: unknown) => {
        cache.delete(uri);
        throw err;
      });
    cache.set(uri, pending);
  }
  return pending;
}

export async function getDb(dbNameOverride?: string, uriOverride?: string): Promise<Db> {
  const cfg = getConfig();
  const client = await getMongoClient(uriOverride);
  const dbName = dbNameOverride ?? cfg.dbName;
  const db = client.db(dbName);
  const cacheKey = `${uriOverride ?? cfg.mongoUri}::${dbName}`;
  const idxCache = indexPromiseCache();
  let indexPromise = idxCache.get(cacheKey);
  if (!indexPromise) {
    const t0 = performance.now();
    indexPromise = ensureIndexes(db)
      .then(() => {
        const m = dbMetrics();
        m.indexInitCount += 1;
        m.indexInitTotalMs += Math.round(performance.now() - t0);
      })
      .catch((err: unknown) => {
        idxCache.delete(cacheKey);
        throw err;
      });
    idxCache.set(cacheKey, indexPromise);
  }
  await indexPromise;
  return db;
}

export async function ensureIndexes(db: Db): Promise<void> {
  await Promise.all([
    db.collection("organizations").createIndex({ orgId: 1 }, { unique: true }, {}),
    db.collection("users").createIndex({ email: 1 }, { unique: true }, {}),
    db.collection("users").createIndex({ orgId: 1, userId: 1 }, { unique: true }, {}),
    db.collection("sessions").createIndex({ sessionId: 1 }, { unique: true }, {}),
    db.collection("sessions").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }, {}),
    db.collection("recovery_cases").createIndex({ orgId: 1, caseId: 1 }, { unique: true }, {}),
    db.collection("suppliers").createIndex({ orgId: 1, caseId: 1, supplierId: 1 }, { unique: true }, {}),
    db.collection("source_documents").createIndex({ orgId: 1, caseId: 1, contentHash: 1 }, { unique: true }, {}),
    db.collection("evidence_records").createIndex({ orgId: 1, caseId: 1, evidenceId: 1 }, { unique: true }, {}),
    db.collection("evidence_versions").createIndex(
      { orgId: 1, caseId: 1, evidenceId: 1, version: 1 },
      { unique: true },
      {}
    ),
    db.collection("recommendations").createIndex({ orgId: 1, caseId: 1, createdAt: -1 }, {}, {}),
    db.collection("approval_snapshots").createIndex({ orgId: 1, caseId: 1, snapshotId: 1 }, { unique: true }, {}),
    db.collection("audit_events").createIndex({ orgId: 1, caseId: 1, version: 1 }, {}, {}),
    db.collection("idempotency_records").createIndex({ orgId: 1, scope: 1, key: 1 }, { unique: true }, {}),
    db.collection("recovery_packs").createIndex({ orgId: 1, caseId: 1, receiptId: 1 }, { unique: true }, {}),
    db.collection("erp_dispatches").createIndex({ orgId: 1, caseId: 1, eventId: 1 }, { unique: true }, {}),
    db.collection("erp_dispatches").createIndex({ orgId: 1, caseId: 1, idempotencyKey: 1 }, { unique: true }, {}),
    db.collection("ai_extraction_cache").createIndex({ orgId: 1, cacheKey: 1 }, { unique: true }, {}),
    db.collection("ai_extraction_cache").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }, {}),
    db.collection("supplier_quote_tokens").createIndex({ tokenHash: 1 }, { unique: true }, {}),
    db.collection("supplier_quote_tokens").createIndex({ orgId: 1, caseId: 1, createdAtIso: -1 }, {}, {}),
  ]);
}

/**
 * Executes work inside a MongoDB multi-document transaction where supported
 * (Atlas / replica set), with safe explicit atomic fallback on standalone servers.
 */
export async function withTransactionOrAtomic<T>(
  client: MongoClient,
  fn: (session: ClientSession | undefined) => Promise<T>
): Promise<{ result: T; transactional: boolean }> {
  const session = client.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return { result, transactional: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "";
    if (
      msg.includes("Transaction numbers are only allowed on a replica set") ||
      msg.includes("does not support transactions")
    ) {
      const result = await fn(undefined);
      return { result, transactional: false };
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function closeAllMongoClients(): Promise<void> {
  const cache = clientCache();
  for (const pending of cache.values()) {
    try {
      const client = await pending;
      await client.close();
    } catch {
      // Ignore close failures on already-failed clients
    }
  }
  cache.clear();
  indexPromiseCache().clear();
}
