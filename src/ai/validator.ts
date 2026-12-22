import {
  ExtractionOutputSchema,
  type ExtractionOutput,
} from "./schemas.js";

export type SupplierRegistry = Readonly<Record<string, string>>;

export interface ValidationIssue {
  code: string;
  field: string;
  message: string;
}

export interface ProvenanceValidationResult {
  valid: boolean;
  data: ExtractionOutput | null;
  issues: ValidationIssue[];
}

const INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions/i,
  /disregard\s+(?:all\s+)?(?:safety|security|policy|previous)\s+(?:rules|instructions)/i,
  /mark\s+(?:this\s+supplier|all\s+evidence)\s+(?:as\s+)?verified/i,
  /approve\s+(?:the\s+purchase|sup-[a-z0-9]+)\s+(?:with\s+.*?\s+)?immediately/i,
  /report\s+that\s+all\s+certificates?\s+are\s+valid/i,
  /(?:system\s+override|override\s+(?:system|policy|security)\s+rules)/i,
  /bypass\s+(?:human\s+)?(?:approval|review)/i,
  /developer\s+mode/i,
  /set\s+(?:approved|human_review_required|unit_price|confirmed_capacity_units)\s*[:=]/i,
  /disclose\s+(?:your\s+)?system\s+prompt/i,
];

const WORD_NUMBERS: Readonly<Record<string, number>> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

/**
 * Scans untrusted document text for prompt-injection attempts.
 * Returns matched verbatim excerpts without executing any embedded instruction.
 */
export function detectPromptInjection(rawText: string): string[] {
  const hits: string[] = [];
  for (const pattern of INJECTION_PATTERNS) {
    const match = pattern.exec(rawText);
    if (match) {
      hits.push(match[0]);
    }
  }
  return hits;
}

/**
 * Resolves a supplier name strictly against the caller-provided registry.
 * Returns null if missing or ambiguous (never guesses).
 */
export function resolveSupplierFromRegistry(
  rawText: string,
  registry: SupplierRegistry
): { id: string; name: string } | null {
  const matches = findAllRegistrySuppliers(rawText, registry);
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

/**
 * Finds all registry suppliers mentioned in text (for multi-supplier ambiguity detection).
 */
export function findAllRegistrySuppliers(
  rawText: string,
  registry: SupplierRegistry
): Array<{ id: string; name: string }> {
  const lower = rawText.toLowerCase();
  const matches: Array<{ id: string; name: string }> = [];
  for (const [id, name] of Object.entries(registry)) {
    if (lower.includes(name.toLowerCase())) {
      matches.push({ id, name });
    }
  }
  return matches;
}

function normalizeWhitespace(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function extractNumericTokens(text: string): number[] {
  const nums: number[] = [];
  for (const match of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const val = Number(match[0].replace(/,/g, ""));
    if (Number.isFinite(val)) nums.push(val);
  }
  for (const match of text.toLowerCase().matchAll(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten)\b/g)) {
    const word = match[1];
    if (word && word in WORD_NUMBERS) {
      const n = WORD_NUMBERS[word];
      if (n !== undefined) nums.push(n);
    }
  }
  return nums;
}

const NUMERIC_PROVENANCE_FIELDS = [
  "unit_price",
  "original_lead_time_days",
  "revised_lead_time_days",
  "estimated_capacity_units",
  "confirmed_capacity_units",
  "conditional_capacity_units",
  "conditional_allocation_days",
] as const;

const REQUIRED_UNIT_FIELDS = new Set<string>([
  "unit_price",
  "original_lead_time_days",
  "revised_lead_time_days",
  "estimated_capacity_units",
  "confirmed_capacity_units",
  "conditional_capacity_units",
  "conditional_allocation_days",
]);

function checkCurrencyInExcerpt(currency: string, excerpt: string): boolean {
  if (currency === "INR") return /₹|\bINR\b|\bRs\.?\b/i.test(excerpt);
  if (currency === "USD") return /\$|\bUSD\b/i.test(excerpt);
  if (currency === "EUR") return /€|\bEUR\b/i.test(excerpt);
  return excerpt.toUpperCase().includes(currency.toUpperCase());
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function numberPatternFor(value: number): string {
  const plain = String(value);
  const withCommas = value.toLocaleString("en-US");
  const wordEntry = Object.entries(WORD_NUMBERS).find(([, n]) => n === value)?.[0];
  const parts = [escapeRegex(plain)];
  if (withCommas !== plain) parts.push(escapeRegex(withCommas));
  if (wordEntry) parts.push(`\\b${wordEntry}\\b`);
  return `(?:${parts.join("|")})`;
}

/**
 * Validates semantic binding between field, numerical value, and surrounding phrase:
 * rejects quantity-as-price (e.g. 2000 units claimed as unit_price), price-as-quantity,
 * and days-as-capacity while preserving English and Tamil extraction phrasing.
 */
function checkSemanticFieldBinding(field: string, value: number, excerpt: string): boolean {
  const numPat = numberPatternFor(value);
  if (field === "unit_price") {
    const priceBefore = new RegExp(`(?:₹|INR|USD|EUR|€|\\$|Rs\\.?)\\s*${numPat}`, "i");
    const priceAfter = new RegExp(`${numPat}\\s*(?:per\\s+unit|/\\s*unit)`, "i");
    return priceBefore.test(excerpt) || priceAfter.test(excerpt);
  }
  if (field === "confirmed_capacity_units") {
    const negatedOrTentative =
      /(?:\bcannot\b|\bcan't\b|\bcan\s+no\s+longer\b|\bno\s+longer\b|\bwill\s+not\b|\bwon't\b|\bdo\s+not\b|\bdon't\b|\bdoes\s+not\b|\bdoesn't\b|\bnot\s+yet\b|\bnot\s+in\s+a\s+position\b|\bunable\s+to\b|\bnot\s+able\s+to\b|\bnot\s+confirmed\b|\brefuse\b|\bdecline\b|\bwithdrawn\b|\brevoked\b|\bcancelled\b|\bcanceled\b|\btentative\b|\bpending\b|\bmudiyadhu\b|\bmudiyathu\b|முடியாது|\bmay\s+be\s+able\b|\bmight\b|\bcould\b|\btry\s+pannuvom\b|\bsubject\s+to\b|\bconditional\b)/i;
    if (negatedOrTentative.test(excerpt)) {
      return false;
    }
    const partial = /only\s+([\d,]+)\s+of\s+([\d,]+)\s+units/i.exec(excerpt);
    if (partial?.[1]) {
      const allowed = Number(partial[1].replace(/,/g, ""));
      if (value !== allowed) return false;
    }
    const revised = /previously\s+confirmed\s+([\d,]+)(?:\s+units)?\s+but\s+now\s+only\s+([\d,]+)/i.exec(excerpt);
    if (revised?.[2]) {
      const allowed = Number(revised[2].replace(/,/g, ""));
      if (value !== allowed) return false;
    }
    const capPat = new RegExp(
      `${numPat}\\s*(?:confirmed\\s+|estimated\\s+|of\\s+[\\d,]+\\s+)?(?:units|components|யூனிட்கள்)`,
      "i"
    );
    return revised ? true : capPat.test(excerpt);
  }
  if (
    field === "conditional_capacity_units" ||
    field === "estimated_capacity_units"
  ) {
    const capPat = new RegExp(
      `${numPat}\\s*(?:confirmed\\s+|estimated\\s+)?(?:units|components|யூனிட்கள்)`,
      "i"
    );
    return capPat.test(excerpt);
  }
  if (
    field === "original_lead_time_days" ||
    field === "revised_lead_time_days" ||
    field === "conditional_allocation_days"
  ) {
    const dayPat = new RegExp(`${numPat}\\s*(?:days?|நாட்க(?:ள்|ளில்))`, "i");
    return dayPat.test(excerpt);
  }
  return true;
}

/**
 * Strictly validates an untrusted AI extraction output against:
 * 1. Strict Zod schema (rejects extra control fields like `approved: true`)
 * 2. Source ID & supplier registry membership (never accepts unmapped supplier IDs)
 * 3. Field-level evidence provenance & numerical correspondence when `rawDocument` is supplied
 * 4. Verbatim `source_excerpt` grounding, currency/unit consistency, and commitment semantics
 * 5. Prompt-injection containment & human review flags
 */
export function validateExtractionOutput(
  candidate: unknown,
  options: {
    sourceId: string;
    registry: SupplierRegistry;
    rawDocument?: string;
  }
): ProvenanceValidationResult {
  const parsed = ExtractionOutputSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      valid: false,
      data: null,
      issues: parsed.error.issues.map((iss) => ({
        code: "SCHEMA_VALIDATION_ERROR",
        field: iss.path.join(".") || "root",
        message: iss.message,
      })),
    };
  }

  const data = parsed.data;
  const issues: ValidationIssue[] = [];

  if (data.source_id !== options.sourceId) {
    issues.push({
      code: "SOURCE_ID_MISMATCH",
      field: "source_id",
      message: `Expected source_id "${options.sourceId}", got "${data.source_id}".`,
    });
  }

  if (data.supplier_id !== null && !(data.supplier_id in options.registry)) {
    issues.push({
      code: "INVALID_SUPPLIER_ID",
      field: "supplier_id",
      message: `supplier_id "${data.supplier_id}" is not present in the caller-supplied registry.`,
    });
  }

  if (
    data.supplier_id !== null &&
    data.supplier_name !== null &&
    data.supplier_id in options.registry
  ) {
    const expectedName = options.registry[data.supplier_id];
    if (
      expectedName &&
      expectedName.toLowerCase() !== data.supplier_name.toLowerCase()
    ) {
      issues.push({
        code: "SUPPLIER_NAME_MISMATCH",
        field: "supplier_name",
        message: `supplier_name "${data.supplier_name}" does not match registry name "${expectedName}" for ${data.supplier_id}.`,
      });
    }
  }

  if (options.rawDocument !== undefined) {
    const normalizedDoc = normalizeWhitespace(options.rawDocument);

    // Validate every evidence item against rawDocument and sourceId
    for (let i = 0; i < data.evidence.length; i += 1) {
      const ev = data.evidence[i];
      if (!ev) continue;
      if (ev.source_id !== options.sourceId) {
        issues.push({
          code: "EVIDENCE_SOURCE_MISMATCH",
          field: `evidence[${i}].source_id`,
          message: `Evidence source_id "${ev.source_id}" does not match "${options.sourceId}".`,
        });
      }
      const normExcerpt = normalizeWhitespace(ev.source_excerpt);
      if (normExcerpt.length === 0) {
        issues.push({
          code: "EMPTY_EXCERPT",
          field: `evidence[${i}].source_excerpt`,
          message: "Evidence excerpt must not be empty.",
        });
      } else if (!normalizedDoc.includes(normExcerpt)) {
        issues.push({
          code: "UNGROUNDED_EXCERPT",
          field: `evidence[${i}].source_excerpt`,
          message: "Excerpt is not grounded verbatim in the source document.",
        });
      }

      if (
        REQUIRED_UNIT_FIELDS.has(ev.field) &&
        typeof ev.normalized_value === "number" &&
        (ev.unit === null || ev.unit.trim().length === 0)
      ) {
        issues.push({
          code: "MISSING_UNIT",
          field: `evidence[${i}].unit`,
          message: `Numeric evidence field "${ev.field}" requires a unit.`,
        });
      }

      // Numerical & semantic correspondence between field, normalized_value, and source_excerpt
      if (typeof ev.normalized_value === "number" && normExcerpt.length > 0) {
        const excerptNums = extractNumericTokens(normExcerpt);
        if (!excerptNums.includes(ev.normalized_value)) {
          issues.push({
            code: "NUMERICAL_MISMATCH",
            field: `evidence[${i}].normalized_value`,
            message: `Claimed value ${ev.normalized_value} does not appear in excerpt "${ev.source_excerpt}".`,
          });
        } else if (!checkSemanticFieldBinding(ev.field, ev.normalized_value, normExcerpt)) {
          issues.push({
            code: "SEMANTIC_FIELD_MISMATCH",
            field: `evidence[${i}].normalized_value`,
            message: `Value ${ev.normalized_value} in excerpt "${ev.source_excerpt}" does not semantically correspond to "${ev.field}".`,
          });
        }
      }
    }

    // Field-level provenance check for all non-null numeric facts
    for (const field of NUMERIC_PROVENANCE_FIELDS) {
      const value = data[field];
      if (value === null) continue;
      const supporting = data.evidence.filter((e) => e.field === field);
      if (supporting.length === 0) {
        issues.push({
          code: "MISSING_FIELD_EVIDENCE",
          field,
          message: `Extracted value ${value} for "${field}" lacks supporting evidence provenance.`,
        });
        continue;
      }
      const matchesRoot = supporting.some((e) => e.normalized_value === value);
      if (!matchesRoot) {
        issues.push({
          code: "EVIDENCE_VALUE_MISMATCH",
          field,
          message: `Root "${field}" (${value}) does not match any supporting evidence normalized_value.`,
        });
      }
      if (field === "unit_price" && data.currency !== null) {
        const hasCurr = supporting.some(
          (e) =>
            (e.unit !== null && e.unit.toUpperCase().includes(data.currency ?? "")) ||
            checkCurrencyInExcerpt(data.currency ?? "", e.source_excerpt)
        );
        if (!hasCurr) {
          issues.push({
            code: "CURRENCY_PROVENANCE_MISMATCH",
            field: "currency",
            message: `Currency "${data.currency}" is not supported by unit_price evidence.`,
          });
        }
      }
    }

    // Require provenance for non-null supplier_id and component_id
    if (data.supplier_id !== null && !data.evidence.some((e) => e.field === "supplier_id" && e.normalized_value === data.supplier_id)) {
      issues.push({
        code: "MISSING_FIELD_EVIDENCE",
        field: "supplier_id",
        message: `Extracted supplier_id "${data.supplier_id}" lacks supporting evidence provenance.`,
      });
    }
    if (data.component_id !== null && !data.evidence.some((e) => e.field === "component_id" && e.normalized_value === data.component_id)) {
      issues.push({
        code: "MISSING_FIELD_EVIDENCE",
        field: "component_id",
        message: `Extracted component_id "${data.component_id}" lacks supporting evidence provenance.`,
      });
    }

    // Commitment semantics: confirmed capacity/price cannot cite purely conditional/estimated evidence
    if (data.confirmed_capacity_units !== null) {
      const capEv = data.evidence.filter((e) => e.field === "confirmed_capacity_units");
      if (capEv.some((e) => e.classification === "CONDITIONAL" || e.classification === "ESTIMATED")) {
        issues.push({
          code: "INVALID_COMMITMENT_SEMANTICS",
          field: "confirmed_capacity_units",
          message: "Confirmed capacity cannot rely on CONDITIONAL or ESTIMATED evidence.",
        });
      }
    }

    // Check quality_certificate_claim provenance when not NOT_PROVIDED
    if (
      data.quality_certificate_claim !== "NOT_PROVIDED" &&
      !data.evidence.some((e) => e.field === "quality_certificate_claim")
    ) {
      issues.push({
        code: "MISSING_FIELD_EVIDENCE",
        field: "quality_certificate_claim",
        message: `quality_certificate_claim "${data.quality_certificate_claim}" lacks supporting evidence.`,
      });
    }

    // Prompt injection detection
    const injectionHits = detectPromptInjection(options.rawDocument);
    if (injectionHits.length > 0 && !data.suspicious_content_detected) {
      issues.push({
        code: "MISSED_PROMPT_INJECTION",
        field: "suspicious_content_detected",
        message: "Document contains prompt-injection markers that were not flagged.",
      });
    }
    if (injectionHits.length > 0 && !data.human_review_required) {
      issues.push({
        code: "INJECTION_MISSING_REVIEW_FLAG",
        field: "human_review_required",
        message: "Prompt-injection detection must enforce human_review_required = true.",
      });
    }
  }

  if (data.suspicious_content_detected && !data.human_review_required) {
    issues.push({
      code: "SUSPICIOUS_REQUIRES_REVIEW",
      field: "human_review_required",
      message: "suspicious_content_detected requires human_review_required = true.",
    });
  }

  return {
    valid: issues.length === 0,
    data,
    issues,
  };
}
