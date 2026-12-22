import { NextResponse, type NextRequest } from "next/server";
import { assertPermission, requireSession } from "@/backend/auth";
import { getDb } from "@/backend/db";
import { createRequestId, handleApiError, securityHeaders } from "@/backend/errors";
import {
  exportRecoveryPackPdf,
  getStoredRecoveryPack,
} from "@/backend/services/recovery-pack-service";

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
    const pdfBuffer = await exportRecoveryPackPdf(stored);

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        ...securityHeaders(requestId),
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${receiptId}.pdf"`,
      },
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
