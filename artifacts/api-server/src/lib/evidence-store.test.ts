import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import {
  addEvidence,
  getEvidenceByDisputeId,
  getEvidenceById,
  deleteEvidence,
  clearAllEvidence,
  sanitizeFilename,
  detectAndValidateContent,
  extractTextFromEvidence,
  EvidenceValidationError,
  MAX_FILE_SIZE_BYTES,
} from "./evidence-store";

// Helper to create a valid minimal PDF buffer with embedded text stream
function createSamplePdfWithText(text: string): Buffer {
  const streamContent = `BT /F1 12 Tf 100 100 Td (${text.replace(/[()\\]/g, "\\$&")}) Tj ET`;
  const compressed = zlib.deflateSync(Buffer.from(streamContent, "utf-8"));
  const pdfString = [
    "%PDF-1.4",
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj",
    `4 0 obj << /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`,
  ].join("\n");

  const headerBuf = Buffer.from(pdfString, "binary");
  const footerBuf = Buffer.from("\nendstream\nendobj\nxref\ntrailer << /Root 1 0 R >>\n%%EOF\n", "binary");

  return Buffer.concat([headerBuf, compressed, footerBuf]);
}

// Minimal PDF without any text streams (representing a scanned document)
function createScannedPdf(): Buffer {
  return Buffer.from(
    "%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\nxref\ntrailer << /Root 1 0 R >>\n%%EOF\n",
    "binary",
  );
}

// Minimal valid 1x1 PNG
const validPngBuffer = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // PNG magic
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, // IHDR
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, // 1x1
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, // RGBA
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, // IDAT
  0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, // IEND
  0x42, 0x60, 0x82,
]);

// Minimal valid JPEG header
const validJpegBuffer = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
  0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48,
  0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43,
]);

describe("evidence-store unit tests", () => {
  beforeEach(() => {
    clearAllEvidence();
  });

  test("sanitizes filenames and strips dangerous path characters", () => {
    assert.equal(sanitizeFilename("../../secret/receipt.pdf"), "receipt.pdf");
    assert.equal(sanitizeFilename("../..\\windows\\path\\invoice.png"), "invoice.png");
    assert.equal(sanitizeFilename("file*name?.txt"), "file_name.txt");
    assert.equal(sanitizeFilename("   spaced name .csv  "), "spaced_name.csv");
    assert.equal(sanitizeFilename(""), "evidence");
  });

  test("validates genuine PDF content and rejects fake PDF", () => {
    const validPdf = createSamplePdfWithText("Carrier Tracking 12345678");
    const detected = detectAndValidateContent(validPdf, "tracking.pdf");
    assert.equal(detected.mimeType, "application/pdf");
    assert.equal(detected.category, "pdf");

    // Fake PDF: extension .pdf, but content is arbitrary text
    const fakePdf = Buffer.from("Not a real PDF file");
    assert.throws(
      () => detectAndValidateContent(fakePdf, "fake.pdf", "application/pdf"),
      (err: any) => {
        assert(err instanceof EvidenceValidationError);
        assert.equal(err.statusCode, 400);
        assert.equal(err.code, "invalid_file_signature");
        return true;
      },
    );
  });

  test("validates PNG and JPEG signatures and rejects mismatched files", () => {
    const pngDetected = detectAndValidateContent(validPngBuffer, "screenshot.png");
    assert.equal(pngDetected.mimeType, "image/png");
    assert.equal(pngDetected.category, "image");

    const jpegDetected = detectAndValidateContent(validJpegBuffer, "photo.jpg");
    assert.equal(jpegDetected.mimeType, "image/jpeg");
    assert.equal(jpegDetected.category, "image");

    // Mismatched image: .png extension with plain text
    assert.throws(
      () => detectAndValidateContent(Buffer.from("fake image bytes"), "photo.png", "image/png"),
      (err: any) => {
        assert(err instanceof EvidenceValidationError);
        assert.equal(err.statusCode, 400);
        return true;
      },
    );
  });

  test("validates and parses JSON, CSV, MD, and TXT files", () => {
    const jsonBuf = Buffer.from(JSON.stringify({ tracking: "1Z999", delivered: true }));
    assert.equal(detectAndValidateContent(jsonBuf, "data.json").mimeType, "application/json");

    const invalidJson = Buffer.from("{ tracking: unquoted }");
    assert.throws(
      () => detectAndValidateContent(invalidJson, "bad.json", "application/json"),
      (err: any) => {
        assert(err instanceof EvidenceValidationError);
        assert.equal(err.code, "invalid_json");
        return true;
      },
    );

    const csvBuf = Buffer.from("id,status,date\n1,shipped,2026-10-25");
    assert.equal(detectAndValidateContent(csvBuf, "orders.csv").mimeType, "text/csv");

    const mdBuf = Buffer.from("# Delivery Confirmation\nDelivered to front desk.");
    assert.equal(detectAndValidateContent(mdBuf, "note.md").mimeType, "text/markdown");

    const txtBuf = Buffer.from("Carrier tracking log shows delivery scan.");
    assert.equal(detectAndValidateContent(txtBuf, "log.txt").mimeType, "text/plain");
  });

  test("rejects binary executable files with NUL bytes when submitted as text", () => {
    const binaryWithNul = Buffer.from([0x00, 0x01, 0x02, 0xff]);
    assert.throws(
      () => detectAndValidateContent(binaryWithNul, "exploit.txt", "text/plain"),
      (err: any) => {
        assert(err instanceof EvidenceValidationError);
        assert.equal(err.statusCode, 415);
        return true;
      },
    );
  });

  test("extracts embedded text from text-based PDF and sets extracted status", () => {
    const pdfBuf = createSamplePdfWithText("Official Tracking Delivered To Front Door Oct 25");
    const result = extractTextFromEvidence(pdfBuf, "pdf");
    assert.equal(result.extractionStatus, "extracted");
    assert(result.extractedText?.includes("Official Tracking Delivered"));
  });

  test("marks scanned / empty PDF as no_text_found without inventing text", () => {
    const scannedBuf = createScannedPdf();
    const result = extractTextFromEvidence(scannedBuf, "pdf");
    assert.equal(result.extractionStatus, "no_text_found");
    assert.equal(result.extractedText, null);
    assert(result.extractionNotes.includes("No readable text"));
  });

  test("marks PNG and JPEG as image_attachment without inventing text", () => {
    const pngResult = extractTextFromEvidence(validPngBuffer, "image");
    assert.equal(pngResult.extractionStatus, "image_attachment");
    assert.equal(pngResult.extractedText, null);

    const jpegResult = extractTextFromEvidence(validJpegBuffer, "image");
    assert.equal(jpegResult.extractionStatus, "image_attachment");
    assert.equal(jpegResult.extractedText, null);
  });

  test("enforces strict 5 MB file size limit", () => {
    const oversizeBuffer = Buffer.alloc(MAX_FILE_SIZE_BYTES + 10, "a");
    assert.throws(
      () => addEvidence("DD-4108", "large.txt", oversizeBuffer, "text/plain"),
      (err: any) => {
        assert(err instanceof EvidenceValidationError);
        assert.equal(err.statusCode, 413);
        assert.equal(err.code, "file_too_large");
        return true;
      },
    );
  });

  test("rejects empty files (0 bytes)", () => {
    assert.throws(
      () => addEvidence("DD-4108", "empty.txt", Buffer.alloc(0), "text/plain"),
      (err: any) => {
        assert(err instanceof EvidenceValidationError);
        assert.equal(err.statusCode, 400);
        assert.equal(err.code, "empty_file");
        return true;
      },
    );
  });

  test("generates unique server-side IDs and associates with dispute ID", () => {
    const item1 = addEvidence("DD-4108", "receipt.txt", Buffer.from("Order #22014"));
    const item2 = addEvidence("DD-4108", "receipt.txt", Buffer.from("Order #22014 copy"));
    const item3 = addEvidence("DD-4107", "other.txt", Buffer.from("Order #21982"));

    assert(item1.id.startsWith("ev_"));
    assert(item2.id.startsWith("ev_"));
    assert.notEqual(item1.id, item2.id);

    const dd4108List = getEvidenceByDisputeId("DD-4108");
    assert.equal(dd4108List.length, 2);

    const dd4107List = getEvidenceByDisputeId("DD-4107");
    assert.equal(dd4107List.length, 1);
  });

  test("deletes evidence item correctly and returns boolean result", () => {
    const item = addEvidence("DD-4108", "to_delete.txt", Buffer.from("Delete me"));
    assert.equal(getEvidenceByDisputeId("DD-4108").length, 1);

    const deleted = deleteEvidence("DD-4108", item.id);
    assert.equal(deleted, true);
    assert.equal(getEvidenceByDisputeId("DD-4108").length, 0);

    // Deleting again returns false
    const deleteAgain = deleteEvidence("DD-4108", item.id);
    assert.equal(deleteAgain, false);
  });
});
