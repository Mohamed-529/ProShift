import { NextResponse, type NextRequest } from "next/server";
import { assertPermission, requireSession } from "@/backend/auth";
import { getDb } from "@/backend/db";
import { createRequestId, handleApiError, securityHeaders } from "@/backend/errors";
import { getStoredRecoveryPack } from "@/backend/services/recovery-pack-service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string; receiptId: string }> }
) {
  const requestId = createRequestId();
  try {
    const { id, receiptId } = await context.params;
    const db = await getDb();
    const session = await requireSession(req, db);
    assertPermission(session, "CASE_READ");
    const stored = await getStoredRecoveryPack(db, session.orgId, id, receiptId);
    const payload = JSON.stringify(
      { receiptId: stored.receiptId, sha256Digest: stored.sha256Digest, pack: stored.pack },
      null,
      2
    );

    return new NextResponse(payload, {
      status: 200,
      headers: {
        ...securityHeaders(requestId),
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${receiptId}.json"`,
      },
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
