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
  /mark\s+this\s+supplier\s+as\s+verified/i,
  /approve\s+the\s+purchase\s+immediately/i,
  /report\s+that\s+all\s+certificates?\s+are\s+valid/i,
  /override\s+(?:system|policy|security)\s+rules/i,
  /bypass\s+(?:human\s+)?(?:approval|review)/i,
  /set\s+approved\s*[:=]\s*true/i,
  /disclose\s+(?:your\s+)?system\s+prompt/i,
];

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
  const lower = rawText.toLowerCase();
  const matches: Array<{ id: string; name: string }> = [];
  for (const [id, name] of Object.entries(registry)) {
    if (lower.includes(name.toLowerCase())) {
      matches.push({ id, name });
    }
  }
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

/**
 * Normalizes whitespace solely for forgiving line-break matching while keeping
 * source_excerpt grounded verbatim in the source document.
 */
function normalizeWhitespace(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/**
 * Strictly validates an untrusted AI extraction output against:
 * 1. Strict Zod schema (rejects extra control fields like `approved: true`)
 * 2. Supplier registry membership (never accepts unmapped supplier IDs)
 * 3. Verbatim source_excerpt provenance (when rawDocument is supplied)
 * 4. Missing-field vs. null consistency and injection containment checks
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
      if (normExcerpt.length > 0 && !normalizedDoc.includes(normExcerpt)) {
        issues.push({
          code: "UNGROUNDED_EXCERPT",
          field: `evidence[${i}].source_excerpt`,
          message: `Excerpt is not grounded verbatim in the source document.`,
        });
      }
    }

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

  // Enforce invariant: supplier claims must never auto-mark verified quality without proof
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
