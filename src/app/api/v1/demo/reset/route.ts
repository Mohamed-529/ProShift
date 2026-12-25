import type { NextRequest } from "next/server";
import { getConfig } from "@/backend/config";
import { ApiError } from "@/backend/errors";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { DemoSeedSchema } from "@/backend/schemas";
import {
  assertDemoEnabled,
  seedSyntheticDemoWorkspace,
} from "@/backend/services/case-service";

export async function POST(req: NextRequest) {
  return withAuthRoute(req, null, async ({ db, session }) => {
    const cfg = getConfig();
    assertDemoEnabled(cfg.demoEnabled);
    if (session.role !== "ADMIN" && !session.orgId.startsWith("ORG-DEMO-")) {
      throw new ApiError(403, "FORBIDDEN", "Demo reset is restricted to demo workspaces.");
    }
    let demoPassword: string | undefined;
    try {
      const body = await parseJsonBody(req, DemoSeedSchema);
      demoPassword = body.demoPassword;
    } catch {
      // Allow empty body for isolated guided demo reset
    }
    const res = await seedSyntheticDemoWorkspace(db, {
      orgId: session.orgId,
      ...(demoPassword ? { demoPassword } : {}),
      resetExisting: true,
      incidentTimestampIso: new Date().toISOString(),
    });
    return { data: res };
  });
}
