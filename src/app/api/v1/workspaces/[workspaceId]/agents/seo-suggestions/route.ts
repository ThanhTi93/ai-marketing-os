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
import { generateSeoCommandSuggestions } from "@/modules/agents/seo-command-suggestions";

export const runtime = "nodejs";
export const maxDuration = 45;

const requestSchema = z.object({
  targetCollection: z.string().trim().max(64).optional(),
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
      `seo-suggestions:${workspaceId}:${access.actor.type === "user" ? access.actor.userId : access.actor.serviceAccountId}`,
    );

    const rawBody = (await request.json().catch(() => ({}))) as unknown;
    const parsed = requestSchema.safeParse(rawBody);
    const targetCollection = parsed.success
      ? parsed.data.targetCollection
      : undefined;

    const result = await generateSeoCommandSuggestions({
      workspaceId,
      targetCollection,
    });

    return apiSuccess(result, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
