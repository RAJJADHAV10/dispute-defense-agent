import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateWorthFighting,
  calculateDeadlineMetrics,
  calculateFinancialImpact,
  calculateWinProbability,
} from "./worth-fighting-engine";
import type { EvidenceItem } from "./evidence-store";

describe("Worth Fighting Decision Engine", () => {
  const baseNow = new Date("2026-11-01T12:00:00.000Z");

  describe("Deadline metrics calculation", () => {
    it("identifies expired deadlines correctly", () => {
      const past = new Date("2026-10-25T12:00:00.000Z");
      const { deadlineUrgency, daysRemaining } = calculateDeadlineMetrics(past, baseNow);
      assert.equal(deadlineUrgency, "EXPIRED");
      assert.ok(daysRemaining !== null && daysRemaining <= 0);
    });

    it("identifies urgent deadlines (< 3 days)", () => {
      const urgent = new Date("2026-11-03T10:00:00.000Z");
      const { deadlineUrgency, daysRemaining } = calculateDeadlineMetrics(urgent, baseNow);
      assert.equal(deadlineUrgency, "URGENT");
      assert.equal(daysRemaining, 2);
    });

    it("identifies approaching deadlines (3-7 days)", () => {
      const approaching = new Date("2026-11-06T12:00:00.000Z");
      const { deadlineUrgency, daysRemaining } = calculateDeadlineMetrics(approaching, baseNow);
      assert.equal(deadlineUrgency, "APPROACHING");
      assert.equal(daysRemaining, 5);
    });

    it("identifies ample deadlines (> 7 days)", () => {
      const ample = new Date("2026-11-15T12:00:00.000Z");
      const { deadlineUrgency, daysRemaining } = calculateDeadlineMetrics(ample, baseNow);
      assert.equal(deadlineUrgency, "AMPLE");
      assert.equal(daysRemaining, 14);
    });

    it("handles null or invalid deadline safely", () => {
      const resNull = calculateDeadlineMetrics(null);
      assert.equal(resNull.deadlineUrgency, "UNKNOWN");
      assert.equal(resNull.daysRemaining, null);

      const resInvalid = calculateDeadlineMetrics("invalid-date-string");
      assert.equal(resInvalid.deadlineUrgency, "UNKNOWN");
      assert.equal(resInvalid.daysRemaining, null);
    });
  });

  describe("Financial effort and recovery calculations", () => {
    it("calculates positive recovery justification for substantial dispute amounts", () => {
      const impact = calculateFinancialImpact(129, "USD", "HIGH", 30);
      assert.equal(impact.amountAtRisk, 129);
      assert.equal(impact.currency, "USD");
      assert.equal(impact.estimatedEffortHours, 0.25);
      assert.equal(impact.estimatedLaborCost, 7.5);
      assert.equal(impact.potentialNetRecovery, 129);
      assert.equal(impact.expectedNetValue, 121.5);
      assert.equal(impact.isRecoveryJustified, true);
      assert.ok(impact.financialRationale.includes("justifies contesting"));
    });

    it("identifies micro-disputes where labor costs exceed claim value", () => {
      // $10 dispute with LOW evidence requires 45 mins (0.75h) @ $30/hr = $22.50
      const impact = calculateFinancialImpact(10, "USD", "LOW", 30);
      assert.equal(impact.amountAtRisk, 10);
      assert.equal(impact.estimatedLaborCost, 22.5);
      assert.equal(impact.expectedNetValue, -12.5);
      assert.equal(impact.isRecoveryJustified, false);
      assert.ok(impact.financialRationale.includes("exceeds or nearly equals"));
    });

    it("handles custom seller hourly rate assumptions", () => {
      const impact = calculateFinancialImpact(200, "EUR", "MEDIUM", 50);
      assert.equal(impact.currency, "EUR");
      assert.equal(impact.sellerHourlyRateAssumption, 50);
      assert.equal(impact.estimatedEffortHours, 0.5);
      assert.equal(impact.estimatedLaborCost, 25.0);
      assert.equal(impact.expectedNetValue, 175.0);
    });

    it("handles zero and negative amounts without crashing or NaN", () => {
      const impactZero = calculateFinancialImpact(0, "USD", "LOW", 30);
      assert.equal(impactZero.amountAtRisk, 0);
      assert.equal(impactZero.isRecoveryJustified, false);

      const impactNeg = calculateFinancialImpact(-50, "USD", "LOW", 30);
      assert.equal(impactNeg.amountAtRisk, 0);
      assert.equal(impactNeg.isRecoveryJustified, false);
    });
  });

  describe("Separation of win probability and AI confidence", () => {
    it("returns 'Insufficient data to estimate' when zero evidence is uploaded", () => {
      const prob = calculateWinProbability("Item not received", "LOW", 0, 0, false, 0);
      assert.equal(prob.winProbabilityEstimate, null);
      assert.equal(prob.winProbabilityLabel, "Insufficient data to estimate");
      assert.equal(prob.isWinProbabilityDefensible, false);
      assert.ok(prob.winProbabilityRationale.includes("No verified seller evidence"));
    });

    it("produces high win probability for verified tracking in Item Not Received", () => {
      const prob = calculateWinProbability("Item not received", "HIGH", 1, 1, true, 0);
      assert.equal(prob.winProbabilityEstimate, 85);
      assert.equal(prob.winProbabilityLabel, "85% estimated");
      assert.equal(prob.isWinProbabilityDefensible, true);
      assert.ok(prob.winProbabilityRationale.includes("heuristic"));
      assert.ok(prob.winProbabilityRationale.includes("not a statistically calibrated prediction"));
    });

    it("produces low win probability when contradictory evidence is identified", () => {
      const prob = calculateWinProbability("Item not received", "LOW", 1, 0, false, 1);
      assert.equal(prob.winProbabilityEstimate, 15);
      assert.equal(prob.isWinProbabilityDefensible, true);
    });
  });

  describe("End-to-end Worth Fighting evaluation scenarios", () => {
    it("evaluates Case DD-4108 with verified tracking as WORTH FIGHTING (CONTEST)", () => {
      const sampleEvidence: EvidenceItem = {
        id: "ev_test_101",
        disputeId: "DD-4108",
        originalFilename: "fedex_tracking.txt",
        sanitizedFilename: "fedex_tracking.txt",
        mimeType: "text/plain",
        fileSizeBytes: 240,
        uploadedAt: new Date().toISOString(),
        extractionStatus: "extracted",
        extractedText: "FedEx Tracking #794829104821: Delivered to Taylor Morgan with signature.",
      };

      const result = evaluateWorthFighting({
        dispute: {
          id: "DD-4108",
          amount: 129,
          currency: "USD",
          reason: "Item not received",
          responseDeadline: new Date(baseNow.getTime() + 4 * 86400000), // 4 days remaining
          customerMessage: "The tracking page says delivered, but I have not received the package.",
          orderDescription: "Sage linen weekend bag",
        },
        analysis: {
          recommendation: "CONTEST",
          confidenceLevel: "HIGH",
          confidenceExplanation: "High confidence due to verified tracking and signature on file.",
          evidenceCompletenessScore: 85,
          claimEvidenceMapping: [
            {
              customerClaim: "I have not received the package.",
              evidenceStatus: "contradictory",
              details: "FedEx Ground tracking confirms direct recipient delivery.",
              sourceOrDocument: "fedex_tracking.txt",
            },
            {
              customerClaim: "Merchant fulfilled order ORD-22014.",
              evidenceStatus: "supporting",
              details: "Carrier tracking matches order details.",
              sourceOrDocument: "fedex_tracking.txt",
            },
          ],
        },
        evidenceItems: [sampleEvidence],
        options: { now: baseNow, sellerHourlyRate: 30 },
      });

      assert.equal(result.recommendation, "CONTEST");
      assert.ok(result.actionHeadline.includes("Worth Fighting"));
      assert.equal(result.aiConfidence, "HIGH");
      assert.equal(result.isWinProbabilityDefensible, true);
      assert.equal(result.winProbabilityEstimate, 85);
      assert.equal(result.financialImpact.isRecoveryJustified, true);
      assert.equal(result.financialImpact.expectedNetValue, 121.5);
      assert.equal(result.deadlineUrgency, "APPROACHING");
      assert.equal(result.daysRemaining, 4);
      assert.equal(result.sellerReviewRequired, true);
      assert.ok(result.supportingFactors.length >= 2);
      assert.ok(result.suggestedNextSteps.length >= 2);
    });

    it("evaluates a micro-dispute ($8.50) without evidence as CONSIDER ACCEPTING", () => {
      const result = evaluateWorthFighting({
        dispute: {
          id: "DD-MICRO-1",
          amount: 8.5,
          currency: "USD",
          reason: "Item not received",
          responseDeadline: new Date(baseNow.getTime() + 5 * 86400000),
          customerMessage: "Keychain never arrived.",
        },
        analysis: {
          recommendation: "CONSIDER_ACCEPTING",
          confidenceLevel: "MEDIUM",
          confidenceExplanation: "Low value item without tracking proof.",
          evidenceCompletenessScore: 10,
          claimEvidenceMapping: [
            {
              customerClaim: "Keychain never arrived.",
              evidenceStatus: "missing",
              details: "No delivery proof on record.",
            },
          ],
        },
        evidenceItems: [],
        options: { now: baseNow, sellerHourlyRate: 30 },
      });

      assert.equal(result.recommendation, "CONSIDER_ACCEPTING");
      assert.ok(result.actionHeadline.includes("Preparation effort exceeds"));
      assert.equal(result.financialImpact.isRecoveryJustified, false);
      assert.equal(result.winProbabilityEstimate, null);
      assert.equal(result.winProbabilityLabel, "Insufficient data to estimate");
      assert.equal(result.sellerReviewRequired, true);
    });

    it("evaluates a high-value dispute ($350) with zero evidence as GATHER MORE EVIDENCE", () => {
      const result = evaluateWorthFighting({
        dispute: {
          id: "DD-HIGHVAL-1",
          amount: 350,
          currency: "USD",
          reason: "Item not received",
          responseDeadline: new Date(baseNow.getTime() + 6 * 86400000),
          customerMessage: "Designer watch package was empty or missing.",
        },
        analysis: {
          recommendation: "GATHER_MORE_EVIDENCE",
          confidenceLevel: "MEDIUM",
          evidenceCompletenessScore: 15,
          claimEvidenceMapping: [],
        },
        evidenceItems: [],
        options: { now: baseNow },
      });

      assert.equal(result.recommendation, "GATHER_MORE_EVIDENCE");
      assert.ok(result.actionHeadline.includes("Gather Evidence"));
      assert.equal(result.financialImpact.isRecoveryJustified, true);
      assert.equal(result.winProbabilityEstimate, null);
      assert.equal(result.winProbabilityLabel, "Insufficient data to estimate");
      assert.ok(result.evidenceThatWouldImproveCase.length >= 1);
    });

    it("evaluates an expired dispute as CONSIDER ACCEPTING regardless of amount", () => {
      const result = evaluateWorthFighting({
        dispute: {
          id: "DD-EXPIRED-1",
          amount: 500,
          currency: "USD",
          reason: "Item not received",
          responseDeadline: new Date(baseNow.getTime() - 2 * 86400000), // Expired 2 days ago
        },
        analysis: {
          recommendation: "CONSIDER_ACCEPTING",
          confidenceLevel: "HIGH",
          evidenceCompletenessScore: 70,
        },
        evidenceItems: [],
        options: { now: baseNow },
      });

      assert.equal(result.recommendation, "CONSIDER_ACCEPTING");
      assert.equal(result.deadlineUrgency, "EXPIRED");
      assert.ok(result.actionHeadline.includes("Response deadline has expired"));
    });
  });
});
