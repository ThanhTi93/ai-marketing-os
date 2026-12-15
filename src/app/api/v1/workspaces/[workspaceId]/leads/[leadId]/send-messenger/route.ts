import { z } from "zod";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { sendApprovedFacebookMessengerReply } from "@/modules/integrations/facebook-sync";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; leadId: string }>;
}

const sendMessengerSchema = z.object({
  conversationId: z.string().min(1),
  messageText: z.string().trim().min(1).max(1900),
  draftMessageId: z.string().optional(),
});

/**
 * POST /api/v1/workspaces/[workspaceId]/leads/[leadId]/send-messenger
 * Sends a human-approved consultation reply directly to the customer via Meta Send API.
 */
export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "crm:messenger:send");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, leadId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "leads:manage",
    );

    const body = await parseJsonBody(request);
    const parsed = sendMessengerSchema.parse(body);

    const result = await sendApprovedFacebookMessengerReply({
      workspaceId,
      leadId,
      conversationId: parsed.conversationId,
      messageText: parsed.messageText,
      draftMessageId: parsed.draftMessageId,
      actor: access.actor,
      correlationId,
    });

    return apiSuccess(result, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
