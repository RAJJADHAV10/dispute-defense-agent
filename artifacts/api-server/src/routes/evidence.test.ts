import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  getEvidenceHandler,
  postEvidenceHandler,
  deleteEvidenceHandler,
} from "./evidence";
import { analyzeDemoDisputeHandler } from "./dispute-analysis";
import { clearAllEvidence, MAX_FILE_SIZE_BYTES } from "../lib/evidence-store";

function invokeHandler(
  handler: (req: any, res: any) => void | Promise<void>,
  options: { params?: Record<string, string>; body?: any } = {},
): Promise<{ statusCode: number; json: any }> {
  return new Promise((resolve) => {
    let statusCode = 200;
    const req = {
      params: options.params ?? {},
      body: options.body ?? {},
      log: { error: () => {}, warn: () => {}, info: () => {} },
    };
    const res = {
      status(code: number) {
        statusCode = code;
        return res;
      },
      json(data: any) {
        resolve({ statusCode, json: data });
      },
    };
    handler(req, res);
  });
}

describe("evidence routes HTTP integration tests", () => {
  beforeEach(() => {
    clearAllEvidence();
  });

  test("GET /api/disputes/:id/evidence returns 404 for unknown dispute ID", async () => {
    const { statusCode, json } = await invokeHandler(getEvidenceHandler, {
      params: { id: "UNKNOWN-DISPUTE-9999" },
    });
    assert.equal(statusCode, 404);
    assert.equal(json.code, "dispute_not_found");
  });

  test("GET /api/disputes/DD-4108/evidence returns empty list initially", async () => {
    const { statusCode, json } = await invokeHandler(getEvidenceHandler, {
      params: { id: "DD-4108" },
    });
    assert.equal(statusCode, 200);
    assert.equal(json.disputeId, "DD-4108");
    assert.equal(json.totalFiles, 0);
    assert.deepEqual(json.evidence, []);
  });

  test("POST /api/disputes/DD-4108/evidence successfully uploads a text evidence file", async () => {
    const payload = {
      filename: "delivery_confirmation.txt",
      mimeType: "text/plain",
      content: "Package was handed directly to resident Taylor Morgan on Oct 20.",
    };

    const { statusCode, json: item } = await invokeHandler(postEvidenceHandler, {
      params: { id: "DD-4108" },
      body: payload,
    });

    assert.equal(statusCode, 201);
    assert(item.id.startsWith("ev_"));
    assert.equal(item.disputeId, "DD-4108");
    assert.equal(item.originalFilename, "delivery_confirmation.txt");
    assert.equal(item.mimeType, "text/plain");
    assert.equal(item.extractionStatus, "extracted");
    assert(item.extractedText.includes("Taylor Morgan"));

    // Verify it appears in GET
    const { statusCode: getStatus, json: getBody } = await invokeHandler(
      getEvidenceHandler,
      { params: { id: "DD-4108" } },
    );
    assert.equal(getStatus, 200);
    assert.equal(getBody.totalFiles, 1);
    assert.equal(getBody.evidence[0].id, item.id);
  });

  test("POST /api/disputes/DD-4108/evidence uploads base64 PNG and marks image_attachment", async () => {
    const pngMagicBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const payload = {
      filename: "signature_scan.png",
      mimeType: "image/png",
      contentBase64: pngMagicBase64,
    };

    const { statusCode, json: item } = await invokeHandler(postEvidenceHandler, {
      params: { id: "DD-4108" },
      body: payload,
    });

    assert.equal(statusCode, 201);
    assert.equal(item.mimeType, "image/png");
    assert.equal(item.extractionStatus, "image_attachment");
    assert.equal(item.extractedText, null);
  });

  test("POST rejects fake PDF where signature does not match", async () => {
    const payload = {
      filename: "fake_doc.pdf",
      mimeType: "application/pdf",
      contentBase64: Buffer.from("Just plain text masquerading as PDF").toString("base64"),
    };

    const { statusCode, json: body } = await invokeHandler(postEvidenceHandler, {
      params: { id: "DD-4108" },
      body: payload,
    });

    assert.equal(statusCode, 400);
    assert.equal(body.code, "invalid_file_signature");
  });

  test("POST rejects oversized files (> 5 MB)", async () => {
    const oversizeString = "x".repeat(MAX_FILE_SIZE_BYTES + 50);
    const payload = {
      filename: "too_large.txt",
      content: oversizeString,
    };

    const { statusCode, json: body } = await invokeHandler(postEvidenceHandler, {
      params: { id: "DD-4108" },
      body: payload,
    });

    assert.equal(statusCode, 413);
    assert.equal(body.code, "file_too_large");
  });

  test("POST rejects missing filename and empty content", async () => {
    const resNoFilename = await invokeHandler(postEvidenceHandler, {
      params: { id: "DD-4108" },
      body: { content: "Some content" },
    });
    assert.equal(resNoFilename.statusCode, 400);

    const resNoContent = await invokeHandler(postEvidenceHandler, {
      params: { id: "DD-4108" },
      body: { filename: "empty.txt" },
    });
    assert.equal(resNoContent.statusCode, 400);
  });

  test("DELETE /api/disputes/:id/evidence/:evidenceId successfully removes uploaded item", async () => {
    // 1. Upload item
    const { statusCode: uploadStatus, json: uploaded } = await invokeHandler(
      postEvidenceHandler,
      {
        params: { id: "DD-4108" },
        body: {
          filename: "temporary_note.txt",
          content: "Will be deleted",
        },
      },
    );
    assert.equal(uploadStatus, 201);

    // 2. Delete item
    const { statusCode: deleteStatus, json: deleteBody } = await invokeHandler(
      deleteEvidenceHandler,
      {
        params: { id: "DD-4108", evidenceId: uploaded.id },
      },
    );
    assert.equal(deleteStatus, 200);
    assert.equal(deleteBody.success, true);
    assert.equal(deleteBody.deletedId, uploaded.id);

    // 3. Verify it is gone
    const { json: listBody } = await invokeHandler(getEvidenceHandler, {
      params: { id: "DD-4108" },
    });
    assert.equal(listBody.totalFiles, 0);

    // 4. Deleting non-existent evidence returns 404
    const { statusCode: deleteAgainStatus } = await invokeHandler(
      deleteEvidenceHandler,
      {
        params: { id: "DD-4108", evidenceId: uploaded.id },
      },
    );
    assert.equal(deleteAgainStatus, 404);
  });

  test("POST /api/demo/disputes/:id/analyze reflects evidence in analysis response", async () => {
    const origFetch = globalThis.fetch;
    const origGeminiKey = process.env.GEMINI_API_KEY;
    const origProvider = process.env.AI_PROVIDER;

    try {
      process.env.AI_PROVIDER = "gemini";
      process.env.GEMINI_API_KEY = "test-mock-gemini-key";
      // Mock fetch to simulate fallback condition
      globalThis.fetch = (async () => {
        return new Response(
          JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED" } }),
          { status: 429 },
        );
      }) as unknown as typeof fetch;

      // 1. Initially without evidence
      const { statusCode: initialStatus, json: initialJson } = await invokeHandler(
        analyzeDemoDisputeHandler,
        { params: { id: "DD-4108" } },
      );
      assert.equal(initialStatus, 200);
      assert.deepEqual(initialJson.evidenceCurrentlyAvailable, []);
      assert(initialJson.evidenceAvailabilityNote.includes("No uploaded or verified evidence"));
      assert.equal(initialJson.analysis.sellerReviewRequired, true);
      assert.equal(initialJson.analysis.claimEvidenceMapping.length, 1);
      assert.equal(initialJson.analysis.claimEvidenceMapping[0].evidenceStatus, "missing");
      assert(initialJson.analysis.draftResponse.length > 50);

      // 2. Upload text evidence
      await invokeHandler(postEvidenceHandler, {
        params: { id: "DD-4108" },
        body: {
          filename: "delivery_receipt.txt",
          content: "Delivered to recipient doorstep with GPS confirmation.",
        },
      });

      // 3. Analyze again and verify evidence is reflected
      const { statusCode: withEvStatus, json: withEvJson } = await invokeHandler(
        analyzeDemoDisputeHandler,
        { params: { id: "DD-4108" } },
      );
      assert.equal(withEvStatus, 200);
      assert.deepEqual(withEvJson.evidenceCurrentlyAvailable, [
        "delivery_receipt.txt (extracted)",
      ]);
      assert(withEvJson.evidenceAvailabilityNote.includes("1 supporting evidence file(s) on record"));
      assert.equal(withEvJson.analysis.sellerReviewRequired, true);
      assert.equal(withEvJson.analysis.claimEvidenceMapping[0].evidenceStatus, "supporting");
      assert(withEvJson.analysis.draftResponse.includes("delivery_receipt.txt"));
      assert.ok(withEvJson.analysis.worthFighting, "worthFighting assessment must be present on analysis");
      assert.equal(withEvJson.analysis.worthFighting.sellerReviewRequired, true);
      assert.ok(withEvJson.analysis.worthFighting.actionHeadline.length > 0);
    } finally {
      globalThis.fetch = origFetch;
      if (origGeminiKey !== undefined) {
        process.env.GEMINI_API_KEY = origGeminiKey;
      } else {
        delete process.env.GEMINI_API_KEY;
      }
      if (origProvider !== undefined) {
        process.env.AI_PROVIDER = origProvider;
      } else {
        delete process.env.AI_PROVIDER;
      }
    }
  });
});
