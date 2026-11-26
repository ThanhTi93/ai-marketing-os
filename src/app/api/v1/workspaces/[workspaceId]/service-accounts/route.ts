import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import { ForbiddenError } from "@/core/errors/app-error";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { createServiceAccountSchema } from "@/modules/workspaces/schemas";
import { WorkspaceService } from "@/modules/workspaces/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "service-accounts:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "service_accounts:manage");

    const service = new WorkspaceService();
    const serviceAccounts = await service.listServiceAccounts(workspaceId);
    return apiSuccess({ serviceAccounts }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "service-accounts:create");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "service_accounts:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng quản trị mới có thể tạo Service Account.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = createServiceAccountSchema.parse(body);

    const service = new WorkspaceService();
    const result = await service.createServiceAccount(
      access.actor,
      workspaceId,
      parsed,
      correlationId,
    );

    return apiSuccess(
      {
        serviceAccount: result.account,
        rawToken: result.rawToken,
        warning:
          "Token chỉ hiển thị duy nhất một lần. Hãy sao chép và lưu an toàn vào n8n Credentials.",
      },
      correlationId,
      201,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}
