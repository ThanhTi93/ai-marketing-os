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
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { createWorkspaceSchema } from "@/modules/workspaces/schemas";
import { WorkspaceService } from "@/modules/workspaces/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "workspaces:list");
    const actor = await requireUserActor(request);
    const service = new WorkspaceService();
    const url = new URL(request.url);
    const detailed = url.searchParams.get("detailed") === "1";
    const workspaces = await service.listUserWorkspaces(actor.userId);
    if (detailed) {
      const businesses = await service.listUserBusinesses(actor.userId);
      return apiSuccess({ workspaces, businesses }, correlationId);
    }
    return apiSuccess({ workspaces }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "workspaces:create");
    assertSameOriginForCookieAuth(request);
    const actor = await requireUserActor(request);
    const body = await parseJsonBody(request);
    const parsed = createWorkspaceSchema.parse(body);

    const service = new WorkspaceService();
    const workspace = await service.createWorkspace(actor, parsed, correlationId);

    const response = apiSuccess({ workspace }, correlationId, 201);
    response.cookies.set(ACTIVE_WORKSPACE_COOKIE, workspace.id, {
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
