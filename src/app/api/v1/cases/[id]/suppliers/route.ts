import type { NextRequest } from "next/server";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { MongoRepository } from "@/backend/repositories";
import { UpsertSupplierSchema } from "@/backend/schemas";
import { addOrUpdateSupplier } from "@/backend/services/case-service";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "CASE_READ", async ({ db, session }) => {
    const repo = new MongoRepository(db);
    await repo.getCase(session.orgId, id);
    const items = await repo.listSuppliers(session.orgId, id);
    return { data: { items } };
  });
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "SUPPLIER_WRITE", async ({ db, session }) => {
    const body = await parseJsonBody(req, UpsertSupplierSchema);
    const sup = await addOrUpdateSupplier(db, session, id, body);
    return { data: sup, status: 201 };
  });
}
