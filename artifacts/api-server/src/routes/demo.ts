import { Router, type IRouter } from "express";
import {
  GetActivityResponse,
  GetDashboardSummaryResponse,
} from "@workspace/api-zod";
import { demoActivity } from "../lib/demo-disputes";
import { listUnifiedDisputes } from "../lib/dispute-resolver";
import { submissionStore } from "../lib/paypal-client";
import { analyzedDraftsStore } from "./dispute-analysis";

const router: IRouter = Router();

export async function getDashboardSummaryHandler(req: any, res: any): Promise<void> {
  const querySource = (req.query.source as "all" | "sandbox" | "demo") || "all";
  const validSource =
    querySource === "sandbox" || querySource === "demo" ? querySource : "all";

  const allDisputes = await listUnifiedDisputes("all");
  const filteredDisputes =
    validSource === "all" ? allDisputes : await listUnifiedDisputes(validSource);

  const hasData = filteredDisputes.length > 0;
  const openCases = filteredDisputes.filter((item) => item.status !== "resolved");
  const resolvedCases = filteredDisputes.filter((item) => item.status === "resolved");

  const now = Date.now();
  const nextThreeDays = now + 3 * 24 * 60 * 60 * 1000;
  const nextWeek = now + 7 * 24 * 60 * 60 * 1000;

  // Breakdown of deadlines for active disputes
  let expiredCount = 0;
  let urgentCount = 0;
  let approachingCount = 0;
  let ampleCount = 0;

  for (const item of openCases) {
    if (!item.responseDeadline) continue;
    const deadline = new Date(item.responseDeadline).getTime();
    if (deadline < now) {
      expiredCount++;
    } else if (deadline <= nextThreeDays) {
      urgentCount++;
    } else if (deadline <= nextWeek) {
      approachingCount++;
    } else {
      ampleCount++;
    }
  }

  // Money at risk: actual sum of disputed amounts for active open disputes
  const moneyAtRisk = Math.round(openCases.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100) / 100;

  // Money recovered:
  // - In "all" or "sandbox" mode, only count genuine PayPal Sandbox resolved disputes (never count simulated recovery as real).
  // - In "demo" mode, report simulated resolved amount so the demo view reflects its sample dataset.
  const sandboxResolvedCases = resolvedCases.filter(
    (item) => item.source === "paypal_sandbox" && !item.isSimulated,
  );
  const simulatedResolvedCases = resolvedCases.filter(
    (item) => item.source !== "paypal_sandbox" || item.isSimulated,
  );
  const actualMoneyRecovered =
    Math.round(sandboxResolvedCases.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100) / 100;
  const simulatedMoneyRecovered =
    Math.round(simulatedResolvedCases.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100) / 100;
  const moneyRecovered = validSource === "demo" ? simulatedMoneyRecovered : actualMoneyRecovered;

  // Separate actual PayPal Sandbox submissions from simulated demo recordings
  const matchingSubmissions = Array.from(submissionStore.values()).filter((sub) =>
    filteredDisputes.some((d) => d.id === sub.disputeId),
  );
  const actualSubmissionsCount = matchingSubmissions.filter(
    (sub) => sub.channel === "paypal_sandbox",
  ).length;
  const demoSubmissionsCount = matchingSubmissions.filter(
    (sub) => sub.channel !== "paypal_sandbox",
  ).length;
  const submissionsCount = validSource === "demo" ? demoSubmissionsCount : actualSubmissionsCount;

  // Count defense drafts generated for disputes in this view (never counted as submissions)
  const draftsCount = filteredDisputes.filter((d) => analyzedDraftsStore.has(d.id)).length;

  // Time saved estimation: 45 min evidence gathering + 15 min drafting per analyzed case
  const timeSavedHours = Math.round((filteredDisputes.length * 0.75 + matchingSubmissions.length * 0.5) * 10) / 10;

  const casesNeedingResponse = openCases.filter((item) => item.status === "needs_response").length;
  const casesUnderReview = openCases.filter((item) => item.status === "under_review").length;

  const sandboxCount = allDisputes.filter(
    (item) => item.source === "paypal_sandbox",
  ).length;
  const demoCount = allDisputes.filter(
    (item) => item.source === "simulated_demo" || item.isSimulated,
  ).length;

  const parsed = GetDashboardSummaryResponse.parse({
    openDisputes: openCases.length,
    moneyAtRisk,
    moneyRecovered,
    upcomingDeadlines: urgentCount + approachingCount,
    casesResolved: validSource === "demo" ? simulatedResolvedCases.length : sandboxResolvedCases.length,
    source: validSource,
    sandboxDisputesCount: sandboxCount,
    demoDisputesCount: demoCount,
    totalDisputes: filteredDisputes.length,
    casesNeedingResponse,
    casesUnderReview,
    deadlinesExpired: expiredCount,
    deadlinesUrgent: urgentCount,
    deadlinesApproaching: approachingCount,
    deadlinesAmple: ampleCount,
    timeSavedHours,
    submissionsCount,
    hasData,
    outcomeBreakdown: {
      won: validSource === "demo" ? simulatedResolvedCases.length : sandboxResolvedCases.length,
      lost: 0,
      underReview: casesUnderReview,
      pendingResponse: casesNeedingResponse,
    },
  });

  res.json({
    ...parsed,
    draftsCount,
    actualSubmissionsCount,
    demoSubmissionsCount,
    simulatedMoneyRecovered,
  });
}

router.get("/dashboard", getDashboardSummaryHandler);

router.get("/activity", (_req, res) => {
  res.json(GetActivityResponse.parse(demoActivity));
});

export default router;
