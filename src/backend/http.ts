import type { Db } from "mongodb";
import type { NextRequest } from "next/server";
import type { ZodType } from "zod";
import {
  assertCsrfOrigin,
  assertPermission,
  requireSession,
  type AuthenticatedSession,
  type Permission,
} from "./auth.js";
import { getDb } from "./db.js";
import { ApiError, createRequestId, handleApiError, okResponse } from "./errors.js";

export interface RouteContext {
  readonly db: Db;
  readonly session: AuthenticatedSession;
  readonly requestId: string;
}

export async function parseJsonBody<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  const contentLength = Number(req.headers.get("content-length") ?? "0");
  if (contentLength > 2 * 1024 * 1024) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Request body exceeds 2 MB limit.");
  }
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
  return schema.parse(raw);
}

export async function withAuthRoute(
  req: NextRequest,
  permission: Permission | null,
  handler: (ctx: RouteContext) => Promise<{ data: unknown; status?: number }>
) {
  const requestId = createRequestId();
  try {
    if (req.method !== "GET" && req.method !== "HEAD") {
      assertCsrfOrigin(req);
    }
    const db = await getDb();
    const session = await requireSession(req, db);
    if (permission !== null) {
      assertPermission(session, permission);
    }
    const res = await handler({ db, session, requestId });
    return okResponse(res.data, requestId, res.status ?? 200);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function withPublicRoute(
  req: NextRequest,
  handler: (requestId: string) => Promise<{ data: unknown; status?: number; headers?: Record<string, string> }>
) {
  const requestId = createRequestId();
  try {
    if (req.method !== "GET" && req.method !== "HEAD") {
      assertCsrfOrigin(req);
    }
    const res = await handler(requestId);
    return okResponse(res.data, requestId, res.status ?? 200, res.headers);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
