import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  humanizePayPalReason,
  getPayPalEvidenceChecklist,
  normalizePayPalStatus,
  normalizePayPalDisputeRecordToDispute,
  normalizePayPalSummaryToDispute,
  registerTestPayPalDispute,
  clearTestPayPalDisputes,
  getPayPalDispute,
} from "./paypal-client";
import { resolveDispute, listUnifiedDisputes } from "./dispute-resolver";
import { addEvidence, getEvidenceByDisputeId, clearAllEvidence } from "./evidence-store";
import {
  generateGeminiDisputeAnalysis,
  generateRulesBasedAnalysis,
} from "./gemini-dispute-analysis";
import type { Dispute } from "@workspace/api-zod";

describe("PayPal Sandbox disputes normalization and resolver", () => {
  beforeEach(() => {
    clearTestPayPalDisputes();
    clearAllEvidence();
  });

  it("normalizes PayPal reason codes to clear human descriptions", () => {
    assert.equal(
      humanizePayPalReason("MERCHANDISE_OR_SERVICE_NOT_RECEIVED"),
      "Item not received",
    );
    assert.equal(
      humanizePayPalReason("UNAUTHORISED"),
      "Unauthorized transaction",
    );
    assert.equal(
      humanizePayPalReason("MERCHANDISE_OR_SERVICE_NOT_AS_DESCRIBED"),
      "Significantly not as described",
    );
    assert.equal(
      humanizePayPalReason("CREDIT_NOT_PROCESSED"),
      "Credit or refund not processed",
    );
  });

  it("normalizes PayPal status to unified dispute statuses", () => {
    assert.equal(normalizePayPalStatus("WAITING_FOR_SELLER_RESPONSE"), "needs_response");
    assert.equal(normalizePayPalStatus("REQUIRED_ACTION"), "needs_response");
    assert.equal(normalizePayPalStatus("OPEN"), "needs_response");
    assert.equal(normalizePayPalStatus("UNDER_REVIEW"), "under_review");
    assert.equal(normalizePayPalStatus("WAITING_FOR_BUYER_RESPONSE"), "under_review");
    assert.equal(normalizePayPalStatus("RESOLVED"), "resolved");
    assert.equal(normalizePayPalStatus("CLOSED"), "resolved");
  });

  it("generates context-appropriate evidence checklists for PayPal dispute reasons", () => {
    const inrChecklist = getPayPalEvidenceChecklist("MERCHANDISE_OR_SERVICE_NOT_RECEIVED");
    assert.ok(inrChecklist.some((item) => item.toLowerCase().includes("tracking")));
    assert.ok(inrChecklist.some((item) => item.toLowerCase().includes("delivery")));

    const unauthChecklist = getPayPalEvidenceChecklist("UNAUTHORISED");
    assert.ok(unauthChecklist.some((item) => item.toLowerCase().includes("ip")));

    const snadChecklist = getPayPalEvidenceChecklist("MERCHANDISE_OR_SERVICE_NOT_AS_DESCRIBED");
    assert.ok(snadChecklist.some((item) => item.toLowerCase().includes("listing") || item.toLowerCase().includes("photos")));
  });

  it("normalizes full PayPal API dispute payload into a Dispute object", () => {
    const rawPayPalPayload = {
      dispute_id: "PP-D-987654",
      create_time: "2026-10-25T14:30:00.000Z",
      disputed_amount: {
        currency_code: "USD",
        value: "149.99",
      },
      status: "WAITING_FOR_SELLER_RESPONSE",
      dispute_state: "REQUIRED_ACTION",
      dispute_life_cycle_stage: "CHARGEBACK",
      dispute_channel: "INTERNAL",
      reason: "MERCHANDISE_OR_SERVICE_NOT_RECEIVED",
      seller_response_due_date: "2026-11-08T23:59:59.000Z",
      messages: [
        {
          posted_by: "BUYER",
          time_posted: "2026-10-25T14:30:00.000Z",
          content: "I paid two weeks ago and haven't received my package or tracking info.",
        },
      ],
      disputed_transactions: [
        {
          buyer_transaction_id: "TX-BUYER-111",
          seller_transaction_id: "TX-SELLER-222",
          gross_amount: {
            currency_code: "USD",
            value: "149.99",
          },
          buyer: {
            name: "Robin Sterling",
          },
          items: [
            {
              item_name: "Noise-cancelling Wireless Headphones",
              item_description: "Matte black over-ear ANC headphones",
            },
          ],
        },
      ],
    };

    const dispute = normalizePayPalDisputeRecordToDispute(rawPayPalPayload);

    assert.equal(dispute.id, "PP-D-987654");
    assert.equal(dispute.source, "paypal_sandbox");
    assert.equal(dispute.isSimulated, false);
    assert.equal(dispute.customerName, "Robin Sterling");
    assert.equal(dispute.orderId, "TX-SELLER-222");
    assert.equal(dispute.amount, 149.99);
    assert.equal(dispute.currency, "USD");
    assert.equal(dispute.reason, "Item not received");
    assert.equal(dispute.status, "needs_response");
    assert.equal(dispute.lifecycleStage, "CHARGEBACK");
    assert.equal(dispute.channel, "INTERNAL");
    assert.equal(dispute.buyerTransactionId, "TX-BUYER-111");
    assert.equal(dispute.orderDescription, "Noise-cancelling Wireless Headphones");
    assert.equal(
      dispute.customerMessage,
      "I paid two weeks ago and haven't received my package or tracking info.",
    );
    assert.ok(dispute.evidenceChecklist.length > 0);
  });

  it("normalizes PayPal summary items to full Dispute objects", () => {
    const summary = {
      id: "PP-D-554433",
      status: "UNDER_REVIEW",
      reason: "UNAUTHORISED",
      amount: "79.00",
      currencyCode: "EUR",
      createdAt: new Date("2026-10-20"),
      updatedAt: new Date("2026-10-21"),
      responseDeadline: new Date("2026-11-01"),
      lifecycleStage: "INQUIRY",
      channel: "EXTERNAL",
      isSimulated: false,
    };

    const dispute = normalizePayPalSummaryToDispute(summary);

    assert.equal(dispute.id, "PP-D-554433");
    assert.equal(dispute.source, "paypal_sandbox");
    assert.equal(dispute.isSimulated, false);
    assert.equal(dispute.amount, 79.0);
    assert.equal(dispute.currency, "EUR");
    assert.equal(dispute.reason, "Unauthorized transaction");
    assert.equal(dispute.status, "under_review");
  });

  it("resolves disputes from both local demo cases and registered PayPal Sandbox disputes", async () => {
    // 1. Resolve local demo dispute
    const demoDispute = await resolveDispute("DD-4108");
    assert.ok(demoDispute);
    assert.equal(demoDispute?.id, "DD-4108");
    assert.equal(demoDispute?.source, "simulated_demo");
    assert.equal(demoDispute?.isSimulated, true);

    // 2. Register and resolve a test PayPal Sandbox dispute
    const mockPayPalDispute: Dispute = {
      id: "PP-D-TEST-100",
      orderId: "TX-PAYPAL-999",
      customerName: "Morgan Reed",
      amount: 199.5,
      currency: "USD",
      reason: "Item not received",
      responseDeadline: new Date(Date.now() + 5 * 86400000),
      status: "needs_response",
      resolution: null,
      recommendedAction: "Provide carrier tracking link.",
      actionDisclaimer: "PayPal Sandbox record.",
      openedAt: new Date(),
      orderDescription: "Ergonomic keyboard",
      customerMessage: "Package never arrived.",
      evidenceChecklist: ["Tracking number", "Proof of delivery"],
      source: "paypal_sandbox",
      isSimulated: false,
      lifecycleStage: "INQUIRY",
      channel: "INTERNAL",
      disputeState: "REQUIRED_ACTION",
      buyerTransactionId: "TX-BUYER-888",
    };
    registerTestPayPalDispute(mockPayPalDispute);

    const resolvedPayPal = await resolveDispute("PP-D-TEST-100");
    assert.ok(resolvedPayPal);
    assert.equal(resolvedPayPal?.id, "PP-D-TEST-100");
    assert.equal(resolvedPayPal?.source, "paypal_sandbox");
    assert.equal(resolvedPayPal?.isSimulated, false);

    // 3. Unknown ID returns null
    const unknown = await resolveDispute("NON-EXISTENT-9999");
    assert.equal(unknown, null);
  });

  it("lists unified disputes filtered by source", async () => {
    const mockPayPalDispute: Dispute = {
      id: "PP-D-LIVE-1",
      orderId: "TX-1",
      customerName: "Alice",
      amount: 50,
      currency: "USD",
      reason: "Item not received",
      responseDeadline: new Date(),
      status: "needs_response",
      resolution: null,
      recommendedAction: "Check tracking",
      actionDisclaimer: "Sandbox",
      openedAt: new Date(),
      orderDescription: "Item",
      customerMessage: "Not received",
      evidenceChecklist: [],
      source: "paypal_sandbox",
      isSimulated: false,
      lifecycleStage: null,
      channel: null,
      disputeState: null,
      buyerTransactionId: null,
    };
    registerTestPayPalDispute(mockPayPalDispute);

    // Filter "demo"
    const demoOnly = await listUnifiedDisputes("demo");
    assert.ok(demoOnly.length >= 3);
    assert.ok(demoOnly.every((d) => d.source === "simulated_demo"));

    // Filter "sandbox"
    const sandboxOnly = await listUnifiedDisputes("sandbox");
    assert.ok(sandboxOnly.some((d) => d.id === "PP-D-LIVE-1"));
    assert.ok(sandboxOnly.every((d) => d.source === "paypal_sandbox"));

    // Filter "all"
    const all = await listUnifiedDisputes("all");
    assert.ok(all.some((d) => d.source === "paypal_sandbox"));
    assert.ok(all.some((d) => d.source === "simulated_demo"));
  });

  it("supports evidence upload and association with a PayPal Sandbox dispute ID", () => {
    const paypalDisputeId = "PP-D-EVIDENCE-TEST";
    const uploaded = addEvidence(
      paypalDisputeId,
      "delivery_confirmation.txt",
      Buffer.from("FedEx Tracking #999888777: Signed and delivered at front porch on Oct 26."),
      "text/plain",
    );

    assert.equal(uploaded.disputeId, paypalDisputeId);
    assert.equal(uploaded.originalFilename, "delivery_confirmation.txt");
    assert.equal(uploaded.extractionStatus, "extracted");
    assert.ok(uploaded.extractedText?.includes("FedEx Tracking #999888777"));

    const items = getEvidenceByDisputeId(paypalDisputeId);
    assert.equal(items.length, 1);
    assert.equal(items[0].id, uploaded.id);
  });

  it("analyzes a PayPal Sandbox dispute with uploaded evidence using AI analysis engine", () => {
    const paypalDisputeId = "PP-D-ANALYSIS-TEST";
    const evidenceItem = addEvidence(
      paypalDisputeId,
      "tracking_record.txt",
      Buffer.from("Tracking #777666555 shows delivered to customer address on Oct 24."),
      "text/plain",
    );

    const mockPayPalDisputeWithEvidence = {
      id: paypalDisputeId,
      orderId: "ORD-PP-444",
      customerName: "Casey Novak",
      amount: 110,
      currency: "USD",
      reason: "Item not received",
      responseDeadline: new Date(Date.now() + 3 * 86400000),
      status: "needs_response" as const,
      orderDescription: "Smart Home Sensor Hub",
      customerMessage: "Package was not delivered.",
      evidenceChecklist: ["Carrier tracking", "Proof of delivery"],
      evidenceItems: [evidenceItem],
    };

    const analysis = generateRulesBasedAnalysis(
      mockPayPalDisputeWithEvidence,
      "PayPal Sandbox test verification",
    );

    assert.ok(analysis);
    assert.equal(analysis.sellerReviewRequired, true);
    assert.ok(analysis.draftResponse.length > 0);
    assert.ok(analysis.claimEvidenceMapping.length > 0);
    assert.ok(analysis.missingEvidenceImpact.length > 0);
    assert.equal(analysis.recommendation, "CONTEST");
  });
});
