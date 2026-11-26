import { z } from "zod";
import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import {
  ACTIVE_WORKSPACE_COOKIE,
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireUserActor,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";

export const dynamic = "force-dynamic";

const switchWorkspaceSchema = z.object({
  workspaceId: z.string().min(1, "workspaceId là bắt buộc."),
});

export async function POST(request: Request) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "workspaces:switch");
    assertSameOriginForCookieAuth(request);

    // Require human user session before parsing body (Service Accounts cannot switch browser cookies)
    await requireUserActor(request);

    const body = await parseJsonBody(request);
    const { workspaceId } = switchWorkspaceSchema.parse(body);

    // Verify membership server-side
    await requireWorkspaceAccess(request, workspaceId, "workspace:read");

    const response = apiSuccess({ activeWorkspaceId: workspaceId }, correlationId);
    response.cookies.set(ACTIVE_WORKSPACE_COOKIE, workspaceId, {
      httpOnly: true,
      sameSite: "lax",
      secure: (process.env.BETTER_AUTH_URL ?? "").startsWith("https://"),
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return response;
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function DELETE(request: Request) {
  const correlationId = extractCorrelationId(request);
  try {
    assertSameOriginForCookieAuth(request);
    const response = apiSuccess({ cleared: true }, correlationId);
    response.cookies.set(ACTIVE_WORKSPACE_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: (process.env.BETTER_AUTH_URL ?? "").startsWith("https://"),
      path: "/",
      maxAge: 0,
    });
    return response;
  } catch (error) {
    return apiError(error, correlationId);
  }
}
