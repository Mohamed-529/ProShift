import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { Db } from "mongodb";
import type { NextRequest } from "next/server";
import type { Actor, ActorRole } from "../domain/types.js";
import { getConfig } from "./config.js";
import { ApiError } from "./errors.js";

export type PlatformRole =
  | "ADMIN"
  | "PROCUREMENT_MANAGER"
  | "QUALITY_LEAD"
  | "ANALYST"
  | "AUDITOR";

export type Permission =
  | "CASE_READ"
  | "CASE_WRITE"
  | "SUPPLIER_WRITE"
  | "EVIDENCE_INGEST"
  | "EVIDENCE_VERIFY"
  | "ANALYZE_RUN"
  | "DECISION_APPROVE"
  | "DECISION_EXECUTE"
  | "AUDIT_READ"
  | "ADMIN_MANAGE"
  | "DEMO_MANAGE";

/**
 * Least-privilege RBAC matrix.
 * ADMIN manages workspace config but is NOT granted procurement approval/execution.
 */
export const ROLE_PERMISSIONS: Readonly<Record<PlatformRole, ReadonlySet<Permission>>> = {
  ADMIN: new Set(["CASE_READ", "AUDIT_READ", "ADMIN_MANAGE", "DEMO_MANAGE"]),
  PROCUREMENT_MANAGER: new Set([
    "CASE_READ",
    "CASE_WRITE",
    "SUPPLIER_WRITE",
    "EVIDENCE_INGEST",
    "ANALYZE_RUN",
    "DECISION_APPROVE",
    "DECISION_EXECUTE",
    "AUDIT_READ",
    "DEMO_MANAGE",
  ]),
  QUALITY_LEAD: new Set([
    "CASE_READ",
    "EVIDENCE_INGEST",
    "EVIDENCE_VERIFY",
    "ANALYZE_RUN",
    "AUDIT_READ",
  ]),
  ANALYST: new Set([
    "CASE_READ",
    "CASE_WRITE",
    "SUPPLIER_WRITE",
    "EVIDENCE_INGEST",
    "ANALYZE_RUN",
    "AUDIT_READ",
    "DEMO_MANAGE",
  ]),
  AUDITOR: new Set(["CASE_READ", "AUDIT_READ"]),
};

export interface StoredUser {
  readonly userId: string;
  readonly orgId: string;
  readonly email: string;
  readonly name: string;
  readonly role: PlatformRole;
  readonly passwordHash: string;
  readonly active: boolean;
}

export interface AuthenticatedSession {
  readonly sessionId: string;
  readonly userId: string;
  readonly orgId: string;
  readonly email: string;
  readonly name: string;
  readonly role: PlatformRole;
  readonly expiresAt: Date;
}

export const SESSION_COOKIE_NAME = "proofshift_session";

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(":");
  if (!salt || !expectedHex) return false;
  const actualBuf = scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

export function toDomainActor(session: AuthenticatedSession): Actor {
  const domainRole: ActorRole =
    session.role === "PROCUREMENT_MANAGER"
      ? "PROCUREMENT_MANAGER"
      : session.role === "QUALITY_LEAD"
        ? "QUALITY_LEAD"
        : "SUPPLY_CHAIN_ANALYST";
  return {
    id: session.userId,
    name: session.name,
    role: domainRole,
    authenticated: true,
  };
}

export function assertPermission(session: AuthenticatedSession, permission: Permission): void {
  const perms = ROLE_PERMISSIONS[session.role];
  if (!perms.has(permission)) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      `Role "${session.role}" lacks required permission "${permission}".`
    );
  }
}

export function assertCsrfOrigin(req: NextRequest): void {
  const rawOrigin = req.headers.get("origin");
  if (!rawOrigin) return; // Non-browser/server HTTP clients without Origin header
  const origin = rawOrigin.trim().replace(/\/+$/, "");
  const cfg = getConfig();
  if (!cfg.allowedOrigins.includes(origin)) {
    throw new ApiError(403, "CSRF_ORIGIN_BLOCKED", "Request origin is not permitted.");
  }
}

// Simple sliding-window rate limiter per key (e.g. login IP/email)
const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(key: string, maxRequests = 30, windowMs = 60_000): void {
  const now = Date.now();
  const cutoff = now - windowMs;
  const hits = (rateBuckets.get(key) ?? []).filter((t) => t > cutoff);
  if (hits.length >= maxRequests) {
    throw new ApiError(429, "RATE_LIMITED", "Too many requests; please retry shortly.");
  }
  hits.push(now);
  rateBuckets.set(key, hits);
}

export function resetRateLimiter(): void {
  rateBuckets.clear();
}

export async function loginWithPassword(
  db: Db,
  email: string,
  password: string
): Promise<AuthenticatedSession> {
  const normalizedEmail = email.trim().toLowerCase();
  checkRateLimit(`login:${normalizedEmail}`, 20, 60_000);

  const user = await db
    .collection<StoredUser>("users")
    .findOne({ email: normalizedEmail, active: true });
  if (!user || !verifyPassword(password, user.passwordHash)) {
    throw new ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
  }

  const cfg = getConfig();
  const sessionId = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + cfg.sessionTtlHours * 3_600_000);
  const session: AuthenticatedSession = {
    sessionId,
    userId: user.userId,
    orgId: user.orgId,
    email: user.email,
    name: user.name,
    role: user.role,
    expiresAt,
  };

  await db.collection("sessions").insertOne({
    ...session,
    createdAt: new Date(),
  });
  return session;
}

export async function revokeSession(db: Db, sessionId: string): Promise<void> {
  await db.collection("sessions").deleteOne({ sessionId });
}

export async function requireSession(
  req: NextRequest,
  db: Db
): Promise<AuthenticatedSession> {
  const cookieToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const authHeader = req.headers.get("authorization");
  const bearerToken =
    authHeader && authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : undefined;
  const token = cookieToken ?? bearerToken;
  if (!token) {
    throw new ApiError(401, "UNAUTHENTICATED", "Authentication session is required.");
  }

  const doc = await db.collection<AuthenticatedSession>("sessions").findOne({ sessionId: token });
  if (!doc) {
    throw new ApiError(401, "INVALID_SESSION", "Session is invalid or revoked.");
  }
  if (doc.expiresAt.getTime() <= Date.now()) {
    await db.collection("sessions").deleteOne({ sessionId: token });
    throw new ApiError(401, "SESSION_EXPIRED", "Session has expired.");
  }
  return doc;
}

export function buildSessionCookieHeader(sessionId: string, maxAgeSec: number): string {
  const cfg = getConfig();
  const parts = [
    `${SESSION_COOKIE_NAME}=${sessionId}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSec}`,
  ];
  const hasHttpsOrigin = cfg.allowedOrigins.some((o) => o.startsWith("https://"));
  if (cfg.isProd && hasHttpsOrigin) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookieHeader(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export async function issueDemoSession(
  db: Db,
  orgId: string,
  role: Exclude<PlatformRole, "ADMIN">
): Promise<AuthenticatedSession> {
  if (!orgId.startsWith("ORG-DEMO-")) {
    throw new ApiError(403, "DEMO_ORG_REQUIRED", "Demo session switching is restricted to isolated ORG-DEMO workspaces.");
  }
  const user = await db
    .collection<StoredUser>("users")
    .findOne({ orgId, role, active: true });
  if (!user) {
    throw new ApiError(404, "DEMO_USER_NOT_FOUND", `Demo persona "${role}" not found in workspace "${orgId}".`);
  }
  const cfg = getConfig();
  const sessionId = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + cfg.sessionTtlHours * 3_600_000);
  const session: AuthenticatedSession = {
    sessionId,
    userId: user.userId,
    orgId: user.orgId,
    email: user.email,
    name: user.name,
    role: user.role,
    expiresAt,
  };
  await db.collection("sessions").insertOne({
    ...session,
    createdAt: new Date(),
  });
  return session;
}
