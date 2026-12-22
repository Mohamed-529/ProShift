import type { NextRequest } from "next/server";
import { withAuthRoute } from "@/backend/http";

export async function GET(req: NextRequest) {
  return withAuthRoute(req, null, ({ session }) =>
    Promise.resolve({
      data: {
        userId: session.userId,
        orgId: session.orgId,
        email: session.email,
        name: session.name,
        role: session.role,
        expiresAtIso: session.expiresAt.toISOString(),
      },
    })
  );
}
