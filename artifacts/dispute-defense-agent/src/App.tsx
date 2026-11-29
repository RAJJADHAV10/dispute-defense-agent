import { useMemo, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getApiHealthCheckQueryKey, getGetDisputeQueryKey, useAnalyzeDemoDispute, useApiHealthCheck, useGetActivity, useGetDashboardSummary, useGetDispute, useGetDisputes, useGetPayPalDisputes, useGetPayPalStatus } from '@workspace/api-client-react';
import type { ActivityEntry, Dispute, DisputeAnalysis, PayPalDisputeSummary } from '@workspace/api-client-react';
import { Activity, AlertCircle, ArrowLeft, ArrowRight, Check, ClipboardList, Clock3, CreditCard, Download, FileCheck2, LayoutDashboard, RefreshCw, Search, Settings, ShieldAlert, ShieldCheck, Sparkles } from 'lucide-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { EvidenceManager } from '@/components/evidence-manager';
import { ClaimEvidenceMatrix } from '@/components/claim-evidence-matrix';
import { DraftResponseEditor } from '@/components/draft-response-editor';
import { WorthFightingPanel } from '@/components/worth-fighting-panel';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import { Link, Route, Switch, useLocation, useParams, Router as WouterRouter } from 'wouter';

const queryClient = new QueryClient();

const navItems = [
  { href: '/', label: 'Overview', icon: LayoutDashboard },
  { href: '/disputes', label: 'Disputes', icon: ClipboardList },
  { href: '/paypal-sandbox', label: 'PayPal Sandbox', icon: CreditCard },
  { href: '/evidence', label: 'Evidence', icon: FileCheck2 },
  { href: '/activity', label: 'Activity Log', icon: Activity },
  { href: '/settings', label: 'Settings & Status', icon: Settings },
];

function dateLabel(value: string, options?: Intl.DateTimeFormatOptions) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || 'Date not available';
  return new Intl.DateTimeFormat('en-US', options ?? { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

function money(amount: number, currency = 'USD') {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount);
}

function paypalMoney(amount: string | null, currency: string | null) {
  if (!amount) return '—';
  const numeric = Number(amount);
  if (Number.isFinite(numeric) && currency && /^[A-Z]{3}$/.test(currency)) {
    try {
      return money(numeric, currency);
    } catch {
      return `${amount} ${currency}`;
    }
  }
  return `${amount}${currency ? ` ${currency}` : ''}`;
}

function optionalDateLabel(value: string | null) {
  return value ? dateLabel(value, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Not provided';
}

function statusLabel(status: Dispute['status']) {
  return status.replaceAll('_', ' ');
}

function StatusPill({ status }: { status: Dispute['status'] }) {
  return <span className={`status status-${status}`} data-testid={`status-${status}`}>{statusLabel(status)}</span>;
}

function getDeadlineUrgency(deadlineStr: string): { label: string; className: string } {
  const deadline = new Date(deadlineStr);
  if (Number.isNaN(deadline.getTime())) return { label: 'Date invalid', className: 'ample' };
  const now = new Date();
  const diffMs = deadline.getTime() - now.getTime();
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays <= 2) {
    return { label: diffDays <= 0 ? 'Due today' : `${diffDays}d left · Urgent`, className: 'urgent' };
  }
  if (diffDays <= 5) {
    return { label: `${diffDays}d left · Approaching`, className: 'approaching' };
  }
  return { label: `${diffDays}d left`, className: 'ample' };
}

function DataState({ loading, error, retry, empty, children }: { loading?: boolean; error?: boolean; retry?: () => void; empty?: boolean; children?: ReactNode }) {
  if (loading) return <div className="panel skeleton" aria-label="Loading demo records" data-testid="state-loading"><div className="skeleton-line" /><div className="skeleton-line short" /><div className="skeleton-line" /></div>;
  if (error) return <div className="panel error-state" role="alert" data-testid="state-error"><AlertCircle size={20} style={{ margin: '0 auto 9px' }} /><div>Demo records could not be reached.</div><button className="retry-button" onClick={retry} data-testid="button-retry">Try again</button></div>;
  if (empty) return <div className="panel empty-state" data-testid="state-empty"><div className="empty-mark"><ClipboardList size={18} /></div><div>No demo records to show yet.</div></div>;
  return <>{children}</>;
}

function CaseRow({ dispute, onAnalyze, analysisPending = false, analyzingId }: { dispute: Dispute; onAnalyze?: (id: string) => void; analysisPending?: boolean; analyzingId?: string | null }) {
  const isAnalyzing = analysisPending && analyzingId === dispute.id;
  const isPayPal = dispute.source === 'paypal_sandbox';
  const urgency = getDeadlineUrgency(dispute.responseDeadline);
  return (
    <div className={`case-row ${onAnalyze ? 'has-analysis' : ''}`} role="row" data-testid={`row-dispute-${dispute.id}`}>
      <span className="case-id case-cell" role="cell" data-label="Case ID">
        <Link href={`/disputes/${encodeURIComponent(dispute.id)}`} className="case-id-link" data-testid={`link-dispute-${dispute.id}`}>{dispute.id}</Link>
        <div>
          {isPayPal ? (
            <span className="source-tag source-tag-paypal" data-testid={`badge-source-paypal-${dispute.id}`}>
              <CreditCard size={10} /> PayPal Sandbox
            </span>
          ) : (
            <span className="source-tag source-tag-demo" data-testid={`badge-source-demo-${dispute.id}`}>
              <ShieldCheck size={10} /> Demo Case
            </span>
          )}
        </div>
      </span>
      <span className="case-amount case-cell" role="cell" data-label="Order Amount">{money(dispute.amount, dispute.currency)}</span>
      <span className="case-reason case-cell" role="cell" data-label="Dispute Reason">{dispute.reason}</span>
      <span className="case-deadline case-cell" role="cell" data-label="Response Deadline">
        <div>{dateLabel(dispute.responseDeadline, { month: 'short', day: 'numeric', year: 'numeric' })}</div>
        <span className={`deadline-badge ${urgency.className}`}>{urgency.label}</span>
      </span>
      <span className="case-status case-cell" role="cell" data-label="Status"><StatusPill status={dispute.status} /></span>
      <span className="case-action case-cell" role="cell" data-label="Recommended Action">
        <span>{dispute.recommendedAction}</span>
        <small>{isPayPal ? 'Live PayPal Sandbox guidance · seller review required' : 'Static demo guidance · not an AI prediction'}</small>
      </span>
      {onAnalyze && <span className="case-analysis case-cell" role="cell" data-label="AI analysis"><button className="analysis-button" onClick={() => onAnalyze(dispute.id)} disabled={analysisPending} aria-label={`Analyze dispute ${dispute.id}`} data-testid={`button-analyze-${dispute.id}`}>{isAnalyzing ? <RefreshCw size={13} className="spin" /> : <Sparkles size={13} />}{isAnalyzing ? 'Analyzing' : 'Analyze'}</button></span>}
    </div>
  );
}

function CaseList({ disputes, loading, error, retry, compact = false, showAnalyze = false, onAnalyze, analysisPending = false, analyzingId }: { disputes?: Dispute[]; loading: boolean; error: boolean; retry: () => void; compact?: boolean; showAnalyze?: boolean; onAnalyze?: (id: string) => void; analysisPending?: boolean; analyzingId?: string | null }) {
  const records = disputes ?? [];
  return (
    <>
      <div className="case-table" role="table" aria-label="Simulated disputes">
        {!compact && <div className={`table-head ${showAnalyze ? 'has-analysis' : ''}`} role="row"><span role="columnheader">Case ID</span><span role="columnheader">Order Amount</span><span role="columnheader">Dispute Reason</span><span role="columnheader">Response Deadline</span><span role="columnheader">Status</span><span role="columnheader">Recommended Action</span>{showAnalyze && <span role="columnheader">AI analysis</span>}</div>}
        <DataState loading={loading} error={error} retry={retry} empty={!loading && !error && records.length === 0}>
          {records.map((item) => <CaseRow key={item.id} dispute={item} onAnalyze={showAnalyze ? onAnalyze : undefined} analysisPending={analysisPending} analyzingId={analyzingId} />)}
        </DataState>
      </div>
    </>
  );
}

function getRecommendationMeta(rec: string | undefined): { label: string; className: string; description: string } {
  const normalized = (rec || '').toUpperCase();
  if (normalized.includes('CONTEST_WITH_CAUTION')) {
    return {
      label: 'Contest with Caution',
      className: 'rec-caution',
      description: 'Evidence moderately supports merchant, but notable gaps exist. Proceed carefully.',
    };
  }
  if (normalized.includes('CONTEST')) {
    return {
      label: 'Contest Dispute',
      className: 'rec-contest',
      description: 'Strong verified evidence directly refutes customer claim.',
    };
  }
  if (normalized.includes('GATHER')) {
    return {
      label: 'Gather More Evidence',
      className: 'rec-gather',
      description: 'Current records are insufficient to contest safely. Additional proof recommended.',
    };
  }
  return {
    label: 'Consider Accepting',
    className: 'rec-accept',
    description: 'Evidence favors customer claim or cost of dispute exceeds potential recovery.',
  };
}

function exportDefenseStatement(result: DisputeAnalysis) {
  const recMeta = getRecommendationMeta(result.analysis.recommendation);
  const lines = [
    `DISPUTE DEFENSE STATEMENT & EVIDENCE SUMMARY`,
    `Generated by Dispute Defense Agent (PayPal AI Hackathon 2026)`,
    `Timestamp: ${new Date().toISOString()}`,
    `----------------------------------------------------------------------`,
    `DISPUTE INFORMATION:`,
    `Case ID: ${result.disputeId}`,
    `Reason: ${result.disputeReason}`,
    `Disputed Amount: ${result.disputedAmount} ${result.currency}`,
    `Response Deadline: ${result.responseDeadline ?? 'Not provided'}`,
    `Data Source: ${result.analysis.sourceAttribution ?? 'Dispute Defense System'}`,
    ``,
    `AI RECOMMENDATION & CONFIDENCE:`,
    `Recommendation: ${recMeta.label} (${result.analysis.recommendation})`,
    `Explanation: ${result.analysis.explanation}`,
    `Confidence: ${(result.analysis.confidenceLevel ?? result.analysis.confidence ?? 'medium').toUpperCase()} (${result.analysis.confidenceExplanation ?? 'Review completed'})`,
    `Evidence Completeness Score: ${result.analysis.evidenceCompletenessScore ?? 0}/100`,
    ``,
    `VERIFIED FACTS:`,
    ...(result.analysis.verifiedFacts?.length ? result.analysis.verifiedFacts.map((f) => ` - ${f}`) : [' - None recorded']),
    ``,
    `EVIDENCE ON FILE:`,
    ...(result.evidenceCurrentlyAvailable.length ? result.evidenceCurrentlyAvailable.map((e) => ` - ${e}`) : [' - No files uploaded']),
    ``,
    `MISSING / WEAK EVIDENCE:`,
    ...(result.analysis.missingOrWeakEvidence?.length ? result.analysis.missingOrWeakEvidence.map((m) => ` - ${m}`) : [' - None identified']),
    ``,
    `CLAIM-EVIDENCE MAPPING:`,
    ...(result.analysis.claimEvidenceMapping?.length ? result.analysis.claimEvidenceMapping.map((c) => ` [${c.evidenceStatus.toUpperCase()}] "${c.customerClaim}": ${c.details} (Source: ${c.sourceOrDocument ?? 'General'})`) : [' - No claims mapped']),
    ``,
    `MISSING EVIDENCE IMPACT:`,
    result.analysis.missingEvidenceImpact,
    ``,
    `SELLER RESPONSE DRAFT (FOR SELLER REVIEW & MANUAL SUBMISSION):`,
    `----------------------------------------------------------------------`,
    result.analysis.draftResponse,
    `----------------------------------------------------------------------`,
    `DISCLAIMER:`,
    result.disclaimer,
    `CRITICAL: Automatic submission to PayPal is strictly disabled. This document`,
    `is prepared for seller review and approval prior to manual submission.`,
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `defense_statement_${result.disputeId}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function AnalysisItems({ items, emptyText }: { items: string[]; emptyText: string }) {
  if (items.length === 0) return <p className="analysis-empty-copy">{emptyText}</p>;
  return <ul className="analysis-list">{items.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>;
}

function getProviderInfo(result: DisputeAnalysis): {
  name: string;
  className: string;
  icon: typeof Sparkles | typeof ShieldAlert;
} {
  const disclaimer = result.disclaimer.toLowerCase();
  const note = result.evidenceAvailabilityNote.toLowerCase();

  if (
    disclaimer.includes('rules-based') ||
    disclaimer.includes('fallback') ||
    note.includes('fallback')
  ) {
    return {
      name: 'Rules-Based Fallback Engine',
      className: 'provider-fallback',
      icon: ShieldAlert,
    };
  }
  if (disclaimer.includes('gemini')) {
    return {
      name: 'Gemini 2.5 Flash',
      className: 'provider-gemini',
      icon: Sparkles,
    };
  }
  return {
    name: 'Grok-2 (xAI)',
    className: 'provider-grok',
    icon: Sparkles,
  };
}

function DisputeAnalysisPanel({ result, disputeSource }: { result: DisputeAnalysis; disputeSource?: string }) {
  const provider = getProviderInfo(result);
  const ProviderIcon = provider.icon;
  const recMeta = getRecommendationMeta(result.analysis.recommendation);
  const completeness = result.analysis.evidenceCompletenessScore ?? (result.evidenceCurrentlyAvailable.length > 0 ? 60 : 20);
  const completenessTier = completeness >= 70 ? 'high' : completeness >= 40 ? 'medium' : 'low';
  const isExpired = result.responseDeadline ? new Date(result.responseDeadline).getTime() < Date.now() : false;
  const resolvedSource = disputeSource ?? (result.analysis.sourceAttribution?.toLowerCase().includes('paypal') ? 'paypal_sandbox' : 'simulated_demo');

  return (
    <section className="panel analysis-panel" aria-labelledby="analysis-panel-title" data-testid="panel-dispute-analysis">
      <div className="analysis-panel-head">
        <div>
          <div className="analysis-source" style={{ marginBottom: 6 }}>
            <span
              className={`provider-badge ${provider.className}`}
              data-testid={`badge-provider-${provider.className}`}
            >
              <ProviderIcon size={12} />
              <span>{provider.name}</span>
            </span>
          </div>
          <h2 id="analysis-panel-title">Evidence & defense analysis</h2>
          <p>Case {result.disputeId} · informational review only · seller approval required</p>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
          <span className={`analysis-confidence confidence-${result.analysis.confidenceLevel ?? result.analysis.confidence}`} data-testid="text-analysis-confidence">
            Confidence: {(result.analysis.confidenceLevel ?? result.analysis.confidence ?? 'medium').toUpperCase()}
          </span>
          <button
            type="button"
            className="draft-action-btn"
            style={{ padding: '4px 10px', fontSize: 10 }}
            onClick={() => exportDefenseStatement(result)}
            title="Download full defense summary and draft as text file"
            data-testid="button-export-statement"
          >
            <Download size={12} /> Export Statement
          </button>
        </div>
      </div>

      <div className="analysis-facts">
        <div><div className="analysis-label">Dispute reason</div><strong>{result.disputeReason}</strong></div>
        <div><div className="analysis-label">Amount</div><strong>{money(result.disputedAmount, result.currency)}</strong></div>
        <div><div className="analysis-label">Response deadline</div><strong>{optionalDateLabel(result.responseDeadline)}</strong></div>
      </div>

      {/* Worth Fighting? Decision Engine Section */}
      <WorthFightingPanel
        assessment={result.worthFighting ?? result.analysis.worthFighting}
        disputeAmount={result.disputedAmount}
        currency={result.currency}
        responseDeadline={result.responseDeadline}
        onUploadEvidenceClick={() => {
          const el = document.getElementById('section-evidence-manager');
          el?.scrollIntoView({ behavior: 'smooth' });
        }}
      />

      <div className="analysis-recommendation" data-testid="text-analysis-recommendation">
        <div className="analysis-label">Recommendation · Seller review required</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '8px 0 6px', flexWrap: 'wrap' }}>
          <span className={`rec-pill ${recMeta.className}`} data-testid="badge-recommendation-tier">
            {recMeta.label}
          </span>
          <span style={{ fontSize: 11, color: '#687278' }}>{recMeta.description}</span>
        </div>
        <p>{result.analysis.explanation}</p>
        {result.analysis.recommendationReasoning && (
          <div style={{ fontSize: 11, color: '#556066', marginTop: 4 }}>
            <strong>Strategic Reasoning:</strong> {result.analysis.recommendationReasoning}
          </div>
        )}
        <div className="analysis-confidence-note">
          <strong>Confidence rationale:</strong> {result.analysis.confidenceExplanation}
        </div>
      </div>

      {/* Evidence Completeness Card */}
      <div className="completeness-card" data-testid="card-evidence-completeness">
        <div className="completeness-header">
          <span className="completeness-title">
            <FileCheck2 size={14} /> Evidence Completeness Assessment
          </span>
          <span className={`completeness-score score-${completenessTier}`}>
            {completeness} / 100
          </span>
        </div>
        <div className="completeness-bar">
          <div
            className={`completeness-fill ${completenessTier}`}
            style={{ width: `${Math.min(100, Math.max(0, completeness))}%` }}
          />
        </div>
        <p className="completeness-note">
          {(result.analysis as unknown as { evidenceCompletenessExplanation?: string }).evidenceCompletenessExplanation ||
            (completeness >= 70
              ? 'Strong evidentiary record on file. Contains verified extracted text directly addressing core transaction facts.'
              : completeness >= 40
              ? 'Moderate evidence. Basic documentation is present, but additional verified records would strengthen the merchant defense.'
              : 'Minimal evidence on file. Recommend uploading proof of delivery or written customer communications before contesting.')}
        </p>
      </div>

      {/* Summary of Dispute if available */}
      {result.analysis.disputeSummary && (
        <div style={{ background: '#f5f4ef', border: '1px solid #e7e2d6', borderRadius: 6, padding: '10px 14px', margin: '14px 0', fontSize: 11, color: '#2f3b46', lineHeight: 1.5 }}>
          <strong>Executive Summary:</strong> {result.analysis.disputeSummary}
        </div>
      )}

      {/* Verified Facts & Contradictory Evidence & Unverified Claims */}
      <div className="analysis-sections">
        {result.analysis.verifiedFacts && result.analysis.verifiedFacts.length > 0 && (
          <section className="analysis-subsection">
            <h3>Verified facts ({result.analysis.verifiedFacts.length})</h3>
            <AnalysisItems items={result.analysis.verifiedFacts} emptyText="No verified facts recorded." />
          </section>
        )}
        <section className="analysis-subsection">
          <h3>Evidence on file ({result.evidenceCurrentlyAvailable.length})</h3>
          <AnalysisItems items={result.evidenceCurrentlyAvailable} emptyText="No evidence files or verified seller records are attached to this case." />
          <p className="analysis-source-note">{result.evidenceAvailabilityNote}</p>
        </section>
        {result.analysis.contradictoryEvidence && result.analysis.contradictoryEvidence.length > 0 && (
          <section className="analysis-subsection">
            <h3 style={{ color: '#c53030' }}>Contradictory evidence ({result.analysis.contradictoryEvidence.length})</h3>
            <AnalysisItems items={result.analysis.contradictoryEvidence} emptyText="No contradictory evidence identified." />
          </section>
        )}
        <section className="analysis-subsection">
          <h3>Missing or weak evidence</h3>
          <AnalysisItems items={result.analysis.missingOrWeakEvidence ?? []} emptyText="The analysis did not identify specific evidence gaps." />
        </section>
        <section className="analysis-subsection">
          <h3>Recommended evidence checklist</h3>
          <AnalysisItems items={result.analysis.recommendedEvidenceChecklist ?? []} emptyText="No additional checklist items were generated." />
        </section>
        {result.analysis.unverifiedClaims && result.analysis.unverifiedClaims.length > 0 && (
          <section className="analysis-subsection">
            <h3>Unverified claims ({result.analysis.unverifiedClaims.length})</h3>
            <AnalysisItems items={result.analysis.unverifiedClaims} emptyText="All claims evaluated against evidence." />
          </section>
        )}
      </div>

      {/* Claim-Evidence Matrix */}
      <ClaimEvidenceMatrix mappings={result.analysis.claimEvidenceMapping} />

      {/* AI Response Draft with Editor & Copy Button */}
      <DraftResponseEditor
        initialDraft={result.analysis.draftResponse}
        missingEvidenceImpact={result.analysis.missingEvidenceImpact}
        recommendedChecklist={result.analysis.recommendedEvidenceChecklist}
        disputeId={result.disputeId}
        disputeSource={resolvedSource}
        disputeAmount={result.disputedAmount}
        currency={result.currency}
        isExpired={isExpired}
      />

      <div className="analysis-disclaimer"><AlertCircle size={15} /><span>{result.disclaimer}</span></div>
    </section>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const isSandboxRoute = location === '/paypal-sandbox';
  const isSettingsRoute = location === '/settings';
  const health = useApiHealthCheck({ query: { queryKey: getApiHealthCheckQueryKey(), refetchInterval: 60_000 } });
  const label = location === '/' ? 'Overview' : location.startsWith('/disputes/') ? 'Case details' : navItems.find((item) => item.href === location)?.label ?? 'Workspace';
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link href="/" className="brand" data-testid="link-brand">
          <div className="brand-mark"><ShieldCheck size={19} /></div>
          <div><div className="brand-name">Dispute Defense</div><div className="brand-sub">Seller workspace</div></div>
        </Link>
        <div className={`demo-flag ${isSandboxRoute ? 'sandbox-flag' : ''}`}><span className="demo-dot" />{isSandboxRoute ? 'PayPal Sandbox · read-only' : isSettingsRoute ? 'Security & Control' : 'Unified Workspace'}</div>
        <div className="nav-label">Workspace</div>
        <nav className="nav-list" aria-label="Main navigation">
          {navItems.map(({ href, label: itemLabel, icon: Icon }) => (
            <Link key={href} href={href} className={`nav-link ${location === href ? 'active' : ''}`} aria-label={itemLabel} aria-current={location === href ? 'page' : undefined} data-testid={`link-nav-${itemLabel.toLowerCase().replaceAll(' ', '-')}`}>
              <Icon size={16} strokeWidth={1.8} /><span>{itemLabel}</span>
            </Link>
          ))}
        </nav>
        <div className="side-bottom">
          <div className="connection"><span className={`connection-dot ${health.isSuccess ? 'online' : ''}`} />{health.isLoading ? 'Checking API' : health.isError ? 'API unavailable' : 'Application API available'}</div>
          <p className="side-note">This checks the application API. PayPal Sandbox status is verified separately.</p>
        </div>
      </aside>
      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb">Merchant workspace <span style={{ padding: '0 7px', color: '#b0aca2' }}>/</span> {label}</div>
          <div className="top-right"><span className={`top-demo ${isSandboxRoute ? 'top-sandbox' : ''}`}>{isSandboxRoute ? 'PayPal Sandbox · read-only' : 'PayPal AI Hackathon 2026'}</span><div className="owner"><span className="owner-mark">SD</span> Seller desk</div></div>
        </header>
        {children}
      </main>
    </div>
  );
}

function PageIntro({ eyebrow, title, subtitle, action }: { eyebrow: string; title: string; subtitle: string; action?: ReactNode }) {
  return <div className="page-head"><div><div className="eyebrow">{eyebrow}</div><h1 className="page-title">{title}</h1><p className="page-subtitle">{subtitle}</p></div>{action}</div>;
}

function OverviewPage() {
  const [sourceFilter, setSourceFilter] = useState<'all' | 'paypal_sandbox' | 'simulated_demo'>('all');
  const querySource = sourceFilter === 'paypal_sandbox' ? ('sandbox' as const) : sourceFilter === 'simulated_demo' ? ('demo' as const) : undefined;
  const summary = useGetDashboardSummary(querySource ? { source: querySource } : undefined);
  const disputesQuery = useGetDisputes(querySource ? { source: querySource } : undefined);
  const disputes = disputesQuery.data ?? [];
  const upcoming = [...disputes].filter((item) => item.status !== 'resolved').sort((a, b) => new Date(a.responseDeadline).getTime() - new Date(b.responseDeadline).getTime()).slice(0, 3);
  const summaryData = summary.data;

  return (
    <div className="content">
      <PageIntro
        eyebrow={sourceFilter === 'paypal_sandbox' ? 'Seller operations · PayPal Sandbox (Live)' : sourceFilter === 'simulated_demo' ? 'Seller operations · Simulated Demo' : 'Seller operations · Unified Workspace'}
        title="Dispute overview"
        subtitle="A clear view of open cases, upcoming deadlines, and evidence-backed defense preparation."
        action={<Link href="/disputes" className="text-link" data-testid="link-all-disputes">Review disputes <ArrowRight size={14} /></Link>}
      />

      <div className="source-filter-group" data-testid="group-overview-source-filters">
        <button
          className={`source-filter-btn ${sourceFilter === 'all' ? 'active' : ''}`}
          onClick={() => setSourceFilter('all')}
          data-testid="filter-overview-source-all"
        >
          All Sources ({summaryData?.totalDisputes ?? disputes.length})
        </button>
        <button
          className={`source-filter-btn ${sourceFilter === 'paypal_sandbox' ? 'active' : ''}`}
          onClick={() => setSourceFilter('paypal_sandbox')}
          data-testid="filter-overview-source-sandbox"
        >
          <CreditCard size={13} /> PayPal Sandbox ({summaryData?.sandboxDisputesCount ?? 0})
        </button>
        <button
          className={`source-filter-btn ${sourceFilter === 'simulated_demo' ? 'active' : ''}`}
          onClick={() => setSourceFilter('simulated_demo')}
          data-testid="filter-overview-source-demo"
        >
          <ShieldCheck size={13} /> Simulated Demo ({summaryData?.demoDisputesCount ?? 5})
        </button>
      </div>

      <div className="notice" role="note">
        {sourceFilter === 'paypal_sandbox' ? (
          <>
            <CreditCard size={16} />
            <div><strong>PayPal Sandbox workspace.</strong> Displaying live dispute metrics from the PayPal Sandbox Disputes API. No responses or payment actions are executed automatically.</div>
          </>
        ) : sourceFilter === 'simulated_demo' ? (
          <>
            <ShieldCheck size={16} />
            <div><strong>Demo workspace.</strong> All cases and activity are simulated. Guidance and AI drafts are for human review only; nothing here connects to a live payment provider.</div>
          </>
        ) : (
          <>
            <ShieldCheck size={16} />
            <div><strong>Unified workspace.</strong> Unified view tracking both live PayPal Sandbox dispute records and sample demonstration cases. Each record is explicitly labeled with its verified source.</div>
          </>
        )}
      </div>

      <div className="summary-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))' }}>
        <div className="metric" data-testid="metric-total-disputes">
          <div className="metric-label">Total Disputes</div>
          <div className="metric-value">{summary.isLoading ? '—' : summaryData?.totalDisputes ?? disputes.length}</div>
          <div className="metric-foot">
            {sourceFilter === 'all'
              ? `${summaryData?.sandboxDisputesCount ?? 0} Sandbox · ${summaryData?.demoDisputesCount ?? 0} Demo`
              : sourceFilter === 'paypal_sandbox'
                ? 'Live PayPal Sandbox records'
                : 'Simulated demonstration cases'}
          </div>
        </div>
        <div className="metric" data-testid="metric-money-at-risk">
          <div className="metric-label">Money at Risk</div>
          <div className="metric-value">{summary.isLoading ? '—' : summaryData ? money(summaryData.moneyAtRisk) : '—'}</div>
          <div className="metric-foot">Across {summaryData?.openDisputes ?? 0} active open disputes</div>
        </div>
        <div className="metric" data-testid="metric-money-recovered">
          <div className="metric-label">{sourceFilter === 'simulated_demo' ? 'Simulated Recovery' : 'PayPal Recovery'}</div>
          <div className="metric-value" style={{ color: '#2e7d32' }}>{summary.isLoading ? '—' : summaryData ? money(summaryData.moneyRecovered ?? 0) : '—'}</div>
          <div className="metric-foot">
            {sourceFilter === 'simulated_demo'
              ? `${summaryData?.casesResolved ?? 0} simulated resolved case`
              : `${summaryData?.casesResolved ?? 0} PayPal Sandbox resolved`}
          </div>
        </div>
        <div className="metric" data-testid="metric-open-disputes">
          <div className="metric-label">Requires Action</div>
          <div className="metric-value">{summary.isLoading ? '—' : summaryData?.casesNeedingResponse ?? summaryData?.openDisputes ?? '—'}</div>
          <div className="metric-foot">{summaryData?.casesUnderReview ?? 0} currently under review</div>
        </div>
        <div className="metric" data-testid="metric-upcoming-deadlines">
          <div className="metric-label">Upcoming Deadlines</div>
          <div className="metric-value" style={{ color: (summaryData?.deadlinesUrgent ?? 0) > 0 ? '#b71c1c' : undefined }}>{summary.isLoading ? '—' : summaryData?.upcomingDeadlines ?? '—'}</div>
          <div className="metric-foot">{summaryData?.deadlinesUrgent ?? 0} urgent (≤3d) · {summaryData?.deadlinesApproaching ?? 0} soon (≤7d)</div>
        </div>
        <div className="metric" data-testid="metric-defense-drafts">
          <div className="metric-label">Defense Drafts</div>
          <div className="metric-value">{summary.isLoading ? '—' : (summaryData as { draftsCount?: number } | undefined)?.draftsCount ?? 0}</div>
          <div className="metric-foot">Generated for review (not submitted)</div>
        </div>
        <div className="metric" data-testid="metric-defense-submissions">
          <div className="metric-label">{sourceFilter === 'simulated_demo' ? 'Demo Submissions' : 'Submitted Defenses'}</div>
          <div className="metric-value">{summary.isLoading ? '—' : summaryData?.submissionsCount ?? 0}</div>
          <div className="metric-foot">
            {sourceFilter === 'simulated_demo'
              ? 'Locally recorded demo defenses'
              : 'Verified PayPal Sandbox submissions'}
          </div>
        </div>
        <div className="metric" data-testid="metric-time-saved">
          <div className="metric-label">Est. Time Saved</div>
          <div className="metric-value">{summary.isLoading ? '—' : `${summaryData?.timeSavedHours ?? 0}h`}</div>
          <div className="metric-foot">Estimated gathering & drafting</div>
        </div>
      </div>

      {sourceFilter === 'paypal_sandbox' && summaryData?.totalDisputes === 0 && (
        <div className="panel sandbox-empty" style={{ margin: '16px 0 24px' }} data-testid="overview-paypal-empty">
          <div className="empty-mark"><CreditCard size={18} /></div>
          <strong>Connected to PayPal Sandbox · 0 Active Disputes</strong>
          <p>
            Your PayPal Sandbox account is authenticated. There are currently 0 open disputes returned by the PayPal Sandbox API.
            All metrics reflect authentic provider records with no simulated numbers substituted.
          </p>
        </div>
      )}
      {summary.isError && <div className="notice" role="alert"><AlertCircle size={15} />Summary metrics could not be loaded. <button className="retry-button" style={{ margin: '-5px 0 0 auto' }} onClick={() => summary.refetch()} data-testid="button-retry-summary">Retry summary</button></div>}
      <div className="section-heading"><h2>Cases to review</h2><span>Newest deadlines first</span></div>
      <div className="panel case-list"><CaseList disputes={upcoming} loading={disputesQuery.isLoading} error={disputesQuery.isError} retry={() => disputesQuery.refetch()} compact /></div>
      <div className="dashboard-lower">
        <div>
          <div className="section-heading"><h2>Deadline watch</h2><span>Upcoming response dates</span></div>
          <div className="deadline-card">
            <h3>Keep the next date in view.</h3><p>Use the case detail to inspect the deadline and prepare your own review. Dates are verified against provider records.</p>
            {upcoming.length ? upcoming.map((item) => {
              const urgency = getDeadlineUrgency(item.responseDeadline);
              return (
                <div className="deadline-item" key={item.id}>
                  <span><strong>{item.orderId}</strong> · {item.customerName}</span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className={`deadline-badge ${urgency.className}`}>{urgency.label}</span>
                    <span>{dateLabel(item.responseDeadline, { month: 'short', day: 'numeric' })}</span>
                  </span>
                </div>
              );
            }) : <div className="deadline-item">No open case deadlines in this view.</div>}
          </div>
        </div>
        <div>
          <div className="section-heading"><h2>Preparation note</h2></div>
          <div className="panel panel-pad"><div className="notice"><Clock3 size={16} /><div>Review case facts, gather relevant records outside this tool, and follow your provider's official process. This tool does not accept claims, issue refunds, or automatically send evidence.</div></div><Link href="/evidence" className="text-link" style={{ marginTop: 18 }} data-testid="link-evidence-prep">View evidence checklist <ArrowRight size={14} /></Link></div>
        </div>
      </div>
    </div>
  );
}

function DisputesPage() {
  const [sourceFilter, setSourceFilter] = useState<'all' | 'paypal_sandbox' | 'simulated_demo'>('all');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [reasonFilter, setReasonFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'deadline' | 'amount' | 'opened'>('deadline');
  const [analysisCaseId, setAnalysisCaseId] = useState<string | null>(null);
  const analysis = useAnalyzeDemoDispute();

  const querySource = sourceFilter === 'paypal_sandbox' ? ('sandbox' as const) : sourceFilter === 'simulated_demo' ? ('demo' as const) : undefined;
  const query = useGetDisputes(querySource ? { source: querySource } : undefined);
  const allDisputes = query.data ?? [];
  const sandboxCount = allDisputes.filter((item) => item.source === 'paypal_sandbox').length;
  const demoCount = allDisputes.filter((item) => item.source === 'simulated_demo' || item.isSimulated).length;

  const uniqueReasons = useMemo(() => {
    const set = new Set<string>();
    for (const d of allDisputes) {
      if (d.reason) set.add(d.reason);
    }
    return Array.from(set);
  }, [allDisputes]);

  const records = useMemo(() => {
    const filtered = allDisputes.filter((item) => {
      const textMatch = `${item.customerName} ${item.orderId} ${item.id} ${item.reason}`.toLowerCase().includes(search.toLowerCase());
      const statusMatch = status === 'all' || item.status === status;
      const reasonMatch = reasonFilter === 'all' || item.reason === reasonFilter;
      const sourceMatch =
        sourceFilter === 'all' ||
        (sourceFilter === 'paypal_sandbox' && item.source === 'paypal_sandbox') ||
        (sourceFilter === 'simulated_demo' && (item.source === 'simulated_demo' || item.isSimulated));
      return textMatch && statusMatch && reasonMatch && sourceMatch;
    });

    return filtered.sort((a, b) => {
      if (sortBy === 'deadline') {
        return new Date(a.responseDeadline).getTime() - new Date(b.responseDeadline).getTime();
      }
      if (sortBy === 'amount') {
        return b.amount - a.amount;
      }
      return new Date(b.openedAt).getTime() - new Date(a.openedAt).getTime();
    });
  }, [allDisputes, search, status, reasonFilter, sourceFilter, sortBy]);

  const startAnalysis = (id: string) => {
    analysis.reset();
    setAnalysisCaseId(id);
    analysis.mutate({ id });
  };

  const errorData = analysis.error && typeof analysis.error === 'object' && 'data' in analysis.error
    ? (analysis.error as { data?: unknown }).data
    : undefined;
  const errorMessage = errorData && typeof errorData === 'object' && 'error' in errorData && typeof errorData.error === 'string'
    ? errorData.error
    : 'AI analysis could not be completed. Check the server configuration or try again.';
  const analysisResult = analysis.data?.disputeId === analysisCaseId ? analysis.data : undefined;

  return (
    <div className="content">
      <PageIntro
        eyebrow={sourceFilter === 'paypal_sandbox' ? 'Case register · PayPal Sandbox (Live)' : sourceFilter === 'simulated_demo' ? 'Case register · Simulated Demo' : 'Case register · Unified Workspace'}
        title="Disputes"
        subtitle="Review dispute facts, examine customer messages, manage supporting evidence, and generate editable AI defense responses."
      />

      <div className="source-filter-group" data-testid="group-source-filters">
        <button
          className={`source-filter-btn ${sourceFilter === 'all' ? 'active' : ''}`}
          onClick={() => setSourceFilter('all')}
          data-testid="filter-source-all"
        >
          All Sources ({allDisputes.length})
        </button>
        <button
          className={`source-filter-btn ${sourceFilter === 'paypal_sandbox' ? 'active' : ''}`}
          onClick={() => setSourceFilter('paypal_sandbox')}
          data-testid="filter-source-sandbox"
        >
          <CreditCard size={13} /> PayPal Sandbox ({sandboxCount})
        </button>
        <button
          className={`source-filter-btn ${sourceFilter === 'simulated_demo' ? 'active' : ''}`}
          onClick={() => setSourceFilter('simulated_demo')}
          data-testid="filter-source-demo"
        >
          <ShieldCheck size={13} /> Simulated Demo ({demoCount})
        </button>
      </div>

      <div className="notice">
        {sourceFilter === 'paypal_sandbox' ? (
          <>
            <CreditCard size={16} />
            <div>
              <strong>Live PayPal Sandbox records.</strong> Data retrieved directly from PayPal Sandbox Disputes API. No responses or evidence are automatically submitted to PayPal.
            </div>
          </>
        ) : sourceFilter === 'simulated_demo' ? (
          <>
            <ShieldCheck size={16} />
            <div>
              <strong>Simulated demo records only.</strong> Preloaded sample scenarios for testing and demonstration without affecting any payment processors.
            </div>
          </>
        ) : (
          <>
            <ShieldCheck size={16} />
            <div>
              <strong>Unified dispute workspace.</strong> Clearly displays real PayPal Sandbox disputes alongside simulated demo cases. Each case is labeled with its verified source.
            </div>
          </>
        )}
      </div>

      <div className="toolbar" style={{ flexWrap: 'wrap', gap: 8 }}>
        <label className="search-box">
          <Search size={15} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search customer, order, or reason"
            aria-label="Search disputes"
            data-testid="input-search-disputes"
          />
        </label>
        {['all', 'needs_response', 'under_review', 'resolved'].map((item) => (
          <button
            key={item}
            className={`filter-button ${status === item ? 'active' : ''}`}
            onClick={() => setStatus(item)}
            data-testid={`filter-${item}`}
          >
            {item === 'all' ? 'All statuses' : statusLabel(item as Dispute['status'])}
          </button>
        ))}

        {uniqueReasons.length > 1 && (
          <select
            className="sort-select"
            value={reasonFilter}
            onChange={(e) => setReasonFilter(e.target.value)}
            aria-label="Filter by reason"
            data-testid="select-reason-filter"
          >
            <option value="all">All reasons</option>
            {uniqueReasons.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        )}

        <select
          className="sort-select"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'deadline' | 'amount' | 'opened')}
          aria-label="Sort disputes"
          data-testid="select-sort-by"
          style={{ marginLeft: 'auto' }}
        >
          <option value="deadline">Sort: Deadline (soonest)</option>
          <option value="amount">Sort: Amount (highest)</option>
          <option value="opened">Sort: Date Opened (newest)</option>
        </select>

        <span className="list-meta">
          {query.isLoading ? 'Loading cases' : `${records.length} ${records.length === 1 ? 'case' : 'cases'}`}
        </span>
      </div>

      <div className="section-heading">
        <h2>
          {sourceFilter === 'paypal_sandbox' ? 'PayPal Sandbox cases' : sourceFilter === 'simulated_demo' ? 'Demo cases' : 'All dispute cases'}
        </h2>
        <span>Amounts in the listed currency</span>
      </div>

      {sourceFilter === 'paypal_sandbox' && !query.isLoading && records.length === 0 ? (
        <div className="panel empty-state" data-testid="state-empty-paypal-sandbox" style={{ padding: '32px 20px', textAlign: 'center' }}>
          <div className="empty-mark"><CreditCard size={22} /></div>
          <h3 style={{ margin: '14px 0 6px', fontSize: 15, fontWeight: 700, color: '#2b3b4c' }}>
            Connected to PayPal Sandbox: 0 Active Disputes
          </h3>
          <p style={{ margin: 0, fontSize: 11, color: '#747c7c', maxWidth: 500, marginInline: 'auto', lineHeight: 1.6 }}>
            Your PayPal Sandbox account is authenticated and active. PayPal currently reports 0 disputes for this sandbox merchant account.
            You can create test disputes in the PayPal Developer Dashboard or switch to <strong>Simulated Demo</strong> to test the full AI defense workflow.
          </p>
          <div style={{ marginTop: 16 }}>
            <button
              className="source-filter-btn active"
              onClick={() => setSourceFilter('simulated_demo')}
              data-testid="button-switch-to-demo"
            >
              <ShieldCheck size={13} /> View Simulated Demo Cases
            </button>
          </div>
        </div>
      ) : (
        <div className="panel case-list">
          <CaseList
            disputes={records}
            loading={query.isLoading}
            error={query.isError}
            retry={() => query.refetch()}
            showAnalyze
            onAnalyze={startAnalysis}
            analysisPending={analysis.isPending}
            analyzingId={analysisCaseId}
          />
        </div>
      )}

      {analysis.isPending && (
        <div className="panel analysis-loading" role="status" data-testid="state-analysis-loading">
          <RefreshCw size={16} className="spin" />
          <div>
            <strong>Analyzing dispute {analysisCaseId}</strong>
            <span>AI provider is reviewing case facts and uploaded evidence. No payment action is taken.</span>
          </div>
        </div>
      )}

      {analysis.isError && (
        <div className="panel analysis-error" role="alert" data-testid="state-analysis-error">
          <AlertCircle size={17} />
          <div>
            <strong>Analysis unavailable</strong>
            <span>{errorMessage}</span>
          </div>
          <button
            className="retry-button"
            onClick={() => analysisCaseId && startAnalysis(analysisCaseId)}
            disabled={analysis.isPending}
            data-testid="button-retry-analysis"
          >
            Try again
          </button>
        </div>
      )}

      {analysisResult && <DisputeAnalysisPanel result={analysisResult} />}
    </div>
  );
}

function PayPalSandboxPage() {
  const statusQuery = useGetPayPalStatus();
  const disputesQuery = useGetPayPalDisputes();
  const result = disputesQuery.data;
  const actualSandboxResult = result?.source === 'paypal_sandbox' && !result.isSimulated;
  const simulatedResult = Boolean(result && !actualSandboxResult);
  const oauthStatus = statusQuery.isLoading
    ? 'Checking OAuth'
    : statusQuery.isError
      ? 'Status unavailable'
      : statusQuery.data?.authenticated
        ? 'Authenticated'
        : 'Not authenticated';

  const refresh = () => {
    void statusQuery.refetch();
    void disputesQuery.refetch();
  };

  return (
    <div className="content">
      <PageIntro
        eyebrow="Read-only provider view"
        title="PayPal Sandbox disputes"
        subtitle="Sandbox results are kept separate from the simulated demo cases in the rest of this workspace."
        action={<button className="sandbox-refresh" onClick={refresh} disabled={statusQuery.isFetching || disputesQuery.isFetching} data-testid="button-refresh-paypal"><RefreshCw size={14} /> Refresh Sandbox data</button>}
      />

      <div className="sandbox-status-grid">
        <section className="panel sandbox-status-card" data-testid="card-paypal-oauth">
          <div className="sandbox-card-label">Sandbox OAuth</div>
          <div className="sandbox-status-line">
            <span className={`sandbox-connection-state ${statusQuery.data?.authenticated ? 'connected' : statusQuery.isError ? 'unavailable' : ''}`} data-testid="status-paypal-oauth">{oauthStatus}</span>
            <span className="sandbox-readonly-label">Read-only</span>
          </div>
          <p>{statusQuery.data?.message ?? (statusQuery.isError ? 'The application could not retrieve PayPal Sandbox authentication status.' : 'Checking the PayPal Sandbox connection using server-side credentials.')}</p>
        </section>
        <section className="panel sandbox-status-card">
          <div className="sandbox-card-label">Safety boundary</div>
          <div className="sandbox-boundary-title"><ShieldCheck size={17} /> No payment actions</div>
          <p>This view only reads dispute data from PayPal Sandbox. It cannot accept disputes, issue refunds, or submit evidence.</p>
        </section>
      </div>

      {disputesQuery.isLoading && <div className="panel sandbox-empty" role="status" data-testid="state-paypal-loading"><div className="skeleton-line" /><div className="skeleton-line short" /><p>Requesting dispute data from the application API.</p></div>}

      {disputesQuery.isError && (
        <div className="panel sandbox-empty sandbox-error" role="alert" data-testid="state-paypal-error">
          <AlertCircle size={20} />
          <strong>Could not retrieve a dispute result.</strong>
          <p>The application API did not return either Sandbox data or its labelled demo fallback. No cases are shown in this state.</p>
          <button className="retry-button" onClick={refresh} data-testid="button-retry-paypal">Try again</button>
        </div>
      )}

      {!disputesQuery.isLoading && !disputesQuery.isError && result && (
        <>
          <div className={`sandbox-source-banner ${actualSandboxResult ? 'source-actual' : 'source-simulated'}`} role="status" data-testid="status-paypal-data-source">
            <span className="sandbox-source-icon">{actualSandboxResult ? <ShieldCheck size={17} /> : <AlertCircle size={17} />}</span>
            <div className="sandbox-source-copy">
              <strong>{actualSandboxResult ? 'Source: PayPal Sandbox API' : 'Source: simulated demo fallback · not PayPal data'}</strong>
              <span>{result.message}{actualSandboxResult ? ' This is Sandbox data, not production account data.' : ' These cases must not be treated as PayPal disputes.'}</span>
              {simulatedResult && result.errorCode && <small>Sandbox error category: {result.errorCode}</small>}
            </div>
            <span className="sandbox-count" data-testid="text-paypal-dispute-count">{result.total} {result.total === 1 ? 'case' : 'cases'}</span>
          </div>

          {result.disputes.length === 0 ? (
            <div className="panel sandbox-empty" data-testid="state-paypal-empty">
              <div className="empty-mark"><CreditCard size={18} /></div>
              <strong>{actualSandboxResult ? 'No PayPal Sandbox disputes found.' : 'No simulated fallback cases are available.'}</strong>
              <p>{actualSandboxResult ? 'The authenticated Sandbox request succeeded and returned an empty dispute list. No demo records have been substituted.' : 'The current result contains no cases. Demo and Sandbox records remain separate.'}</p>
            </div>
          ) : (
            <>
              <div className="section-heading sandbox-list-heading">
                <h2>{actualSandboxResult ? 'Sandbox dispute list' : 'Simulated fallback cases'}</h2>
                <span>{actualSandboxResult ? 'PayPal Sandbox response' : 'Not provider data'}</span>
              </div>
              <div className="panel sandbox-table" role="table" aria-label={actualSandboxResult ? 'PayPal Sandbox disputes' : 'Simulated fallback disputes'} data-testid="table-paypal-disputes">
                <div className="sandbox-table-head" role="row">
                  <span role="columnheader">Case ID</span><span role="columnheader">Amount</span><span role="columnheader">Reason</span><span role="columnheader">PayPal Status</span><span role="columnheader">Response Deadline</span><span role="columnheader">Action</span>
                </div>
                {result.disputes.map((dispute, index) => <PayPalDisputeRow key={dispute.id ?? `missing-${index}`} dispute={dispute} index={index} />)}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function PayPalDisputeRow({ dispute, index }: { dispute: PayPalDisputeSummary; index: number }) {
  const id = dispute.id ?? 'ID unavailable';
  const targetId = dispute.id ? (dispute.id.startsWith('DEMO-') ? dispute.id.replace('DEMO-', '') : dispute.id) : null;
  return (
    <div className={`sandbox-row ${dispute.isSimulated ? 'sandbox-row-simulated' : ''}`} role="row" data-testid={`row-paypal-dispute-${index}`}>
      <span className="sandbox-cell sandbox-case-id" role="cell" data-label="Case ID">
        {targetId ? (
          <Link href={`/disputes/${encodeURIComponent(targetId)}`} className="case-id-link" data-testid={`link-paypal-dispute-${index}`}>
            {id}
          </Link>
        ) : (
          id
        )}
      </span>
      <span className="sandbox-cell sandbox-case-amount" role="cell" data-label="Amount">{paypalMoney(dispute.amount, dispute.currencyCode)}</span>
      <span className="sandbox-cell" role="cell" data-label="Reason">{dispute.reason ?? 'Not provided'}</span>
      <span className="sandbox-cell" role="cell" data-label="PayPal Status"><span className={`sandbox-status-pill ${dispute.isSimulated ? 'simulated' : ''}`} data-testid={`status-paypal-dispute-${index}`}>{dispute.status?.replaceAll('_', ' ').toLowerCase() ?? 'Not provided'}{dispute.isSimulated ? ' · demo' : ''}</span></span>
      <span className="sandbox-cell" role="cell" data-label="Response Deadline">{optionalDateLabel(dispute.responseDeadline)}</span>
      <span className="sandbox-cell" role="cell" data-label="Action">
        {targetId && (
          <Link href={`/disputes/${encodeURIComponent(targetId)}`} className="analysis-button" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, textDecoration: 'none' }} data-testid={`button-defend-paypal-${index}`}>
            <Sparkles size={11} /> Defend
          </Link>
        )}
      </span>
    </div>
  );
}

function DisputeDetailPage() {
  const params = useParams<{ id: string }>();
  const disputeId = params.id ? decodeURIComponent(params.id) : '';
  const query = useGetDispute(disputeId, { query: { enabled: Boolean(disputeId), queryKey: getGetDisputeQueryKey(disputeId) } });
  const dispute = query.data;

  const analysis = useAnalyzeDemoDispute();
  const [analysisResult, setAnalysisResult] = useState<DisputeAnalysis | null>(null);

  const startAnalysis = () => {
    analysis.reset();
    analysis.mutate(
      { id: disputeId },
      {
        onSuccess: (data) => {
          setAnalysisResult(data);
        },
      },
    );
  };

  const errorData = analysis.error && typeof analysis.error === 'object' && 'data' in analysis.error
    ? (analysis.error as { data?: unknown }).data
    : undefined;
  const errorMessage = errorData && typeof errorData === 'object' && 'error' in errorData && typeof errorData.error === 'string'
    ? errorData.error
    : 'AI analysis could not be completed. Check provider credentials or try again.';

  if (query.isLoading) return <div className="content"><Link href="/disputes" className="detail-back"><ArrowLeft size={14} /> All disputes</Link><DataState loading /></div>;
  if (query.isError || !dispute) return <div className="content"><Link href="/disputes" className="detail-back"><ArrowLeft size={14} /> All disputes</Link><DataState error retry={() => query.refetch()} /></div>;

  const isPayPal = dispute.source === 'paypal_sandbox';

  return (
    <div className="content">
      <Link href="/disputes" className="detail-back" data-testid="link-back-disputes"><ArrowLeft size={14} /> All disputes</Link>
      <PageIntro eyebrow={isPayPal ? `PayPal Sandbox · Case ${dispute.id}` : `Demo Case ${dispute.id} · ${dispute.orderId}`} title={dispute.customerName} subtitle={dispute.orderDescription} action={<StatusPill status={dispute.status} />} />

      <div className={`detail-source-banner ${isPayPal ? 'paypal' : 'demo'}`} data-testid="banner-dispute-source">
        {isPayPal ? <CreditCard size={20} style={{ flexShrink: 0, marginTop: 2 }} /> : <ShieldCheck size={20} style={{ flexShrink: 0, marginTop: 2 }} />}
        <div>
          <strong>{isPayPal ? 'Live PayPal Sandbox Dispute Record' : 'Simulated Demonstration Case'}</strong>
          <span>
            {isPayPal
              ? 'Dispute details retrieved directly from the PayPal Sandbox Disputes API. Upload supporting evidence files and generate AI defense response drafts below. Responses require seller review and approval before manual submission; no dispute will be submitted automatically.'
              : 'Preloaded sample dispute scenario for demonstrating the AI defense workflow. Not linked to live payment processors.'}
          </span>
        </div>
      </div>

      <div className="notice"><ShieldCheck size={16} /><div>This is a dispute defense workspace. Static guidance and AI-generated drafts are for human review and never execute payment actions.</div></div>
      <div className="detail-grid">
        <div className="detail-main">
          <section className="panel detail-card">
            <h2>Case information</h2>
            <div className="facts">
              <div><div className="fact-label">Data source</div><div className="fact-value">{isPayPal ? 'PayPal Sandbox (Live)' : 'Simulated Demo'}</div></div>
              <div><div className="fact-label">Disputed amount</div><div className="fact-value">{money(dispute.amount, dispute.currency)}</div></div>
              <div><div className="fact-label">Dispute reason</div><div className="fact-value">{dispute.reason}</div></div>
              <div><div className="fact-label">Order reference</div><div className="fact-value">{dispute.orderId}</div></div>
              {isPayPal && dispute.lifecycleStage && <div><div className="fact-label">Lifecycle stage</div><div className="fact-value">{dispute.lifecycleStage}</div></div>}
              {isPayPal && dispute.channel && <div><div className="fact-label">Channel</div><div className="fact-value">{dispute.channel}</div></div>}
              {isPayPal && dispute.buyerTransactionId && <div><div className="fact-label">Buyer transaction ID</div><div className="fact-value">{dispute.buyerTransactionId}</div></div>}
              <div><div className="fact-label">Opened</div><div className="fact-value">{dateLabel(dispute.openedAt)}</div></div>
              <div><div className="fact-label">Response deadline</div><div className="fact-value">{dateLabel(dispute.responseDeadline, { month: 'long', day: 'numeric', year: 'numeric' })}</div></div>
              <div><div className="fact-label">Resolution</div><div className="fact-value">{dispute.resolution || 'No resolution recorded'}</div></div>
            </div>
          </section>

          <section className="panel detail-card">
            <h2>Customer message</h2>
            <blockquote className="message-quote">{dispute.customerMessage || (isPayPal ? 'No buyer message attached to this PayPal Sandbox dispute.' : 'No customer message provided in this demo case.')}</blockquote>
          </section>

          {/* Evidence Management Component */}
          <EvidenceManager disputeId={dispute.id} />

          {/* AI Analysis trigger & loading / error states */}
          <section className="panel detail-card ai-trigger-card" data-testid="section-ai-trigger">
            <div className="section-heading" style={{ marginBottom: 12 }}>
              <h2>AI defense response & claim analysis</h2>
              <span>Informational workflow</span>
            </div>
            <p className="page-subtitle" style={{ marginTop: 0, marginBottom: 14 }}>
              Analyze verified evidence against the customer claim to build an evidence matrix and customized response statement.
            </p>

            <button
              type="button"
              className="draft-copy-button"
              onClick={startAnalysis}
              disabled={analysis.isPending}
              data-testid="button-trigger-case-analysis"
            >
              {analysis.isPending ? <RefreshCw size={14} className="spin" /> : <Sparkles size={14} />}
              <span>{analysis.isPending ? 'Analyzing case...' : analysisResult ? 'Re-analyze with evidence' : 'Analyze case with AI'}</span>
            </button>

            {analysis.isPending && (
              <div className="panel analysis-loading" role="status" style={{ marginTop: 14 }} data-testid="state-detail-analysis-loading">
                <RefreshCw size={16} className="spin" />
                <div>
                  <strong>Evaluating case facts and uploaded evidence</strong>
                  <span>The AI provider is verifying claims and preparing an editable defense draft.</span>
                </div>
              </div>
            )}

            {analysis.isError && (
              <div className="panel analysis-error" role="alert" style={{ marginTop: 14 }} data-testid="state-detail-analysis-error">
                <AlertCircle size={17} />
                <div>
                  <strong>Analysis unavailable</strong>
                  <span>{errorMessage}</span>
                </div>
                <button className="retry-button" onClick={startAnalysis} data-testid="button-retry-detail-analysis">Try again</button>
              </div>
            )}
          </section>

          {/* Render Full Dispute Analysis Panel when analyzed */}
          {analysisResult && (
            <DisputeAnalysisPanel result={analysisResult} disputeSource={dispute.source} />
          )}

          <section className="panel detail-card">
            <h2>Suggested topics to consider</h2>
            <div className="checklist">
              {(dispute.evidenceChecklist ?? []).map((item, index) => (
                <div className="check-row" key={`${index}-${item}`}>
                  <span className="check-icon"><Check /></span>
                  <span>{item}</span>
                </div>
              ))}
            </div>
            {!dispute.evidenceChecklist?.length && <div className="page-subtitle">No checklist items are provided for this case.</div>}
          </section>
        </div>

        <aside className="detail-side">
          <section className="panel detail-card guidance">
            <h2>Static review guidance</h2>
            <div className="notice">
              <AlertCircle size={17} />
              <div><strong>{dispute.recommendedAction}</strong><br />{dispute.actionDisclaimer}</div>
            </div>
          </section>

          <section className="panel detail-card">
            <h2>Safety & review boundaries</h2>
            <div className="checklist">
              <div className="check-row"><span className="check-icon"><Check /></span><span>Verify all details using your own verified records.</span></div>
              <div className="check-row"><span className="check-icon"><Check /></span><span>Evidence files are stored in-memory for this session.</span></div>
              <div className="check-row"><span className="check-icon"><Check /></span><span>Drafts require seller review and approval before manual submission.</span></div>
              <div className="check-row"><span className="check-icon"><Check /></span><span>No automated dispute acceptance, refund, or payment action.</span></div>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function EvidencePage() {
  const query = useGetDisputes();
  const disputes = query.data ?? [];
  const rows = disputes.flatMap((dispute) => (dispute.evidenceChecklist ?? []).map((item, index) => ({ dispute, item, index })));
  return (
    <div className="content">
      <PageIntro eyebrow="Dispute evidence workspace" title="Evidence preparation" subtitle="Review suggested records and manage uploaded evidence files for each dispute case." />
      <div className="notice"><FileCheck2 size={16} /><div><strong>Supporting evidence workspace.</strong> Upload files (PDF, PNG, JPEG, TXT, CSV, MD, JSON) within each dispute detail page to extract text, evaluate claims, and generate customized defense statements.</div></div>
      <div className="toolbar">
        <span className="list-meta" style={{ marginLeft: 0 }}>{query.isLoading ? 'Loading cases' : `${disputes.length} active dispute cases · ${rows.length} checklist items`}</span>
      </div>

      <div className="section-heading"><h2>Active case evidence portals</h2><span>Select case to manage evidence</span></div>
      <div className="summary-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', marginTop: 12 }}>
        {disputes.map((dispute) => (
          <div key={dispute.id} className="panel panel-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="case-id">{dispute.id}</span>
              <StatusPill status={dispute.status} />
            </div>
            <div>
              <strong>{dispute.customerName}</strong>
              <div style={{ fontSize: 11, color: '#687278', marginTop: 3 }}>{dispute.orderDescription}</div>
            </div>
            <div style={{ fontSize: 11, color: '#888d89', marginTop: 'auto', paddingTop: 8 }}>
              Reason: <em>{dispute.reason}</em>
            </div>
            <Link
              href={`/disputes/${encodeURIComponent(dispute.id)}`}
              className="text-link"
              style={{ width: 'fit-content', marginTop: 6 }}
              data-testid={`link-manage-evidence-${dispute.id}`}
            >
              Manage evidence & AI draft <ArrowRight size={13} />
            </Link>
          </div>
        ))}
      </div>

      <div className="section-heading" style={{ marginTop: 28 }}><h2>Suggested evidence checklist by case</h2><span>Static reference topics</span></div>
      <div className="panel evidence-list">
        <DataState loading={query.isLoading} error={query.isError} retry={() => query.refetch()} empty={!query.isLoading && !query.isError && rows.length === 0}>
          {rows.map(({ dispute, item, index }) => <div className="evidence-item" key={`${dispute.id}-${index}`} data-testid={`evidence-item-${dispute.id}-${index}`}><div className="evidence-number">{String(index + 1).padStart(2, '0')}</div><div><div className="evidence-title">{item}</div><div className="evidence-case">{dispute.orderId} · {dispute.customerName} ({dispute.id})</div></div><Link href={`/disputes/${encodeURIComponent(dispute.id)}`} className="evidence-link" data-testid={`link-evidence-case-${dispute.id}`}>Upload & review <ArrowRight size={12} /></Link></div>)}
        </DataState>
      </div>
    </div>
  );
}

function ActivityPage() {
  const query = useGetActivity();
  const entries: ActivityEntry[] = query.data ?? [];
  return (
    <div className="content">
      <PageIntro eyebrow="Case history · simulated" title="Activity log" subtitle="A chronological record of events included in this demonstration dataset." />
      <div className="notice"><Activity size={16} /><div>Every entry below is simulated. This log does not indicate live account activity.</div></div>
      <div className="section-heading" style={{ marginTop: 25 }}><h2>Recent activity</h2><span>{query.isLoading ? 'Loading' : `${entries.length} entries`}</span></div>
      <div className="panel panel-pad">
        <DataState loading={query.isLoading} error={query.isError} retry={() => query.refetch()} empty={!query.isLoading && !query.isError && entries.length === 0}>
          <div className="activity-list">{entries.map((entry) => <div className="activity-row" key={entry.id} data-testid={`activity-entry-${entry.id}`}><span className="activity-pin" /><div><div className="activity-title">{entry.title}</div><div className="activity-desc">{entry.description}<br /><Link href={`/disputes/${encodeURIComponent(entry.disputeId)}`} className="evidence-link" data-testid={`link-activity-case-${entry.id}`}>Open case {entry.disputeId}</Link></div></div><time className="activity-time" dateTime={entry.timestamp}>{dateLabel(entry.timestamp, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</time></div>)}</div>
        </DataState>
      </div>
    </div>
  );
}

function SettingsPage() {
  const statusQuery = useGetPayPalStatus();
  const healthQuery = useApiHealthCheck();

  return (
    <div className="content">
      <PageIntro
        eyebrow="System Configuration & Trust"
        title="Settings & Provider Status"
        subtitle="Real-time provider connectivity, AI intelligence model status, and security compliance parameters."
        action={
          <button
            className="sandbox-refresh"
            onClick={() => {
              void statusQuery.refetch();
              void healthQuery.refetch();
            }}
            disabled={statusQuery.isFetching || healthQuery.isFetching}
            data-testid="button-refresh-settings"
          >
            <RefreshCw size={14} className={statusQuery.isFetching ? 'spin' : ''} /> Refresh Status
          </button>
        }
      />

      <div className="notice">
        <ShieldCheck size={16} />
        <div>
          <strong>PayPal AI Hackathon 2026 Compliance Architecture.</strong> The Dispute Defense Agent operates strictly under Human-in-the-Loop governance. Automated dispute submissions, refund triggers, and irreversible payment actions are disabled by design.
        </div>
      </div>

      <div className="settings-grid">
        {/* Card 1: PayPal Integration */}
        <div className="panel settings-card" data-testid="card-settings-paypal">
          <div className="settings-card-header">
            <h3><CreditCard size={16} /> PayPal Sandbox Integration</h3>
            <span className={`safety-indicator ${statusQuery.data?.authenticated ? 'active' : 'disabled'}`}>
              {statusQuery.data?.authenticated ? 'AUTHENTICATED' : 'DISCONNECTED'}
            </span>
          </div>
          <div className="setting-row">
            <span className="setting-key">OAuth Authentication</span>
            <span className="setting-val">{statusQuery.data?.authenticated ? 'Active (Bearer Token)' : 'Not Connected'}</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">API Environment</span>
            <span className="setting-val">PayPal Sandbox (api-m.sandbox.paypal.com)</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Disputes API Version</span>
            <span className="setting-val">v1/customer/disputes</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Integration Mode</span>
            <span className="setting-val">Seller-Approved Submission (No Auto-Actions)</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Application API</span>
            <span className="setting-val">{healthQuery.isSuccess ? 'Healthy (200 OK)' : healthQuery.isLoading ? 'Checking...' : 'Unavailable'}</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Status Detail</span>
            <span className="setting-val" style={{ fontSize: 10, maxWidth: 220, textAlign: 'right' }}>
              {statusQuery.data?.message ?? 'Checking status...'}
            </span>
          </div>
        </div>

        {/* Card 2: AI Intelligence Engine */}
        <div className="panel settings-card" data-testid="card-settings-ai">
          <div className="settings-card-header">
            <h3><Sparkles size={16} /> AI Intelligence Engines</h3>
            <span className="safety-indicator active">MULTI-TIER</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Primary Provider</span>
            <span className="setting-val">Google Gemini 2.5 Flash</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Secondary Provider</span>
            <span className="setting-val">xAI Grok-2 (1212)</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Deterministic Fallback</span>
            <span className="setting-val">Rules-Based Defense Engine</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Evaluation Method</span>
            <span className="setting-val">10-Step Deterministic Rubric</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Hallucination Safeguard</span>
            <span className="setting-val">Strict Grounding (Anti-Fabrication)</span>
          </div>
        </div>

        {/* Card 3: Evidence & Processing Policies */}
        <div className="panel settings-card" data-testid="card-settings-evidence">
          <div className="settings-card-header">
            <h3><FileCheck2 size={16} /> Evidence Security & Handling</h3>
            <span className="safety-indicator active">SANDBOXED</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Supported File Types</span>
            <span className="setting-val">PDF, PNG, JPEG, TXT, CSV, MD, JSON</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Max File Size Limit</span>
            <span className="setting-val">5 MB per file</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Content Verification</span>
            <span className="setting-val">Magic Byte Validation (Not MIME-only)</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Storage Architecture</span>
            <span className="setting-val">Ephemeral In-Memory Store (Zero Leakage)</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Text Extraction</span>
            <span className="setting-val">Native PDF & UTF-8 Text Extractors</span>
          </div>
        </div>

        {/* Card 4: Governance & Safety Boundaries */}
        <div className="panel settings-card" data-testid="card-settings-safety">
          <div className="settings-card-header">
            <h3><ShieldAlert size={16} /> Safety & Governance Boundaries</h3>
            <span className="safety-indicator active">ENFORCED</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Auto-Submit to PayPal</span>
            <span className="safety-indicator disabled">STRICTLY DISABLED</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Automated Refunds / Debits</span>
            <span className="safety-indicator disabled">STRICTLY DISABLED</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Human-in-the-Loop Approval</span>
            <span className="safety-indicator active">REQUIRED FOR ALL ACTIONS</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Credential Protection</span>
            <span className="setting-val">Server-Side Only (Never in Client/Git)</span>
          </div>
          <div className="setting-row">
            <span className="setting-key">Hackathon Edition</span>
            <span className="setting-val">PayPal AI Hackathon 2026</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function Router() {
  return (
    <RoutedErrorBoundary>
      <Shell>
        <Switch>
          <Route path="/" component={OverviewPage} />
          <Route path="/disputes" component={DisputesPage} />
          <Route path="/paypal-sandbox" component={PayPalSandboxPage} />
          <Route path="/evidence" component={EvidencePage} />
          <Route path="/activity" component={ActivityPage} />
          <Route path="/settings" component={SettingsPage} />
          <Route path="/disputes/:id" component={DisputeDetailPage} />
          <Route component={NotFound} />
        </Switch>
      </Shell>
    </RoutedErrorBoundary>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
