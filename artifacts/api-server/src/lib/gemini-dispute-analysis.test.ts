import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { AnalyzeDemoDisputeResponse } from "@workspace/api-zod";
import {
  generateGeminiDisputeAnalysis,
  generateRulesBasedAnalysis,
  GeminiAnalysisError,
  DEFAULT_GEMINI_MODEL,
  GEMINI_BASE_URL,
  getActiveAIProvider,
} from "./gemini-dispute-analysis";

const sampleDispute = {
  id: "DD-4108",
  orderId: "ORD-22014",
  customerName: "Taylor Morgan",
  amount: 129,
  currency: "USD",
  reason: "Item not received",
  responseDeadline: new Date("2026-10-28T00:00:00.000Z"),
  status: "needs_response",
  orderDescription: "Sage linen weekend bag",
  customerMessage: "The package was not received.",
  evidenceChecklist: [
    "Order confirmation",
    "Carrier tracking history",
  ],
};

const validGeminiContent = {
  missingOrWeakEvidence: ["Proof of signature on delivery"],
  recommendedEvidenceChecklist: ["Obtain signature confirmation from carrier"],
  recommendation: "gather_more_evidence",
  explanation: "Carrier tracking says delivered, but signature confirmation is missing.",
  confidence: "medium",
  confidenceExplanation: "Tracking is present, but physical delivery confirmation is unverified.",
  claimEvidenceMapping: [
    {
      customerClaim: "The package was not received.",
      evidenceStatus: "missing",
      details: "Carrier signature proof has not been provided by merchant.",
    },
  ],
  draftResponse:
    "Dear Dispute Team,\n\nWe are responding to the non-receipt claim for order ORD-22014. Tracking records indicate shipment, and we are compiling delivery confirmation.\n\nSincerely,\nMerchant Operations",
  missingEvidenceImpact:
    "Without carrier signature confirmation, dispute processors typically rule in favor of the cardholder.",
  sellerReviewRequired: true,
};

describe("gemini-dispute-analysis", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
    delete process.env.AI_PROVIDER;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  test("throws gemini_not_configured when GEMINI_API_KEY is missing", async () => {
    await assert.rejects(
      async () => {
        await generateGeminiDisputeAnalysis(sampleDispute);
      },
      (err: unknown) => {
        assert(err instanceof GeminiAnalysisError);
        assert.equal(err.code, "gemini_not_configured");
        assert.equal(err.statusCode, 503);
        return true;
      },
    );
  });

  test("successfully analyzes dispute with valid Gemini JSON output", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key-12345";
    process.env.GEMINI_MODEL = "gemini-2.5-flash";

    let capturedUrl = "";
    let capturedBody: any = null;

    const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedBody = JSON.parse(String(init?.body));

      const payload = {
        candidates: [
          {
            content: {
              parts: [{ text: JSON.stringify(validGeminiContent) }],
              role: "model",
            },
            finishReason: "STOP",
          },
        ],
      };

      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const result = await generateGeminiDisputeAnalysis(sampleDispute, mockFetch);

    assert.equal(result.isFallback, false);
    assert.equal(result.provider, "gemini");
    assert.equal(result.analysis.sellerReviewRequired, true);
    assert.equal(result.analysis.recommendation, "GATHER_MORE_EVIDENCE");
    assert.equal(result.analysis.explanation, validGeminiContent.explanation);
    assert.equal(result.analysis.draftResponse, validGeminiContent.draftResponse);
    assert.equal(result.analysis.claimEvidenceMapping.length, 1);
    assert(capturedUrl.includes(`${GEMINI_BASE_URL}/models/gemini-2.5-flash:generateContent`));
    assert(capturedUrl.includes("key=test-gemini-key-12345"));
    assert.equal(capturedBody?.generationConfig?.response_mime_type, "application/json");
  });

  test("uses default model gemini-2.5-flash when GEMINI_MODEL is not set", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    let capturedUrl = "";

    const mockFetch = (async (url: string | URL | Request) => {
      capturedUrl = String(url);
      const payload = {
        candidates: [
          {
            content: {
              parts: [{ text: JSON.stringify(validGeminiContent) }],
              role: "model",
            },
          },
        ],
      };
      return new Response(JSON.stringify(payload), { status: 200 });
    }) as unknown as typeof fetch;

    await generateGeminiDisputeAnalysis(sampleDispute, mockFetch);
    assert(capturedUrl.includes(`/models/${DEFAULT_GEMINI_MODEL}:generateContent`));
  });

  test("falls back gracefully on HTTP 400 authentication failure", async () => {
    process.env.GEMINI_API_KEY = "invalid-key";

    const mockFetch = (async () => {
      return new Response(
        JSON.stringify({
          error: {
            code: 400,
            message: "API key not valid. Please pass a valid API key.",
            status: "INVALID_ARGUMENT",
          },
        }),
        { status: 400 },
      );
    }) as unknown as typeof fetch;

    const result = await generateGeminiDisputeAnalysis(sampleDispute, mockFetch);

    assert.equal(result.isFallback, true);
    assert.equal(result.provider, "rules_based_fallback");
    assert(result.fallbackReason?.includes("authentication failed"));
    assert(result.analysis.confidenceExplanation.includes("Rules-based"));
    // Validate schema compliance
    const parsed = AnalyzeDemoDisputeResponse.shape.analysis.safeParse(result.analysis);
    assert.equal(parsed.success, true);
  });

  test("falls back gracefully on HTTP 429 quota exhaustion (RESOURCE_EXHAUSTED)", async () => {
    process.env.GEMINI_API_KEY = "valid-key-out-of-quota";

    const mockFetch = (async () => {
      return new Response(
        JSON.stringify({
          error: {
            code: 429,
            message: "Resource has been exhausted (e.g. check quota).",
            status: "RESOURCE_EXHAUSTED",
          },
        }),
        { status: 429 },
      );
    }) as unknown as typeof fetch;

    const result = await generateGeminiDisputeAnalysis(sampleDispute, mockFetch);

    assert.equal(result.isFallback, true);
    assert.equal(result.provider, "rules_based_fallback");
    assert(result.fallbackReason?.includes("quota or rate limit"));
    assert(result.analysis.confidenceExplanation.includes("Rules-based"));
  });

  test("falls back gracefully on HTTP 403 billing or permission restriction", async () => {
    process.env.GEMINI_API_KEY = "key-no-billing";

    const mockFetch = (async () => {
      return new Response(
        JSON.stringify({
          error: {
            code: 403,
            message: "Billing has not been enabled for this project.",
            status: "PERMISSION_DENIED",
          },
        }),
        { status: 403 },
      );
    }) as unknown as typeof fetch;

    const result = await generateGeminiDisputeAnalysis(sampleDispute, mockFetch);

    assert.equal(result.isFallback, true);
    assert.equal(result.provider, "rules_based_fallback");
    assert(result.fallbackReason?.includes("billing or permission"));
    assert(result.analysis.confidenceExplanation.includes("Rules-based"));
  });

  test("falls back gracefully on network timeout", async () => {
    process.env.GEMINI_API_KEY = "test-key";

    const mockFetch = (async () => {
      const err = new Error("The operation was aborted");
      err.name = "TimeoutError";
      throw err;
    }) as unknown as typeof fetch;

    const result = await generateGeminiDisputeAnalysis(sampleDispute, mockFetch);

    assert.equal(result.isFallback, true);
    assert.equal(result.provider, "rules_based_fallback");
    assert.equal(result.fallbackReason, "Gemini request timed out");
  });

  test("falls back gracefully when response content is malformed or invalid JSON", async () => {
    process.env.GEMINI_API_KEY = "test-key";

    const mockFetch = (async () => {
      const payload = {
        candidates: [
          {
            content: {
              parts: [{ text: "Not valid JSON output from model" }],
            },
          },
        ],
      };
      return new Response(JSON.stringify(payload), { status: 200 });
    }) as unknown as typeof fetch;

    const result = await generateGeminiDisputeAnalysis(sampleDispute, mockFetch);

    assert.equal(result.isFallback, true);
    assert.equal(result.provider, "rules_based_fallback");
    assert(result.fallbackReason?.includes("Non-JSON"));
  });

  test("rules-based analysis produces valid schema for various dispute reasons", () => {
    const reasons = [
      { reason: "Item not received", status: "needs_response" },
      { reason: "Unauthorized transaction", status: "under_review" },
      { reason: "Significantly not as described", status: "needs_response" },
      { reason: "Damaged during transit", status: "resolved" },
    ];

    for (const item of reasons) {
      const dispute = { ...sampleDispute, ...item };
      const analysis = generateRulesBasedAnalysis(dispute, "Unit test check");
      const validation = AnalyzeDemoDisputeResponse.shape.analysis.safeParse(analysis);
      assert.equal(validation.success, true, `Validation failed for ${item.reason}`);
      assert(analysis.confidenceExplanation.includes("Unit test check"));
      assert(["CONTEST", "CONSIDER_ACCEPTING", "GATHER_MORE_EVIDENCE", "CONTEST_WITH_CAUTION", "contest", "refund_for_seller_review", "gather_more_evidence"].includes(analysis.recommendation));
      assert(["low", "medium", "high", "LOW", "MEDIUM", "HIGH"].includes(analysis.confidence ?? ""));
    }
  });

  test("never claims fallback output came from Gemini", async () => {
    process.env.GEMINI_API_KEY = "test-key";

    const mockFetch = (async () => {
      return new Response(JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED" } }), {
        status: 429,
      });
    }) as unknown as typeof fetch;

    const result = await generateGeminiDisputeAnalysis(sampleDispute, mockFetch);

    assert.notEqual(result.provider, "gemini");
    assert.equal(result.isFallback, true);
    assert.notEqual(result.fallbackReason, undefined);
    assert(result.analysis.confidenceExplanation.includes("Rules-based"));
  });

  test("getActiveAIProvider respects AI_PROVIDER and falls back to grok when gemini key is missing", () => {
    // Explicit gemini
    process.env.AI_PROVIDER = "gemini";
    assert.equal(getActiveAIProvider(), "gemini");

    // Explicit grok
    process.env.AI_PROVIDER = "grok";
    assert.equal(getActiveAIProvider(), "grok");

    // Auto with GEMINI_API_KEY
    process.env.AI_PROVIDER = "auto";
    process.env.GEMINI_API_KEY = "test-gemini-key";
    assert.equal(getActiveAIProvider(), "gemini");

    // Auto without GEMINI_API_KEY
    delete process.env.GEMINI_API_KEY;
    assert.equal(getActiveAIProvider(), "grok");
  });

  test("evidence-aware rules analysis properly distinguishes no evidence, image attachments, and extracted text", () => {
    // 1. No evidence
    const noEvidenceResult = generateRulesBasedAnalysis({
      ...sampleDispute,
      evidenceItems: [],
    });
    assert.equal(noEvidenceResult.sellerReviewRequired, true);
    assert.equal(noEvidenceResult.claimEvidenceMapping.length, 1);
    assert.equal(noEvidenceResult.claimEvidenceMapping[0].evidenceStatus, "missing");
    assert(noEvidenceResult.draftResponse.includes("No supporting documentation has been attached"));
    assert(noEvidenceResult.missingEvidenceImpact.includes("Crucial"));

    // 2. Image attachment only
    const imageEvidenceResult = generateRulesBasedAnalysis({
      ...sampleDispute,
      evidenceItems: [
        {
          id: "ev_1",
          disputeId: sampleDispute.id,
          originalFilename: "box_photo.png",
          sanitizedFilename: "box_photo.png",
          mimeType: "image/png",
          fileSizeBytes: 1024,
          uploadedAt: new Date().toISOString(),
          extractedText: null,
          extractionStatus: "image_attachment",
        },
      ],
    });
    assert.equal(imageEvidenceResult.sellerReviewRequired, true);
    assert.equal(imageEvidenceResult.claimEvidenceMapping[0].evidenceStatus, "unverified");
    assert(imageEvidenceResult.claimEvidenceMapping[0].details.includes("visual or scanned"));
    assert(imageEvidenceResult.draftResponse.includes("box_photo.png"));

    // 3. Extracted text evidence
    const textEvidenceResult = generateRulesBasedAnalysis({
      ...sampleDispute,
      evidenceItems: [
        {
          id: "ev_2",
          disputeId: sampleDispute.id,
          originalFilename: "ups_tracking.txt",
          sanitizedFilename: "ups_tracking.txt",
          mimeType: "text/plain",
          fileSizeBytes: 512,
          uploadedAt: new Date().toISOString(),
          extractedText: "Delivered to front door on March 4th. Tracking #1Z9999999999999999.",
          extractionStatus: "extracted",
        },
      ],
    });
    assert.equal(textEvidenceResult.sellerReviewRequired, true);
    assert.equal(textEvidenceResult.recommendation, "CONTEST");
    assert.equal(textEvidenceResult.claimEvidenceMapping[0].evidenceStatus, "supporting");
    assert(textEvidenceResult.claimEvidenceMapping[0].details.includes("Verified text"));
    assert(textEvidenceResult.draftResponse.includes("ups_tracking.txt"));
    assert(textEvidenceResult.missingEvidenceImpact.includes("Extracted tracking records are on file"));
  });

  test("generateGeminiDisputeAnalysis includes uploaded evidence in prompt payload", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    let capturedBody: any = null;

    const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body));
      const payload = {
        candidates: [
          {
            content: {
              parts: [{ text: JSON.stringify(validGeminiContent) }],
              role: "model",
            },
          },
        ],
      };
      return new Response(JSON.stringify(payload), { status: 200 });
    }) as unknown as typeof fetch;

    const disputeWithEvidence = {
      ...sampleDispute,
      evidenceItems: [
        {
          id: "ev_99",
          disputeId: sampleDispute.id,
          originalFilename: "shipping_label.pdf",
          sanitizedFilename: "shipping_label.pdf",
          mimeType: "application/pdf",
          fileSizeBytes: 2048,
          uploadedAt: new Date().toISOString(),
          extractedText: "Shipped via FedEx Express #987654321",
          extractionStatus: "extracted" as const,
        },
      ],
    };

    await generateGeminiDisputeAnalysis(disputeWithEvidence, mockFetch);

    const userText = capturedBody?.contents?.[0]?.parts?.[0]?.text;
    assert(userText);
    const parsedUserObj = JSON.parse(userText);
    assert(Array.isArray(parsedUserObj.case_data.uploaded_evidence_files));
    assert.equal(parsedUserObj.case_data.uploaded_evidence_files[0].filename, "shipping_label.pdf");
    assert.equal(parsedUserObj.case_data.uploaded_evidence_files[0].extraction_status, "extracted");
    assert.equal(parsedUserObj.case_data.uploaded_evidence_files[0].extracted_text, "Shipped via FedEx Express #987654321");
  });
});
