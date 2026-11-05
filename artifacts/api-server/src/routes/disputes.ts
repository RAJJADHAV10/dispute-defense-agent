import { Router, type IRouter } from "express";
import {
  GetDisputeParams,
  GetDisputeResponse,
  GetDisputesQueryParams,
  GetDisputesResponse,
  SubmitDisputeDefenseBody,
  SubmitDisputeDefenseResponse,
  GetDisputeSubmissionResponse,
} from "@workspace/api-zod";
import { listUnifiedDisputes, resolveDispute } from "../lib/dispute-resolver";
import {
  submitPayPalDisputeEvidence,
  getDisputeSubmission,
  PayPalSubmissionError,
} from "../lib/paypal-client";

const router: IRouter = Router();

router.get("/disputes", async (req, res): Promise<void> => {
  const query = GetDisputesQueryParams.safeParse(req.query);
  const filter = query.success ? query.data : {};

  const disputes = await listUnifiedDisputes({
    source: filter.source,
    status: filter.status,
    reason: filter.reason,
    search: filter.search,
    sortBy: filter.sortBy,
    sortOrder: filter.sortOrder,
  });
  res.json(GetDisputesResponse.parse(disputes));
});

router.get("/disputes/:id", async (req, res): Promise<void> => {
  const params = GetDisputeParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const dispute = await resolveDispute(params.data.id);
  if (!dispute) {
    res.status(404).json({ error: "Dispute not found" });
    return;
  }

  res.json(GetDisputeResponse.parse(dispute));
});

// Submit reviewed defense package to PayPal Sandbox
export async function submitDefenseHandler(req: any, res: any): Promise<void> {
  const disputeId = req.params.id;
  const dispute = await resolveDispute(disputeId);
  if (!dispute) {
    res.status(404).json({
      error: "Dispute not found",
      code: "dispute_not_found",
    });
    return;
  }

  const parsedBody = SubmitDisputeDefenseBody.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({
      error: parsedBody.error.errors[0]?.message || "Invalid submission request format",
      code: "invalid_evidence",
    });
    return;
  }

  try {
    const result = await submitPayPalDisputeEvidence({
      disputeId,
      dispute,
      responseNotes: parsedBody.data.responseNotes,
      sellerConfirmed: parsedBody.data.sellerConfirmed,
      evidenceIds: parsedBody.data.evidenceIds,
      carrierName: parsedBody.data.carrierName,
      trackingNumber: parsedBody.data.trackingNumber,
    });

    res.json(result);
  } catch (error) {
    if (
      error instanceof PayPalSubmissionError ||
      (error && typeof error === "object" && (error as any).name === "PayPalSubmissionError")
    ) {
      const subErr = error as PayPalSubmissionError;
      res.status(subErr.statusCode || 400).json({
        error: subErr.message,
        code: subErr.code,
        details: subErr.details,
      });
      return;
    }

    res.status(500).json({
      error: "Unexpected error during defense submission",
      code: "paypal_submission_failed",
    });
  }
}

// Retrieve defense submission record for a dispute
export async function getSubmissionHandler(req: any, res: any): Promise<void> {
  const disputeId = req.params.id;
  const submission = getDisputeSubmission(disputeId);
  if (!submission) {
    res.json({ hasSubmission: false, submission: null });
    return;
  }

  res.json({ hasSubmission: true, submission });
}

router.post("/disputes/:id/submit-defense", submitDefenseHandler);
router.get("/disputes/:id/submission", getSubmissionHandler);

export default router;
