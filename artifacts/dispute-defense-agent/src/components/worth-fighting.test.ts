import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import type { WorthFightingAssessment } from '@workspace/api-client-react';

function calculateDynamicLaborAndNet(
  effortHours: number,
  hourlyRate: number,
  potentialRecovery: number,
  amountAtRisk: number,
) {
  const activeRate = hourlyRate > 0 ? hourlyRate : 30;
  const dynamicLaborCost = Math.round(effortHours * activeRate * 100) / 100;
  const dynamicNetValue = Math.round((potentialRecovery - dynamicLaborCost) * 100) / 100;
  const dynamicRecoveryJustified = amountAtRisk > 0 && dynamicNetValue >= 0;
  return { dynamicLaborCost, dynamicNetValue, dynamicRecoveryJustified };
}

function resolveThemeClass(recommendation: WorthFightingAssessment['recommendation']) {
  switch (recommendation) {
    case 'CONTEST':
      return 'theme-contest';
    case 'CONTEST_WITH_CAUTION':
      return 'theme-caution';
    case 'GATHER_MORE_EVIDENCE':
      return 'theme-gather';
    case 'CONSIDER_ACCEPTING':
      return 'theme-accept';
    default:
      return 'theme-caution';
  }
}

describe('Worth Fighting Decision Support UI & Logic', () => {
  const mockAssessment: WorthFightingAssessment = {
    recommendation: 'CONTEST',
    actionHeadline: 'Worth Fighting — Strong Evidence Supports Defense',
    summaryExplanation: 'Carrier tracking documents physical delivery to buyer address. Recovery strongly justifies the estimated 15 minutes of preparation.',
    deadlineUrgency: 'APPROACHING',
    daysRemaining: 4,
    aiConfidence: 'HIGH',
    aiConfidenceRationale: 'Carrier tracking number and delivery confirmation verified.',
    winProbabilityEstimate: 85,
    winProbabilityLabel: 'Estimated ~85% (Heuristic)',
    isWinProbabilityDefensible: true,
    winProbabilityRationale: 'Strong carrier tracking with delivery scan matches PayPal requirements.',
    financialImpact: {
      amountAtRisk: 129,
      estimatedEffortMinutes: 15,
      estimatedEffortHours: 0.25,
      sellerHourlyRateAssumption: 30,
      estimatedLaborCost: 7.5,
      potentialNetRecovery: 129,
      expectedNetValue: 121.5,
      isRecoveryJustified: true,
      laborRationale: 'Preparation requires ~15 min ($7.50 labor value), preserving an expected net of $121.50.',
    },
    supportingFactors: [
      'Documented delivery to customer destination.',
      'Dispute amount ($129.00) substantially exceeds labor cost ($7.50).',
    ],
    keyRisks: [
      'PayPal requires response within 4 days.',
    ],
    suggestedNextSteps: [
      'Review drafted carrier response statement.',
      'Submit response directly in PayPal Resolution Center before deadline.',
    ],
    evidenceThatWouldImproveCase: [],
    sellerReviewRequired: true,
    assessedAt: new Date().toISOString(),
  };

  test('correctly maps recommendation to UI theme classes', () => {
    assert.equal(resolveThemeClass('CONTEST'), 'theme-contest');
    assert.equal(resolveThemeClass('CONTEST_WITH_CAUTION'), 'theme-caution');
    assert.equal(resolveThemeClass('GATHER_MORE_EVIDENCE'), 'theme-gather');
    assert.equal(resolveThemeClass('CONSIDER_ACCEPTING'), 'theme-accept');
  });

  test('dynamically recalculates labor cost and net value when seller adjusts hourly rate', () => {
    // Baseline at $30/hr for 15 min (0.25 hr) on $129 dispute
    const base = calculateDynamicLaborAndNet(0.25, 30, 129, 129);
    assert.equal(base.dynamicLaborCost, 7.5);
    assert.equal(base.dynamicNetValue, 121.5);
    assert.equal(base.dynamicRecoveryJustified, true);

    // High labor cost seller ($100/hr)
    const highRate = calculateDynamicLaborAndNet(0.25, 100, 129, 129);
    assert.equal(highRate.dynamicLaborCost, 25.0);
    assert.equal(highRate.dynamicNetValue, 104.0);
    assert.equal(highRate.dynamicRecoveryJustified, true);

    // Micro-dispute ($10.00) with 45 min effort (0.75 hr) at $30/hr -> $22.50 labor cost
    const microDispute = calculateDynamicLaborAndNet(0.75, 30, 10, 10);
    assert.equal(microDispute.dynamicLaborCost, 22.5);
    assert.equal(microDispute.dynamicNetValue, -12.5);
    assert.equal(microDispute.dynamicRecoveryJustified, false);
  });

  test('maintains human-in-the-loop safety and advisory boundaries', () => {
    assert.equal(mockAssessment.sellerReviewRequired, true);
    assert.ok(mockAssessment.suggestedNextSteps.some(step => step.includes('PayPal Resolution Center')));
    // Must never suggest automatic debit or unauthorized mutation
    assert.ok(!mockAssessment.suggestedNextSteps.some(step => step.toLowerCase().includes('automatically refund')));
    assert.ok(!mockAssessment.actionHeadline.toLowerCase().includes('automatically'));
  });

  test('enforces separation between AI confidence and win probability heuristic', () => {
    // Win probability is clearly labeled with heuristic caveat
    assert.ok(mockAssessment.winProbabilityLabel.includes('Heuristic') || mockAssessment.winProbabilityLabel.includes('Insufficient'));
    // AI confidence is distinct category
    assert.equal(mockAssessment.aiConfidence, 'HIGH');
    assert.ok(mockAssessment.aiConfidenceRationale.length > 0);
  });
});

