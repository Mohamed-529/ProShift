import type { NextRequest } from "next/server";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { CreateQuoteLinkSchema } from "@/backend/schemas";
import {
  createSupplierQuoteLink,
  listSupplierQuoteLinks,
} from "@/backend/services/expansion-services";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "CASE_READ", async ({ db, session }) => {
    const items = await listSupplierQuoteLinks(db, session, id);
    return { data: { items } };
  });
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "EVIDENCE_INGEST", async ({ db, session }) => {
    const body = await parseJsonBody(req, CreateQuoteLinkSchema);
    const created = await createSupplierQuoteLink(db, session, id, body);
    return { data: created, status: 201 };
  });
}
