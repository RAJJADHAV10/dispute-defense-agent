import type {
  ClaimEvidenceMappingItem,
  WorthFightingAssessment,
  WorthFightingFinancialImpact,
} from "@workspace/api-zod";
import type { EvidenceItem } from "./evidence-store";

export interface WorthFightingDisputeInput {
  id: string;
  amount: number;
  currency: string;
  reason: string;
  responseDeadline: Date | string | null;
  customerMessage?: string | null;
  orderDescription?: string | null;
  status?: string;
}

export interface WorthFightingAnalysisInput {
  recommendation:
    | "CONTEST"
    | "CONTEST_WITH_CAUTION"
    | "GATHER_MORE_EVIDENCE"
    | "CONSIDER_ACCEPTING"
    | string;
  confidenceLevel?: "LOW" | "MEDIUM" | "HIGH" | string;
  confidenceExplanation?: string;
  evidenceCompletenessScore?: number;
  claimEvidenceMapping?: Array<{
    customerClaim: string;
    evidenceStatus: string;
    details: string;
    sourceOrDocument?: string | null;
  }> | ClaimEvidenceMappingItem[];
  contradictoryEvidence?: string[];
  missingEvidence?: string[];
  missingOrWeakEvidence?: string[];
  recommendedEvidenceChecklist?: string[];
  explanation?: string;
}

export interface WorthFightingOptions {
  sellerHourlyRate?: number; // Default $30/hr
  now?: Date; // For deterministic testing of deadlines
}

export interface EvaluateWorthFightingInput {
  dispute: WorthFightingDisputeInput;
  analysis: WorthFightingAnalysisInput;
  evidenceItems?: EvidenceItem[];
  options?: WorthFightingOptions;
}

/**
 * Calculates deadline urgency and days remaining relative to a given date.
 */
export function calculateDeadlineMetrics(
  deadlineRaw: Date | string | null | undefined,
  now: Date = new Date(),
): {
  deadlineUrgency: "URGENT" | "APPROACHING" | "AMPLE" | "EXPIRED" | "UNKNOWN";
  daysRemaining: number | null;
} {
  if (!deadlineRaw) {
    return { deadlineUrgency: "UNKNOWN", daysRemaining: null };
  }

  const deadline = deadlineRaw instanceof Date ? deadlineRaw : new Date(deadlineRaw);
  if (isNaN(deadline.getTime())) {
    return { deadlineUrgency: "UNKNOWN", daysRemaining: null };
  }

  const diffMs = deadline.getTime() - now.getTime();
  const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (daysRemaining <= 0) {
    return { deadlineUrgency: "EXPIRED", daysRemaining };
  }
  if (daysRemaining < 3) {
    return { deadlineUrgency: "URGENT", daysRemaining };
  }
  if (daysRemaining <= 7) {
    return { deadlineUrgency: "APPROACHING", daysRemaining };
  }
  return { deadlineUrgency: "AMPLE", daysRemaining };
}

/**
 * Evaluates the financial effort vs recovery trade-off.
 */
export function calculateFinancialImpact(
  amount: number,
  currency: string,
  evidenceStrength: "HIGH" | "MEDIUM" | "LOW",
  sellerHourlyRate: number = 30,
): WorthFightingFinancialImpact {
  const amountAtRisk = typeof amount === "number" && !isNaN(amount) && amount >= 0 ? amount : 0;
  const safeCurrency = currency && typeof currency === "string" ? currency.trim().toUpperCase() : "USD";

  // Effort hours based on evidence state:
  // High: 15 mins (0.25h) to review existing extracted proof
  // Medium: 30 mins (0.50h) to review and organize partial proof
  // Low: 45 mins (0.75h) to compile documentation from scratch
  const estimatedEffortHours =
    evidenceStrength === "HIGH" ? 0.25 : evidenceStrength === "MEDIUM" ? 0.5 : 0.75;

  const estimatedLaborCost = Math.round(estimatedEffortHours * sellerHourlyRate * 100) / 100;
  const potentialNetRecovery = amountAtRisk;
  const expectedNetValue = Math.round((potentialNetRecovery - estimatedLaborCost) * 100) / 100;

  // Recovery is justified if gross recovery exceeds estimated labor cost,
  // or if evidence is already strong enough that labor is negligible.
  const isRecoveryJustified =
    amountAtRisk > 0 &&
    (potentialNetRecovery >= estimatedLaborCost || evidenceStrength === "HIGH");

  const formattedAmount = `${safeCurrency} ${amountAtRisk.toFixed(2)}`;
  const formattedLabor = `${safeCurrency} ${estimatedLaborCost.toFixed(2)}`;
  const formattedRate = `${safeCurrency} ${sellerHourlyRate.toFixed(2)}/hr`;
  const minutesLabel = `${Math.round(estimatedEffortHours * 60)} minutes`;

  let financialRationale: string;
  if (amountAtRisk <= 0) {
    financialRationale = `Dispute has a zero or unrecorded amount. Contesting is not financially justified.`;
  } else if (!isRecoveryJustified) {
    financialRationale = `At ${formattedAmount} disputed value, the estimated ${minutesLabel} of preparation (~${formattedLabor} at ${formattedRate}) exceeds or nearly equals potential gross recovery. Unless principle or merchant standing dictates otherwise, the compilation cost outweighs the financial recovery.`;
  } else {
    financialRationale = `At ${formattedAmount} disputed value, estimated preparation time is ${minutesLabel} (~${formattedLabor} at ${formattedRate}). Potential recovery yields an estimated net value of ${safeCurrency} ${expectedNetValue.toFixed(2)}, which justifies contesting.`;
  }

  return {
    amountAtRisk,
    currency: safeCurrency,
    estimatedEffortHours,
    sellerHourlyRateAssumption: sellerHourlyRate,
    estimatedLaborCost,
    potentialNetRecovery,
    expectedNetValue,
    isRecoveryJustified,
    financialRationale,
    dataAvailable: amountAtRisk > 0,
  };
}

/**
 * Calculates win probability with strict heuristic transparency.
 * Returns null if data is insufficient.
 */
export function calculateWinProbability(
  reason: string,
  evidenceStrength: "HIGH" | "MEDIUM" | "LOW",
  evidenceItemsCount: number,
  textExtractedCount: number,
  hasMerchantProof: boolean,
  merchantContradictionsCount: number,
): {
  winProbabilityEstimate: number | null;
  winProbabilityLabel: string;
  winProbabilityRationale: string;
  isWinProbabilityDefensible: boolean;
} {
  // If documentary records on file contradict the merchant defense position
  if (merchantContradictionsCount > 0 && evidenceItemsCount > 0) {
    return {
      winProbabilityEstimate: 15,
      winProbabilityLabel: "15% (Very Low)",
      winProbabilityRationale:
        "Documentary records on file currently contradict merchant defense claims. Contesting without resolving these contradictions carries a high risk of case loss.",
      isWinProbabilityDefensible: true,
    };
  }

  // If zero evidence or zero merchant proof on record, data is insufficient to compute defensible win probability
  if (evidenceItemsCount === 0 || !hasMerchantProof) {
    return {
      winProbabilityEstimate: null,
      winProbabilityLabel: "Insufficient data to estimate",
      winProbabilityRationale:
        "No verified seller evidence is currently on record. Under PayPal Seller Protection rules, dispute outcomes depend directly on carrier tracking or authorization proof; without documentation, win probability cannot be reliably estimated.",
      isWinProbabilityDefensible: false,
    };
  }

  const reasonLower = (reason || "").toLowerCase();

  // Heuristic model based on reason and evidence verification depth
  let estimate: number;
  let rationaleDetail: string;

  if (reasonLower.includes("not received") || reasonLower.includes("delivery")) {
    if (evidenceStrength === "HIGH" && textExtractedCount > 0) {
      estimate = 85;
      rationaleDetail =
        "Verified carrier tracking documentation with confirmed delivery status is on record, satisfying primary PayPal Seller Protection criteria for Item Not Received claims.";
    } else if (evidenceStrength === "MEDIUM") {
      estimate = 60;
      rationaleDetail =
        "Partial shipping proof is available, but explicit online carrier delivery confirmation or signature verification is unconfirmed.";
    } else {
      estimate = 35;
      rationaleDetail =
        "Only basic documentation is present; definitive carrier delivery scans are missing.";
    }
  } else if (reasonLower.includes("unauthori") || reasonLower.includes("fraud")) {
    if (evidenceStrength === "HIGH") {
      estimate = 80;
      rationaleDetail =
        "Fulfillment records, shipping verification, and transaction authorization logs are documented, aligning with PayPal Seller Protection guidelines for unauthorized transactions.";
    } else if (evidenceStrength === "MEDIUM") {
      estimate = 55;
      rationaleDetail =
        "Order details are verified, but IP logs, device details, or shipping address corroboration are only partially documented.";
    } else {
      estimate = 30;
      rationaleDetail =
        "Insufficient authorization proof to substantiate fulfillment to the authenticated buyer.";
    }
  } else {
    // Significantly Not as Described / Merchandise issues
    if (evidenceStrength === "HIGH") {
      estimate = 70;
      rationaleDetail =
        "Documented item descriptions, condition receipts, and customer correspondence are verified to refute misrepresentation claims.";
    } else if (evidenceStrength === "MEDIUM") {
      estimate = 45;
      rationaleDetail =
        "Basic item details are on file, but objective proof of item condition at time of shipment is incomplete.";
    } else {
      estimate = 25;
      rationaleDetail =
        "Merchandise condition and description records are insufficient to counter buyer claims.";
    }
  }

  const winProbabilityLabel = `${estimate}% estimated`;
  const winProbabilityRationale = `${rationaleDetail} Disclosed note: This is an unvalidated heuristic estimate based strictly on evidence completeness against PayPal Seller Protection guidelines, not a statistically calibrated prediction or guarantee of outcome.`;

  return {
    winProbabilityEstimate: estimate,
    winProbabilityLabel,
    winProbabilityRationale,
    isWinProbabilityDefensible: true,
  };
}

/**
 * Main evaluation function for the "Worth Fighting?" decision engine.
 */
export function evaluateWorthFighting({
  dispute,
  analysis,
  evidenceItems = [],
  options = {},
}: EvaluateWorthFightingInput): WorthFightingAssessment {
  const now = options.now ?? new Date();
  const sellerHourlyRate = options.sellerHourlyRate ?? 30;

  // 1. Analyze Evidence Breakdown
  const textEvidence = evidenceItems.filter(
    (e) => e.extractionStatus === "extracted" && Boolean(e.extractedText?.trim()),
  );
  const visualEvidence = evidenceItems.filter(
    (e) => e.extractionStatus === "image_attachment" || e.extractionStatus === "no_text_found",
  );

  const mappings = analysis.claimEvidenceMapping ?? [];
  const supportingCount = mappings.filter((m) => m.evidenceStatus === "supporting").length;
  const contradictoryCount = mappings.filter((m) => m.evidenceStatus === "contradictory").length;
  const missingCount = mappings.filter((m) => m.evidenceStatus === "missing").length;
  const unverifiedCount = mappings.filter((m) => m.evidenceStatus === "unverified").length;

  // Merchant proof exists if text evidence is on file or mappings show records refuting buyer claim / supporting fulfillment
  const hasMerchantProof = textEvidence.length > 0 || supportingCount > 0 || contradictoryCount > 0;
  const merchantContradictionsCount = analysis.contradictoryEvidence?.length ?? 0;

  const completeness =
    analysis.evidenceCompletenessScore ??
    (textEvidence.length > 0 ? 80 : visualEvidence.length > 0 ? 40 : 15);

  const evidenceStrength: "HIGH" | "MEDIUM" | "LOW" =
    completeness >= 70 || textEvidence.length > 0
      ? "HIGH"
      : completeness >= 40 || visualEvidence.length > 0
        ? "MEDIUM"
        : "LOW";

  // 2. Deadline Metrics
  const { deadlineUrgency, daysRemaining } = calculateDeadlineMetrics(
    dispute.responseDeadline,
    now,
  );

  // 3. Financial Metrics
  const financialImpact = calculateFinancialImpact(
    dispute.amount,
    dispute.currency,
    evidenceStrength,
    sellerHourlyRate,
  );

  // 4. Win Probability Heuristic (Strictly Separated from AI Confidence)
  const {
    winProbabilityEstimate,
    winProbabilityLabel,
    winProbabilityRationale,
    isWinProbabilityDefensible,
  } = calculateWinProbability(
    dispute.reason,
    evidenceStrength,
    evidenceItems.length,
    textEvidence.length,
    hasMerchantProof,
    merchantContradictionsCount,
  );

  // 5. AI Confidence Pass-Through
  const rawConf = String(analysis.confidenceLevel || "MEDIUM").toUpperCase();
  const aiConfidence: "LOW" | "MEDIUM" | "HIGH" =
    rawConf === "HIGH" ? "HIGH" : rawConf === "LOW" ? "LOW" : "MEDIUM";
  const aiConfidenceRationale =
    analysis.confidenceExplanation ||
    `AI analysis confidence is ${aiConfidence} based on the consistency and completeness of available dispute records.`;

  // 6. Recommendation Synthesis
  let recommendation: "CONTEST" | "CONTEST_WITH_CAUTION" | "GATHER_MORE_EVIDENCE" | "CONSIDER_ACCEPTING";
  let actionHeadline: string;
  let summaryExplanation: string;
  const supportingFactors: string[] = [];
  const riskFactors: string[] = [];
  const suggestedNextSteps: string[] = [];
  const evidenceThatWouldImproveCase: string[] = [];

  const isExpired = deadlineUrgency === "EXPIRED";
  const isMicroDispute = !financialImpact.isRecoveryJustified;

  if (isExpired) {
    recommendation = "CONSIDER_ACCEPTING";
    actionHeadline = "Consider Accepting: Response deadline has expired";
    summaryExplanation =
      "The PayPal seller response deadline for this case has passed. Processors typically rule in favor of the buyer when a seller response is late. Contesting past the deadline carries high risk of rejection.";
    riskFactors.push(`Response deadline expired (${Math.abs(daysRemaining ?? 0)} days ago).`);
    suggestedNextSteps.push("Review case status in PayPal Resolution Center to confirm whether the case has automatically closed.");
    suggestedNextSteps.push("If closed, record as an operational loss and archive merchant records.");
  } else if (merchantContradictionsCount > 0 && !hasMerchantProof) {
    recommendation = "CONSIDER_ACCEPTING";
    actionHeadline = "Consider Accepting: Evidence on file contradicts merchant position";
    summaryExplanation =
      "Available documentation currently contradicts the merchant defense. Contesting without resolving these discrepancies is likely to fail and consume seller time.";
    riskFactors.push("One or more evidence records contradict merchant defense claims.");
    suggestedNextSteps.push("Verify whether the customer claim is legitimate (e.g. carrier misdelivery or package return).");
    suggestedNextSteps.push("Consider settling or resolving with the customer directly to avoid formal dispute penalties.");
  } else if (isMicroDispute && evidenceStrength === "LOW") {
    recommendation = "CONSIDER_ACCEPTING";
    actionHeadline = "Consider Accepting: Preparation effort exceeds disputed value";
    summaryExplanation =
      `At ${financialImpact.currency} ${financialImpact.amountAtRisk.toFixed(2)}, the estimated preparation effort (~${Math.round(financialImpact.estimatedEffortHours * 60)} minutes, valued at ${financialImpact.currency} ${financialImpact.estimatedLaborCost.toFixed(2)}) outweighs the financial recovery, and no verified proof is currently on hand.`;
    supportingFactors.push("Resolving immediately frees up merchant time for higher-value sales.");
    riskFactors.push(`Disputed amount (${financialImpact.currency} ${financialImpact.amountAtRisk.toFixed(2)}) is lower than the labor cost to investigate from scratch.`);
    suggestedNextSteps.push("Accept claim or issue refund via PayPal Resolution Center to prevent dispute escalation.");
    suggestedNextSteps.push("Flag buyer account in merchant store if pattern of small non-receipt claims emerges.");
  } else if (evidenceStrength === "HIGH" && financialImpact.isRecoveryJustified) {
    recommendation = "CONTEST";
    actionHeadline = "Worth Fighting: Strong evidence directly supports merchant defense";
    summaryExplanation =
      `Verified documentation is on record that corroborates fulfillment and refutes the customer claim. With potential net recovery of ${financialImpact.currency} ${financialImpact.potentialNetRecovery.toFixed(2)} vs ~${Math.round(financialImpact.estimatedEffortHours * 60)} min of review, this dispute is worth contesting.`;
    supportingFactors.push(
      `Disputed amount (${financialImpact.currency} ${financialImpact.amountAtRisk.toFixed(2)}) significantly exceeds preparation cost (${financialImpact.currency} ${financialImpact.estimatedLaborCost.toFixed(2)}).`,
    );
    if (textEvidence.length > 0) {
      supportingFactors.push(
        `Verified text extracted from ${textEvidence.map((e) => e.originalFilename).join(", ")}.`,
      );
    }
    supportingFactors.push(
      `Estimated win probability is ${winProbabilityLabel} based on standard Seller Protection requirements.`,
    );

    if (deadlineUrgency === "URGENT") {
      riskFactors.push(`Response deadline is urgent (${daysRemaining} days remaining). Submit response promptly.`);
    }

    suggestedNextSteps.push("Review and approve the AI-generated defense response draft.");
    suggestedNextSteps.push("Export the defense statement and upload supporting files directly into the PayPal Resolution Center.");
    evidenceThatWouldImproveCase.push("Carrier official delivery signature certificate (if buyer continues to dispute physical receipt).");
  } else if (evidenceStrength === "MEDIUM") {
    recommendation = "CONTEST_WITH_CAUTION";
    actionHeadline = "Contest with Caution: Partial proof available, but notable gaps remain";
    summaryExplanation =
      `Documentation is partially compiled, but definitive proof (e.g. official delivery scan with matching postal code or carrier signature) has not been verified. Contesting is worthwhile due to the amount at risk, but strengthening evidence is strongly recommended.`;
    supportingFactors.push(
      `Potential recovery of ${financialImpact.currency} ${financialImpact.potentialNetRecovery.toFixed(2)} justifies contesting if evidence is reinforced.`,
    );
    riskFactors.push(
      "Documentation lacks automated text confirmation for full carrier delivery compliance.",
    );
    if (deadlineUrgency === "URGENT") {
      riskFactors.push(`Only ${daysRemaining} days remaining before response deadline.`);
    }

    suggestedNextSteps.push("Upload online carrier tracking screenshot or official proof of delivery.");
    suggestedNextSteps.push("Check carrier portal for detailed GPS coordinates or delivery photos.");
    evidenceThatWouldImproveCase.push("Verifiable online tracking link with recipient postal code match.");
    evidenceThatWouldImproveCase.push("Written customer communications acknowledging order dispatch.");
  } else {
    // Low evidence, but recovery justifies finding it
    recommendation = "GATHER_MORE_EVIDENCE";
    actionHeadline = "Gather Evidence: Dispute is worth fighting, but proof is missing";
    summaryExplanation =
      `The disputed amount (${financialImpact.currency} ${financialImpact.amountAtRisk.toFixed(2)}) warrants defense, but currently no verified proof is attached to refute the customer's claim. Contesting without proof is unlikely to succeed.`;
    supportingFactors.push(
      `Potential recovery (${financialImpact.currency} ${financialImpact.potentialNetRecovery.toFixed(2)}) warrants the effort to locate carrier records.`,
    );
    riskFactors.push(
      "No verified carrier delivery or order authentication records currently uploaded.",
    );
    if (deadlineUrgency === "URGENT") {
      riskFactors.push(`Critical: Only ${daysRemaining} days left to locate records before deadline.`);
    }

    suggestedNextSteps.push("Locate order fulfillment records in warehouse or e-commerce platform.");
    suggestedNextSteps.push("Request official carrier delivery certificate from shipping provider.");
    evidenceThatWouldImproveCase.push("Carrier tracking number and delivery scan.");
    evidenceThatWouldImproveCase.push("Shipping label showing buyer delivery address.");
  }

  // Ensure arrays have at least one element for clean UI rendering
  if (supportingFactors.length === 0) {
    supportingFactors.push(`Case active under reason "${dispute.reason}".`);
  }
  if (riskFactors.length === 0) {
    riskFactors.push("PayPal dispute outcomes are subject to final manual processor review.");
  }
  if (suggestedNextSteps.length === 0) {
    suggestedNextSteps.push("Review dispute details and compile relevant records.");
  }
  if (evidenceThatWouldImproveCase.length === 0) {
    evidenceThatWouldImproveCase.push("Official shipping documentation matching PayPal transaction details.");
  }

  return {
    recommendation,
    actionHeadline,
    summaryExplanation,
    supportingFactors,
    riskFactors,
    suggestedNextSteps,
    evidenceThatWouldImproveCase,
    aiConfidence,
    aiConfidenceRationale,
    winProbabilityEstimate,
    winProbabilityLabel,
    winProbabilityRationale,
    isWinProbabilityDefensible,
    financialImpact,
    deadlineUrgency,
    daysRemaining,
    sellerReviewRequired: true,
  };
}
