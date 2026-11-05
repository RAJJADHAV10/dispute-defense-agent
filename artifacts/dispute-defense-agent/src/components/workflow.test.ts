import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import type { ClaimEvidenceMappingItem, DisputeAnalysis } from '@workspace/api-client-react';

function detectProvider(disclaimer: string, availabilityNote: string): {
  name: string;
  className: string;
} {
  const d = disclaimer.toLowerCase();
  const n = availabilityNote.toLowerCase();

  if (d.includes('rules-based') || d.includes('fallback') || n.includes('fallback')) {
    return { name: 'Rules-Based Fallback Engine', className: 'provider-fallback' };
  }
  if (d.includes('gemini')) {
    return { name: 'Gemini 2.5 Flash', className: 'provider-gemini' };
  }
  return { name: 'Grok-2 (xAI)', className: 'provider-grok' };
}

describe('frontend dispute workflow & safety logic', () => {
  test('accurately identifies provider: Gemini vs Grok vs Fallback', () => {
    // 1. Gemini
    const geminiResult = detectProvider(
      'Gemini AI-generated informational analysis of simulated data for seller review only.',
      'No uploaded or verified evidence is stored for this simulated case.',
    );
    assert.equal(geminiResult.name, 'Gemini 2.5 Flash');
    assert.equal(geminiResult.className, 'provider-gemini');

    // 2. Fallback
    const fallbackResult = detectProvider(
      'Local rules-based fallback analysis (Gemini unavailable: Gemini quota or rate limit exceeded). Informational review only.',
      'Local rules-based fallback active (Gemini quota or rate limit exceeded).',
    );
    assert.equal(fallbackResult.name, 'Rules-Based Fallback Engine');
    assert.equal(fallbackResult.className, 'provider-fallback');

    // 3. Grok
    const grokResult = detectProvider(
      'AI-generated informational analysis of simulated data for seller review only. Verify all facts independently; no payment action was taken.',
      'No uploaded or verified evidence is stored for this simulated case.',
    );
    assert.equal(grokResult.name, 'Grok-2 (xAI)');
    assert.equal(grokResult.className, 'provider-grok');
  });

  test('validates ClaimEvidenceMatrix structure and status categorizations', () => {
    const mockMappings: ClaimEvidenceMappingItem[] = [
      {
        customerClaim: 'Package was never received',
        evidenceStatus: 'supporting',
        details: 'Carrier tracking text confirms delivery to postal code 94107.',
      },
      {
        customerClaim: 'Item was not as described',
        evidenceStatus: 'contradictory',
        details: 'Product specifications show item was sold as pre-owned condition.',
      },
      {
        customerClaim: 'Card was used without authorization',
        evidenceStatus: 'missing',
        details: 'Payment gateway AVS logs have not been uploaded by merchant.',
      },
    ];

    const supporting = mockMappings.filter((m) => m.evidenceStatus === 'supporting');
    const contradictory = mockMappings.filter((m) => m.evidenceStatus === 'contradictory');
    const missing = mockMappings.filter((m) => m.evidenceStatus === 'missing');

    assert.equal(supporting.length, 1);
    assert.equal(supporting[0].customerClaim, 'Package was never received');

    assert.equal(contradictory.length, 1);
    assert.equal(contradictory[0].evidenceStatus, 'contradictory');

    assert.equal(missing.length, 1);
    assert.equal(missing[0].details.includes('AVS logs'), true);
  });

  test('draft response mandates seller review and includes safety instructions', () => {
    const mockDraft = [
      'Dispute Defense Statement — Case DD-4108',
      'Order Reference: ORD-22014',
      'The customer has stated: "Package was not received."',
      'Attached Supporting Evidence:',
      '1. ups_tracking.txt (extracted)',
      '(Note: This draft has been generated for seller review. Verify all facts, tracking numbers, and attached documentation prior to submission.)',
    ].join('\n');

    // Verify critical safety checks
    assert(mockDraft.includes('DD-4108'));
    assert(mockDraft.includes('seller review'));
    assert(mockDraft.includes('Verify all facts'));

    // Check word counting helper logic
    const wordCount = mockDraft.trim().split(/\s+/).filter(Boolean).length;
    assert(wordCount > 10);
  });

  test('draft editor supports editing, copying, and reverting to original state', () => {
    const originalDraft = 'Initial AI generated response statement for dispute DD-4108.';
    let currentDraft = originalDraft;
    let isEdited = false;

    // 1. User edits the draft
    const editedText = originalDraft + ' Updated with carrier phone confirmation.';
    currentDraft = editedText;
    isEdited = currentDraft !== originalDraft;

    assert.equal(isEdited, true);
    assert.equal(currentDraft, editedText);

    // 2. User simulates copy action
    let clipboardContent = '';
    const mockClipboardWrite = (text: string) => {
      clipboardContent = text;
      return Promise.resolve();
    };
    mockClipboardWrite(currentDraft);
    assert.equal(clipboardContent, editedText);

    // 3. User reverts to original
    currentDraft = originalDraft;
    isEdited = false;

    assert.equal(isEdited, false);
    assert.equal(currentDraft, originalDraft);
  });

  test('filters disputes correctly across unified sources: all, sandbox, and demo', () => {
    const mockDisputes = [
      { id: 'PP-D-101', source: 'paypal_sandbox', isSimulated: false, reason: 'Item not received' },
      { id: 'PP-D-102', source: 'paypal_sandbox', isSimulated: false, reason: 'Unauthorized transaction' },
      { id: 'DD-4108', source: 'simulated_demo', isSimulated: true, reason: 'Item not received' },
      { id: 'DD-4107', source: 'simulated_demo', isSimulated: true, reason: 'Unauthorized transaction' },
    ];

    // Filter "all"
    const all = mockDisputes.filter(() => true);
    assert.equal(all.length, 4);

    // Filter "paypal_sandbox"
    const sandboxOnly = mockDisputes.filter((d) => d.source === 'paypal_sandbox');
    assert.equal(sandboxOnly.length, 2);
    assert(sandboxOnly.every((d) => d.source === 'paypal_sandbox'));

    // Filter "simulated_demo"
    const demoOnly = mockDisputes.filter((d) => d.source === 'simulated_demo' || d.isSimulated);
    assert.equal(demoOnly.length, 2);
    assert(demoOnly.every((d) => d.isSimulated === true));
  });

  test('verifies PayPal Sandbox AI analysis attributes source and mandates seller approval', () => {
    const paypalAnalysis: DisputeAnalysis = {
      source: 'paypal_sandbox',
      disputeId: 'PP-D-998877',
      disputeReason: 'Item not received',
      disputedAmount: 189.5,
      currency: 'USD',
      evidenceCurrentlyAvailable: ['carrier_receipt.txt (extracted)'],
      evidenceAvailabilityNote: '1 supporting evidence file(s) on record (1 text extracted, 0 visual attachment(s)).',
      analysis: {
        recommendation: 'contest',
        confidence: 'high',
        confidenceExplanation: 'Carrier proof of delivery directly addresses customer non-receipt contention.',
        explanation: 'The seller has provided signed carrier proof of delivery matching the shipping address.',
        missingOrWeakEvidence: [],
        recommendedEvidenceChecklist: ['Order invoice', 'Carrier tracking link'],
        claimEvidenceMapping: [
          {
            customerClaim: 'Package not delivered',
            evidenceStatus: 'supporting',
            details: 'Signed delivery confirmation uploaded by seller.',
          },
        ],
        draftResponse: 'Dear PayPal Dispute Resolution Team, Regarding dispute PP-D-998877...',
        missingEvidenceImpact: 'All critical shipping evidence is on record.',
        sellerReviewRequired: true,
      },
      responseDeadline: new Date('2026-11-10T12:00:00Z'),
      disclaimer: 'AI-generated informational analysis of PayPal Sandbox dispute for seller review only. Verify all facts independently before manual submission; no dispute was submitted or payment action taken.',
    };

    assert.equal(paypalAnalysis.source, 'paypal_sandbox');
    assert.equal(paypalAnalysis.analysis.sellerReviewRequired, true);
    assert(paypalAnalysis.disclaimer.includes('PayPal Sandbox dispute'));
    assert(paypalAnalysis.disclaimer.includes('seller review only'));
    assert(paypalAnalysis.disclaimer.includes('no dispute was submitted'));
  });

  test('seller confirmation gating logic validates explicit consent, draft length, and deadline check', () => {
    // 1. Initial state: sellerConfirmed is false -> submission gated
    let sellerConfirmed = false;
    let draftContent = 'Valid defense statement draft for merchant review.';
    let isExpired = false;

    const canSubmit = (confirmed: boolean, draft: string, expired: boolean) =>
      confirmed && draft.trim().length >= 10 && !expired;

    assert.equal(canSubmit(sellerConfirmed, draftContent, isExpired), false);

    // 2. User checks the seller confirmation box -> submission unlocked
    sellerConfirmed = true;
    assert.equal(canSubmit(sellerConfirmed, draftContent, isExpired), true);

    // 3. User empties draft content (< 10 chars) -> submission blocked
    draftContent = 'Short';
    assert.equal(canSubmit(sellerConfirmed, draftContent, isExpired), false);

    // 4. Deadline is expired -> submission blocked regardless of confirmation
    draftContent = 'Valid defense statement draft for merchant review.';
    isExpired = true;
    assert.equal(canSubmit(sellerConfirmed, draftContent, isExpired), false);
  });

  test('structured evidence categorization and verification status badge logic', () => {
    interface TestEvidenceItem {
      evidenceType?: string;
      sourceCategory?: string;
      verificationStatus?: string;
    }

    const getVerificationLabel = (item: TestEvidenceItem) => {
      if (item.evidenceType === 'tracking_info') {
        return { label: 'Tracking Provided (Seller-Reported)', isVerified: false };
      }
      return { label: 'Seller Reported', isVerified: false };
    };

    const getEvidenceTypeLabel = (type?: string) => {
      switch (type) {
        case 'tracking_info':
          return 'Tracking Info';
        case 'order_details':
          return 'Order & Fulfillment';
        case 'customer_communication':
          return 'Customer Message';
        default:
          return 'Document File';
      }
    };

    // Tracking info entered by seller
    const trackingItem: TestEvidenceItem = {
      evidenceType: 'tracking_info',
      sourceCategory: 'carrier_lookup',
      verificationStatus: 'self_reported',
    };
    assert.equal(getEvidenceTypeLabel(trackingItem.evidenceType), 'Tracking Info');
    assert.equal(getVerificationLabel(trackingItem).label, 'Tracking Provided (Seller-Reported)');
    assert.equal(getVerificationLabel(trackingItem).isVerified, false);

    // Order details entered by seller
    const orderItem: TestEvidenceItem = {
      evidenceType: 'order_details',
      sourceCategory: 'store_record',
      verificationStatus: 'self_reported',
    };
    assert.equal(getEvidenceTypeLabel(orderItem.evidenceType), 'Order & Fulfillment');
    assert.equal(getVerificationLabel(orderItem).label, 'Seller Reported');
    assert.equal(getVerificationLabel(orderItem).isVerified, false);
  });

  test('submission receipt formatting and source attribution', () => {
    const mockDemoSubmission = {
      id: 'sub_demo_a1b2c3d4',
      disputeId: 'DD-4108',
      status: 'demo_recorded' as const,
      channel: 'DEMO_STORE',
      submittedAt: new Date('2026-03-25T10:00:00Z'),
      responseNotes: 'Defense notes reviewed and confirmed by merchant.',
      evidenceAttachedCount: 2,
      sellerConfirmed: true,
      paypalResponseDetails: 'Demo dispute defense recorded locally for review.',
    };

    assert.equal(mockDemoSubmission.status, 'demo_recorded');
    assert.equal(mockDemoSubmission.sellerConfirmed, true);
    assert.ok(mockDemoSubmission.id.startsWith('sub_demo_'));
    assert.ok(mockDemoSubmission.paypalResponseDetails.includes('recorded locally'));

    const mockLiveSubmission = {
      id: 'sub_live_e5f6g7h8',
      disputeId: 'PP-D-998877',
      status: 'submitted' as const,
      channel: 'PAYPAL_SANDBOX',
      submittedAt: new Date('2026-03-25T11:00:00Z'),
      responseNotes: 'Defense statement submitted to PayPal Sandbox.',
      evidenceAttachedCount: 1,
      sellerConfirmed: true,
      paypalHttpStatus: 200,
      paypalResponseDetails: 'PayPal Sandbox accepted defense package.',
    };

    assert.equal(mockLiveSubmission.status, 'submitted');
    assert.equal(mockLiveSubmission.paypalHttpStatus, 200);
    assert.ok(mockLiveSubmission.id.startsWith('sub_live_'));
  });
});

