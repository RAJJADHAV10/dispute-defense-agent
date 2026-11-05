import type { Dispute } from "@workspace/api-zod";
import { demoDisputes } from "./demo-disputes";
import {
  getPayPalDispute,
  hasPayPalCredentials,
  listPayPalDisputes,
  normalizePayPalSummaryToDispute,
  testPayPalDisputes,
} from "./paypal-client";
import { logger } from "./logger";

export async function resolveDispute(id: string): Promise<Dispute | null> {
  // Check local demo disputes first
  const demoDispute = demoDisputes.find((item) => item.id === id);
  if (demoDispute) {
    return demoDispute;
  }

  // Check test/mock PayPal disputes
  if (testPayPalDisputes.has(id)) {
    return testPayPalDisputes.get(id)!;
  }

  // If PayPal credentials are configured, query PayPal Sandbox
  if (hasPayPalCredentials()) {
    try {
      const paypalDispute = await getPayPalDispute(id);
      return paypalDispute;
    } catch (error) {
      logger.debug(
        { id, error: error instanceof Error ? error.message : "unknown" },
        "Dispute not found in PayPal Sandbox",
      );
      return null;
    }
  }

  return null;
}

export interface DisputeFilterOptions {
  source?: "all" | "sandbox" | "demo";
  status?: string;
  reason?: string;
  search?: string;
  sortBy?: "amount" | "responseDeadline" | "openedAt";
  sortOrder?: "asc" | "desc";
}

export async function listUnifiedDisputes(
  options: "all" | "sandbox" | "demo" | DisputeFilterOptions = "all",
): Promise<Dispute[]> {
  const opts: DisputeFilterOptions =
    typeof options === "string" ? { source: options } : options;
  const source = opts.source ?? "all";

  const includeDemo = source === "all" || source === "demo";
  const includeSandbox = source === "all" || source === "sandbox";

  const results: Dispute[] = [];

  if (includeSandbox) {
    // Add any registered test disputes
    for (const testDispute of testPayPalDisputes.values()) {
      results.push(testDispute);
    }

    if (hasPayPalCredentials()) {
      try {
        const summaries = await listPayPalDisputes();
        for (const summary of summaries) {
          // Avoid duplicating if already registered in test registry
          if (summary.id && !testPayPalDisputes.has(summary.id)) {
            results.push(normalizePayPalSummaryToDispute(summary));
          }
        }
      } catch (error) {
        logger.warn(
          { error: error instanceof Error ? error.message : "unknown" },
          "Failed to fetch disputes from PayPal Sandbox for unified list",
        );
      }
    }
  }

  if (includeDemo) {
    results.push(...demoDisputes);
  }

  // Filter by status if provided and not "all"
  let filtered = results;
  if (opts.status && opts.status !== "all") {
    filtered = filtered.filter((d) => d.status === opts.status);
  }

  // Filter by reason if provided
  if (opts.reason && opts.reason.trim()) {
    const q = opts.reason.toLowerCase();
    filtered = filtered.filter((d) => d.reason.toLowerCase().includes(q));
  }

  // Filter by text search if provided
  if (opts.search && opts.search.trim()) {
    const q = opts.search.toLowerCase();
    filtered = filtered.filter(
      (d) =>
        d.id.toLowerCase().includes(q) ||
        d.orderId.toLowerCase().includes(q) ||
        d.customerName.toLowerCase().includes(q) ||
        d.reason.toLowerCase().includes(q) ||
        (d.buyerTransactionId && d.buyerTransactionId.toLowerCase().includes(q)),
    );
  }

  // Sort if requested
  if (opts.sortBy) {
    const order = opts.sortOrder === "desc" ? -1 : 1;
    filtered.sort((a, b) => {
      if (opts.sortBy === "amount") {
        return (a.amount - b.amount) * order;
      }
      if (opts.sortBy === "responseDeadline") {
        return (
          (new Date(a.responseDeadline).getTime() -
            new Date(b.responseDeadline).getTime()) *
          order
        );
      }
      if (opts.sortBy === "openedAt") {
        return (
          (new Date(a.openedAt).getTime() - new Date(b.openedAt).getTime()) *
          order
        );
      }
      return 0;
    });
  }

  return filtered;
}

