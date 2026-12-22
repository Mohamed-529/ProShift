import type { NextRequest } from "next/server";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { MongoRepository } from "@/backend/repositories";
import { CreateCaseSchema } from "@/backend/schemas";
import { createCase } from "@/backend/services/case-service";

export async function GET(req: NextRequest) {
  return withAuthRoute(req, "CASE_READ", async ({ db, session }) => {
    const page = Math.max(1, Number(req.nextUrl.searchParams.get("page") ?? "1"));
    const limit = Math.min(50, Math.max(1, Number(req.nextUrl.searchParams.get("limit") ?? "20")));
    const repo = new MongoRepository(db);
    const data = await repo.listCases(session.orgId, page, limit);
    return { data: { ...data, page, limit } };
  });
}

export async function POST(req: NextRequest) {
  return withAuthRoute(req, "CASE_WRITE", async ({ db, session }) => {
    const body = await parseJsonBody(req, CreateCaseSchema);
    const created = await createCase(db, session, body);
    return { data: created, status: 201 };
  });
}
