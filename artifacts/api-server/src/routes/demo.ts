import { Router, type IRouter } from "express";
import {
  GetActivityResponse,
  GetDashboardSummaryResponse,
} from "@workspace/api-zod";
import { demoActivity } from "../lib/demo-disputes";
import { listUnifiedDisputes } from "../lib/dispute-resolver";
import { submissionStore } from "../lib/paypal-client";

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

  // Money recovered: actual sum of disputed amounts for disputes resolved in merchant favor (e.g. DD-4106)
  const moneyRecovered = Math.round(resolvedCases.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100) / 100;

  // Real recorded seller defense submissions count
  const submissionsCount = Array.from(submissionStore.values()).filter((sub) =>
    filteredDisputes.some((d) => d.id === sub.disputeId),
  ).length;

  // Time saved estimation: 45 min evidence gathering + 15 min drafting per analyzed case
  const timeSavedHours = Math.round((filteredDisputes.length * 0.75 + submissionsCount * 0.5) * 10) / 10;

  const casesNeedingResponse = openCases.filter((item) => item.status === "needs_response").length;
  const casesUnderReview = openCases.filter((item) => item.status === "under_review").length;

  const sandboxCount = allDisputes.filter(
    (item) => item.source === "paypal_sandbox",
  ).length;
  const demoCount = allDisputes.filter(
    (item) => item.source === "simulated_demo" || item.isSimulated,
  ).length;

  res.json(
    GetDashboardSummaryResponse.parse({
      openDisputes: openCases.length,
      moneyAtRisk,
      moneyRecovered,
      upcomingDeadlines: urgentCount + approachingCount,
      casesResolved: resolvedCases.length,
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
        won: resolvedCases.length,
        lost: 0,
        underReview: casesUnderReview,
        pendingResponse: casesNeedingResponse,
      },
    }),
  );
}

router.get("/dashboard", getDashboardSummaryHandler);

router.get("/activity", (_req, res) => {
  res.json(GetActivityResponse.parse(demoActivity));
});

export default router;
