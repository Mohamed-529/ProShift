import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { DomainError } from "../domain/types.js";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function createRequestId(): string {
  return randomUUID();
}

export function securityHeaders(requestId: string): Record<string, string> {
  return {
    "X-Request-Id": requestId,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cache-Control": "no-store",
  };
}

export function okResponse(
  data: unknown,
  requestId: string,
  status = 200,
  extraHeaders?: Record<string, string>
): NextResponse {
  return NextResponse.json(
    { ok: true, requestId, data },
    {
      status,
      headers: { ...securityHeaders(requestId), ...extraHeaders },
    }
  );
}

function redactMessage(msg: string): string {
  return msg
    .replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, "[REDACTED_MONGO_URI]")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED_API_KEY]");
}

const CONFLICT_CODES = new Set([
  "VERSION_CONFLICT",
  "INVALID_TRANSITION",
  "APPROVAL_BYPASS_BLOCKED",
  "REVIEW_HOLD_CONTRADICTION",
  "POLICY_VERSION_MISMATCH",
  "STALE_EVIDENCE_VERSION",
  "EXPIRED_EVIDENCE",
  "INELIGIBLE_SUPPLIER_APPROVAL",
  "INELIGIBLE_SUPPLIER_EXECUTION",
  "INCONSISTENT_FINANCIAL_SNAPSHOT",
  "CROSS_SUPPLIER_EVIDENCE",
  "UNTRUSTED_EVIDENCE_RECORD",
  "MISSING_ACTIVE_APPROVAL_SNAPSHOT",
  "MISSING_AUTHORITATIVE_VERSION",
  "MISSING_TRUSTED_EVIDENCE",
]);

export function handleApiError(err: unknown, requestId: string): NextResponse {
  if (err instanceof ApiError) {
    return NextResponse.json(
      {
        ok: false,
        requestId,
        error: {
          code: err.code,
          message: redactMessage(err.message),
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      },
      { status: err.status, headers: securityHeaders(requestId) }
    );
  }

  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        ok: false,
        requestId,
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed.",
          details: err.issues.map((i) => ({
            path: i.path.join("."),
            message: i.message,
          })),
        },
      },
      { status: 400, headers: securityHeaders(requestId) }
    );
  }

  if (err instanceof DomainError) {
    const status =
      err.code === "UNAUTHENTICATED_ACTOR"
        ? 401
        : err.code === "UNAUTHORIZED_ROLE" || err.code === "INSUFFICIENT_ROLE"
          ? 403
          : CONFLICT_CODES.has(err.code)
            ? 409
            : 422;
    return NextResponse.json(
      {
        ok: false,
        requestId,
        error: {
          code: err.code,
          message: redactMessage(err.message),
        },
      },
      { status, headers: securityHeaders(requestId) }
    );
  }

  return NextResponse.json(
    {
      ok: false,
      requestId,
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred.",
      },
    },
    { status: 500, headers: securityHeaders(requestId) }
  );
}
