import { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetDisputeSubmission,
  useSubmitDisputeDefense,
  getGetDisputeSubmissionQueryKey,
  getGetDisputeQueryKey,
} from '@workspace/api-client-react';
import {
  Copy,
  Check,
  RotateCcw,
  AlertCircle,
  ShieldCheck,
  FileText,
  AlertTriangle,
  Download,
  Send,
  CreditCard,
  CheckCircle2,
  Lock,
  RefreshCw,
  XCircle,
} from 'lucide-react';

interface DraftResponseEditorProps {
  initialDraft: string;
  missingEvidenceImpact?: string;
  recommendedChecklist?: string[];
  disputeId: string;
  disputeSource?: string;
  disputeAmount?: number;
  currency?: string;
  isExpired?: boolean;
  onSubmissionSuccess?: () => void;
}

export function DraftResponseEditor({
  initialDraft,
  missingEvidenceImpact,
  recommendedChecklist = [],
  disputeId,
  disputeSource = 'simulated_demo',
  disputeAmount = 0,
  currency = 'USD',
  isExpired = false,
  onSubmissionSuccess,
}: DraftResponseEditorProps) {
  const queryClient = useQueryClient();
  const [draftContent, setDraftContent] = useState(initialDraft);
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [isEdited, setIsEdited] = useState(false);
  const [sellerConfirmed, setSellerConfirmed] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);

  // Sync state if initialDraft changes from new analysis run
  useEffect(() => {
    setDraftContent(initialDraft);
    setIsEdited(false);
  }, [initialDraft]);

  const submissionQuery = useGetDisputeSubmission(disputeId, {
    query: {
      queryKey: getGetDisputeSubmissionQueryKey(disputeId),
    },
  });

  const submitDefenseMutation = useSubmitDisputeDefense({
    mutation: {
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: getGetDisputeSubmissionQueryKey(disputeId),
        });
        void queryClient.invalidateQueries({
          queryKey: getGetDisputeQueryKey(disputeId),
        });
        setShowConfirmModal(false);
        setSubmissionError(null);
        onSubmissionSuccess?.();
      },
      onError: (err: any) => {
        const msg = err?.data?.error || err?.message || 'Submission to PayPal Sandbox failed.';
        setSubmissionError(msg);
      },
    },
  });

  const currentSubmission = submissionQuery.data?.submission;
  const isSubmitted = Boolean(currentSubmission && currentSubmission.status !== 'failed');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(draftContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = draftContent;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([draftContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `defense_statement_${disputeId}.txt`;
    link.click();
    URL.revokeObjectURL(url);
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 2500);
  };

  const handleReset = () => {
    setDraftContent(initialDraft);
    setIsEdited(false);
  };

  const handleChange = (val: string) => {
    setDraftContent(val);
    setIsEdited(val !== initialDraft);
  };

  const handleExecuteSubmission = async () => {
    setSubmissionError(null);
    try {
      await submitDefenseMutation.mutateAsync({
        id: disputeId,
        data: {
          responseNotes: draftContent,
          sellerConfirmed: true,
        },
      });
    } catch {
      // Error handled by mutation onError
    }
  };

  return (
    <div className="draft-response-section" data-testid="section-draft-response">
      <div className="section-heading" style={{ marginBottom: 12 }}>
        <h2>Dispute defense response statement</h2>
        <span>Editable seller draft</span>
      </div>

      <p className="page-subtitle" style={{ marginTop: 0, marginBottom: 16 }}>
        Review and customize this response draft. Once verified by the seller, export the statement or submit directly to PayPal Sandbox.
      </p>

      {/* Safety Notice */}
      <div className="notice draft-safety-notice" role="alert" data-testid="notice-draft-safety">
        <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 1 }} />
        <div>
          <strong>Seller approval & verification required.</strong> Review all carrier tracking links, delivery scans, and dates before transmitting. No action is ever taken without your explicit confirmation.
        </div>
      </div>

      {/* Missing Evidence Impact Callout */}
      {missingEvidenceImpact && (
        <div className="missing-impact-card" data-testid="card-missing-impact">
          <div className="impact-header">
            <AlertTriangle size={15} />
            <span>Missing evidence impact analysis:</span>
          </div>
          <p className="impact-body">{missingEvidenceImpact}</p>
        </div>
      )}

      {/* Draft Editor Card */}
      <div className="draft-editor-card panel">
        <div className="draft-editor-toolbar">
          <div className="draft-status-indicator">
            <FileText size={14} />
            <span>
              {isEdited ? 'Edited draft (seller modified)' : 'AI-generated response draft'}
            </span>
          </div>

          <div className="draft-toolbar-buttons">
            {isEdited && (
              <button
                type="button"
                className="draft-tool-button"
                onClick={handleReset}
                title="Revert to original AI draft"
                data-testid="button-revert-draft"
              >
                <RotateCcw size={13} />
                <span>Revert to original</span>
              </button>
            )}

            <button
              type="button"
              className={`draft-copy-button ${copied ? 'copied' : ''}`}
              onClick={handleCopy}
              data-testid="button-copy-draft"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? 'Copied to clipboard!' : 'Copy to clipboard'}</span>
            </button>

            <button
              type="button"
              className="btn-export-statement"
              onClick={handleDownload}
              title="Download statement as text file"
              data-testid="button-download-statement"
            >
              {downloaded ? <Check size={13} /> : <Download size={13} />}
              <span>{downloaded ? 'Downloaded!' : 'Export (.txt)'}</span>
            </button>
          </div>
        </div>

        <div className="draft-textarea-wrap">
          <textarea
            className="draft-textarea"
            value={draftContent}
            onChange={(e) => handleChange(e.target.value)}
            rows={14}
            aria-label="Editable dispute response statement"
            placeholder="Dispute defense response statement..."
            data-testid="textarea-draft-response"
          />
        </div>

        <div className="draft-footer">
          <div className="draft-word-count">
            {draftContent.trim().split(/\s+/).filter(Boolean).length} words ·{' '}
            {draftContent.length} characters
          </div>
          <div className="draft-tip">
            Ensure all cited tracking numbers match the verified carrier documentation attached above.
          </div>
        </div>
      </div>

      {/* Existing Submission Receipt if already submitted */}
      {isSubmitted && currentSubmission && (
        <div className="submission-receipt-card" data-testid="card-submission-receipt">
          <div className="receipt-header">
            <div className="receipt-title">
              <CheckCircle2 size={18} />
              <span>Defense Statement Successfully Submitted & Recorded</span>
            </div>
            <span className="receipt-badge">
              {currentSubmission.channel === 'paypal_sandbox' ? 'PayPal Sandbox' : 'Recorded Locally'}
            </span>
          </div>

          <div className="receipt-details-grid">
            <div className="receipt-item">
              <label>Submission ID</label>
              <span>{currentSubmission.id}</span>
            </div>
            <div className="receipt-item">
              <label>Timestamp</label>
              <span>
                {new Date(currentSubmission.submittedAt).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>
            <div className="receipt-item">
              <label>Status</label>
              <span style={{ textTransform: 'uppercase' }}>{currentSubmission.status}</span>
            </div>
            {currentSubmission.paypalHttpStatus && (
              <div className="receipt-item">
                <label>PayPal API Code</label>
                <span>HTTP {currentSubmission.paypalHttpStatus}</span>
              </div>
            )}
          </div>

          {currentSubmission.paypalResponseDetails && (
            <div style={{ marginTop: 8, fontSize: 11, color: '#15803d' }}>
              <strong>Details:</strong> {currentSubmission.paypalResponseDetails}
            </div>
          )}
        </div>
      )}

      {/* Submission Error Banner */}
      {submissionError && (
        <div className="notice evidence-alert-error" role="alert" style={{ marginTop: 12 }} data-testid="alert-submission-error">
          <XCircle size={16} />
          <div>
            <strong>Submission Error:</strong> {submissionError}
          </div>
        </div>
      )}

      {/* Seller Approval and Submission Card (when not yet submitted) */}
      {!isSubmitted && (
        <div className="seller-approval-card" data-testid="card-seller-approval">
          <label className="approval-checkbox-label">
            <input
              type="checkbox"
              checked={sellerConfirmed}
              onChange={(e) => setSellerConfirmed(e.target.checked)}
              disabled={isExpired}
              data-testid="checkbox-seller-confirm"
            />
            <span>
              <strong>Seller Review Confirmation:</strong> I confirm that I have reviewed this response draft, verified all referenced tracking numbers and attached evidence files, and approve submitting this defense statement.
            </span>
          </label>

          {isExpired && (
            <div className="notice" style={{ background: '#fef2f2', borderColor: '#fecaca', color: '#991b1b', fontSize: 11 }}>
              <AlertCircle size={14} />
              <span>Response deadline for this dispute has passed. Submissions are locked.</span>
            </div>
          )}

          <div className="submission-actions-row">
            <div style={{ fontSize: 11, color: '#64748b', display: 'flex', alignItems: 'center', gap: 5 }}>
              <Lock size={12} />
              <span>
                {disputeSource === 'paypal_sandbox'
                  ? 'Ready for PayPal Sandbox Disputes API'
                  : 'Preloaded demonstration scenario'}
              </span>
            </div>

            <button
              type="button"
              className="btn-paypal-submit"
              disabled={!sellerConfirmed || isExpired || submitDefenseMutation.isPending}
              onClick={() => setShowConfirmModal(true)}
              data-testid="button-open-submit-modal"
            >
              {submitDefenseMutation.isPending ? (
                <>
                  <RefreshCw size={13} className="spin" />
                  <span>Submitting to PayPal...</span>
                </>
              ) : (
                <>
                  <Send size={13} />
                  <span>Submit to PayPal Sandbox</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Submission Confirmation Modal */}
      {showConfirmModal && (
        <div className="modal-overlay" role="dialog" aria-modal="true" data-testid="modal-submission-confirm">
          <div className="modal-card">
            <div className="modal-header">
              <h3>
                <CreditCard size={16} />
                <span>Confirm PayPal Sandbox Submission</span>
              </h3>
              <button
                type="button"
                style={{ background: 'none', border: 'none', color: '#ffffff', cursor: 'pointer', fontSize: 18 }}
                onClick={() => setShowConfirmModal(false)}
                aria-label="Close dialog"
              >
                ×
              </button>
            </div>

            <div className="modal-body">
              <p style={{ marginTop: 0 }}>
                You are about to transmit this official merchant defense package to the <strong>PayPal Sandbox Disputes API</strong>:
              </p>

              <div className="modal-dispute-pill">
                <span><strong>Dispute ID:</strong> {disputeId}</span>
                <span><strong>Amount at Risk:</strong> {currency} {disputeAmount.toFixed(2)}</span>
              </div>

              <div className="modal-warning-callout">
                <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  <strong>Important Notice:</strong> This action will send an authenticated request to PayPal Sandbox (<code>POST /v1/customer/disputes/{disputeId}/provide-evidence</code>). The defense statement and attached documentation will become part of the official processor record.
                </div>
              </div>

              <div style={{ background: '#f8fafc', padding: '10px 12px', borderRadius: 6, border: '1px solid #e2e8f0', fontSize: 11, maxHeight: 120, overflowY: 'auto' }}>
                <strong style={{ display: 'block', marginBottom: 4, color: '#334155' }}>Statement Excerpt:</strong>
                <span style={{ color: '#64748b', fontStyle: 'italic' }}>
                  "{draftContent.slice(0, 220)}..."
                </span>
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn-struct-cancel"
                onClick={() => setShowConfirmModal(false)}
                disabled={submitDefenseMutation.isPending}
                data-testid="button-cancel-modal"
              >
                Cancel
              </button>

              <button
                type="button"
                className="btn-paypal-submit"
                onClick={handleExecuteSubmission}
                disabled={submitDefenseMutation.isPending}
                data-testid="button-confirm-submit"
              >
                {submitDefenseMutation.isPending ? (
                  <>
                    <RefreshCw size={13} className="spin" />
                    <span>Transmitting to PayPal...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={13} />
                    <span>Confirm & Send to PayPal Sandbox</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Recommended Evidence Checklist */}
      {recommendedChecklist.length > 0 && (
        <div className="draft-checklist-section" data-testid="section-recommended-checklist">
          <h3>Actionable checklist before submission:</h3>
          <ul className="draft-checklist-items">
            {recommendedChecklist.map((item, idx) => (
              <li key={`${idx}-${item}`}>
                <span className="checklist-bullet">✓</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
