import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  generateDisputeAnalysis,
  XAIAnalysisError,
  XAI_BASE_URL,
  DEFAULT_GROK_MODEL,
} from "./grok-dispute-analysis";

const sampleDispute = {
  id: "DD-4108",
  orderId: "ORD-22014",
  customerName: "Taylor Morgan",
  amount: 129,
  currency: "USD",
  reason: "Item not received",
  responseDeadline: new Date("2026-10-25T00:00:00.000Z"),
  status: "needs_response",
  orderDescription: "Sage linen weekend bag",
  customerMessage: "The package was not received.",
  evidenceChecklist: [
    "Order confirmation",
    "Carrier tracking history",
  ],
};

const validModelResponse = {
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

describe("grok-dispute-analysis", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.XAI_API_KEY;
    delete process.env.GROK_MODEL;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  test("throws xai_not_configured when XAI_API_KEY is missing", async () => {
    await assert.rejects(
      async () => {
        await generateDisputeAnalysis(sampleDispute);
      },
      (err: unknown) => {
        assert(err instanceof XAIAnalysisError);
        assert.equal(err.code, "xai_not_configured");
        assert.equal(err.statusCode, 503);
        return true;
      },
    );
  });

  test("successfully analyzes dispute with valid structured output", async () => {
    process.env.XAI_API_KEY = "xai-test-key-12345";
    process.env.GROK_MODEL = "grok-2";

    let capturedUrl = "";
    let capturedBody: any = null;
    let capturedAuth = "";

    const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedAuth = (init?.headers as Record<string, string>)?.["Authorization"] || "";
      capturedBody = JSON.parse(String(init?.body));

      return new Response(
        JSON.stringify({
          id: "chatcmpl-test",
          object: "chat.completion",
          created: 1234567890,
          model: "grok-2",
          choices: [
            {
              index: 0,
              message: {
                role: "assistant",
                content: JSON.stringify(validModelResponse),
              },
              finish_reason: "stop",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const result = await generateDisputeAnalysis(sampleDispute, mockFetch);

    assert.equal(capturedUrl, `${XAI_BASE_URL}/chat/completions`);
    assert.equal(capturedAuth, "Bearer xai-test-key-12345");
    assert.equal(capturedBody?.model, "grok-2");
    assert.equal(result.sellerReviewRequired, true);
    assert.equal(result.recommendation, "GATHER_MORE_EVIDENCE");
    assert.equal(result.explanation, validModelResponse.explanation);
    assert.equal(result.draftResponse, validModelResponse.draftResponse);
    assert.equal(result.claimEvidenceMapping.length, 1);
  });

  test("uses default model grok-2 when GROK_MODEL is not set", async () => {
    process.env.XAI_API_KEY = "xai-test-key-12345";

    let capturedBody: any = null;

    const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify(validModelResponse),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    await generateDisputeAnalysis(sampleDispute, mockFetch);
    assert.equal(capturedBody?.model, DEFAULT_GROK_MODEL);
  });

  test("throws xai_authentication_failed on HTTP 401", async () => {
    process.env.XAI_API_KEY = "xai-invalid-key";

    const mockFetch = (async () => {
      return new Response(
        JSON.stringify({ error: { message: "Invalid API key" } }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    await assert.rejects(
      async () => {
        await generateDisputeAnalysis(sampleDispute, mockFetch);
      },
      (err: unknown) => {
        assert(err instanceof XAIAnalysisError);
        assert.equal(err.code, "xai_authentication_failed");
        assert.equal(err.statusCode, 502);
        return true;
      },
    );
  });

  test("throws xai_quota_exceeded on HTTP 403 when credits/balance is mentioned", async () => {
    process.env.XAI_API_KEY = "xai-valid-key";

    const mockFetch = (async () => {
      return new Response(
        JSON.stringify({ error: { message: "Your team has insufficient credits." } }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    await assert.rejects(
      async () => {
        await generateDisputeAnalysis(sampleDispute, mockFetch);
      },
      (err: unknown) => {
        assert(err instanceof XAIAnalysisError);
        assert.equal(err.code, "xai_quota_exceeded");
        assert.equal(err.statusCode, 503);
        return true;
      },
    );
  });

  test("throws xai_quota_exceeded on HTTP 402 Payment Required", async () => {
    process.env.XAI_API_KEY = "xai-valid-key";

    const mockFetch = (async () => {
      return new Response(
        JSON.stringify({ error: { message: "Payment required" } }),
        { status: 402, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    await assert.rejects(
      async () => {
        await generateDisputeAnalysis(sampleDispute, mockFetch);
      },
      (err: unknown) => {
        assert(err instanceof XAIAnalysisError);
        assert.equal(err.code, "xai_quota_exceeded");
        assert.equal(err.statusCode, 503);
        return true;
      },
    );
  });

  test("throws xai_rate_limited on HTTP 429 standard rate limit", async () => {
    process.env.XAI_API_KEY = "xai-valid-key";

    const mockFetch = (async () => {
      return new Response(
        JSON.stringify({ error: { message: "Rate limit exceeded" } }),
        { status: 429, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    await assert.rejects(
      async () => {
        await generateDisputeAnalysis(sampleDispute, mockFetch);
      },
      (err: unknown) => {
        assert(err instanceof XAIAnalysisError);
        assert.equal(err.code, "xai_rate_limited");
        assert.equal(err.statusCode, 503);
        return true;
      },
    );
  });

  test("throws xai_quota_exceeded on HTTP 429 with insufficient quota/credits", async () => {
    process.env.XAI_API_KEY = "xai-valid-key";

    const mockFetch = (async () => {
      return new Response(
        JSON.stringify({ error: { code: "insufficient_quota", message: "You exceeded your current quota" } }),
        { status: 429, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    await assert.rejects(
      async () => {
        await generateDisputeAnalysis(sampleDispute, mockFetch);
      },
      (err: unknown) => {
        assert(err instanceof XAIAnalysisError);
        assert.equal(err.code, "xai_quota_exceeded");
        assert.equal(err.statusCode, 503);
        return true;
      },
    );
  });

  test("throws invalid_xai_response when response content is not valid JSON", async () => {
    process.env.XAI_API_KEY = "xai-valid-key";

    const mockFetch = (async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "Not valid json at all",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    await assert.rejects(
      async () => {
        await generateDisputeAnalysis(sampleDispute, mockFetch);
      },
      (err: unknown) => {
        assert(err instanceof XAIAnalysisError);
        assert.equal(err.code, "invalid_xai_response");
        assert.equal(err.statusCode, 502);
        return true;
      },
    );
  });

  test("throws invalid_xai_response when JSON schema validation fails", async () => {
    process.env.XAI_API_KEY = "xai-valid-key";

    const mockFetch = (async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({ missingField: true }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    await assert.rejects(
      async () => {
        await generateDisputeAnalysis(sampleDispute, mockFetch);
      },
      (err: unknown) => {
        assert(err instanceof XAIAnalysisError);
        assert.equal(err.code, "invalid_xai_response");
        assert.equal(err.statusCode, 502);
        return true;
      },
    );
  });

  test("generateDisputeAnalysis includes uploaded evidence files in payload and verifies schema", async () => {
    process.env.XAI_API_KEY = "xai-valid-key";
    let capturedBody: any = null;

    const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify(validModelResponse),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const disputeWithEvidence = {
      ...sampleDispute,
      evidenceItems: [
        {
          id: "ev_101",
          disputeId: sampleDispute.id,
          originalFilename: "postal_receipt.pdf",
          sanitizedFilename: "postal_receipt.pdf",
          mimeType: "application/pdf",
          fileSizeBytes: 4096,
          uploadedAt: new Date().toISOString(),
          extractedText: "USPS Priority Mail delivered to recipient porch",
          extractionStatus: "extracted" as const,
        },
      ],
    };

    const result = await generateDisputeAnalysis(disputeWithEvidence, mockFetch);

    assert.equal(result.sellerReviewRequired, true);
    assert.equal(result.claimEvidenceMapping.length, 1);
    assert.equal(result.claimEvidenceMapping[0].evidenceStatus, "missing");
    assert(result.draftResponse.includes("ORD-22014"));

    const userMsg = capturedBody?.messages?.find((m: any) => m.role === "user");
    assert(userMsg);
    const parsedUserObj = JSON.parse(userMsg.content);
    assert(Array.isArray(parsedUserObj.case_data.uploaded_evidence_files));
    assert.equal(parsedUserObj.case_data.uploaded_evidence_files[0].filename, "postal_receipt.pdf");
    assert.equal(parsedUserObj.case_data.uploaded_evidence_files[0].extraction_status, "extracted");
    assert.equal(
      parsedUserObj.case_data.uploaded_evidence_files[0].extracted_text,
      "USPS Priority Mail delivered to recipient porch",
    );
  });
});
