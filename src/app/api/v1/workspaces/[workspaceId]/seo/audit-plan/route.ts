import { NextRequest } from "next/server";
import { z } from "zod";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { generateWebsiteSeoOptimizationPlan } from "@/modules/agents/seo-audit-advisor";

export const runtime = "nodejs";
export const maxDuration = 60;

const requestSchema = z.object({
  focusGoal: z.string().trim().max(300).optional(),
  provider: z.string().trim().max(40).optional(),
  model: z.string().trim().max(120).optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const correlationId = extractCorrelationId(request);
  try {
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:execute",
    );
    enforceRateLimit(
      request,
      apiRateLimiter,
      `seo-audit-plan:${workspaceId}:${access.actor.type === "user" ? access.actor.userId : access.actor.serviceAccountId}`,
    );

    const rawBody = (await request.json().catch(() => ({}))) as unknown;
    const parsed = requestSchema.safeParse(rawBody);
    const focusGoal = parsed.success ? parsed.data.focusGoal : undefined;
    const preferredProvider = parsed.success ? parsed.data.provider : undefined;
    const preferredModel = parsed.success ? parsed.data.model : undefined;

    const result = await generateWebsiteSeoOptimizationPlan({
      workspaceId,
      focusGoal,
      preferredProvider,
      preferredModel,
      triggeredByType: access.actor.type === "user" ? "user" : "service",
      triggeredById:
        access.actor.type === "user"
          ? access.actor.userId
          : access.actor.serviceAccountId,
      correlationId,
    });

    return apiSuccess(result, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
