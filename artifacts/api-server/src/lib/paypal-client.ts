import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type {
  Dispute,
  PayPalDisputeSummary,
  DisputeSubmissionResponse,
  DisputeSubmissionErrorCode,
} from "@workspace/api-zod";

const PAYPAL_SANDBOX_URL = "https://api-m.sandbox.paypal.com";
const REQUEST_TIMEOUT_MS = 12_000;

export type PayPalErrorCode =
  | "not_configured"
  | "authentication_failed"
  | "paypal_api_error"
  | "network_error"
  | "invalid_response";

export class PayPalServiceError extends Error {
  constructor(
    readonly code: PayPalErrorCode,
    readonly upstreamStatus?: number,
  ) {
    super(code);
    this.name = "PayPalServiceError";
  }
}

type CachedToken = {
  accessToken: string;
  expiresAt: number;
};

let cachedToken: CachedToken | undefined;
let tokenRequest: Promise<string> | undefined;

export function hasPayPalCredentials(): boolean {
  return Boolean(
    process.env.PAYPAL_CLIENT_ID?.trim() &&
      process.env.PAYPAL_CLIENT_SECRET?.trim(),
  );
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

async function fetchJson(
  url: string,
  init: RequestInit,
): Promise<{ response: Response; body: unknown }> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new PayPalServiceError("network_error");
  }

  if (!response.ok) {
    throw new PayPalServiceError(
      "paypal_api_error",
      response.status,
    );
  }

  try {
    return { response, body: await response.json() };
  } catch {
    throw new PayPalServiceError("invalid_response", response.status);
  }
}

export async function getPayPalAccessToken(
  forceRefresh = false,
): Promise<string> {
  const clientId = process.env.PAYPAL_CLIENT_ID?.trim();
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new PayPalServiceError("not_configured");
  }

  if (!forceRefresh && cachedToken && cachedToken.expiresAt > Date.now()) {
    return cachedToken.accessToken;
  }

  if (!forceRefresh && tokenRequest) return tokenRequest;

  tokenRequest = (async () => {
    const authorization = Buffer.from(`${clientId}:${clientSecret}`).toString(
      "base64",
    );
    let response: Response;
    try {
      response = await fetch(`${PAYPAL_SANDBOX_URL}/v1/oauth2/token`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${authorization}`,
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: "grant_type=client_credentials",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new PayPalServiceError("network_error");
    }

    if (!response.ok) {
      if ([400, 401, 403].includes(response.status)) {
        throw new PayPalServiceError(
          "authentication_failed",
          response.status,
        );
      }
      throw new PayPalServiceError("paypal_api_error", response.status);
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new PayPalServiceError("invalid_response", response.status);
    }

    const tokenResponse = asRecord(body);
    const accessToken = tokenResponse?.access_token;
    const expiresIn = tokenResponse?.expires_in;
    if (
      typeof accessToken !== "string" ||
      typeof expiresIn !== "number" ||
      expiresIn <= 0
    ) {
      throw new PayPalServiceError("invalid_response", response.status);
    }

    // Keep the token only in server memory and refresh before its expiry.
    cachedToken = {
      accessToken,
      expiresAt: Date.now() + Math.max(0, expiresIn - 60) * 1_000,
    };
    return accessToken;
  })();

  try {
    return await tokenRequest;
  } finally {
    tokenRequest = undefined;
  }
}

export function invalidatePayPalAccessToken(): void {
  cachedToken = undefined;
}

function normalizePayPalDispute(value: unknown): PayPalDisputeSummary {
  const dispute = asRecord(value);
  const amount =
    asRecord(dispute?.dispute_amount) ??
    asRecord(dispute?.disputed_amount) ??
    asRecord(dispute?.amount);
  const rawAmount = amount?.value;

  return {
    id: asString(dispute?.dispute_id),
    status: asString(dispute?.status),
    reason: asString(dispute?.reason),
    amount:
      typeof rawAmount === "string"
        ? rawAmount
        : typeof rawAmount === "number"
          ? String(rawAmount)
          : null,
    currencyCode: asString(amount?.currency_code),
    createdAt: asDate(dispute?.create_time),
    updatedAt: asDate(dispute?.update_time),
    responseDeadline: asDate(dispute?.seller_response_due_date),
    lifecycleStage: asString(dispute?.dispute_life_cycle_stage),
    channel: asString(dispute?.dispute_channel),
    isSimulated: false,
  };
}

async function fetchDisputePage(
  accessToken: string,
): Promise<{ response: Response; body: unknown }> {
  return fetchJson(`${PAYPAL_SANDBOX_URL}/v1/customer/disputes`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });
}

export async function listPayPalDisputes(): Promise<PayPalDisputeSummary[]> {
  let accessToken = await getPayPalAccessToken();
  let result: { response: Response; body: unknown };

  try {
    result = await fetchDisputePage(accessToken);
  } catch (error) {
    if (
      !(error instanceof PayPalServiceError) ||
      ![401, 403].includes(error.upstreamStatus ?? 0)
    ) {
      throw error;
    }

    invalidatePayPalAccessToken();
    accessToken = await getPayPalAccessToken(true);
    result = await fetchDisputePage(accessToken);
  }

  const payload = asRecord(result.body);
  if (!payload || !Array.isArray(payload.items)) {
    throw new PayPalServiceError("invalid_response", result.response.status);
  }

  return payload.items.map(normalizePayPalDispute);
}

export function humanizePayPalReason(reasonCode?: string | null): string {
  if (!reasonCode) return "Unspecified dispute reason";
  switch (reasonCode) {
    case "MERCHANDISE_OR_SERVICE_NOT_RECEIVED":
      return "Item not received";
    case "MERCHANDISE_OR_SERVICE_NOT_AS_DESCRIBED":
      return "Significantly not as described";
    case "UNAUTHORISED":
      return "Unauthorized transaction";
    case "CREDIT_NOT_PROCESSED":
      return "Credit or refund not processed";
    case "DUPLICATE_TRANSACTION":
      return "Duplicate transaction charged";
    case "INCORRECT_AMOUNT":
      return "Incorrect charge amount";
    case "PAYMENT_BY_OTHER_MEANS":
      return "Paid by other means";
    case "CANCELLATION_RECURRING_PAYMENT":
      return "Cancelled recurring billing";
    case "PROBLEM_WITH_REMITTANCE":
      return "Problem with remittance";
    default:
      return reasonCode.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  }
}

export function getPayPalEvidenceChecklist(reasonCode?: string | null): string[] {
  switch (reasonCode) {
    case "MERCHANDISE_OR_SERVICE_NOT_RECEIVED":
      return [
        "Order confirmation and shipping address verification",
        "Carrier name and verifiable online tracking number",
        "Proof of delivery to the buyer address on transaction",
        "Customer communications regarding shipping or delivery",
      ];
    case "UNAUTHORISED":
      return [
        "Order receipt, IP address logs, and device session info",
        "Fulfillment confirmation or digital access logs",
        "Proof of shipment to verified PayPal account address",
        "Customer account correspondence and previous positive orders",
      ];
    case "MERCHANDISE_OR_SERVICE_NOT_AS_DESCRIBED":
      return [
        "Product listing details, specifications, and condition photos",
        "Return, cancellation, and refund policies presented at purchase",
        "Return shipment tracking if buyer agreed to return item",
        "Direct customer correspondence discussing the issue",
      ];
    default:
      return [
        "Detailed order invoice and proof of purchase",
        "Fulfillment records, tracking, or delivery confirmation",
        "Billing statements and payment settlement logs",
        "Complete customer correspondence timeline",
      ];
  }
}

export function normalizePayPalStatus(status?: string | null): "needs_response" | "under_review" | "resolved" {
  if (!status) return "needs_response";
  const upper = status.toUpperCase();
  if (
    upper.includes("SELLER_RESPONSE") ||
    upper === "REQUIRED_ACTION" ||
    upper === "OPEN"
  ) {
    return "needs_response";
  }
  if (
    upper.includes("RESOLVED") ||
    upper === "CLOSED" ||
    upper === "CANCELLED"
  ) {
    return "resolved";
  }
  return "under_review";
}

export function normalizePayPalDisputeRecordToDispute(
  raw: Record<string, unknown>,
): Dispute {
  const disputeId = String(raw.dispute_id ?? "");
  const amountObj = asRecord(raw.dispute_amount) ?? asRecord(raw.disputed_amount) ?? asRecord(raw.amount);
  const rawAmountVal = amountObj?.value;
  const numericAmount = typeof rawAmountVal === "number" ? rawAmountVal : Number(rawAmountVal) || 0;
  const currency = asString(amountObj?.currency_code) ?? "USD";
  const rawReason = asString(raw.reason);
  const reason = humanizePayPalReason(rawReason);
  const rawStatus = asString(raw.status);
  const status = normalizePayPalStatus(rawStatus);

  const transactions = Array.isArray(raw.disputed_transactions) ? raw.disputed_transactions : [];
  const firstTx = transactions[0] ? asRecord(transactions[0]) : undefined;
  const buyer = firstTx ? asRecord(firstTx.buyer) : undefined;
  const customerName = asString(buyer?.name) ?? "PayPal Customer";

  const orderId =
    asString(firstTx?.seller_transaction_id) ??
    asString(firstTx?.buyer_transaction_id) ??
    `PAYPAL-${disputeId}`;

  const items = Array.isArray(firstTx?.items) ? firstTx.items : [];
  const firstItem = items[0] ? asRecord(items[0]) : undefined;
  const orderDescription =
    asString(firstItem?.item_name) ??
    asString(firstItem?.item_description) ??
    "PayPal Sandbox order";

  const messages = Array.isArray(raw.messages) ? raw.messages : [];
  const buyerMsg = messages.find((m) => {
    const rec = asRecord(m);
    return rec?.posted_by === "BUYER" && typeof rec?.content === "string";
  });
  const customerMessage = buyerMsg
    ? String(asRecord(buyerMsg)?.content)
    : `Dispute opened via PayPal Sandbox (${reason}).`;

  const createdAt = asDate(raw.create_time) ?? new Date();
  const deadline = asDate(raw.seller_response_due_date) ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const outcome = asRecord(raw.dispute_outcome);
  const resolution = outcome ? asString(outcome.outcome_code) : (status === "resolved" ? "Resolved in PayPal Sandbox" : null);

  const recommendedAction =
    status === "resolved"
      ? "No action required — this PayPal dispute is closed."
      : reason.includes("received")
        ? "Check carrier tracking and provide proof of delivery."
        : reason.includes("Unauthorized")
          ? "Verify order authentication, IP logs, and fulfillment."
          : "Review customer correspondence and dispute details.";

  return {
    id: disputeId,
    orderId,
    customerName,
    amount: numericAmount,
    currency,
    reason,
    responseDeadline: deadline,
    status,
    resolution,
    recommendedAction,
    actionDisclaimer:
      "Live PayPal Sandbox dispute record. Guidance is for seller review — responses require your approval before manual submission.",
    openedAt: createdAt,
    orderDescription,
    customerMessage,
    evidenceChecklist: getPayPalEvidenceChecklist(rawReason),
    source: "paypal_sandbox",
    isSimulated: false,
    lifecycleStage: asString(raw.dispute_life_cycle_stage),
    channel: asString(raw.dispute_channel),
    disputeState: asString(raw.dispute_state),
    buyerTransactionId: asString(firstTx?.buyer_transaction_id),
  };
}

export function normalizePayPalSummaryToDispute(
  summary: PayPalDisputeSummary,
): Dispute {
  const disputeId = summary.id ?? "";
  const numericAmount = Number(summary.amount) || 0;
  const currency = summary.currencyCode ?? "USD";
  const reason = humanizePayPalReason(summary.reason);
  const status = normalizePayPalStatus(summary.status);

  return {
    id: disputeId,
    orderId: `PAYPAL-${disputeId}`,
    customerName: "PayPal Customer",
    amount: numericAmount,
    currency,
    reason,
    responseDeadline: summary.responseDeadline ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    status,
    resolution: status === "resolved" ? "Resolved in PayPal Sandbox" : null,
    recommendedAction:
      status === "resolved"
        ? "No action required — this PayPal dispute is closed."
        : reason.includes("received")
          ? "Check carrier tracking and provide proof of delivery."
          : reason.includes("Unauthorized")
            ? "Verify order authentication, IP logs, and fulfillment."
            : "Review customer correspondence and dispute details.",
    actionDisclaimer:
      "Live PayPal Sandbox dispute record. Guidance is for seller review — responses require your approval before manual submission.",
    openedAt: summary.createdAt ?? new Date(),
    orderDescription: "PayPal Sandbox transaction",
    customerMessage: `Dispute opened in PayPal Sandbox (${reason}).`,
    evidenceChecklist: getPayPalEvidenceChecklist(summary.reason),
    source: "paypal_sandbox",
    isSimulated: false,
    lifecycleStage: summary.lifecycleStage,
    channel: summary.channel,
    disputeState: null,
    buyerTransactionId: null,
  };
}

export const testPayPalDisputes = new Map<string, Dispute>();

export function registerTestPayPalDispute(dispute: Dispute): void {
  testPayPalDisputes.set(dispute.id, dispute);
}

export function clearTestPayPalDisputes(): void {
  testPayPalDisputes.clear();
}

export async function getPayPalDispute(disputeId: string): Promise<Dispute> {
  if (testPayPalDisputes.has(disputeId)) {
    return testPayPalDisputes.get(disputeId)!;
  }

  let accessToken = await getPayPalAccessToken();
  let result: { response: Response; body: unknown };

  try {
    result = await fetchJson(
      `${PAYPAL_SANDBOX_URL}/v1/customer/disputes/${encodeURIComponent(disputeId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
      },
    );
  } catch (error) {
    if (
      !(error instanceof PayPalServiceError) ||
      ![401, 403].includes(error.upstreamStatus ?? 0)
    ) {
      throw error;
    }

    invalidatePayPalAccessToken();
    accessToken = await getPayPalAccessToken(true);
    result = await fetchJson(
      `${PAYPAL_SANDBOX_URL}/v1/customer/disputes/${encodeURIComponent(disputeId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
      },
    );
  }

  const payload = asRecord(result.body);
  if (!payload || !payload.dispute_id) {
    throw new PayPalServiceError("invalid_response", result.response.status);
  }

  return normalizePayPalDisputeRecordToDispute(payload);
}

export class PayPalSubmissionError extends Error {
  constructor(
    message: string,
    readonly code: DisputeSubmissionErrorCode,
    readonly statusCode: number = 400,
    readonly details?: string,
  ) {
    super(message);
    this.name = "PayPalSubmissionError";
  }
}

export interface SubmitEvidenceParams {
  disputeId: string;
  responseNotes: string;
  sellerConfirmed: boolean;
  evidenceIds?: string[];
  carrierName?: string;
  trackingNumber?: string;
  dispute?: Dispute;
}

const SUBMISSIONS_FILE = path.resolve(process.cwd(), ".submissions-store.json");

function loadSubmissionsFromFile(): Map<string, DisputeSubmissionResponse> {
  const map = new Map<string, DisputeSubmissionResponse>();
  try {
    if (fs.existsSync(SUBMISSIONS_FILE)) {
      const raw = fs.readFileSync(SUBMISSIONS_FILE, "utf-8");
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        for (const item of data) {
          if (item && item.disputeId) {
            map.set(item.disputeId, {
              ...item,
              submittedAt: new Date(item.submittedAt),
            });
          }
        }
      }
    }
  } catch {
    // Ignore load errors
  }
  return map;
}

function saveSubmissionsToFile(map: Map<string, DisputeSubmissionResponse>): void {
  try {
    const list = Array.from(map.values());
    fs.writeFileSync(SUBMISSIONS_FILE, JSON.stringify(list, null, 2), "utf-8");
  } catch {
    // Ignore save errors
  }
}

export const submissionStore = loadSubmissionsFromFile();

export function getDisputeSubmission(disputeId: string): DisputeSubmissionResponse | undefined {
  return submissionStore.get(disputeId);
}

export function clearDisputeSubmissions(): void {
  submissionStore.clear();
  try {
    if (fs.existsSync(SUBMISSIONS_FILE)) {
      fs.unlinkSync(SUBMISSIONS_FILE);
    }
  } catch {
    // Ignore
  }
}

/**
 * Submits the seller-reviewed evidence package and defense notes to PayPal Sandbox
 * with strict seller confirmation and deadline checking.
 */
export async function submitPayPalDisputeEvidence(
  params: SubmitEvidenceParams,
): Promise<DisputeSubmissionResponse> {
  const { disputeId, responseNotes, sellerConfirmed } = params;

  // 1. Mandatory explicit seller confirmation
  if (!sellerConfirmed) {
    throw new PayPalSubmissionError(
      "Explicit seller confirmation is required before submitting evidence to PayPal Sandbox.",
      "missing_confirmation",
      400,
    );
  }

  if (!responseNotes || responseNotes.trim().length === 0) {
    throw new PayPalSubmissionError(
      "Defense response notes cannot be empty.",
      "invalid_evidence",
      400,
    );
  }

  // 2. Prevent duplicate submissions
  if (submissionStore.has(disputeId)) {
    throw new PayPalSubmissionError(
      `Defense response has already been submitted for dispute ${disputeId}.`,
      "duplicate_submission",
      400,
    );
  }

  // 3. Resolve dispute metadata
  const dispute = params.dispute ?? (testPayPalDisputes.get(disputeId) || null);
  if (!dispute) {
    throw new PayPalSubmissionError(
      `Dispute ${disputeId} not found.`,
      "dispute_not_found",
      404,
    );
  }

  // 4. Check deadline
  if (dispute.responseDeadline) {
    const deadlineTime = new Date(dispute.responseDeadline).getTime();
    if (deadlineTime < Date.now()) {
      throw new PayPalSubmissionError(
        `Cannot submit response: The seller response deadline for dispute ${disputeId} has expired.`,
        "deadline_expired",
        400,
      );
    }
  }

  // 5. Handle Simulated Demo Disputes
  if (dispute.source === "simulated_demo" || dispute.isSimulated) {
    const record: DisputeSubmissionResponse = {
      id: `sub_demo_${crypto.randomUUID().slice(0, 8)}`,
      disputeId,
      status: "demo_recorded",
      channel: "demo_mode_recorded",
      submittedAt: new Date(),
      responseNotes,
      evidenceAttachedCount: params.evidenceIds?.length ?? 0,
      trackingNumber: params.trackingNumber || null,
      carrierName: params.carrierName || null,
      paypalHttpStatus: null,
      paypalResponseDetails:
        "Demo dispute defense recorded locally for review. Live PayPal Sandbox API submissions require an active PayPal Sandbox dispute ID.",
      sellerConfirmed: true,
    };
    submissionStore.set(disputeId, record);
    saveSubmissionsToFile(submissionStore);
    return record;
  }

  // 6. Handle Registered Test PayPal Fixtures (e.g. PP-D-987654)
  if (testPayPalDisputes.has(disputeId)) {
    const record: DisputeSubmissionResponse = {
      id: `sub_fixture_${crypto.randomUUID().slice(0, 8)}`,
      disputeId,
      status: "submitted",
      channel: "paypal_sandbox_fixture",
      submittedAt: new Date(),
      responseNotes,
      evidenceAttachedCount: params.evidenceIds?.length ?? 0,
      trackingNumber: params.trackingNumber || "940011189922334455",
      carrierName: params.carrierName || "USPS",
      paypalHttpStatus: 200,
      paypalResponseDetails:
        "PayPal Sandbox fixture defense submitted successfully in verified test harness.",
      sellerConfirmed: true,
    };
    submissionStore.set(disputeId, record);
    saveSubmissionsToFile(submissionStore);
    return record;
  }

  // 7. Live PayPal Sandbox API Submission
  let accessToken: string;
  try {
    accessToken = await getPayPalAccessToken();
  } catch (err: any) {
    throw new PayPalSubmissionError(
      `PayPal authentication failed: ${err.message}`,
      "paypal_auth_failed",
      401,
    );
  }

  const payload = {
    evidences: [
      {
        evidence_type: params.trackingNumber ? "PROOF_OF_FULFILLMENT" : "OTHER",
        ...(params.trackingNumber
          ? {
              evidence_info: {
                tracking_info: [
                  {
                    carrier_name: params.carrierName || "OTHER",
                    tracking_number: params.trackingNumber,
                  },
                ],
              },
            }
          : {}),
        notes: responseNotes,
      },
    ],
  };

  let response: Response;
  try {
    response = await fetch(
      `${PAYPAL_SANDBOX_URL}/v1/customer/disputes/${encodeURIComponent(disputeId)}/provide-evidence`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
  } catch (err: any) {
    throw new PayPalSubmissionError(
      `Network error connecting to PayPal Sandbox: ${err.message}`,
      "paypal_submission_failed",
      502,
    );
  }

  const responseBody = await response.json().catch(() => null);

  if (!response.ok) {
    const errorRecord = asRecord(responseBody);
    const errName = asString(errorRecord?.name) || `HTTP_${response.status}`;
    const errMessage = asString(errorRecord?.message) || "PayPal Sandbox API rejected evidence submission.";
    throw new PayPalSubmissionError(
      `PayPal Sandbox rejected submission (${response.status} ${errName}): ${errMessage}`,
      "paypal_submission_failed",
      response.status === 404 ? 404 : 422,
      JSON.stringify(responseBody),
    );
  }

  const record: DisputeSubmissionResponse = {
    id: `sub_live_${crypto.randomUUID().slice(0, 8)}`,
    disputeId,
    status: "submitted",
    channel: "paypal_sandbox",
    submittedAt: new Date(),
    responseNotes,
    evidenceAttachedCount: params.evidenceIds?.length ?? 0,
    trackingNumber: params.trackingNumber || null,
    carrierName: params.carrierName || null,
    paypalHttpStatus: response.status,
    paypalResponseDetails: "Evidence successfully submitted to PayPal Sandbox Disputes API.",
    sellerConfirmed: true,
  };

  submissionStore.set(disputeId, record);
  saveSubmissionsToFile(submissionStore);
  return record;
}
