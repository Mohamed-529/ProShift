import type { NextRequest } from "next/server";
import { getConfig } from "@/backend/config";
import { getDb } from "@/backend/db";
import { parseJsonBody, withPublicRoute } from "@/backend/http";
import { DemoSeedSchema } from "@/backend/schemas";
import {
  assertDemoEnabled,
  seedSyntheticDemoWorkspace,
} from "@/backend/services/case-service";

export async function POST(req: NextRequest) {
  return withPublicRoute(req, async () => {
    const cfg = getConfig();
    assertDemoEnabled(cfg.demoEnabled);
    const body = await parseJsonBody(req, DemoSeedSchema);
    const db = await getDb();
    const res = await seedSyntheticDemoWorkspace(db, {
      orgId: body.orgId,
      demoPassword: body.demoPassword,
      resetExisting: false,
    });
    return { data: res, status: 201 };
  });
}
