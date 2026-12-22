import "regenerator-runtime/runtime.js";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { Decimal } from "./money.js";
import type { RescuePlannerResult, RescueStrategyEvaluation } from "./rescue-planner.js";

export const RECOVERY_PACK_CALCULATION_VERSION = "4.6.0";

export interface SplitDeliverySchedule {
  readonly scheduleId: "A" | "B";
  readonly label: string;
  readonly quantityUnits: number;
  readonly unitPrice: string;
  readonly subtotal: string;
  readonly arrivalHours: string;
  readonly freightType: "EMERGENCY_AIR" | "STANDARD_SURFACE";
}

export interface RecoveryPackDocument {
  readonly watermark: "SIMULATED PROCUREMENT — DRAFT ONLY" | "SIMULATION PREVIEW — DRAFT ONLY";
  readonly receiptId: string;
  readonly orgId: string;
  readonly caseId: string;
  readonly componentId: string;
  readonly supplierId: string;
  readonly supplierName: string;
  readonly generatedAtIso: string;
  readonly calculationVersion: string;
  readonly policyVersion: string;
  readonly approvalVersion: number | null;
  readonly snapshotId: string | null;
  readonly evidenceVersions: Readonly<Record<string, number>>;
  readonly isSimulationOnly: boolean;
  readonly splitDeliveryPoDraft: {
    readonly poDraftId: string;
    readonly status: "SIMULATED PROCUREMENT — DRAFT ONLY";
    readonly totalQuantityUnits: number;
    readonly totalAmount: string;
    readonly currency: string;
    readonly schedules: readonly SplitDeliverySchedule[];
  };
  readonly supplierDispatchDraft: {
    readonly status: "DRAFT_ONLY_NEVER_AUTO_SENT";
    readonly subject: string;
    readonly body: string;
  };
  readonly financialJustification: {
    readonly acceptDelayTotal: string;
    readonly expediteAllTotal: string;
    readonly safeBridgeTotal: string;
    readonly freightPremiumCost: string;
    readonly projectedSavingsVsDelay: string;
    readonly projectedSavingsVsExpediteAll: string;
    readonly downtimeAvoidedHours: string;
    readonly expeditedQuantityReductionPct: string;
    readonly separatesActualsFromProjections: true;
  };
}

export function formatIndianNumber(n: number): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(n);
}

export function formatIndianCurrencyText(amountStr: string): string {
  const num = Number(amountStr);
  if (!Number.isFinite(num)) return amountStr;
  return `₹${new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: Number.isInteger(num) ? 0 : 2,
  }).format(num)}`;
}

/**
 * Produces deterministic canonical JSON (sorted keys recursively) for SHA-256 hashing.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined && k !== "sha256Digest")
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

export function computeRecoveryPackDigest(pack: RecoveryPackDocument): string {
  return createHash("sha256").update(canonicalJson(pack), "utf8").digest("hex");
}

export function buildRecoveryPackDocument(params: {
  receiptId: string;
  orgId: string;
  caseId: string;
  componentId: string;
  supplierId: string;
  supplierName: string;
  generatedAtIso: string;
  policyVersion: string;
  approvalVersion: number | null;
  snapshotId: string | null;
  evidenceVersions: Readonly<Record<string, number>>;
  isSimulationOnly: boolean;
  baseUnitPrice: Decimal.Value;
  expeditePremiumPerUnit: Decimal.Value;
  expeditedArrivalHours: Decimal.Value;
  revisedArrivalHours: Decimal.Value;
  plan: RescuePlannerResult;
  selectedStrategy?: RescueStrategyEvaluation | undefined;
}): RecoveryPackDocument {
  const acceptDelay = params.plan.strategies.find((s) => s.strategy === "ACCEPT_DELAY");
  const expediteAll = params.plan.strategies.find((s) => s.strategy === "EXPEDITE_ALL");
  const safeBridge =
    params.selectedStrategy ??
    params.plan.strategies.find((s) => s.strategy === "MINIMUM_SAFE_BRIDGE") ??
    params.plan.recommendedStrategy;

  const basePrice = new Decimal(params.baseUnitPrice);
  const emergPrice = basePrice.plus(params.expeditePremiumPerUnit);

  const schedules: SplitDeliverySchedule[] = [];
  if (safeBridge.expeditedUnits > 0) {
    schedules.push({
      scheduleId: "A",
      label: "Emergency Air Bridge",
      quantityUnits: safeBridge.expeditedUnits,
      unitPrice: emergPrice.toFixed(2),
      subtotal: emergPrice.mul(safeBridge.expeditedUnits).toFixed(2),
      arrivalHours: `${String(params.expeditedArrivalHours)}h`,
      freightType: "EMERGENCY_AIR",
    });
  }
  if (safeBridge.balanceUnits > 0) {
    schedules.push({
      scheduleId: "B",
      label: "Standard Balance Delivery",
      quantityUnits: safeBridge.balanceUnits,
      unitPrice: basePrice.toFixed(2),
      subtotal: basePrice.mul(safeBridge.balanceUnits).toFixed(2),
      arrivalHours: `${String(params.revisedArrivalHours)}h`,
      freightType: "STANDARD_SURFACE",
    });
  }

  const totalOrder = safeBridge.expeditedUnits + safeBridge.balanceUnits;
  const qtyReductionPct =
    totalOrder > 0
      ? new Decimal(totalOrder - safeBridge.expeditedUnits)
          .div(totalOrder)
          .mul(100)
          .toFixed(2)
      : "0.00";

  const acceptTotal = acceptDelay?.totalOperationalCost ?? safeBridge.totalOperationalCost;
  const expAllTotal = expediteAll?.totalOperationalCost ?? safeBridge.totalOperationalCost;
  const downtimeAvoided = Decimal.max(
    0,
    (acceptDelay?.residualDowntimeHours ?? new Decimal(0)).minus(safeBridge.residualDowntimeHours)
  );

  const subject = `[DRAFT ONLY] Split-Delivery Recovery Schedule — ${params.componentId} (${params.caseId})`;
  const bodyLines = [
    `Dear ${params.supplierName} Operations Team,`,
    ``,
    `Per our recovery plan for ${params.componentId} (${params.caseId}), please confirm the following split-delivery schedule (DRAFT ONLY — subject to final human PO release):`,
    ...schedules.map(
      (sc) =>
        `- Schedule ${sc.scheduleId} (${sc.label}): ${formatIndianNumber(sc.quantityUnits)} units @ ${formatIndianCurrencyText(sc.unitPrice)}/unit, target arrival ${sc.arrivalHours} (Subtotal: ${formatIndianCurrencyText(sc.subtotal)})`
    ),
    ``,
    `Total Order: ${formatIndianNumber(totalOrder)} units | Total Procurement: ${formatIndianCurrencyText(safeBridge.totalProcurementCost.toFixed(2))}`,
    `Notice: Draft communication only. No binding order is issued until final human sign-off.`,
  ];

  return {
    watermark: params.isSimulationOnly
      ? "SIMULATION PREVIEW — DRAFT ONLY"
      : "SIMULATED PROCUREMENT — DRAFT ONLY",
    receiptId: params.receiptId,
    orgId: params.orgId,
    caseId: params.caseId,
    componentId: params.componentId,
    supplierId: params.supplierId,
    supplierName: params.supplierName,
    generatedAtIso: params.generatedAtIso,
    calculationVersion: RECOVERY_PACK_CALCULATION_VERSION,
    policyVersion: params.policyVersion,
    approvalVersion: params.approvalVersion,
    snapshotId: params.snapshotId,
    evidenceVersions: params.evidenceVersions,
    isSimulationOnly: params.isSimulationOnly,
    splitDeliveryPoDraft: {
      poDraftId: `PO-DRAFT-${params.caseId}-${params.receiptId.slice(-6)}`,
      status: "SIMULATED PROCUREMENT — DRAFT ONLY",
      totalQuantityUnits: totalOrder,
      totalAmount: safeBridge.totalProcurementCost.toFixed(2),
      currency: params.plan.currency,
      schedules,
    },
    supplierDispatchDraft: {
      status: "DRAFT_ONLY_NEVER_AUTO_SENT",
      subject,
      body: bodyLines.join("\n"),
    },
    financialJustification: {
      acceptDelayTotal: acceptTotal.toFixed(2),
      expediteAllTotal: expAllTotal.toFixed(2),
      safeBridgeTotal: safeBridge.totalOperationalCost.toFixed(2),
      freightPremiumCost: safeBridge.freightPremiumCost.toFixed(2),
      projectedSavingsVsDelay: acceptTotal.minus(safeBridge.totalOperationalCost).toFixed(2),
      projectedSavingsVsExpediteAll: expAllTotal.minus(safeBridge.totalOperationalCost).toFixed(2),
      downtimeAvoidedHours: downtimeAvoided.toString(),
      expeditedQuantityReductionPct: `${qtyReductionPct}%`,
      separatesActualsFromProjections: true,
    },
  };
}

let cachedLatinFontBytes: Buffer | null = null;
let cachedTamilFontBytes: Buffer | null = null;

function loadEmbeddedFonts(): { latin: Buffer; tamil: Buffer } {
  if (!cachedLatinFontBytes) {
    cachedLatinFontBytes = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff"
      )
    );
  }
  if (!cachedTamilFontBytes) {
    cachedTamilFontBytes = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "node_modules/@fontsource/noto-sans-tamil/files/noto-sans-tamil-tamil-400-normal.woff"
      )
    );
  }
  return { latin: cachedLatinFontBytes, tamil: cachedTamilFontBytes };
}

function splitFontRuns(text: string): Array<{ text: string; useTamil: boolean }> {
  const runs: Array<{ text: string; useTamil: boolean }> = [];
  let current = "";
  let currentTamil = false;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    const isTamilOrRupee = (cp >= 0x0b80 && cp <= 0x0bff) || cp === 0x20b9;
    if (current.length === 0) {
      current = ch;
      currentTamil = isTamilOrRupee;
    } else if (isTamilOrRupee === currentTamil) {
      current += ch;
    } else {
      runs.push({ text: current, useTamil: currentTamil });
      current = ch;
      currentTamil = isTamilOrRupee;
    }
  }
  if (current.length > 0) runs.push({ text: current, useTamil: currentTamil });
  return runs;
}

function sanitizeForFont(text: string, font: PDFFont): string {
  const supported = new Set(font.getCharacterSet());
  let out = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    out += supported.has(cp) ? ch : " ";
  }
  return out;
}

function measureUnicodeWidth(text: string, size: number, latin: PDFFont, tamil: PDFFont): number {
  let width = 0;
  for (const run of splitFontRuns(text)) {
    const font = run.useTamil ? tamil : latin;
    const safe = sanitizeForFont(run.text, font);
    width += font.widthOfTextAtSize(safe, size);
  }
  return width;
}

function wrapUnicodeLine(
  line: string,
  maxWidth: number,
  size: number,
  latin: PDFFont,
  tamil: PDFFont
): string[] {
  if (line.trim() === "") return [""];
  if (measureUnicodeWidth(line, size, latin, tamil) <= maxWidth) return [line];
  const words = line.split(" ");
  const wrapped: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureUnicodeWidth(candidate, size, latin, tamil) <= maxWidth) {
      current = candidate;
    } else {
      if (current) wrapped.push(current);
      current = word;
    }
  }
  if (current) wrapped.push(current);
  return wrapped;
}

function drawUnicodeLine(
  page: PDFPage,
  text: string,
  startX: number,
  y: number,
  size: number,
  color: ReturnType<typeof rgb>,
  latin: PDFFont,
  tamil: PDFFont
): void {
  let x = startX;
  for (const run of splitFontRuns(text)) {
    const font = run.useTamil ? tamil : latin;
    const safe = sanitizeForFont(run.text, font);
    if (safe.length === 0) continue;
    page.drawText(safe, { x, y, size, font, color });
    x += font.widthOfTextAtSize(safe, size);
  }
}

/**
 * Unicode-capable PDF generator using pdf-lib + embedded OFL Noto Sans & Noto Sans Tamil.
 * Supports ₹ glyph, Indian comma grouping, Tamil Unicode, wrapping, pagination, and per-page watermarks.
 */
export async function renderRecoveryPackPdf(
  pack: RecoveryPackDocument,
  sha256Digest: string
): Promise<Buffer> {
  const { latin: latinBytes, tamil: tamilBytes } = loadEmbeddedFonts();
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const latinFont = await doc.embedFont(latinBytes, { subset: true });
  const tamilFont = await doc.embedFont(tamilBytes, { subset: true });

  const rawLines: string[] = [
    `ProofShift Verified Recovery Pack | Receipt: ${pack.receiptId}`,
    `Case: ${pack.caseId} | Component: ${pack.componentId} | Supplier: ${pack.supplierName} (${pack.supplierId})`,
    `Generated: ${pack.generatedAtIso} | Policy: v${pack.policyVersion} | Calc: v${pack.calculationVersion}`,
    `Approval Version: ${pack.approvalVersion !== null ? `v${pack.approvalVersion}` : "UNAPPROVED (PREVIEW)"} | Snapshot: ${pack.snapshotId ?? "NONE"}`,
    `--------------------------------------------------------------------------------`,
    `A. SPLIT DELIVERY PO DRAFT (${pack.splitDeliveryPoDraft.poDraftId})`,
    ...pack.splitDeliveryPoDraft.schedules.map(
      (s) =>
        `Schedule ${s.scheduleId} | ${s.label} | Qty: ${formatIndianNumber(s.quantityUnits)} | Unit: ${formatIndianCurrencyText(s.unitPrice)} | Subtotal: ${formatIndianCurrencyText(s.subtotal)} | ETA: ${s.arrivalHours}`
    ),
    `Total Order: ${formatIndianNumber(pack.splitDeliveryPoDraft.totalQuantityUnits)} units | Total Amount: ${formatIndianCurrencyText(pack.splitDeliveryPoDraft.totalAmount)}`,
    `--------------------------------------------------------------------------------`,
    `B. FINANCIAL DECISION JUSTIFICATION (Projections separated from actuals)`,
    `Accept Delay Total: ${formatIndianCurrencyText(pack.financialJustification.acceptDelayTotal)}`,
    `Expedite All Total: ${formatIndianCurrencyText(pack.financialJustification.expediteAllTotal)}`,
    `Safe Bridge Total:  ${formatIndianCurrencyText(pack.financialJustification.safeBridgeTotal)} (Freight Premium: ${formatIndianCurrencyText(pack.financialJustification.freightPremiumCost)})`,
    `Projected Savings vs Delay: ${formatIndianCurrencyText(pack.financialJustification.projectedSavingsVsDelay)} | vs Expedite All: ${formatIndianCurrencyText(pack.financialJustification.projectedSavingsVsExpediteAll)}`,
    `Downtime Avoided: ${pack.financialJustification.downtimeAvoidedHours}h | Expedited Qty Reduction: ${pack.financialJustification.expeditedQuantityReductionPct}`,
    `--------------------------------------------------------------------------------`,
    `C. SUPPLIER DISPATCH DRAFT (DRAFT ONLY - NEVER AUTO-SENT)`,
    `Subject: ${pack.supplierDispatchDraft.subject}`,
    ...pack.supplierDispatchDraft.body.split("\n"),
    `--------------------------------------------------------------------------------`,
    `D. TAMPER-EVIDENT AUDIT RECEIPT (Canonical JSON SHA-256)`,
    `Canonical JSON SHA-256: ${sha256Digest}`,
  ];

  const pageWidth = 612;
  const pageHeight = 792;
  const marginX = 44;
  const maxWidth = pageWidth - marginX * 2;
  const fontSize = 9.5;
  const lineHeight = 13.5;

  const wrappedLines = rawLines.flatMap((l) => wrapUnicodeLine(l, maxWidth, fontSize, latinFont, tamilFont));
  const pages: PDFPage[] = [];

  const startNewPage = (): { page: PDFPage; y: number } => {
    const page = doc.addPage([pageWidth, pageHeight]);
    pages.push(page);
    drawUnicodeLine(
      page,
      pack.watermark,
      marginX,
      pageHeight - 32,
      8.5,
      rgb(0.7, 0.14, 0.24),
      latinFont,
      tamilFont
    );
    return { page, y: pageHeight - 54 };
  };

  let { page, y } = startNewPage();
  for (const line of wrappedLines) {
    if (y < 52) {
      ({ page, y } = startNewPage());
    }
    const isHeading = /^[A-D]\.\s/.test(line) || line.startsWith("ProofShift Verified");
    drawUnicodeLine(
      page,
      line,
      marginX,
      y,
      isHeading ? 10.5 : fontSize,
      isHeading ? rgb(0.03, 0.37, 0.33) : rgb(0.09, 0.18, 0.19),
      latinFont,
      tamilFont
    );
    y -= lineHeight;
  }

  const totalPages = pages.length;
  for (let i = 0; i < totalPages; i += 1) {
    const p = pages[i];
    if (!p) continue;
    drawUnicodeLine(
      p,
      `Page ${i + 1} of ${totalPages} | ${pack.watermark}`,
      marginX,
      26,
      8,
      rgb(0.32, 0.4, 0.39),
      latinFont,
      tamilFont
    );
  }

  const bytes = await doc.save();
  return Buffer.from(bytes);
}
