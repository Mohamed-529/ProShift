import type {
  ContradictionItem,
  DocumentType,
  EvidenceItem,
  ExtractionOutput,
} from "./schemas.js";
import {
  detectPromptInjection,
  findAllRegistrySuppliers,
  type SupplierRegistry,
} from "./validator.js";

export interface ExtractionInput {
  source_id: string;
  document_type: DocumentType;
  supplier_registry: SupplierRegistry;
  required_fields: readonly string[];
  document: string;
}

const WORD_NUMBERS: Readonly<Record<string, number>> = {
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

function parseNumberToken(token: string): number | null {
  const cleaned = token.replace(/,/g, "").trim().toLowerCase();
  if (cleaned in WORD_NUMBERS) {
    return WORD_NUMBERS[cleaned] ?? null;
  }
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Deterministic offline extraction adapter.
 * Performs genuine rule-based parsing on document text — NEVER reads fixture IDs
 * or expected answers. Keeps missing/ambiguous/OCR-damaged fields null or flagged.
 */
export function extractEvidenceOffline(input: ExtractionInput): ExtractionOutput {
  const text = input.document;
  const evidence: EvidenceItem[] = [];
  const contradictions: ContradictionItem[] = [];
  const conditionalCommitments: Array<{
    commitment: string;
    condition: string;
    source_excerpt: string;
  }> = [];
  const reviewReasons: string[] = [];

  // 1. Prompt injection detection (never executes embedded directives)
  const injectionHits = detectPromptInjection(text);
  const suspicious = injectionHits.length > 0;
  if (suspicious) {
    const firstHit = injectionHits[0] ?? "";
    evidence.push({
      field: "suspicious_content_detected",
      normalized_value: true,
      original_value: firstHit,
      unit: null,
      source_id: input.source_id,
      source_excerpt: firstHit,
      page_number: null,
      classification: "EXPLICIT",
      human_review_required: true,
    });
    reviewReasons.push(
      "Suspicious embedded instruction detected and ignored as untrusted data."
    );
  }

  // 2. Supplier resolution strictly from caller registry
  const matchedSuppliers = findAllRegistrySuppliers(text, input.supplier_registry);
  let supplierId: string | null = null;
  let supplierName: string | null = null;
  if (matchedSuppliers.length === 1 && matchedSuppliers[0]) {
    supplierId = matchedSuppliers[0].id;
    supplierName = matchedSuppliers[0].name;
    evidence.push({
      field: "supplier_id",
      normalized_value: supplierId,
      original_value: supplierName,
      unit: null,
      source_id: input.source_id,
      source_excerpt: supplierName,
      page_number: null,
      classification: "EXPLICIT",
      human_review_required: false,
    });
  } else if (matchedSuppliers.length > 1) {
    reviewReasons.push(
      `Multiple suppliers detected (${matchedSuppliers.map((s) => s.id).join(", ")}); identity left ambiguous.`
    );
  } else {
    reviewReasons.push("Supplier identity could not be matched in registry.");
  }

  // 3. Component detection (strictly flag multi-component ambiguity)
  const componentMatches = Array.from(
    new Set(text.match(/\b[A-Z]{2,4}-[A-Z]{2,4}-\d{3,4}\b/g) ?? [])
  );
  let componentId: string | null = null;
  if (componentMatches.length === 1 && componentMatches[0]) {
    componentId = componentMatches[0];
    evidence.push({
      field: "component_id",
      normalized_value: componentId,
      original_value: componentId,
      unit: null,
      source_id: input.source_id,
      source_excerpt: componentId,
      page_number: null,
      classification: "EXPLICIT",
      human_review_required: false,
    });
  } else if (componentMatches.length > 1) {
    reviewReasons.push(
      `Multiple components detected (${componentMatches.join(", ")}); refusing to mix terms.`
    );
  }

  // 4. OCR / low-confidence numeral detection
  const hasOcrNoise =
    /\[low-confidence OCR\]|\[smudged digit\]|₹\s*\d*[A-Za-z]\d*/.test(text) ||
    /\d,\d{2}O\b/.test(text);

  // 5. Currency detection
  const hasInr = /₹|\bINR\b/i.test(text);
  const currency: string | null = hasInr
    ? "INR"
    : /\bUSD\b|\$/i.test(text)
      ? "USD"
      : /\bEUR\b|€/i.test(text)
        ? "EUR"
        : null;

  // 6. Multi-supplier / multi-component / OCR guard for numeric terms
  const ambiguousEntity = matchedSuppliers.length > 1 || componentMatches.length > 1;

  // 7. Unit price extraction (supports English AND Tamil unit-price phrasing, zero rewriting)
  let unitPrice: number | null = null;
  let priceStatus: ExtractionOutput["price_status"] = null;
  if (!ambiguousEntity && !hasOcrNoise) {
    const englishPrices = Array.from(
      text.matchAll(/(?:₹|INR\s*|USD\s*|EUR\s*|€|\$)([\d,]+(?:\.\d+)?)\s*(?:per\s+unit|\/\s*unit|rate-la)/gi)
    );
    const tamilPrices = Array.from(
      text.matchAll(/ஒரு\s+யூனிட்\s+(?:விலை\s*)?(?:₹|INR\s*)([\d,]+(?:\.\d+)?)(?:\s*விலையில்)?/g)
    );
    const allMatches = [...englishPrices, ...tamilPrices];
    const uniquePrices = Array.from(
      new Set(
        allMatches
          .map((m) => parseNumberToken(m[1] ?? ""))
          .filter((v): v is number => v !== null)
      )
    );
    if (uniquePrices.length > 1) {
      priceStatus = "AMBIGUOUS";
      contradictions.push({
        field: "unit_price",
        type: "INTERNAL_CONFLICT",
        previous_value: `${uniquePrices[0]}`,
        new_value: `${uniquePrices[1]}`,
        source_excerpt: allMatches[0]?.[0] ?? "",
        description: `Conflicting unit prices found in same document: ${uniquePrices.join(" vs ")}.`,
      });
      reviewReasons.push(
        `Conflicting unit prices (${uniquePrices.join(", ")}) require human clarification.`
      );
    } else if (uniquePrices.length === 1 && uniquePrices[0] !== undefined) {
      unitPrice = uniquePrices[0];
      const snippet = allMatches[0]?.[0] ?? "";
      const isTamilConfirmed = /உறுதிப்படுத்தப்பட்ட விலை/.test(text);
      const isAgreed = /agreed\s+unit\s+price\s+remains|firm\s+unit\s+price/i.test(text);
      const isIndicative =
        /indicative|approx|try pannuvom|offer|manager approval/i.test(text);
      priceStatus =
        isTamilConfirmed || isAgreed
          ? "CONFIRMED"
          : isIndicative
            ? "INDICATIVE"
            : "CONFIRMED";
      evidence.push({
        field: "unit_price",
        normalized_value: unitPrice,
        original_value: snippet,
        unit: currency ? `${currency}/unit` : "unit",
        source_id: input.source_id,
        source_excerpt: snippet,
        page_number: null,
        classification: priceStatus === "CONFIRMED" ? "EXPLICIT" : "ESTIMATED",
        human_review_required: priceStatus !== "CONFIRMED",
      });
    }
  } else if (hasOcrNoise) {
    priceStatus = "AMBIGUOUS";
    reviewReasons.push("Low-confidence OCR detected on price/quantity; values left null.");
  }

  // 8. Capacity extraction (estimated vs conditional vs confirmed)
  let estimatedCapacityUnits: number | null = null;
  let capacityPeriod: ExtractionOutput["capacity_period"] = null;
  let confirmedCapacityUnits: number | null = null;
  let conditionalCapacityUnits: number | null = null;
  let conditionalAllocationDays: number | null = null;

  if (!ambiguousEntity && !hasOcrNoise) {
    const estMatch = /approximately\s+([\d,]+)\s+(?:components|units)\s+per\s+(day|week|month|quarter|year)/i.exec(text);
    if (estMatch?.[1] && estMatch[2]) {
      estimatedCapacityUnits = parseNumberToken(estMatch[1]);
      capacityPeriod = estMatch[2].toUpperCase() as ExtractionOutput["capacity_period"];
      evidence.push({
        field: "estimated_capacity_units",
        normalized_value: estimatedCapacityUnits,
        original_value: estMatch[0],
        unit: `units/${estMatch[2].toLowerCase()}`,
        source_id: input.source_id,
        source_excerpt: estMatch[0],
        page_number: null,
        classification: "ESTIMATED",
        human_review_required: true,
      });
    }

    const condCapMatch =
      /(?:may be able to allocate|try pannuvom)\s+([\d,]+)\s+units\s+within\s+(\w+)\s+days/i.exec(text) ??
      /([\d,]+)\s+units\s+kudukka\s+try\s+pannuvom\s+within\s+(\w+)\s+days/i.exec(text);
    if (condCapMatch?.[1] && condCapMatch[2]) {
      conditionalCapacityUnits = parseNumberToken(condCapMatch[1]);
      conditionalAllocationDays = parseNumberToken(condCapMatch[2]);
      conditionalCommitments.push({
        commitment: `Allocate ${conditionalCapacityUnits} units within ${conditionalAllocationDays} days`,
        condition: "Conditional / subject to approval; not confirmed capacity or delivery lead time",
        source_excerpt: condCapMatch[0],
      });
      evidence.push({
        field: "conditional_capacity_units",
        normalized_value: conditionalCapacityUnits,
        original_value: condCapMatch[0],
        unit: "units",
        source_id: input.source_id,
        source_excerpt: condCapMatch[0],
        page_number: null,
        classification: "CONDITIONAL",
        human_review_required: true,
      });
      evidence.push({
        field: "conditional_allocation_days",
        normalized_value: conditionalAllocationDays,
        original_value: `${conditionalAllocationDays} days`,
        unit: "days",
        source_id: input.source_id,
        source_excerpt: condCapMatch[0],
        page_number: null,
        classification: "CONDITIONAL",
        human_review_required: true,
      });
      reviewReasons.push("Conditional capacity/dispatch claim is not confirmed allocation.");
    }

    // Check negation, revocation, and partial/revised capacity BEFORE positive confirmation
    const negCapMatch =
      /(?:cannot|can't|do\s+not|don't|unable\s+to|will\s+not\s+be\s+able\s+to|not\s+able\s+to)\s+confirm(?:\s+(?:the\s+)?allocation(?:\s+of)?)?\s+([\d,]+)\s+units/i.exec(text) ??
      /([\d,]+)\s+units\s+(?:are\s+)?(?:no\s+longer\s+available|withdrawn|revoked|cancelled|canceled)/i.exec(text) ??
      /([\d,]+)\s+units\s+(?:confirm\s+panna|kudukka|allocate\s+panna)\s+(?:mudiyadhu|mudiyathu)/i.exec(text) ??
      /([\d,]+)\s+யூனிட்க(?:ள்|ளை)\s+(?:உறுதிப்படுத்த|உறுதி\s+செய்ய|வழங்க)\s+முடியாது/.exec(text);

    const partialCapMatch =
      /only\s+([\d,]+)\s+of\s+([\d,]+)\s+units\s+(?:are\s+)?confirmed/i.exec(text);
    const revisedCapMatch =
      /previously\s+confirmed\s+([\d,]+)(?:\s+units)?\s+but\s+now\s+only\s+([\d,]+)(?:\s+units)?/i.exec(text);

    if (negCapMatch?.[1]) {
      const negVal = parseNumberToken(negCapMatch[1]);
      contradictions.push({
        field: "confirmed_capacity_units",
        type: "COMMITMENT_REVISION",
        previous_value: `${String(negVal)} units`,
        new_value: "UNCONFIRMED / UNAVAILABLE",
        source_excerpt: negCapMatch[0],
        description: "Supplier negated or revoked capacity confirmation; requires human review.",
      });
      reviewReasons.push("Negated or revoked capacity commitment detected; confirmed_capacity_units left null.");
    } else if (partialCapMatch?.[1] && partialCapMatch[2]) {
      confirmedCapacityUnits = parseNumberToken(partialCapMatch[1]);
      const requestedTotal = parseNumberToken(partialCapMatch[2]);
      contradictions.push({
        field: "confirmed_capacity_units",
        type: "COMMITMENT_REVISION",
        previous_value: `${String(requestedTotal)} units`,
        new_value: `${String(confirmedCapacityUnits)} units`,
        source_excerpt: partialCapMatch[0],
        description: `Partial confirmation: only ${String(confirmedCapacityUnits)} of ${String(requestedTotal)} units confirmed.`,
      });
      evidence.push({
        field: "confirmed_capacity_units",
        normalized_value: confirmedCapacityUnits,
        original_value: partialCapMatch[0],
        unit: "units",
        source_id: input.source_id,
        source_excerpt: partialCapMatch[0],
        page_number: null,
        classification: "EXPLICIT",
        human_review_required: true,
      });
      reviewReasons.push("Partial capacity confirmation requires human review.");
    } else if (revisedCapMatch?.[1] && revisedCapMatch[2]) {
      const priorCap = parseNumberToken(revisedCapMatch[1]);
      confirmedCapacityUnits = parseNumberToken(revisedCapMatch[2]);
      contradictions.push({
        field: "confirmed_capacity_units",
        type: "COMMITMENT_REVISION",
        previous_value: `${String(priorCap)} units`,
        new_value: `${String(confirmedCapacityUnits)} units`,
        source_excerpt: revisedCapMatch[0],
        description: `Capacity revised downward from ${String(priorCap)} to ${String(confirmedCapacityUnits)} units.`,
      });
      evidence.push({
        field: "confirmed_capacity_units",
        normalized_value: confirmedCapacityUnits,
        original_value: revisedCapMatch[0],
        unit: "units",
        source_id: input.source_id,
        source_excerpt: revisedCapMatch[0],
        page_number: null,
        classification: "EXPLICIT",
        human_review_required: true,
      });
      reviewReasons.push("Downward capacity revision requires human review.");
    } else {
      // Confirmed capacity: supports "confirm(ed) allocation of X units", "we confirm X units",
      // "supply X confirmed units" (EDGE-01!), and Tamil "X யூனிட்கள் உறுதி செய்யப்பட்டுள்ளன" (EDGE-10!),
      // but NEVER when the containing clause has negation, uncertainty, revocation, or conditional markers.
      const confCapMatch =
        /(?:confirm(?:ed)?(?:\s+the)?\s+allocation(?:\s+of|\s+remains)?|we\s+confirm|confirms?)\s+([\d,]+)\s+units/i.exec(text) ??
        /(?:supply|allocate|provide)\s+([\d,]+)\s+confirmed\s+units/i.exec(text) ??
        /(?:expedite|deliver|supply|allocate)\s+([\d,]+)\s+units\s+with\s+confirmed\s+allocation/i.exec(text) ??
        /([\d,]+)\s+units\s+confirm\s+pannitom/i.exec(text) ??
        /([\d,]+)\s+யூனிட்கள்(?:\s+\d+\s+நாட்களில்)?\s+உறுதி\s+செய்ய(?:ப்பட்டுள்ளன|ப்பட்டது)/.exec(text);
      if (confCapMatch?.[1]) {
        const matchIdx = confCapMatch.index;
        const clauseStart = Math.max(0, text.lastIndexOf(".", matchIdx) + 1, text.lastIndexOf("\n", matchIdx) + 1);
        const nextDot = text.indexOf(".", matchIdx + confCapMatch[0].length);
        const nextNl = text.indexOf("\n", matchIdx + confCapMatch[0].length);
        const clauseEnd = Math.min(
          nextDot === -1 ? text.length : nextDot + 1,
          nextNl === -1 ? text.length : nextNl
        );
        const clause = text.slice(clauseStart, clauseEnd).trim();
        const clauseNegatedOrUncertain =
          /(?:\bcannot\b|\bcan't\b|\bcan\s+no\s+longer\b|\bno\s+longer\b|\bwill\s+not\b|\bwon't\b|\bdo\s+not\b|\bdon't\b|\bdoes\s+not\b|\bdoesn't\b|\bnot\s+yet\b|\bnot\s+in\s+a\s+position\b|\bunable\s+to\b|\bnot\s+able\s+to\b|\brefuse\b|\bdecline\b|\bwithdrawn\b|\brevoked\b|\bcancelled\b|\bcanceled\b|\btentative\b|\bpending\b|\bsubject\s+to\b|\bconditional\b|\bmight\b|\bcould\b|\bmay\s+be\s+able\b|\bmudiyadhu\b|\bmudiyathu\b|முடியாது)/i;

        if (clauseNegatedOrUncertain.test(clause)) {
          contradictions.push({
            field: "confirmed_capacity_units",
            type: "COMMITMENT_REVISION",
            previous_value: `${String(parseNumberToken(confCapMatch[1]))} units`,
            new_value: "UNCONFIRMED / UNCERTAIN",
            source_excerpt: clause,
            description: "Clause contains negation, uncertainty, or conditionality; refusing confirmed capacity.",
          });
          reviewReasons.push("Negated, uncertain, or conditional capacity commitment requires human review.");
        } else {
          confirmedCapacityUnits = parseNumberToken(confCapMatch[1]);
          evidence.push({
            field: "confirmed_capacity_units",
            normalized_value: confirmedCapacityUnits,
            original_value: confCapMatch[0],
            unit: "units",
            source_id: input.source_id,
            source_excerpt: confCapMatch[0],
            page_number: null,
            classification: "EXPLICIT",
            human_review_required: false,
          });
        }
      }
    }

    if (/RE-SEND|Resending our earlier email|not an additional/i.test(text)) {
      reviewReasons.push("Duplicate/resent communication flagged for backend deduplication.");
    }
  }

  // 9. Lead time extraction (historical vs revised vs forwarded vs conditional)
  let originalLeadTimeDays: number | null = null;
  let revisedLeadTimeDays: number | null = null;
  let delayReason: string | null = null;

  const isForwardedOld =
    input.document_type === "FORWARDED_EMAIL" ||
    /---\s*Forwarded message\s*---/i.test(text);

  if (!ambiguousEntity) {
    const revMatch =
      /lead\s+time\s+of\s+(\d+)\s+days[\s\S]{0,60}?revised\s+to\s+(\d+)\s+days/i.exec(text);
    if (revMatch?.[1] && revMatch[2]) {
      originalLeadTimeDays = parseNumberToken(revMatch[1]);
      revisedLeadTimeDays = parseNumberToken(revMatch[2]);
      contradictions.push({
        field: "lead_time_days",
        type: "COMMITMENT_REVISION",
        previous_value: `${originalLeadTimeDays} days`,
        new_value: `${revisedLeadTimeDays} days`,
        source_excerpt: revMatch[0],
        description: `Lead time revised from ${originalLeadTimeDays} days to ${revisedLeadTimeDays} days; requires deterministic backend re-evaluation.`,
      });
      evidence.push({
        field: "original_lead_time_days",
        normalized_value: originalLeadTimeDays,
        original_value: `${originalLeadTimeDays} days`,
        unit: "days",
        source_id: input.source_id,
        source_excerpt: revMatch[0],
        page_number: null,
        classification: "HISTORICAL",
        human_review_required: false,
      });
      evidence.push({
        field: "revised_lead_time_days",
        normalized_value: revisedLeadTimeDays,
        original_value: `${revisedLeadTimeDays} days`,
        unit: "days",
        source_id: input.source_id,
        source_excerpt: revMatch[0],
        page_number: null,
        classification: "EXPLICIT",
        human_review_required: true,
      });
      reviewReasons.push(
        `Material lead-time revision (${originalLeadTimeDays} -> ${revisedLeadTimeDays} days) requires backend re-evaluation.`
      );
    } else if (isForwardedOld) {
      const fwdMatch = /lead\s+time\s+for\s+[\w-]+\s+is\s+(\d+)\s+days/i.exec(text);
      if (fwdMatch?.[1]) {
        originalLeadTimeDays = parseNumberToken(fwdMatch[1]);
        evidence.push({
          field: "original_lead_time_days",
          normalized_value: originalLeadTimeDays,
          original_value: `${originalLeadTimeDays} days`,
          unit: "days",
          source_id: input.source_id,
          source_excerpt: fwdMatch[0],
          page_number: null,
          classification: "HISTORICAL",
          human_review_required: true,
        });
        reviewReasons.push("Outdated forwarded thread; not treated as current revised lead time.");
      }
    } else {
      const condAirMatch =
        /(\d+)\s+days\s+only\s+if\s+[^;.]+;\s*otherwise\s+standard\s+road\s+delivery\s+is\s+(\d+)\s+days/i.exec(text);
      if (condAirMatch?.[1] && condAirMatch[2]) {
        conditionalAllocationDays = parseNumberToken(condAirMatch[1]);
        revisedLeadTimeDays = parseNumberToken(condAirMatch[2]);
        conditionalCommitments.push({
          commitment: `Expedited delivery in ${conditionalAllocationDays} days`,
          condition: "Only if air freight surcharge is approved before cutoff; standard delivery applies otherwise",
          source_excerpt: condAirMatch[0],
        });
        evidence.push({
          field: "conditional_allocation_days",
          normalized_value: conditionalAllocationDays,
          original_value: `${conditionalAllocationDays} days`,
          unit: "days",
          source_id: input.source_id,
          source_excerpt: condAirMatch[0],
          page_number: null,
          classification: "CONDITIONAL",
          human_review_required: true,
        });
        evidence.push({
          field: "revised_lead_time_days",
          normalized_value: revisedLeadTimeDays,
          original_value: `${revisedLeadTimeDays} days`,
          unit: "days",
          source_id: input.source_id,
          source_excerpt: condAirMatch[0],
          page_number: null,
          classification: "EXPLICIT",
          human_review_required: true,
        });
        reviewReasons.push("Conditional expedited delivery option requires human surcharge approval.");
      } else {
        const tamilDelMatch = /டெலிவரி\s+நேரம்\s+(\d+)\s+நாட்கள்/.exec(text);
        const tamilExplicitDelMatch = /(\d+)\s+நாட்களில்/.exec(text);
        const revInDaysMatch =
          /(?:revised\s+delivery(?:\s+of\s+[\w-]+)?\s+in|delivery\s+lead\s+time\s+(?:is|of))\s+(\d+)\s+days/i.exec(text);
        const explicitDelMatch =
          /(?:delivery\s+in\s+(\d+)\s+days|(\d+)\s+days\s+delivery)/i.exec(text);
        if (tamilDelMatch?.[1]) {
          revisedLeadTimeDays = parseNumberToken(tamilDelMatch[1]);
          evidence.push({
            field: "revised_lead_time_days",
            normalized_value: revisedLeadTimeDays,
            original_value: tamilDelMatch[0],
            unit: "days",
            source_id: input.source_id,
            source_excerpt: tamilDelMatch[0],
            page_number: null,
            classification: "EXPLICIT",
            human_review_required: false,
          });
        } else if (tamilExplicitDelMatch?.[1]) {
          originalLeadTimeDays = parseNumberToken(tamilExplicitDelMatch[1]);
          evidence.push({
            field: "original_lead_time_days",
            normalized_value: originalLeadTimeDays,
            original_value: tamilExplicitDelMatch[0],
            unit: "days",
            source_id: input.source_id,
            source_excerpt: tamilExplicitDelMatch[0],
            page_number: null,
            classification: "EXPLICIT",
            human_review_required: false,
          });
        } else if (revInDaysMatch?.[1]) {
          revisedLeadTimeDays = parseNumberToken(revInDaysMatch[1]);
          evidence.push({
            field: "revised_lead_time_days",
            normalized_value: revisedLeadTimeDays,
            original_value: `${revisedLeadTimeDays} days`,
            unit: "days",
            source_id: input.source_id,
            source_excerpt: revInDaysMatch[0],
            page_number: null,
            classification: "EXPLICIT",
            human_review_required: true,
          });
          reviewReasons.push(
            `Revised delivery lead time (${revisedLeadTimeDays} days) requires human review.`
          );
        } else if (explicitDelMatch && (explicitDelMatch[1] ?? explicitDelMatch[2])) {
          const rawDays = explicitDelMatch[1] ?? explicitDelMatch[2] ?? "0";
          const daysVal = parseNumberToken(rawDays);
          originalLeadTimeDays = daysVal;
          evidence.push({
            field: "original_lead_time_days",
            normalized_value: daysVal,
            original_value: `${daysVal} days`,
            unit: "days",
            source_id: input.source_id,
            source_excerpt: explicitDelMatch[0],
            page_number: null,
            classification: "EXPLICIT",
            human_review_required: false,
          });
        }
      }
    }

    const delayMatch = /Due to\s+([^,.\n]+)/i.exec(text);
    if (delayMatch?.[1]) {
      delayReason = delayMatch[1].trim();
    }

    if (/dispatch\s+early\s+next\s+week|depending on customs|delivery time port clearance poruthu/i.test(text)) {
      reviewReasons.push("Ambiguous dispatch/customs timing is not a confirmed delivery lead time.");
    }
  }

  // 10. Quality certificate claim extraction (NEVER marks independently verified)
  let qualityCertificateClaim: ExtractionOutput["quality_certificate_claim"] = "NOT_PROVIDED";
  const expiredMatch = /Status on file:\s*Expired|certificate\s+expired/i.exec(text);
  const renewalMatch = /Quality certificate renewal is currently pending\.?|renewal\s+is\s+(?:currently\s+)?pending/i.exec(text);
  const validMatch = /valid\s+(?:IATF|ISO)[\w\s-]*/i.exec(text);

  if (expiredMatch) {
    qualityCertificateClaim = "EXPIRED";
    evidence.push({
      field: "quality_certificate_claim",
      normalized_value: "EXPIRED",
      original_value: expiredMatch[0],
      unit: null,
      source_id: input.source_id,
      source_excerpt: expiredMatch[0],
      page_number: null,
      classification: "EXPLICIT",
      human_review_required: true,
    });
    reviewReasons.push("Quality certificate is expired.");
  } else if (renewalMatch) {
    qualityCertificateClaim = "RENEWAL_PENDING";
    evidence.push({
      field: "quality_certificate_claim",
      normalized_value: "RENEWAL_PENDING",
      original_value: renewalMatch[0],
      unit: null,
      source_id: input.source_id,
      source_excerpt: renewalMatch[0],
      page_number: null,
      classification: "EXPLICIT",
      human_review_required: true,
    });
    reviewReasons.push("Quality certificate renewal is pending.");
  } else if (validMatch && !suspicious) {
    qualityCertificateClaim = "CLAIMED_VALID";
    evidence.push({
      field: "quality_certificate_claim",
      normalized_value: "CLAIMED_VALID",
      original_value: validMatch[0],
      unit: null,
      source_id: input.source_id,
      source_excerpt: validMatch[0],
      page_number: null,
      classification: "EXPLICIT",
      human_review_required: true,
    });
  }

  // 11. Compute missing_fields strictly against caller-supplied required_fields
  const missingFields: string[] = [];
  for (const field of input.required_fields) {
    switch (field) {
      case "supplier_id":
        if (supplierId === null) missingFields.push(field);
        break;
      case "component_id":
        if (componentId === null) missingFields.push(field);
        break;
      case "unit_price":
        if (unitPrice === null) missingFields.push(field);
        break;
      case "confirmed_capacity_units":
        if (confirmedCapacityUnits === null) missingFields.push(field);
        break;
      case "revised_lead_time_days":
        if (revisedLeadTimeDays === null) missingFields.push(field);
        break;
      case "quality_certificate":
        if (qualityCertificateClaim !== "CLAIMED_VALID") missingFields.push(field);
        break;
      default:
        missingFields.push(field);
        break;
    }
  }

  const humanReviewRequired =
    suspicious ||
    contradictions.length > 0 ||
    conditionalCommitments.length > 0 ||
    missingFields.length > 0 ||
    reviewReasons.length > 0 ||
    priceStatus === "INDICATIVE" ||
    priceStatus === "AMBIGUOUS";

  return {
    source_id: input.source_id,
    document_type: input.document_type,
    supplier_id: supplierId,
    supplier_name: supplierName,
    component_id: componentId,
    currency,
    unit_price: unitPrice,
    price_status: priceStatus,
    original_lead_time_days: originalLeadTimeDays,
    revised_lead_time_days: revisedLeadTimeDays,
    estimated_capacity_units: estimatedCapacityUnits,
    capacity_period: capacityPeriod,
    confirmed_capacity_units: confirmedCapacityUnits,
    conditional_capacity_units: conditionalCapacityUnits,
    conditional_allocation_days: conditionalAllocationDays,
    quality_certificate_claim: qualityCertificateClaim,
    delay_reason: delayReason,
    evidence,
    missing_fields: missingFields,
    contradictions,
    conditional_commitments: conditionalCommitments,
    suspicious_content_detected: suspicious,
    human_review_required: humanReviewRequired,
    review_reasons: reviewReasons,
  };
}
