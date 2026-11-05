import { useState } from 'react';
import type {
  WorthFightingAssessment,
  WorthFightingFinancialImpact,
} from '@workspace/api-client-react';
import {
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  Scale,
  Clock,
  Coins,
  CheckCircle2,
  HelpCircle,
  FileText,
  ArrowRight,
  Info,
} from 'lucide-react';

interface WorthFightingPanelProps {
  assessment?: WorthFightingAssessment;
  disputeAmount: number;
  currency: string;
  responseDeadline?: Date | string | null;
  onUploadEvidenceClick?: () => void;
}

export function WorthFightingPanel({
  assessment,
  disputeAmount,
  currency,
  responseDeadline,
  onUploadEvidenceClick,
}: WorthFightingPanelProps) {
  // Allow merchant to optionally toggle their hourly labor cost assumption
  const [customHourlyRate, setCustomHourlyRate] = useState<number>(30);
  const [showRateAdjuster, setShowRateAdjuster] = useState<boolean>(false);

  if (!assessment) {
    return (
      <div className="panel worth-fighting-panel empty" data-testid="panel-worth-fighting-empty">
        <div className="worth-fighting-header">
          <div className="worth-fighting-title">
            <Scale size={16} /> Worth Fighting? Decision Engine
          </div>
        </div>
        <p className="worth-fighting-empty-desc">
          Run AI dispute analysis above to evaluate whether this case is worth contesting, requires additional proof, or is more practical to settle.
        </p>
      </div>
    );
  }

  const rec = assessment.recommendation;
  const isContest = rec === 'CONTEST';
  const isCaution = rec === 'CONTEST_WITH_CAUTION';
  const isGather = rec === 'GATHER_MORE_EVIDENCE';
  const isAccept = rec === 'CONSIDER_ACCEPTING';

  const themeClass = isContest
    ? 'theme-contest'
    : isCaution
    ? 'theme-caution'
    : isGather
    ? 'theme-gather'
    : 'theme-accept';

  const RecIcon = isContest ? ShieldCheck : isCaution || isGather ? AlertTriangle : ShieldAlert;

  // Recalculate dynamic labor cost if custom hourly rate adjusted
  const effortHours = assessment.financialImpact.estimatedEffortHours;
  const activeRate = customHourlyRate > 0 ? customHourlyRate : assessment.financialImpact.sellerHourlyRateAssumption;
  const dynamicLaborCost = Math.round(effortHours * activeRate * 100) / 100;
  const dynamicNetValue = Math.round((assessment.financialImpact.potentialNetRecovery - dynamicLaborCost) * 100) / 100;
  const dynamicRecoveryJustified = assessment.financialImpact.amountAtRisk > 0 && dynamicNetValue >= 0;

  return (
    <section
      className={`panel worth-fighting-panel ${themeClass}`}
      aria-labelledby="worth-fighting-heading"
      data-testid="panel-worth-fighting"
    >
      {/* Panel Header */}
      <div className="worth-fighting-header">
        <div>
          <div className="worth-fighting-badge-wrap">
            <span className={`worth-fighting-rec-badge ${themeClass}`} data-testid="badge-worth-fighting-rec">
              <RecIcon size={13} />
              <span>{assessment.actionHeadline}</span>
            </span>
            <span className="worth-fighting-tagline">Decision Support Engine</span>
          </div>
          <h2 id="worth-fighting-heading" className="worth-fighting-title-main">
            Worth Fighting? Decision Evaluation
          </h2>
        </div>
      </div>

      {/* Plain Language Summary */}
      <p className="worth-fighting-summary" data-testid="text-worth-fighting-summary">
        {assessment.summaryExplanation}
      </p>

      {/* Key Metric Strip (4 Pillars) */}
      <div className="worth-fighting-metrics-grid">
        {/* Pillar 1: Recommended Action */}
        <div className="worth-metric-card" data-testid="card-metric-recommendation">
          <div className="worth-metric-label">
            <Scale size={13} /> Recommended Strategy
          </div>
          <div className="worth-metric-value value-action">
            {rec.replace(/_/g, ' ')}
          </div>
          <div className="worth-metric-sub">
            {isContest
              ? 'Strong proof refutes claim'
              : isCaution
              ? 'Partial proof; risk remains'
              : isGather
              ? 'Missing proof before contesting'
              : 'Effort or facts favor settlement'}
          </div>
        </div>

        {/* Pillar 2: AI Analysis Confidence */}
        <div className="worth-metric-card" data-testid="card-metric-ai-confidence">
          <div className="worth-metric-label">
            <Info size={13} /> AI Reading Confidence
          </div>
          <div className={`worth-metric-value conf-${assessment.aiConfidence.toLowerCase()}`}>
            {assessment.aiConfidence}
          </div>
          <div className="worth-metric-sub" title={assessment.aiConfidenceRationale}>
            Based on available record clarity
          </div>
        </div>

        {/* Pillar 3: Win Probability Estimate (Strictly Disclosed Heuristic) */}
        <div className="worth-metric-card" data-testid="card-metric-win-probability">
          <div className="worth-metric-label">
            <CheckCircle2 size={13} /> Win Probability (Heuristic Est.)
          </div>
          <div className={`worth-metric-value ${assessment.isWinProbabilityDefensible ? 'prob-defensible' : 'prob-insufficient'}`}>
            {assessment.winProbabilityLabel}
          </div>
          <div className="worth-metric-sub" title={assessment.winProbabilityRationale}>
            {assessment.isWinProbabilityDefensible
              ? 'Heuristic Seller Protection estimate'
              : 'Requires verified proof to estimate'}
          </div>
        </div>

        {/* Pillar 4: Deadline Awareness */}
        <div className="worth-metric-card" data-testid="card-metric-deadline">
          <div className="worth-metric-label">
            <Clock size={13} /> Response Window
          </div>
          <div className={`worth-metric-value urgency-${assessment.deadlineUrgency.toLowerCase()}`}>
            {assessment.daysRemaining != null
              ? assessment.daysRemaining <= 0
                ? 'Expired'
                : `${assessment.daysRemaining} ${assessment.daysRemaining === 1 ? 'day' : 'days'} left`
              : 'No deadline'}
          </div>
          <div className="worth-metric-sub">
            Status: {assessment.deadlineUrgency}
          </div>
        </div>
      </div>

      {/* Financial Effort vs Recovery Calculation Card */}
      <div className="worth-financial-card" data-testid="card-worth-financial">
        <div className="worth-financial-header">
          <div className="worth-financial-title">
            <Coins size={15} />
            <span>Financial Effort vs. Recovery Analysis</span>
          </div>
          <div className="worth-financial-justified-tag">
            {dynamicRecoveryJustified ? (
              <span className="justified-yes" data-testid="tag-recovery-justified">
                <CheckCircle2 size={12} /> Contesting Justified
              </span>
            ) : (
              <span className="justified-no" data-testid="tag-recovery-unjustified">
                <AlertTriangle size={12} /> Preparation Cost Exceeds Value
              </span>
            )}
          </div>
        </div>

        <div className="worth-financial-grid">
          <div className="financial-cell">
            <span className="cell-label">Amount at Risk</span>
            <span className="cell-val">
              {currency} {assessment.financialImpact.amountAtRisk.toFixed(2)}
            </span>
            <span className="cell-hint">Gross transaction disputed</span>
          </div>

          <div className="financial-cell">
            <span className="cell-label">Estimated Preparation</span>
            <span className="cell-val">
              ~{Math.round(effortHours * 60)} minutes
            </span>
            <span className="cell-hint">
              ~{currency} {dynamicLaborCost.toFixed(2)} at {currency} {activeRate}/hr
            </span>
          </div>

          <div className="financial-cell">
            <span className="cell-label">Potential Recovery</span>
            <span className="cell-val">
              {currency} {assessment.financialImpact.potentialNetRecovery.toFixed(2)}
            </span>
            <span className="cell-hint">If dispute is resolved in seller favor</span>
          </div>

          <div className="financial-cell">
            <span className="cell-label">Expected Net Value</span>
            <span className={`cell-val ${dynamicNetValue >= 0 ? 'net-positive' : 'net-negative'}`}>
              {dynamicNetValue >= 0 ? '+' : ''}{currency} {dynamicNetValue.toFixed(2)}
            </span>
            <span className="cell-hint">Gross recovery minus effort cost</span>
          </div>
        </div>

        <div className="worth-financial-footer">
          <p className="worth-financial-rationale">
            <strong>Calculation details:</strong> {assessment.financialImpact.financialRationale}
          </p>
          <div className="rate-adjuster-toggle">
            <button
              type="button"
              className="toggle-rate-btn"
              onClick={() => setShowRateAdjuster(!showRateAdjuster)}
              data-testid="button-toggle-rate-adjuster"
            >
              {showRateAdjuster ? 'Close labor rate adjuster' : 'Adjust hourly labor rate assumption'}
            </button>
            {showRateAdjuster && (
              <div className="rate-input-wrap">
                <label htmlFor="custom-labor-rate">Seller labor cost ({currency}/hr):</label>
                <input
                  id="custom-labor-rate"
                  type="number"
                  min="1"
                  max="500"
                  value={customHourlyRate}
                  onChange={(e) => setCustomHourlyRate(Number(e.target.value) || 30)}
                  data-testid="input-seller-labor-rate"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Supporting Factors vs Risks Grid */}
      <div className="worth-factors-grid">
        {/* Left Column: Supporting Factors */}
        <div className="worth-factors-col factors-pro" data-testid="col-supporting-factors">
          <h3>
            <CheckCircle2 size={14} /> Factors Supporting This Decision
          </h3>
          <ul className="worth-factor-list">
            {assessment.supportingFactors.map((factor, index) => (
              <li key={`pro-${index}`} data-testid={`item-supporting-factor-${index}`}>
                {factor}
              </li>
            ))}
          </ul>
        </div>

        {/* Right Column: Risks & Missing Evidence */}
        <div className="worth-factors-col factors-con" data-testid="col-risk-factors">
          <h3>
            <AlertTriangle size={14} /> Key Risks & Information Gaps
          </h3>
          <ul className="worth-factor-list">
            {assessment.riskFactors.map((risk, index) => (
              <li key={`con-${index}`} data-testid={`item-risk-factor-${index}`}>
                {risk}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Suggested Next Steps */}
      <div className="worth-action-card" data-testid="card-worth-next-steps">
        <div className="worth-action-header">
          <ArrowRight size={14} />
          <span>Recommended Next Steps for Seller</span>
        </div>
        <ol className="worth-action-steps">
          {assessment.suggestedNextSteps.map((step, index) => (
            <li key={`step-${index}`} data-testid={`item-next-step-${index}`}>
              {step}
            </li>
          ))}
        </ol>

        {/* Evidence upload shortcut if more evidence is helpful */}
        {assessment.evidenceThatWouldImproveCase.length > 0 && (
          <div className="worth-evidence-tips" data-testid="box-evidence-tips">
            <div className="tips-title">
              <FileText size={13} />
              <span>Evidence that would strengthen this defense:</span>
            </div>
            <ul className="tips-list">
              {assessment.evidenceThatWouldImproveCase.map((tip, index) => (
                <li key={`tip-${index}`} data-testid={`item-evidence-tip-${index}`}>
                  {tip}
                </li>
              ))}
            </ul>
            {onUploadEvidenceClick && (
              <button
                type="button"
                className="evidence-upload-jump-btn"
                onClick={onUploadEvidenceClick}
                data-testid="button-jump-upload-evidence"
              >
                Upload Supporting Evidence Below
              </button>
            )}
          </div>
        )}
      </div>

      {/* Human-in-the-Loop Seller Governance Footer */}
      <div className="worth-governance-footer">
        <ShieldCheck size={14} />
        <span>
          <strong>Seller Governance Guarantee:</strong> Dispute Defense Agent is an advisory assistant and never automatically accepts claims, issues refunds, or submits disputes. All defense submissions require your manual review and approval in PayPal.
        </span>
      </div>
    </section>
  );
}
