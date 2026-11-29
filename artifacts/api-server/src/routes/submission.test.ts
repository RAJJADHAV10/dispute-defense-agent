import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { postStructuredEvidenceHandler } from "./evidence";
import { submitDefenseHandler, getSubmissionHandler } from "./disputes";
import { getDashboardSummaryHandler } from "./demo";
import { clearAllEvidence } from "../lib/evidence-store";
import { clearDisputeSubmissions } from "../lib/paypal-client";
import { demoDisputes } from "../lib/demo-disputes";

function invokeHandler(
  handler: (req: any, res: any) => void | Promise<void>,
  options: { params?: Record<string, string>; body?: any; query?: Record<string, string> } = {},
): Promise<{ statusCode: number; json: any }> {
  return new Promise((resolve) => {
    let statusCode = 200;
    const req = {
      params: options.params ?? {},
      body: options.body ?? {},
      query: options.query ?? {},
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

describe("Structured Evidence & Seller Defense Submission integration tests", () => {
  beforeEach(() => {
    clearAllEvidence();
    clearDisputeSubmissions();
  });

  describe("Structured Evidence Entry", () => {
    test("successfully records seller-reported shipping tracking evidence", async () => {
      const { statusCode, json } = await invokeHandler(postStructuredEvidenceHandler, {
        params: { id: "DD-4108" },
        body: {
          evidenceType: "tracking_info",
          title: "UPS Signature Tracking Receipt",
          details: "Delivered to recipient doorstep with UPS Ground signature J. DOE in postal code 94107.",
          carrierName: "UPS Ground",
          trackingNumber: "1Z9999999999999999",
          deliveryStatus: "DELIVERED",
          sourceCategory: "carrier_lookup",
        },
      });

      assert.equal(statusCode, 201);
      assert.equal(json.disputeId, "DD-4108");
      assert.equal(json.evidenceType, "tracking_info");
      assert.equal(json.carrierName, "UPS Ground");
      assert.equal(json.trackingNumber, "1Z9999999999999999");
      assert.equal(json.deliveryStatus, "DELIVERED");
      assert.equal(json.sourceCategory, "carrier_lookup");
      assert.equal(json.verificationStatus, "self_reported");
      assert.ok(json.extractedText.includes("Tracking Information Provided (Seller-Reported)"));
      assert.ok(json.extractedText.includes("Carrier: UPS Ground"));
      assert.ok(json.extractedText.includes("1Z9999999999999999"));
      assert.ok(json.extractedText.includes("DELIVERED"));
    });

    test("successfully records seller-provided order and customer message details", async () => {
      const { statusCode, json } = await invokeHandler(postStructuredEvidenceHandler, {
        params: { id: "DD-4108" },
        body: {
          evidenceType: "order_details",
          title: "Merchant OMS Order Fulfillment Record",
          details: "Order ORD-99120 fulfilled from warehouse. SKU-AUDIO-PRO dispatched with matching billing and shipping addresses.",
          sourceCategory: "store_record",
          orderDate: "2026-03-20",
        },
      });

      assert.equal(statusCode, 201);
      assert.equal(json.disputeId, "DD-4108");
      assert.equal(json.evidenceType, "order_details");
      assert.equal(json.sourceCategory, "store_record");
      assert.equal(json.verificationStatus, "self_reported");
      assert.ok(json.extractedText.includes("Store Fulfillment & Order Record"));
      assert.ok(json.extractedText.includes("SKU-AUDIO-PRO"));
    });

    test("rejects invalid evidence payload or missing title", async () => {
      const { statusCode, json } = await invokeHandler(postStructuredEvidenceHandler, {
        params: { id: "DD-4108" },
        body: {
          evidenceType: "invalid_type",
        },
      });

      assert.equal(statusCode, 400);
      assert.equal(json.code, "invalid_evidence_type");
    });
  });

  describe("Seller-Approved Defense Submission", () => {
    test("rejects submission when explicit seller confirmation is missing or false", async () => {
      const { statusCode, json } = await invokeHandler(submitDefenseHandler, {
        params: { id: "DD-4108" },
        body: {
          responseNotes: "This item was delivered with signature. Merchant refutes claim.",
          sellerConfirmed: false,
        },
      });

      assert.equal(statusCode, 400);
      assert.equal(json.code, "missing_confirmation");
      assert.ok(json.error.includes("confirmation"));
    });

    test("rejects submission if dispute response deadline has expired", async () => {
      // Find or verify an expired dispute (e.g. DD-4107 is expired in demoDisputes)
      const expiredDispute = demoDisputes.find((d) => new Date(d.responseDeadline).getTime() < Date.now());
      assert.ok(expiredDispute, "Expected at least one expired demo dispute");

      const { statusCode, json } = await invokeHandler(submitDefenseHandler, {
        params: { id: expiredDispute.id },
        body: {
          responseNotes: "Merchant defense response notes for expired dispute.",
          sellerConfirmed: true,
        },
      });

      assert.equal(statusCode, 400);
      assert.equal(json.code, "deadline_expired");
      assert.ok(json.error.includes("expired"));
    });

    test("records seller-approved defense for simulated demo dispute with audit receipt", async () => {
      const notes = "Merchant verified delivery via UPS 1Z9999999999999999 with customer signature.";
      const { statusCode, json } = await invokeHandler(submitDefenseHandler, {
        params: { id: "DD-4108" },
        body: {
          responseNotes: notes,
          sellerConfirmed: true,
          carrierName: "UPS Ground",
          trackingNumber: "1Z9999999999999999",
        },
      });

      assert.equal(statusCode, 200);
      assert.equal(json.disputeId, "DD-4108");
      assert.equal(json.status, "demo_recorded");
      assert.equal(json.sellerConfirmed, true);
      assert.equal(json.responseNotes, notes);
      assert.equal(json.carrierName, "UPS Ground");
      assert.equal(json.trackingNumber, "1Z9999999999999999");
      assert.ok(json.id.startsWith("sub_demo_"));
      assert.ok(json.submittedAt);
      assert.ok(json.paypalResponseDetails.includes("Demo dispute defense recorded locally"));
    });

    test("prevents duplicate defense submission for the same dispute", async () => {
      // First submission
      const first = await invokeHandler(submitDefenseHandler, {
        params: { id: "DD-4108" },
        body: {
          responseNotes: "First merchant defense submission statement.",
          sellerConfirmed: true,
        },
      });
      assert.equal(first.statusCode, 200);

      // Attempt duplicate submission
      const duplicate = await invokeHandler(submitDefenseHandler, {
        params: { id: "DD-4108" },
        body: {
          responseNotes: "Second attempt duplicate submission.",
          sellerConfirmed: true,
        },
      });

      assert.equal(duplicate.statusCode, 400);
      assert.equal(duplicate.json.code, "duplicate_submission");
      assert.ok(duplicate.json.error.includes("already been submitted"));
    });

    test("retrieves submission record via GET /disputes/:id/submission", async () => {
      // 1. Initial lookup -> no submission
      const initial = await invokeHandler(getSubmissionHandler, {
        params: { id: "DD-4108" },
      });
      assert.equal(initial.statusCode, 200);
      assert.equal(initial.json.hasSubmission, false);
      assert.equal(initial.json.submission, null);

      // 2. Submit defense
      await invokeHandler(submitDefenseHandler, {
        params: { id: "DD-4108" },
        body: {
          responseNotes: "Verified merchant defense notes for retrieval test.",
          sellerConfirmed: true,
        },
      });

      // 3. Subsequent lookup -> has submission
      const subsequent = await invokeHandler(getSubmissionHandler, {
        params: { id: "DD-4108" },
      });
      assert.equal(subsequent.statusCode, 200);
      assert.equal(subsequent.json.hasSubmission, true);
      assert.equal(subsequent.json.submission.disputeId, "DD-4108");
      assert.equal(subsequent.json.submission.status, "demo_recorded");
      assert.equal(subsequent.json.submission.sellerConfirmed, true);
    });
  });

  describe("Financial Dashboard Real Metrics", () => {
    test("calculates money at risk, money recovered, and time saved correctly", async () => {
      const { statusCode, json } = await invokeHandler(getDashboardSummaryHandler, {
        query: { source: "demo" },
      });

      assert.equal(statusCode, 200);
      assert.equal(json.hasData, true);
      assert.ok(json.moneyAtRisk > 0, "Money at risk should be greater than 0");
      assert.ok(json.moneyRecovered > 0, "Money recovered should reflect resolved merchant-won dispute DD-4106");
      assert.ok(json.timeSavedHours > 0, "Time saved hours should be computed");
      assert.equal(json.casesResolved, 1); // DD-4106 is resolved
      assert.ok(json.outcomeBreakdown);
      assert.equal(json.outcomeBreakdown.won, 1);
    });

    test("increments submissions count in dashboard after seller defense is submitted", async () => {
      const before = await invokeHandler(getDashboardSummaryHandler, {
        query: { source: "demo" },
      });
      assert.equal(before.json.submissionsCount, 0);

      // Submit defense
      await invokeHandler(submitDefenseHandler, {
        params: { id: "DD-4108" },
        body: {
          responseNotes: "Submitting defense to test dashboard metric update.",
          sellerConfirmed: true,
        },
      });

      const after = await invokeHandler(getDashboardSummaryHandler, {
        query: { source: "demo" },
      });
      assert.equal(after.json.submissionsCount, 1);
    });

    test("keeps simulated demo recovery and demo submissions separate from actual PayPal metrics in unified view", async () => {
      await invokeHandler(submitDefenseHandler, {
        params: { id: "DD-4108" },
        body: {
          responseNotes: "Demo submission for separation verification.",
          sellerConfirmed: true,
        },
      });

      const unified = await invokeHandler(getDashboardSummaryHandler, {
        query: { source: "all" },
      });

      assert.equal(unified.statusCode, 200);
      assert.equal(unified.json.moneyRecovered, 0);
      assert.ok(unified.json.simulatedMoneyRecovered > 0);
      assert.equal(unified.json.submissionsCount, 0);
      assert.equal(unified.json.demoSubmissionsCount, 1);
    });

    test("rejects submission with whitespace-only responseNotes", async () => {
      const { statusCode, json } = await invokeHandler(submitDefenseHandler, {
        params: { id: "DD-4108" },
        body: {
          responseNotes: "    ",
          sellerConfirmed: true,
        },
      });
      assert.equal(statusCode, 400);
      assert.equal(json.code, "invalid_evidence");
    });
  });
});
