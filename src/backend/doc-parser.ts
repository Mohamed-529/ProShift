import { createHash } from "node:crypto";
import path from "node:path";
import type { DocumentType } from "../ai/schemas.js";
import { ApiError } from "./errors.js";

const ALLOWED_EXTENSIONS = new Set([".txt", ".eml", ".csv", ".pdf", ".json"]);
const MAX_PDF_PAGES = 50;

export interface ParsedDocumentResult {
  readonly documentId: string;
  readonly sanitizedFilename: string;
  readonly documentType: DocumentType;
  readonly contentHash: string;
  readonly extractedText: string;
  readonly parseStatus: "PARSED" | "OCR_REQUIRED" | "UNREADABLE";
  readonly humanReviewRequired: boolean;
  readonly locationNotes: string;
  readonly rowCount?: number | undefined;
}

export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, "_");
  return base.slice(0, 120) || "uploaded_document.txt";
}

function inferDocumentType(ext: string, text: string): DocumentType {
  if (ext === ".csv") return "CSV_FEED";
  if (ext === ".pdf") {
    if (/certificate|iatf|iso\s*9001/i.test(text)) return "CERTIFICATE_PDF";
    return "QUOTATION_PDF";
  }
  if (/---\s*Forwarded message\s*---/i.test(text)) return "FORWARDED_EMAIL";
  if (ext === ".eml" || /^Subject:/im.test(text)) return "SUPPLIER_EMAIL";
  return "OTHER";
}

/**
 * Lightweight, dependency-free PDF text stream extractor for text-based PDFs.
 * Routes encrypted, binary-only, or scanned PDFs to OCR_REQUIRED (never fabricates text!).
 */
function extractPdfPlainText(buf: Buffer): {
  text: string;
  status: "PARSED" | "OCR_REQUIRED" | "UNREADABLE";
  pageCount: number;
} {
  const raw = buf.toString("latin1");
  if (!raw.startsWith("%PDF-")) {
    return { text: "", status: "UNREADABLE", pageCount: 0 };
  }
  if (/\/Encrypt\b/.test(raw)) {
    return { text: "", status: "UNREADABLE", pageCount: 0 };
  }
  const pageMatches = raw.match(/\/Type\s*\/Page\b/g);
  const pageCount = pageMatches ? pageMatches.length : 1;
  if (pageCount > MAX_PDF_PAGES) {
    throw new ApiError(413, "PDF_TOO_MANY_PAGES", `PDF exceeds maximum ${MAX_PDF_PAGES} pages.`);
  }

  const textChunks: string[] = [];
  for (const m of raw.matchAll(/\(([^()\\]{2,400})\)\s*Tj/g)) {
    if (m[1]) textChunks.push(m[1]);
  }
  for (const m of raw.matchAll(/\[((?:[^[\]]|\([^)]*\))*)\]\s*TJ/g)) {
    const inner = m[1] ?? "";
    for (const part of inner.matchAll(/\(([^()\\]+)\)/g)) {
      if (part[1]) textChunks.push(part[1]);
    }
  }
  const combined = textChunks.join(" ").replace(/\s+/g, " ").trim();
  if (combined.length < 12) {
    return { text: "", status: "OCR_REQUIRED", pageCount };
  }
  return { text: combined, status: "PARSED", pageCount };
}

export function parseUploadedDocument(params: {
  filename: string;
  buffer: Buffer;
  maxBytes?: number;
  declaredType?: DocumentType | undefined;
}): ParsedDocumentResult {
  const maxBytes = params.maxBytes ?? 2 * 1024 * 1024;
  if (params.buffer.byteLength === 0) {
    throw new ApiError(400, "EMPTY_DOCUMENT", "Uploaded document cannot be empty.");
  }
  if (params.buffer.byteLength > maxBytes) {
    throw new ApiError(413, "FILE_TOO_LARGE", `File exceeds maximum ${maxBytes} bytes.`);
  }

  const sanitizedFilename = sanitizeFilename(params.filename);
  const ext = path.extname(sanitizedFilename).toLowerCase() || ".txt";
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new ApiError(415, "UNSUPPORTED_FILE_TYPE", `Unsupported file extension "${ext}".`);
  }

  const contentHash = createHash("sha256").update(params.buffer).digest("hex");
  const documentId = `DOC-${contentHash.slice(0, 12)}`;

  if (ext === ".pdf") {
    const pdf = extractPdfPlainText(params.buffer);
    if (pdf.status !== "PARSED") {
      return {
        documentId,
        sanitizedFilename,
        documentType: params.declaredType ?? "OCR_SCAN",
        contentHash,
        extractedText: "",
        parseStatus: pdf.status,
        humanReviewRequired: true,
        locationNotes: `PDF (${pdf.pageCount} pages) requires human/OCR review (${pdf.status}).`,
      };
    }
    return {
      documentId,
      sanitizedFilename,
      documentType: params.declaredType ?? inferDocumentType(ext, pdf.text),
      contentHash,
      extractedText: pdf.text,
      parseStatus: "PARSED",
      humanReviewRequired: false,
      locationNotes: `Parsed ${pdf.pageCount} text PDF page(s).`,
    };
  }

  const text = params.buffer.toString("utf8").trim();
  if (!text) {
    throw new ApiError(400, "EMPTY_DOCUMENT", "Document contains no readable UTF-8 text.");
  }

  if (ext === ".csv") {
    const rows = text.split(/\r?\n/).filter((r) => r.trim().length > 0);
    return {
      documentId,
      sanitizedFilename,
      documentType: "CSV_FEED",
      contentHash,
      extractedText: text,
      parseStatus: "PARSED",
      humanReviewRequired: false,
      locationNotes: `Parsed ${rows.length} CSV row(s).`,
      rowCount: rows.length,
    };
  }

  return {
    documentId,
    sanitizedFilename,
    documentType: params.declaredType ?? inferDocumentType(ext, text),
    contentHash,
    extractedText: text,
    parseStatus: "PARSED",
    humanReviewRequired: false,
    locationNotes: "Plain-text / email intake.",
  };
}
