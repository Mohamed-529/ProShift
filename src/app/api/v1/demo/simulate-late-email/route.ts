import type { NextRequest } from "next/server";
import { getConfig } from "@/backend/config";
import { ApiError } from "@/backend/errors";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { MongoRepository } from "@/backend/repositories";
import { DemoSimulateEmailSchema } from "@/backend/schemas";
import { assertDemoEnabled } from "@/backend/services/case-service";
import { ingestDocumentOrEmail } from "@/backend/services/evidence-service";
import { addHoursIso } from "@/domain/inventory";

const DEFAULT_LATE_EMAIL = `Subject: Urgent delivery revision – ECU-BRK-884
From: Bharat Precision Systems
Due to severe congestion at Ennore Port, our previously committed delivery lead time of 4 days for ECU-BRK-884 has been revised to 7 days.
We confirm the allocation of 5,000 units for your order.
The agreed unit price remains ₹650 per unit.`;

export async function POST(req: NextRequest) {
  return withAuthRoute(req, null, async ({ db, session }) => {
    const cfg = getConfig();
    assertDemoEnabled(cfg.demoEnabled);
    if (session.role !== "ADMIN" && !session.orgId.startsWith("ORG-DEMO-")) {
      throw new ApiError(403, "FORBIDDEN", "Demo email simulation is restricted to demo workspaces.");
    }
    const body = await parseJsonBody(req, DemoSimulateEmailSchema);
    const repo = new MongoRepository(db);
    const c = await repo.getCase(session.orgId, body.caseId);
    const simTs = body.timestampIso ?? addHoursIso(c.inventory.incidentTimestampIso, 2);
    const res = await ingestDocumentOrEmail(db, session, {
      caseId: body.caseId,
      filename: "simulated-late-email.eml",
      buffer: Buffer.from(body.rawEmail ?? DEFAULT_LATE_EMAIL, "utf8"),
      declaredType: "SUPPLIER_EMAIL",
      useLiveGemini: body.useLiveGemini,
      elapsedHours: 2,
      timestampIso: simTs,
    });
    return { data: res, status: 201 };
  });
}
