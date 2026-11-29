import { Router, type IRouter } from "express";
import {
  AnalyzeDemoDisputeParams,
  AnalyzeDemoDisputeResponse,
} from "@workspace/api-zod";
import { resolveDispute } from "../lib/dispute-resolver";
import { getEvidenceByDisputeId } from "../lib/evidence-store";
import {
  generateDisputeAnalysis,
  XAIAnalysisError,
} from "../lib/grok-dispute-analysis";
import {
  generateGeminiDisputeAnalysis,
  GeminiAnalysisError,
  getActiveAIProvider,
} from "../lib/gemini-dispute-analysis";
import { evaluateWorthFighting } from "../lib/worth-fighting-engine";

const router: IRouter = Router();

// Tracks dispute IDs that have had an AI/rules defense draft generated this session
export const analyzedDraftsStore = new Set<string>();

function analysisError(code: string): { error: string; code: string } {
  const errors: Record<string, string> = {
    invalid_request: "This analysis endpoint accepts a valid case ID.",
    dispute_not_found: "Dispute not found.",
    gemini_not_configured:
      "AI analysis is not configured. Add GEMINI_API_KEY to your environment variables.",
    gemini_authentication_failed:
      "The Gemini AI provider rejected its server-side credentials. Check GEMINI_API_KEY.",
    gemini_rate_limited:
      "Gemini is temporarily rate-limiting requests. Try again shortly.",
    gemini_quota_exceeded:
      "The Gemini account has insufficient credits or quota. Check quota on aistudio.google.com.",
    gemini_unavailable:
      "The Gemini AI provider is temporarily unavailable. Try again later.",
    invalid_gemini_response:
      "Gemini returned a response that could not be safely validated.",
    gemini_timeout: "The Gemini AI analysis request timed out. Try again.",
    xai_not_configured:
      "AI analysis is not configured. Add XAI_API_KEY to your environment variables.",
    openai_not_configured:
      "AI analysis is not configured. Add XAI_API_KEY to your environment variables.",
    xai_authentication_failed:
      "The AI provider rejected its server-side credentials. Check XAI_API_KEY.",
    openai_authentication_failed:
      "The AI provider rejected its server-side credentials. Check XAI_API_KEY.",
    xai_rate_limited:
      "xAI is temporarily rate-limiting requests. Try again shortly.",
    openai_rate_limited:
      "xAI is temporarily rate-limiting requests. Try again shortly.",
    xai_quota_exceeded:
      "The xAI account has insufficient credits or quota. Check billing and credit balance on console.x.ai.",
    openai_quota_exceeded:
      "The xAI account has insufficient credits or quota. Check billing and credit balance on console.x.ai.",
    xai_unavailable:
      "The AI provider is temporarily unavailable. Try again later.",
    openai_unavailable:
      "The AI provider is temporarily unavailable. Try again later.",
    invalid_xai_response:
      "The AI provider returned a response that could not be safely validated.",
    invalid_openai_response:
      "The AI provider returned a response that could not be safely validated.",
    xai_timeout: "The AI analysis request timed out. Try again.",
    openai_timeout: "The AI analysis request timed out. Try again.",
  };
  return { error: errors[code] ?? "AI analysis could not be completed.", code };
}

export async function analyzeDemoDisputeHandler(
  req: any,
  res: any,
): Promise<void> {
  const params = AnalyzeDemoDisputeParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json(analysisError("invalid_request"));
    return;
  }

  const body = req.body as unknown;
  if (
    body != null &&
    (typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).length > 0)
  ) {
    res.status(400).json(analysisError("invalid_request"));
    return;
  }

  const dispute = await resolveDispute(params.data.id);
  if (!dispute) {
    res.status(404).json(analysisError("dispute_not_found"));
    return;
  }

  const evidenceItems = getEvidenceByDisputeId(dispute.id);
  const disputeWithEvidence = {
    ...dispute,
    evidenceItems,
  };

  const evidenceCurrentlyAvailable = evidenceItems.map(
    (item) => `${item.originalFilename} (${item.extractionStatus})`,
  );

  const isPayPal = dispute.source === "paypal_sandbox";
  const hasEvidence = evidenceItems.length > 0;
  const baseEvidenceNote = hasEvidence
    ? `${evidenceItems.length} supporting evidence file(s) on record (${
        evidenceItems.filter((e) => e.extractionStatus === "extracted").length
      } text extracted, ${
        evidenceItems.filter((e) => e.extractionStatus === "image_attachment").length
      } visual attachment(s)).`
    : isPayPal
      ? "No uploaded or verified evidence is stored for this PayPal Sandbox dispute."
      : "No uploaded or verified evidence is stored for this simulated case.";

  const provider = getActiveAIProvider();

  try {
    if (provider === "gemini") {
      const geminiResult = await generateGeminiDisputeAnalysis(disputeWithEvidence);
      const isFallback = geminiResult.isFallback;
      const disclaimer = isPayPal
        ? isFallback
          ? `Local rules-based fallback analysis for PayPal Sandbox dispute (Gemini unavailable: ${geminiResult.fallbackReason}). Informational review only; responses require seller review and approval before manual submission.`
          : `Gemini AI-generated informational analysis of PayPal Sandbox dispute for seller review only. Verify all facts independently before manual submission; no dispute was submitted or payment action taken.`
        : isFallback
          ? `Local rules-based fallback analysis (Gemini unavailable: ${geminiResult.fallbackReason}). Informational review only; verify all facts independently.`
          : "Gemini AI-generated informational analysis of simulated data for seller review only. Verify all facts independently; no payment action was taken.";

      const result = AnalyzeDemoDisputeResponse.parse({
        source: dispute.source ?? "simulated_demo",
        disputeId: dispute.id,
        disputeReason: dispute.reason,
        disputedAmount: dispute.amount,
        currency: dispute.currency,
        evidenceCurrentlyAvailable,
        evidenceAvailabilityNote: isFallback
          ? `Local rules-based fallback active (${geminiResult.fallbackReason}). ${baseEvidenceNote}`
          : baseEvidenceNote,
        analysis: geminiResult.analysis,
        responseDeadline: dispute.responseDeadline,
        disclaimer,
        worthFighting: geminiResult.analysis.worthFighting,
      });
      analyzedDraftsStore.add(dispute.id);
      res.json(result);
      return;
    }

    const modelAnalysis = await generateDisputeAnalysis(disputeWithEvidence);
    const worthFighting = evaluateWorthFighting({
      dispute,
      analysis: modelAnalysis,
      evidenceItems,
    });
    const disclaimer = isPayPal
      ? `AI-generated informational analysis of PayPal Sandbox dispute for seller review only. Verify all facts independently before manual submission; no dispute was submitted or payment action taken.`
      : "AI-generated informational analysis of simulated data for seller review only. Verify all facts independently; no payment action was taken.";

    const result = AnalyzeDemoDisputeResponse.parse({
      source: dispute.source ?? "simulated_demo",
      disputeId: dispute.id,
      disputeReason: dispute.reason,
      disputedAmount: dispute.amount,
      currency: dispute.currency,
      evidenceCurrentlyAvailable,
      evidenceAvailabilityNote: baseEvidenceNote,
      analysis: { ...modelAnalysis, worthFighting },
      responseDeadline: dispute.responseDeadline,
      disclaimer,
      worthFighting,
    });
    analyzedDraftsStore.add(dispute.id);
    res.json(result);
  } catch (error) {
    if (error instanceof GeminiAnalysisError) {
      req.log.warn(
        { failureCode: error.code, statusCode: error.statusCode },
        "Gemini dispute analysis could not be completed",
      );
      res.status(error.statusCode).json(analysisError(error.code));
      return;
    }

    if (error instanceof XAIAnalysisError) {
      req.log.warn(
        { failureCode: error.code, statusCode: error.statusCode },
        "Simulated dispute analysis could not be completed",
      );
      res.status(error.statusCode).json(analysisError(error.code));
      return;
    }

    req.log.error(
      { errorName: error instanceof Error ? error.name : "unknown" },
      "Unexpected simulated dispute analysis error",
    );
    res.status(502).json(analysisError("xai_unavailable"));
  }
}

router.post("/disputes/:id/analyze", analyzeDemoDisputeHandler);
router.post("/demo/disputes/:id/analyze", analyzeDemoDisputeHandler);

export default router;
