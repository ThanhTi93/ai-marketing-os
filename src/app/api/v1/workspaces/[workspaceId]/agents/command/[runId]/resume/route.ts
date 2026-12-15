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
import { executeDirectorCommandPipeline } from "@/modules/agents/command-runner";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; runId: string }>;
}

/**
 * POST /api/v1/workspaces/[workspaceId]/agents/command/[runId]/resume
 * Resumes a paused Director Command run from its exact checkpoint step
 * after the sleeping AI Agent has been woken up (e.g. model switched).
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "agents:command");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, runId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:execute",
    );

    const result = await executeDirectorCommandPipeline({
      workspaceId,
      actor: access.actor,
      actorPermissions: access.permissions,
      correlationId,
      resumeRunId: runId,
    });

    return apiSuccess(result, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
