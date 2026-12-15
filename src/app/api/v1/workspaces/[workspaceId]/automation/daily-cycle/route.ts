import {
  apiError,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { executeWithIdempotency } from "@/core/security/idempotency";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { runDailyCycleSchema } from "@/modules/analytics/schemas";
import { runAutoPilotDailyCycle } from "@/modules/automation/daily-cycle";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "automation:daily-cycle");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:execute",
    );

    const body = await parseJsonBody(request);
    const parsed = runDailyCycleSchema.parse(body);

    return await executeWithIdempotency({
      request,
      workspaceId,
      routePath: "/api/v1/workspaces/[workspaceId]/automation/daily-cycle",
      requestPayload: parsed,
      correlationId,
      execute: async () => {
        const result = await runAutoPilotDailyCycle({
          actor: access.actor,
          actorPermissions: access.permissions,
          workspaceId,
          input: parsed,
          correlationId,
        });
        return {
          status: 201,
          body: {
            success: true,
            data: result,
            meta: {
              correlationId,
              timestamp: new Date().toISOString(),
            },
          },
        };
      },
    });
  } catch (error) {
    return apiError(error, correlationId);
  }
}
