import type { ClaimEvidenceMappingItem } from '@workspace/api-client-react';
import { CheckCircle2, AlertTriangle, HelpCircle, ShieldAlert, FileText } from 'lucide-react';

interface ClaimEvidenceMatrixProps {
  mappings?: ClaimEvidenceMappingItem[];
}

export function ClaimEvidenceMatrix({ mappings }: ClaimEvidenceMatrixProps) {
  const items = mappings ?? [];

  if (items.length === 0) {
    return (
      <div className="panel empty-state" data-testid="state-matrix-empty">
        <ShieldAlert size={20} style={{ margin: '0 auto 8px', color: '#9a835c' }} />
        <div>No claim-evidence mapping available yet. Run AI analysis to map claims against verified records.</div>
      </div>
    );
  }

  return (
    <div className="claim-matrix-container" data-testid="container-claim-matrix">
      <div className="section-heading" style={{ marginBottom: 12 }}>
        <h2>Claim-evidence matrix</h2>
        <span>{items.length} claim {items.length === 1 ? 'evaluation' : 'evaluations'}</span>
      </div>

      <p className="page-subtitle" style={{ marginTop: 0, marginBottom: 16 }}>
        Each customer claim is evaluated against verified merchant records to determine evidentiary support or highlight critical gaps.
      </p>

      <div className="claim-matrix-list" role="list">
        {items.map((item, index) => {
          const status = item.evidenceStatus;
          const config = getStatusConfig(status);

          return (
            <div
              key={`${index}-${item.customerClaim.slice(0, 20)}`}
              className={`claim-matrix-card claim-card-${status}`}
              data-testid={`card-claim-${index}`}
            >
              <div className="claim-card-header">
                <span className={`claim-status-pill status-${status}`} data-testid={`pill-claim-status-${index}`}>
                  {config.icon}
                  <span>{config.label}</span>
                </span>
                <span className="claim-card-num">Claim #{index + 1}</span>
              </div>

              <div className="claim-card-body">
                <div className="claim-quote-wrap">
                  <div className="claim-section-label">Customer statement / dispute claim:</div>
                  <blockquote className="claim-quote">"{item.customerClaim}"</blockquote>
                </div>

                <div className="claim-details-wrap">
                  <div className="claim-section-label">Evidence evaluation & findings:</div>
                  <p className="claim-details-text">{item.details}</p>
                </div>

                {item.sourceOrDocument && (
                  <div className="claim-source-ref" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 8, fontSize: 11, color: '#68737c', background: '#f5f4ef', padding: '3px 8px', borderRadius: 4 }}>
                    <FileText size={12} />
                    <span>Reference: <strong>{item.sourceOrDocument}</strong></span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function getStatusConfig(status: ClaimEvidenceMappingItem['evidenceStatus']) {
  switch (status) {
    case 'supporting':
      return {
        label: 'Supported by Evidence',
        icon: <CheckCircle2 size={13} />,
      };
    case 'contradictory':
      return {
        label: 'Contradicts Records',
        icon: <AlertTriangle size={13} />,
      };
    case 'missing':
      return {
        label: 'Missing Evidence',
        icon: <HelpCircle size={13} />,
      };
    case 'unverified':
      return {
        label: 'Unverified Information',
        icon: <HelpCircle size={13} />,
      };
    default:
      return {
        label: status,
        icon: <HelpCircle size={13} />,
      };
  }
}

