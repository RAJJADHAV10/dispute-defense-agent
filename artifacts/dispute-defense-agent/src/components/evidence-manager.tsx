import { useRef, useState, type DragEvent, type ChangeEvent, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetDisputeEvidence,
  useUploadDisputeEvidence,
  useDeleteDisputeEvidence,
  useAddStructuredEvidence,
  getGetDisputeEvidenceQueryKey,
  type EvidenceItem,
} from '@workspace/api-client-react';
import {
  Upload,
  FileText,
  Image as ImageIcon,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Trash2,
  RefreshCw,
  FileCheck,
  Eye,
  EyeOff,
  Truck,
  Package,
  MessageSquare,
  PlusCircle,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import {
  formatBytes,
  isFileSupported,
  readFileForUpload,
  SUPPORTED_EXTENSIONS,
} from './evidence-utils';

interface EvidenceManagerProps {
  disputeId: string;
  onEvidenceChange?: () => void;
}

export function EvidenceManager({ disputeId, onEvidenceChange }: EvidenceManagerProps) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [expandedPreviewId, setExpandedPreviewId] = useState<string | null>(null);
  const [uploadingCount, setUploadingCount] = useState(0);

  // Structured evidence entry state
  const [activeTab, setActiveTab] = useState<'files' | 'tracking' | 'order' | 'communication'>('files');
  const [carrierName, setCarrierName] = useState('FedEx Ground');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [deliveryStatus, setDeliveryStatus] = useState('Delivered with direct recipient signature');
  const [trackingNotes, setTrackingNotes] = useState('');
  const [orderTitle, setOrderTitle] = useState('');
  const [orderDetails, setOrderDetails] = useState('');
  const [orderDate, setOrderDate] = useState('');
  const [commSubject, setCommSubject] = useState('');
  const [commBody, setCommBody] = useState('');
  const [isSubmittingStructured, setIsSubmittingStructured] = useState(false);

  const evidenceQuery = useGetDisputeEvidence(disputeId, {
    query: {
      queryKey: getGetDisputeEvidenceQueryKey(disputeId),
    },
  });

  const uploadMutation = useUploadDisputeEvidence({
    mutation: {
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: getGetDisputeEvidenceQueryKey(disputeId),
        });
        onEvidenceChange?.();
      },
    },
  });

  const addStructuredMutation = useAddStructuredEvidence({
    mutation: {
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: getGetDisputeEvidenceQueryKey(disputeId),
        });
        onEvidenceChange?.();
      },
    },
  });

  const deleteMutation = useDeleteDisputeEvidence({
    mutation: {
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: getGetDisputeEvidenceQueryKey(disputeId),
        });
        onEvidenceChange?.();
      },
    },
  });

  const items: EvidenceItem[] = evidenceQuery.data?.evidence ?? [];

  const handleFiles = async (files: FileList | File[]) => {
    setErrorMessage(null);
    setSuccessMessage(null);

    const fileList = Array.from(files);
    if (fileList.length === 0) return;

    // Validate all files first
    for (const file of fileList) {
      const check = isFileSupported(file);
      if (!check.supported) {
        setErrorMessage(check.reason || 'Invalid file.');
        return;
      }
    }

    setUploadingCount(fileList.length);
    let uploadedSuccessfully = 0;

    for (const file of fileList) {
      try {
        const payload = await readFileForUpload(file);
        await uploadMutation.mutateAsync({
          id: disputeId,
          data: payload,
        });
        uploadedSuccessfully++;
      } catch (err) {
        const msg =
          err && typeof err === 'object' && 'data' in err
            ? (err as { data?: { error?: string } }).data?.error
            : err instanceof Error
              ? err.message
              : 'Failed to upload evidence.';
        setErrorMessage(`Upload error (${file.name}): ${msg}`);
      }
    }

    setUploadingCount(0);
    if (uploadedSuccessfully > 0) {
      setSuccessMessage(
        `Successfully uploaded ${uploadedSuccessfully} file${uploadedSuccessfully > 1 ? 's' : ''}.`,
      );
      setTimeout(() => setSuccessMessage(null), 4000);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleFiles(e.dataTransfer.files);
    }
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      void handleFiles(e.target.files);
      // Reset input value so re-selecting same file triggers change
      e.target.value = '';
    }
  };

  const handleDelete = async (evidenceId: string, filename: string) => {
    setErrorMessage(null);
    try {
      await deleteMutation.mutateAsync({ id: disputeId, evidenceId });
      setSuccessMessage(`Removed "${filename}".`);
      setTimeout(() => setSuccessMessage(null), 3000);
    } catch (err) {
      setErrorMessage(`Failed to remove "${filename}". Try again.`);
    }
  };

  const togglePreview = (id: string) => {
    setExpandedPreviewId((prev) => (prev === id ? null : id));
  };

  const handleStructuredSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsSubmittingStructured(true);

    try {
      if (activeTab === 'tracking') {
        if (!trackingNumber.trim()) {
          setErrorMessage('Tracking number is required.');
          setIsSubmittingStructured(false);
          return;
        }
        await addStructuredMutation.mutateAsync({
          id: disputeId,
          data: {
            evidenceType: 'tracking_info',
            title: `${carrierName} #${trackingNumber}`,
            details: trackingNotes.trim() || `Carrier ${carrierName} package delivery scan: ${deliveryStatus}`,
            carrierName: carrierName.trim(),
            trackingNumber: trackingNumber.trim(),
            deliveryStatus: deliveryStatus.trim(),
            sourceCategory: 'seller_entered',
          },
        });
        setSuccessMessage(`Carrier tracking record for ${carrierName} added.`);
        setTrackingNumber('');
        setTrackingNotes('');
      } else if (activeTab === 'order') {
        if (!orderTitle.trim() || !orderDetails.trim()) {
          setErrorMessage('Order title and details are required.');
          setIsSubmittingStructured(false);
          return;
        }
        await addStructuredMutation.mutateAsync({
          id: disputeId,
          data: {
            evidenceType: 'order_details',
            title: orderTitle.trim(),
            details: orderDetails.trim(),
            orderDate: orderDate.trim(),
            sourceCategory: 'store_record',
          },
        });
        setSuccessMessage(`Order fulfillment record "${orderTitle}" added.`);
        setOrderTitle('');
        setOrderDetails('');
      } else if (activeTab === 'communication') {
        if (!commSubject.trim() || !commBody.trim()) {
          setErrorMessage('Subject and message details are required.');
          setIsSubmittingStructured(false);
          return;
        }
        await addStructuredMutation.mutateAsync({
          id: disputeId,
          data: {
            evidenceType: 'customer_communication',
            title: commSubject.trim(),
            details: commBody.trim(),
            sourceCategory: 'seller_entered',
          },
        });
        setSuccessMessage(`Customer communication record "${commSubject}" added.`);
        setCommSubject('');
        setCommBody('');
      }
      setTimeout(() => setSuccessMessage(null), 3500);
      setActiveTab('files');
    } catch (err: any) {
      const msg = err?.data?.error || err?.message || 'Failed to add structured evidence.';
      setErrorMessage(`Error: ${msg}`);
    } finally {
      setIsSubmittingStructured(false);
    }
  };

  return (
    <section className="panel detail-card" id="section-evidence-manager" data-testid="section-evidence-manager">
      <div className="section-heading" style={{ marginBottom: 12 }}>
        <h2>Evidence assembly & records</h2>
        <span>
          {evidenceQuery.isLoading
            ? 'Checking records'
            : `${items.length} evidence record${items.length === 1 ? '' : 's'} on file`}
        </span>
      </div>

      <p className="page-subtitle" style={{ marginTop: 0, marginBottom: 16 }}>
        Gather and substantiate your defense with official shipping confirmations, fulfillment logs, or customer correspondence. All records are clearly attributed by source.
      </p>

      {/* Structured vs File Upload Tabs */}
      <div className="struct-nav-tabs" role="tablist" data-testid="tabs-evidence-types">
        <button
          type="button"
          className={`struct-tab-btn ${activeTab === 'files' ? 'active' : ''}`}
          onClick={() => setActiveTab('files')}
          data-testid="tab-evidence-files"
        >
          <Upload size={13} />
          <span>Upload Files (PDF / Images / Docs)</span>
        </button>
        <button
          type="button"
          className={`struct-tab-btn ${activeTab === 'tracking' ? 'active' : ''}`}
          onClick={() => setActiveTab('tracking')}
          data-testid="tab-evidence-tracking"
        >
          <Truck size={13} />
          <span>Tracking Information</span>
        </button>
        <button
          type="button"
          className={`struct-tab-btn ${activeTab === 'order' ? 'active' : ''}`}
          onClick={() => setActiveTab('order')}
          data-testid="tab-evidence-order"
        >
          <Package size={13} />
          <span>Add Order Details</span>
        </button>
        <button
          type="button"
          className={`struct-tab-btn ${activeTab === 'communication' ? 'active' : ''}`}
          onClick={() => setActiveTab('communication')}
          data-testid="tab-evidence-communication"
        >
          <MessageSquare size={13} />
          <span>Customer Communication</span>
        </button>
      </div>

      {/* Tab 1: Drag and Drop Upload Zone */}
      {activeTab === 'files' && (
        <div
          className={`upload-dropzone ${isDragging ? 'dragging' : ''} ${uploadingCount > 0 ? 'uploading' : ''}`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          aria-label="Upload evidence files via drag and drop or file browser"
          data-testid="dropzone-evidence"
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={SUPPORTED_EXTENSIONS.join(',')}
            onChange={handleFileInputChange}
            style={{ display: 'none' }}
            data-testid="input-file-evidence"
          />

          <div className="upload-dropzone-content">
            <div className="upload-icon-wrap">
              {uploadingCount > 0 ? (
                <RefreshCw size={24} className="spin" />
              ) : (
                <Upload size={24} />
              )}
            </div>
            <div className="upload-prompt">
              {uploadingCount > 0 ? (
                <strong>Uploading {uploadingCount} file{uploadingCount > 1 ? 's' : ''}...</strong>
              ) : (
                <>
                  <strong>Drop supporting files here or click to browse</strong>
                  <span>Supports PDF, PNG, JPEG, TXT, CSV, MD, JSON (Max 5 MB per file)</span>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Carrier Tracking Form */}
      {activeTab === 'tracking' && (
        <form onSubmit={handleStructuredSubmit} className="structured-evidence-builder" data-testid="form-add-tracking">
          <div className="struct-form-grid">
            <div className="struct-field">
              <label htmlFor="carrier-select">Carrier Name</label>
              <select
                id="carrier-select"
                className="struct-input"
                value={carrierName}
                onChange={(e) => setCarrierName(e.target.value)}
                data-testid="select-carrier-name"
              >
                <option value="FedEx Ground">FedEx Ground</option>
                <option value="USPS Priority Mail">USPS Priority Mail</option>
                <option value="UPS Ground">UPS Ground</option>
                <option value="DHL Express">DHL Express</option>
                <option value="Other Carrier">Other Carrier</option>
              </select>
            </div>
            <div className="struct-field">
              <label htmlFor="tracking-num-input">Tracking / Waybill Number *</label>
              <input
                id="tracking-num-input"
                className="struct-input"
                placeholder="e.g. 794829104821 or 940011189922334455"
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                required
                data-testid="input-tracking-number"
              />
            </div>
          </div>

          <div className="struct-field" style={{ marginBottom: 10 }}>
            <label htmlFor="delivery-status-input">Delivery / Transit Status</label>
            <input
              id="delivery-status-input"
              className="struct-input"
              placeholder="e.g. Delivered to front porch with signature"
              value={deliveryStatus}
              onChange={(e) => setDeliveryStatus(e.target.value)}
              data-testid="input-delivery-status"
            />
          </div>

          <div className="struct-field">
            <label htmlFor="tracking-notes-input">Carrier Verification Notes / Direct Recipient Details</label>
            <textarea
              id="tracking-notes-input"
              className="struct-textarea"
              placeholder="Include delivery scan timestamp, recipient signature name, or GPS coordinates..."
              value={trackingNotes}
              onChange={(e) => setTrackingNotes(e.target.value)}
              data-testid="textarea-tracking-notes"
            />
          </div>

          <div className="struct-submit-row">
            <button
              type="button"
              className="btn-struct-cancel"
              onClick={() => setActiveTab('files')}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-struct-submit"
              disabled={isSubmittingStructured}
              data-testid="btn-submit-tracking"
            >
              {isSubmittingStructured ? <RefreshCw size={12} className="spin" /> : <PlusCircle size={12} />}
              <span>Save Tracking Record</span>
            </button>
          </div>
        </form>
      )}

      {/* Tab 3: Order Details Form */}
      {activeTab === 'order' && (
        <form onSubmit={handleStructuredSubmit} className="structured-evidence-builder" data-testid="form-add-order">
          <div className="struct-form-grid">
            <div className="struct-field">
              <label htmlFor="order-title-input">Order Reference / Transaction Title *</label>
              <input
                id="order-title-input"
                className="struct-input"
                placeholder="e.g. Order ORD-22014 Invoice"
                value={orderTitle}
                onChange={(e) => setOrderTitle(e.target.value)}
                required
                data-testid="input-order-title"
              />
            </div>
            <div className="struct-field">
              <label htmlFor="order-date-input">Order & Fulfillment Date</label>
              <input
                id="order-date-input"
                className="struct-input"
                placeholder="e.g. October 15, 2026"
                value={orderDate}
                onChange={(e) => setOrderDate(e.target.value)}
                data-testid="input-order-date"
              />
            </div>
          </div>

          <div className="struct-field">
            <label htmlFor="order-details-input">Item Descriptions, SKU, Quantity, and Fulfillment Logs *</label>
            <textarea
              id="order-details-input"
              className="struct-textarea"
              placeholder="e.g. 1x Sage linen weekend bag ($129.00), fulfilled from Warehouse B via FedEx. Packaging inspected prior to dispatch..."
              value={orderDetails}
              onChange={(e) => setOrderDetails(e.target.value)}
              required
              data-testid="textarea-order-details"
            />
          </div>

          <div className="struct-submit-row">
            <button
              type="button"
              className="btn-struct-cancel"
              onClick={() => setActiveTab('files')}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-struct-submit"
              disabled={isSubmittingStructured}
              data-testid="btn-submit-order"
            >
              {isSubmittingStructured ? <RefreshCw size={12} className="spin" /> : <PlusCircle size={12} />}
              <span>Save Order Evidence</span>
            </button>
          </div>
        </form>
      )}

      {/* Tab 4: Customer Communication Form */}
      {activeTab === 'communication' && (
        <form onSubmit={handleStructuredSubmit} className="structured-evidence-builder" data-testid="form-add-communication">
          <div className="struct-field" style={{ marginBottom: 10 }}>
            <label htmlFor="comm-subject-input">Communication Topic / Channel *</label>
            <input
              id="comm-subject-input"
              className="struct-input"
              placeholder="e.g. Store Support Email Thread re: Shipping Address"
              value={commSubject}
              onChange={(e) => setCommSubject(e.target.value)}
              required
              data-testid="input-comm-subject"
            />
          </div>

          <div className="struct-field">
            <label htmlFor="comm-body-input">Message Excerpt / Transcript Timeline *</label>
            <textarea
              id="comm-body-input"
              className="struct-textarea"
              placeholder="Paste relevant email or chat excerpts showing buyer correspondence, address confirmations, or satisfaction statements..."
              value={commBody}
              onChange={(e) => setCommBody(e.target.value)}
              required
              data-testid="textarea-comm-body"
            />
          </div>

          <div className="struct-submit-row">
            <button
              type="button"
              className="btn-struct-cancel"
              onClick={() => setActiveTab('files')}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-struct-submit"
              disabled={isSubmittingStructured}
              data-testid="btn-submit-communication"
            >
              {isSubmittingStructured ? <RefreshCw size={12} className="spin" /> : <PlusCircle size={12} />}
              <span>Save Communication Evidence</span>
            </button>
          </div>
        </form>
      )}

      {/* Status Alerts */}
      {errorMessage && (
        <div className="notice evidence-alert-error" role="alert" data-testid="alert-evidence-error">
          <XCircle size={16} />
          <div>{errorMessage}</div>
        </div>
      )}

      {successMessage && (
        <div className="notice evidence-alert-success" role="status" data-testid="alert-evidence-success">
          <CheckCircle2 size={16} />
          <div>{successMessage}</div>
        </div>
      )}

      {/* Uploaded Evidence List */}
      <div className="evidence-files-container" style={{ marginTop: 18 }}>
        {evidenceQuery.isLoading && (
          <div className="panel skeleton" aria-label="Loading evidence files">
            <div className="skeleton-line" />
            <div className="skeleton-line short" />
          </div>
        )}

        {evidenceQuery.isError && (
          <div className="panel error-state" role="alert">
            <AlertTriangle size={18} style={{ margin: '0 auto 8px' }} />
            <div>Could not retrieve evidence records for this dispute.</div>
            <button
              className="retry-button"
              onClick={() => evidenceQuery.refetch()}
              data-testid="button-retry-evidence"
            >
              Retry loading
            </button>
          </div>
        )}

        {!evidenceQuery.isLoading && !evidenceQuery.isError && items.length === 0 && (
          <div className="panel empty-state" data-testid="state-evidence-empty">
            <div className="empty-mark">
              <FileCheck size={20} />
            </div>
            <strong>No supporting evidence uploaded yet.</strong>
            <p style={{ margin: '6px 0 0', color: '#858987', fontSize: 11 }}>
              Upload carrier tracking confirmations, fulfillment logs, or receipts above to strengthen your dispute defense.
            </p>
          </div>
        )}

        {!evidenceQuery.isLoading && !evidenceQuery.isError && items.length > 0 && (
          <div className="evidence-items-list" role="list" data-testid="list-evidence-items">
            {items.map((item) => {
              const isDeleting =
                deleteMutation.isPending && deleteMutation.variables?.evidenceId === item.id;
              const isImage = item.mimeType.startsWith('image/');
              const isText = item.extractionStatus === 'extracted';
              const hasTextContent = Boolean(item.extractedText && item.extractedText.trim().length > 0);

              return (
                <div
                  key={item.id}
                  className="evidence-file-card"
                  data-testid={`card-evidence-${item.id}`}
                >
                  <div className="evidence-card-top">
                    <div className="evidence-card-icon">
                      {item.evidenceType === 'tracking_info' ? (
                        <Truck size={18} style={{ color: '#059669' }} />
                      ) : item.evidenceType === 'order_details' ? (
                        <Package size={18} style={{ color: '#2563eb' }} />
                      ) : item.evidenceType === 'customer_communication' ? (
                        <MessageSquare size={18} style={{ color: '#7c3aed' }} />
                      ) : isImage ? (
                        <ImageIcon size={18} />
                      ) : (
                        <FileText size={18} />
                      )}
                    </div>

                    <div className="evidence-card-info">
                      <div className="evidence-card-title" title={item.originalFilename} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span>{item.originalFilename}</span>
                        {item.evidenceType && item.evidenceType !== 'file' && (
                          <span className={`evidence-type-badge ${item.evidenceType.replace('_info', '').replace('_details', '')}`}>
                            {item.evidenceType === 'tracking_info' ? 'Tracking Info' : item.evidenceType === 'order_details' ? 'Order Record' : 'Customer Message'}
                          </span>
                        )}
                        <span className={`verification-pill ${item.verificationStatus || 'unverified'}`}>
                          {item.evidenceType === 'tracking_info'
                            ? 'Tracking Provided (Seller-Reported)'
                            : item.evidenceType === 'order_details'
                            ? 'Order Details (Seller-Reported)'
                            : item.evidenceType === 'customer_communication'
                            ? 'Customer Message (Seller-Reported)'
                            : 'Document Uploaded'}
                        </span>
                      </div>
                      <div className="evidence-card-meta">
                        <span>{formatBytes(item.fileSizeBytes)}</span>
                        <span>•</span>
                        <span>{item.mimeType}</span>
                        <span>•</span>
                        <span>
                          {new Date(item.uploadedAt).toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {item.trackingNumber && (
                          <>
                            <span>•</span>
                            <span style={{ fontWeight: 600, color: '#047857' }}>
                              Tracking: {item.trackingNumber}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="evidence-card-badge-wrap">
                      <ExtractionBadge status={item.extractionStatus} />
                    </div>

                    <div className="evidence-card-actions">
                      {hasTextContent && (
                        <button
                          type="button"
                          className="preview-toggle-button"
                          onClick={() => togglePreview(item.id)}
                          aria-label={expandedPreviewId === item.id ? 'Hide extracted text' : 'Show extracted text'}
                          title="Toggle text preview"
                          data-testid={`button-toggle-preview-${item.id}`}
                        >
                          {expandedPreviewId === item.id ? <EyeOff size={14} /> : <Eye size={14} />}
                          <span>{expandedPreviewId === item.id ? 'Hide text' : 'View text'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        className="delete-evidence-button"
                        onClick={() => handleDelete(item.id, item.originalFilename)}
                        disabled={isDeleting}
                        aria-label={`Remove evidence file ${item.originalFilename}`}
                        title="Delete file"
                        data-testid={`button-delete-evidence-${item.id}`}
                      >
                        {isDeleting ? <RefreshCw size={14} className="spin" /> : <Trash2 size={14} />}
                      </button>
                    </div>
                  </div>

                  {item.extractionNotes && (
                    <div className="evidence-notes">
                      <strong>Note:</strong> {item.extractionNotes}
                    </div>
                  )}

                  {expandedPreviewId === item.id && hasTextContent && (
                    <div className="evidence-text-preview" data-testid={`preview-text-${item.id}`}>
                      <div className="preview-label">Extracted text preview:</div>
                      <pre className="preview-content">{item.extractedText}</pre>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

function ExtractionBadge({ status }: { status: EvidenceItem['extractionStatus'] }) {
  switch (status) {
    case 'extracted':
      return (
        <span className="extraction-pill extraction-extracted" data-testid="badge-extraction-extracted">
          <CheckCircle2 size={12} />
          <span>Text Extracted</span>
        </span>
      );
    case 'image_attachment':
      return (
        <span className="extraction-pill extraction-image" data-testid="badge-extraction-image">
          <ImageIcon size={12} />
          <span>Visual Attachment</span>
        </span>
      );
    case 'no_text_found':
      return (
        <span className="extraction-pill extraction-notext" data-testid="badge-extraction-notext">
          <AlertTriangle size={12} />
          <span>No Text Found</span>
        </span>
      );
    case 'failed':
      return (
        <span className="extraction-pill extraction-failed" data-testid="badge-extraction-failed">
          <XCircle size={12} />
          <span>Failed</span>
        </span>
      );
    default:
      return (
        <span className="extraction-pill" data-testid="badge-extraction-unknown">
          <span>{status}</span>
        </span>
      );
  }
}

