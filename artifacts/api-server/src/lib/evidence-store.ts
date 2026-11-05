import crypto from "node:crypto";
import path from "node:path";
import zlib from "node:zlib";

export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export type ExtractionStatus =
  | "extracted"
  | "no_text_found"
  | "image_attachment"
  | "failed";

export interface EvidenceItem {
  id: string;
  disputeId: string;
  originalFilename: string;
  sanitizedFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  uploadedAt: string;
  extractedText: string | null;
  extractionStatus: ExtractionStatus;
  extractionNotes?: string;
  evidenceType?: "file" | "tracking_info" | "order_details" | "customer_communication";
  sourceCategory?: "seller_upload" | "seller_entered" | "store_record" | "carrier_lookup";
  verificationStatus?: "verified" | "unverified" | "self_reported";
  carrierName?: string | null;
  trackingNumber?: string | null;
  deliveryStatus?: string | null;
}

interface StoredEvidenceRecord extends EvidenceItem {
  buffer: Buffer;
}

export class EvidenceValidationError extends Error {
  constructor(
    message: string,
    readonly statusCode: 400 | 413 | 415,
    readonly code: string,
  ) {
    super(message);
    this.name = "EvidenceValidationError";
  }
}

// In-memory evidence storage indexed by disputeId
// Map<disputeId, Map<evidenceId, StoredEvidenceRecord>>
const evidenceStore = new Map<string, Map<string, StoredEvidenceRecord>>();

/**
 * Sanitizes user-provided filename to a safe basename without path characters.
 */
export function sanitizeFilename(rawFilename: string): string {
  const normalized = rawFilename.trim().replace(/\\/g, "/");
  const base = path.basename(normalized);
  const ext = path.extname(base).toLowerCase().slice(0, 10);
  const nameWithoutExt = path.basename(base, ext).trim();
  const safeName = nameWithoutExt
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
  const fallbackName = safeName.length > 0 ? safeName : "evidence";
  return `${fallbackName}${ext}`;
}

/**
 * Detects and validates actual content type using file signatures (magic bytes)
 * and structural checks rather than trusting client-provided MIME headers.
 */
export function detectAndValidateContent(
  buffer: Buffer,
  filename: string,
  declaredMimeType?: string,
): { mimeType: string; category: "pdf" | "image" | "text" } {
  const ext = path.extname(filename).toLowerCase();

  // 1. PDF: starts with %PDF- (0x25 0x50 0x44 0x46 0x2D)
  if (
    buffer.length >= 5 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return { mimeType: "application/pdf", category: "pdf" };
  }

  // 2. PNG: 0x89 0x50 0x4E 0x47 0x0D 0x0A 0x1A 0x0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: "image/png", category: "image" };
  }

  // 3. JPEG/JPG: 0xFF 0xD8 0xFF
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return { mimeType: "image/jpeg", category: "image" };
  }

  // If user declared image or PDF but magic numbers don't match, reject as invalid
  if (
    ext === ".pdf" ||
    ext === ".png" ||
    ext === ".jpg" ||
    ext === ".jpeg" ||
    declaredMimeType === "application/pdf" ||
    declaredMimeType?.startsWith("image/")
  ) {
    throw new EvidenceValidationError(
      "File content signature does not match the expected PDF or image format.",
      400,
      "invalid_file_signature",
    );
  }

  // 4. Text-based formats: TXT, CSV, MD, JSON
  // Check that the buffer is valid UTF-8 without NUL bytes
  if (buffer.includes(0x00)) {
    throw new EvidenceValidationError(
      "Binary or executable content is not permitted for text evidence.",
      415,
      "unsupported_media_type",
    );
  }

  let textString: string;
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    textString = decoder.decode(buffer);
  } catch {
    throw new EvidenceValidationError(
      "Text file content is not valid UTF-8.",
      400,
      "invalid_encoding",
    );
  }

  // JSON validation
  if (ext === ".json" || declaredMimeType === "application/json") {
    try {
      JSON.parse(textString);
      return { mimeType: "application/json", category: "text" };
    } catch {
      throw new EvidenceValidationError(
        "Uploaded JSON file contains invalid JSON syntax.",
        400,
        "invalid_json",
      );
    }
  }

  if (ext === ".csv" || declaredMimeType === "text/csv") {
    return { mimeType: "text/csv", category: "text" };
  }

  if (ext === ".md" || ext === ".markdown" || declaredMimeType === "text/markdown") {
    return { mimeType: "text/markdown", category: "text" };
  }

  if (
    ext === ".txt" ||
    declaredMimeType === "text/plain" ||
    !declaredMimeType ||
    declaredMimeType === "application/octet-stream"
  ) {
    return { mimeType: "text/plain", category: "text" };
  }

  throw new EvidenceValidationError(
    `Unsupported file type: ${ext || declaredMimeType || "unknown"}. Supported types are PDF, PNG, JPEG, TXT, CSV, MD, and JSON.`,
    415,
    "unsupported_media_type",
  );
}

/**
 * Extracts literal strings from a PDF content stream, handling nested
 * parentheses and escaped backslashes.
 */
function extractStringsFromContentStream(stream: string): string[] {
  const result: string[] = [];
  let i = 0;
  while (i < stream.length) {
    if (stream[i] === "(") {
      let str = "";
      i++;
      let depth = 1;
      while (i < stream.length && depth > 0) {
        if (stream[i] === "\\" && i + 1 < stream.length) {
          const nextChar = stream[i + 1];
          if (nextChar === "n") str += "\n";
          else if (nextChar === "r") str += "\r";
          else if (nextChar === "t") str += "\t";
          else str += nextChar;
          i += 2;
        } else if (stream[i] === "(") {
          depth++;
          str += "(";
          i++;
        } else if (stream[i] === ")") {
          depth--;
          if (depth > 0) str += ")";
          i++;
        } else {
          str += stream[i];
          i++;
        }
      }
      if (str.trim().length > 0) {
        result.push(str.trim());
      }
    } else {
      i++;
    }
  }
  return result;
}

/**
 * Extracts embedded text streams from a text-based PDF.
 * If the PDF is scanned or image-based, returns null with an explicit status note.
 */
export function extractTextFromPdf(buffer: Buffer): {
  text: string | null;
  status: ExtractionStatus;
  notes: string;
} {
  try {
    const pdfRaw = buffer.toString("binary");
    const extractedChunks: string[] = [];

    // Match stream ... endstream blocks
    const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    let match: RegExpExecArray | null;

    while ((match = streamRegex.exec(pdfRaw)) !== null) {
      const streamDataBinary = match[1];
      let decompressedText = "";

      // Look back for stream dictionary to see if FlateDecode is specified
      const streamStart = match.index;
      const dictSearchStart = Math.max(0, streamStart - 400);
      const dictSnippet = pdfRaw.slice(dictSearchStart, streamStart);

      if (dictSnippet.includes("/FlateDecode") || dictSnippet.includes("/Fl")) {
        try {
          const streamBuf = Buffer.from(streamDataBinary, "binary");
          const inflated = zlib.inflateSync(streamBuf);
          decompressedText = inflated.toString("utf-8");
        } catch {
          // If inflation fails, might be uncompressed or different filter; proceed safely
          decompressedText = streamDataBinary;
        }
      } else {
        decompressedText = streamDataBinary;
      }

      const streamStrings = extractStringsFromContentStream(decompressedText);
      extractedChunks.push(...streamStrings);
    }

    const fullText = extractedChunks.join("\n").trim();

    if (fullText.length >= 8) {
      // Limit extracted text to 40,000 chars for safe processing
      const truncated = fullText.slice(0, 40000);
      return {
        text: truncated,
        status: "extracted",
        notes: `Extracted ${truncated.length} characters of embedded text from PDF.`,
      };
    }

    // No embedded text streams detected (typical for scanned documents or image PDFs)
    return {
      text: null,
      status: "no_text_found",
      notes:
        "No readable text streams detected in PDF. The document may be a scanned image or contain non-standard encoding.",
    };
  } catch (err) {
    return {
      text: null,
      status: "failed",
      notes: "An error occurred while attempting text extraction from PDF.",
    };
  }
}

/**
 * Extracts readable text from supported evidence files.
 * Accurately reports extraction status and never invents content.
 */
export function extractTextFromEvidence(
  buffer: Buffer,
  category: "pdf" | "image" | "text",
): {
  extractedText: string | null;
  extractionStatus: ExtractionStatus;
  extractionNotes: string;
} {
  if (category === "image") {
    return {
      extractedText: null,
      extractionStatus: "image_attachment",
      extractionNotes:
        "Visual image attachment (PNG/JPEG) — automated text extraction not supported locally.",
    };
  }

  if (category === "pdf") {
    const { text, status, notes } = extractTextFromPdf(buffer);
    return {
      extractedText: text,
      extractionStatus: status,
      extractionNotes: notes,
    };
  }

  // Text category (TXT, CSV, MD, JSON)
  try {
    const text = buffer.toString("utf-8").trim();
    if (text.length === 0) {
      return {
        extractedText: "",
        extractionStatus: "extracted",
        extractionNotes: "File is an empty text document.",
      };
    }
    const truncated = text.slice(0, 40000);
    return {
      extractedText: truncated,
      extractionStatus: "extracted",
      extractionNotes: `Extracted ${truncated.length} characters of plain text content.`,
    };
  } catch {
    return {
      extractedText: null,
      extractionStatus: "failed",
      extractionNotes: "Failed to decode text file as UTF-8.",
    };
  }
}

/**
 * Store an uploaded evidence item in memory.
 */
export function addEvidence(
  disputeId: string,
  rawFilename: string,
  buffer: Buffer,
  declaredMimeType?: string,
): EvidenceItem {
  if (!disputeId || typeof disputeId !== "string") {
    throw new EvidenceValidationError(
      "A valid dispute ID is required.",
      400,
      "invalid_dispute_id",
    );
  }

  if (buffer.length === 0) {
    throw new EvidenceValidationError(
      "Uploaded file is empty (0 bytes).",
      400,
      "empty_file",
    );
  }

  if (buffer.length > MAX_FILE_SIZE_BYTES) {
    throw new EvidenceValidationError(
      `File size (${(buffer.length / (1024 * 1024)).toFixed(2)} MB) exceeds the 5 MB limit.`,
      413,
      "file_too_large",
    );
  }

  const sanitizedFilename = sanitizeFilename(rawFilename);
  const { mimeType, category } = detectAndValidateContent(
    buffer,
    sanitizedFilename,
    declaredMimeType,
  );

  const { extractedText, extractionStatus, extractionNotes } =
    extractTextFromEvidence(buffer, category);

  const id = `ev_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const uploadedAt = new Date().toISOString();

  const record: StoredEvidenceRecord = {
    id,
    disputeId,
    originalFilename: rawFilename.trim().slice(0, 255),
    sanitizedFilename,
    mimeType,
    fileSizeBytes: buffer.length,
    uploadedAt,
    extractedText,
    extractionStatus,
    extractionNotes,
    evidenceType: "file",
    sourceCategory: "seller_upload",
    verificationStatus: "unverified",
    carrierName: null,
    trackingNumber: null,
    deliveryStatus: null,
    buffer,
  };

  if (!evidenceStore.has(disputeId)) {
    evidenceStore.set(disputeId, new Map());
  }

  evidenceStore.get(disputeId)!.set(id, record);

  // Return public EvidenceItem view without the raw binary buffer
  const { buffer: _, ...publicItem } = record;
  return publicItem;
}

export interface StructuredEvidenceInput {
  evidenceType: "tracking_info" | "order_details" | "customer_communication";
  title: string;
  details: string;
  carrierName?: string;
  trackingNumber?: string;
  deliveryStatus?: string;
  orderDate?: string;
  sourceCategory?: "seller_entered" | "store_record" | "carrier_lookup";
}

/**
 * Stores structured order details, carrier tracking, or customer correspondence as evidence.
 */
export function addStructuredEvidence(
  disputeId: string,
  input: StructuredEvidenceInput,
): EvidenceItem {
  if (!disputeId) {
    throw new EvidenceValidationError("Dispute ID is required.", 400, "invalid_dispute_id");
  }
  if (!input.title || !input.details) {
    throw new EvidenceValidationError("Title and details are required.", 400, "invalid_evidence");
  }

  let filename = `${input.evidenceType}_${Date.now()}.txt`;
  let extractedText = "";

  if (input.evidenceType === "tracking_info") {
    filename = `tracking_${input.carrierName || "carrier"}_${input.trackingNumber || Date.now()}.txt`;
    extractedText = `Tracking Information Provided (Seller-Reported):
Carrier: ${input.carrierName || "Unspecified"}
Tracking Number: ${input.trackingNumber || "N/A"}
Delivery Status: ${input.deliveryStatus || "In Transit"}
Seller Documentation Notes: ${input.details}`;
  } else if (input.evidenceType === "order_details") {
    filename = `order_details_${Date.now()}.txt`;
    extractedText = `Store Fulfillment & Order Record (Seller-Reported):
Title: ${input.title}
Order Date: ${input.orderDate || "On file"}
Order & Item Details: ${input.details}`;
  } else {
    filename = `customer_communication_${Date.now()}.txt`;
    extractedText = `Customer Correspondence Timeline (Seller-Reported):
Communication Subject: ${input.title}
Message Details & Excerpt: ${input.details}`;
  }

  const buffer = Buffer.from(extractedText, "utf-8");
  const sanitized = sanitizeFilename(filename);
  const id = `ev_struct_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;
  const uploadedAt = new Date().toISOString();

  const record: StoredEvidenceRecord = {
    id,
    disputeId,
    originalFilename: filename,
    sanitizedFilename: sanitized,
    mimeType: "text/plain",
    fileSizeBytes: buffer.length,
    uploadedAt,
    extractedText,
    extractionStatus: "extracted",
    extractionNotes: `Structured ${input.evidenceType.replace(/_/g, " ")} (Seller-Reported).`,
    evidenceType: input.evidenceType,
    sourceCategory: input.sourceCategory || (input.evidenceType === "tracking_info" ? "carrier_lookup" : "seller_entered"),
    verificationStatus: "self_reported",
    carrierName: input.carrierName || null,
    trackingNumber: input.trackingNumber || null,
    deliveryStatus: input.deliveryStatus || null,
    buffer,
  };

  if (!evidenceStore.has(disputeId)) {
    evidenceStore.set(disputeId, new Map());
  }
  evidenceStore.get(disputeId)!.set(id, record);

  const { buffer: _, ...publicItem } = record;
  return publicItem;
}

/**
 * Retrieve all evidence items associated with a dispute ID.
 */
export function getEvidenceByDisputeId(disputeId: string): EvidenceItem[] {
  const items = evidenceStore.get(disputeId);
  if (!items) {
    return [];
  }
  return Array.from(items.values()).map(({ buffer: _, ...publicItem }) => publicItem);
}

/**
 * Retrieve a specific evidence record for a dispute.
 */
export function getEvidenceById(
  disputeId: string,
  evidenceId: string,
): EvidenceItem | undefined {
  const record = evidenceStore.get(disputeId)?.get(evidenceId);
  if (!record) {
    return undefined;
  }
  const { buffer: _, ...publicItem } = record;
  return publicItem;
}

/**
 * Delete an evidence item for a dispute.
 */
export function deleteEvidence(disputeId: string, evidenceId: string): boolean {
  const disputeItems = evidenceStore.get(disputeId);
  if (!disputeItems) {
    return false;
  }
  return disputeItems.delete(evidenceId);
}

/**
 * Clear evidence for a dispute (useful for testing).
 */
export function clearEvidenceForDispute(disputeId: string): void {
  evidenceStore.delete(disputeId);
}

/**
 * Clear all evidence from in-memory store (for testing).
 */
export function clearAllEvidence(): void {
  evidenceStore.clear();
}
