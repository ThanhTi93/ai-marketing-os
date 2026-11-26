import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import { ForbiddenError } from "@/core/errors/app-error";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { AutomationService } from "@/modules/automation/service";
import { WorkspaceRepository } from "@/modules/workspaces/repository";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "automation:workflows:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "workflows:read");

    const service = new AutomationService();
    const [workflows, deliveries, overview] = await Promise.all([
      service.listWorkflowDefinitions(workspaceId),
      service.listWebhookDeliveries(workspaceId),
      service.getOverviewMetrics(workspaceId),
    ]);
    return apiSuccess({ workflows, deliveries, overview }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "automation:workflows:seed");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "workflows:write",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ quản trị viên workspace mới có thể khởi tạo danh mục workflow mặc định.",
      );
    }

    const wsRepo = new WorkspaceRepository();
    const ws = await wsRepo.findWorkspaceById(workspaceId);
    const service = new AutomationService();
    const result = await service.seedDefaultWorkflows(
      access.actor,
      workspaceId,
      ws?.timezone ?? "Asia/Ho_Chi_Minh",
      correlationId,
    );
    return apiSuccess(result, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
