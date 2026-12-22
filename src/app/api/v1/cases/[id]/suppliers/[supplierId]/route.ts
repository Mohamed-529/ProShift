import type { NextRequest } from "next/server";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { UpsertSupplierSchema } from "@/backend/schemas";
import { addOrUpdateSupplier } from "@/backend/services/case-service";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string; supplierId: string }> }
) {
  const { id, supplierId } = await context.params;
  return withAuthRoute(req, "SUPPLIER_WRITE", async ({ db, session }) => {
    const body = await parseJsonBody(req, UpsertSupplierSchema.omit({ id: true }).partial());
    const sup = await addOrUpdateSupplier(db, session, id, {
      id: supplierId,
      name: body.name ?? supplierId,
      currency: body.currency ?? "INR",
      unitPrice: body.unitPrice ?? 0,
      deliveryHours: body.deliveryHours ?? 0,
      expeditingCost: body.expeditingCost,
      confirmedCapacityUnits: body.confirmedCapacityUnits ?? null,
      qualityCertStatus: body.qualityCertStatus ?? "UNVERIFIED",
      priceStatus: body.priceStatus ?? "INDICATIVE",
      evidenceStatus: body.evidenceStatus ?? "UNVERIFIED",
      missingEvidenceFields: body.missingEvidenceFields ?? [],
      evidenceIds: body.evidenceIds ?? [],
    });
    return { data: sup };
  });
}
