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
import { syncAndAutoReplyFacebookInbox } from "@/modules/integrations/messenger-auto-reply";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

/**
 * POST /api/v1/workspaces/[workspaceId]/integrations/facebook/sync
 * Syncs connected Facebook Page contact info, recent posts (into Knowledge Base),
 * Messenger Inbox conversations (into CRM), and runs AI Auto-Reply if enabled on that Page.
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "integrations:facebook:sync");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "leads:manage",
    );

    const body = (await request.json().catch(() => ({}))) as {
      autoReplyOverride?: boolean;
    };

    const result = await syncAndAutoReplyFacebookInbox({
      workspaceId,
      actor: access.actor,
      correlationId,
      autoReplyOverride:
        typeof body.autoReplyOverride === "boolean"
          ? body.autoReplyOverride
          : undefined,
    });
    return apiSuccess(result, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
