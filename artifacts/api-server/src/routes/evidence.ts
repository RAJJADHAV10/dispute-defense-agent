import { Router, type IRouter } from "express";
import { resolveDispute } from "../lib/dispute-resolver";
import {
  addEvidence,
  addStructuredEvidence,
  getEvidenceByDisputeId,
  getEvidenceById,
  deleteEvidence,
  EvidenceValidationError,
  MAX_FILE_SIZE_BYTES,
} from "../lib/evidence-store";

const router: IRouter = Router();

// Retrieve all evidence associated with a dispute
export async function getEvidenceHandler(req: any, res: any): Promise<void> {
  const disputeId = req.params.id;
  const dispute = await resolveDispute(disputeId);
  if (!dispute) {
    res.status(404).json({
      error: "Dispute not found.",
      code: "dispute_not_found",
    });
    return;
  }

  const items = getEvidenceByDisputeId(disputeId);
  res.json({
    disputeId,
    totalFiles: items.length,
    evidence: items,
  });
}

// Upload evidence for a dispute
export async function postEvidenceHandler(req: any, res: any): Promise<void> {
  const disputeId = req.params.id;
  const dispute = await resolveDispute(disputeId);
  if (!dispute) {
    res.status(404).json({
      error: "Dispute not found.",
      code: "dispute_not_found",
    });
    return;
  }

  const body = req.body as unknown;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    res.status(400).json({
      error: "Request body must be a JSON object.",
      code: "invalid_request_body",
    });
    return;
  }

  const { filename, content, contentBase64, mimeType } = body as {
    filename?: unknown;
    content?: unknown;
    contentBase64?: unknown;
    mimeType?: unknown;
  };

  if (typeof filename !== "string" || filename.trim().length === 0) {
    res.status(400).json({
      error: "A valid 'filename' string is required.",
      code: "missing_filename",
    });
    return;
  }

  if (filename.length > 255) {
    res.status(400).json({
      error: "Filename exceeds 255 characters.",
      code: "filename_too_long",
    });
    return;
  }

  let buffer: Buffer;

  if (typeof contentBase64 === "string" && contentBase64.trim().length > 0) {
    // Clean potential data URL prefix if sent by client (e.g. data:application/pdf;base64,...)
    const base64Clean = contentBase64.replace(/^data:[^;]+;base64,/, "").trim();
    // Quick size estimate check before allocation (base64 length * 0.75 is approx byte size)
    if (base64Clean.length * 0.75 > MAX_FILE_SIZE_BYTES * 1.5) {
      res.status(413).json({
        error: "File size exceeds the 5 MB limit.",
        code: "file_too_large",
      });
      return;
    }

    try {
      buffer = Buffer.from(base64Clean, "base64");
      if (buffer.length === 0) {
        res.status(400).json({
          error: "Decoded file content is empty.",
          code: "empty_file",
        });
        return;
      }
    } catch {
      res.status(400).json({
        error: "Malformed base64 file content.",
        code: "invalid_base64",
      });
      return;
    }
  } else if (typeof content === "string" && content.length > 0) {
    buffer = Buffer.from(content, "utf8");
  } else {
    res.status(400).json({
      error: "Either 'contentBase64' or text 'content' must be provided.",
      code: "missing_file_content",
    });
    return;
  }

  try {
    const item = addEvidence(
      disputeId,
      filename,
      buffer,
      typeof mimeType === "string" ? mimeType : undefined,
    );

    res.status(201).json(item);
  } catch (error) {
    if (error instanceof EvidenceValidationError) {
      res.status(error.statusCode).json({
        error: error.message,
        code: error.code,
      });
      return;
    }

    req.log?.error?.(
      { err: error instanceof Error ? error.message : "unknown" },
      "Error storing evidence",
    );
    res.status(500).json({
      error: "An unexpected error occurred while storing evidence.",
      code: "internal_error",
    });
  }
}

// Delete an evidence record from a dispute
export async function deleteEvidenceHandler(req: any, res: any): Promise<void> {
  const { id: disputeId, evidenceId } = req.params;

  const dispute = await resolveDispute(disputeId);
  if (!dispute) {
    res.status(404).json({
      error: "Dispute not found.",
      code: "dispute_not_found",
    });
    return;
  }

  const existing = getEvidenceById(disputeId, evidenceId);
  if (!existing) {
    res.status(404).json({
      error: "Evidence record not found for this dispute.",
      code: "evidence_not_found",
    });
    return;
  }

  const deleted = deleteEvidence(disputeId, evidenceId);
  if (!deleted) {
    res.status(404).json({
      error: "Evidence record not found for this dispute.",
      code: "evidence_not_found",
    });
    return;
  }

  res.json({
    success: true,
    deletedId: evidenceId,
    disputeId,
  });
}

// Add structured tracking, order, or communication evidence
export async function postStructuredEvidenceHandler(req: any, res: any): Promise<void> {
  const disputeId = req.params.id;
  const dispute = await resolveDispute(disputeId);
  if (!dispute) {
    res.status(404).json({
      error: "Dispute not found.",
      code: "dispute_not_found",
    });
    return;
  }

  const body = req.body as unknown;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    res.status(400).json({
      error: "Request body must be a JSON object.",
      code: "invalid_request_body",
    });
    return;
  }

  const {
    evidenceType,
    title,
    details,
    carrierName,
    trackingNumber,
    deliveryStatus,
    orderDate,
    sourceCategory,
  } = body as Record<string, string | undefined>;

  if (
    !evidenceType ||
    !["tracking_info", "order_details", "customer_communication"].includes(evidenceType)
  ) {
    res.status(400).json({
      error: "Valid evidenceType is required ('tracking_info', 'order_details', or 'customer_communication').",
      code: "invalid_evidence_type",
    });
    return;
  }

  if (!title || typeof title !== "string" || !title.trim()) {
    res.status(400).json({
      error: "Evidence title is required.",
      code: "missing_title",
    });
    return;
  }

  if (!details || typeof details !== "string" || !details.trim()) {
    res.status(400).json({
      error: "Evidence details/content is required.",
      code: "missing_details",
    });
    return;
  }

  try {
    const item = addStructuredEvidence(disputeId, {
      evidenceType: evidenceType as any,
      title: title.trim(),
      details: details.trim(),
      carrierName: carrierName?.trim(),
      trackingNumber: trackingNumber?.trim(),
      deliveryStatus: deliveryStatus?.trim(),
      orderDate: orderDate?.trim(),
      sourceCategory: (sourceCategory as any) || "seller_entered",
    });

    res.status(201).json(item);
  } catch (error) {
    if (error instanceof EvidenceValidationError) {
      res.status(error.statusCode).json({
        error: error.message,
        code: error.code,
      });
      return;
    }

    req.log?.error?.(
      { err: error instanceof Error ? error.message : "unknown" },
      "Error storing structured evidence",
    );
    res.status(500).json({
      error: "An unexpected error occurred while storing structured evidence.",
      code: "internal_error",
    });
  }
}

router.get("/disputes/:id/evidence", getEvidenceHandler);
router.post("/disputes/:id/evidence", postEvidenceHandler);
router.post("/disputes/:id/evidence/structured", postStructuredEvidenceHandler);
router.delete("/disputes/:id/evidence/:evidenceId", deleteEvidenceHandler);

export default router;
