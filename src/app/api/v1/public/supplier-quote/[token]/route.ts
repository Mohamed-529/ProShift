import type { NextRequest } from "next/server";
import { checkRateLimit } from "@/backend/auth";
import { getDb } from "@/backend/db";
import { parseJsonBody, withPublicRoute } from "@/backend/http";
import { PublicSubmitSupplierQuoteSchema } from "@/backend/schemas";
import {
  getPublicSupplierQuoteContext,
  submitPublicSupplierQuote,
} from "@/backend/services/expansion-services";

export async function GET(_req: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  return withPublicRoute(_req, async () => {
    checkRateLimit(`pub-quote-get:${token.slice(0, 14)}`, 40, 60_000);
    const db = await getDb();
    const data = await getPublicSupplierQuoteContext(db, token);
    return { data };
  });
}

export async function POST(req: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  return withPublicRoute(req, async () => {
    checkRateLimit(`pub-quote-post:${token.slice(0, 14)}`, 10, 60_000);
    const body = await parseJsonBody(req, PublicSubmitSupplierQuoteSchema);
    const db = await getDb();
    const data = await submitPublicSupplierQuote(db, token, body);
    return { data, status: 201 };
  });
}
