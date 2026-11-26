import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { getDefaultWorkflowTemplateBySlug } from "@/config/default-workflows";
import { apiError, extractCorrelationId } from "@/core/errors/api-response";
import { NotFoundError } from "@/core/errors/app-error";
import {
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; slug: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "automation:templates:download");
    const { workspaceId, slug } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "workflows:read");

    // Strictly allowlisted template lookup (prevents path traversal)
    const template = getDefaultWorkflowTemplateBySlug(slug);
    if (!template) {
      throw new NotFoundError("Không tìm thấy file template workflow n8n.");
    }

    const filePath = path.join(
      process.cwd(),
      "n8n",
      "workflows",
      template.templateFile,
    );
    const jsonContent = await fs.readFile(filePath, "utf8");

    return new NextResponse(jsonContent, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${template.templateFile}"`,
        "Cache-Control": "no-store",
        "x-correlation-id": correlationId,
      },
    });
  } catch (error) {
    return apiError(error, correlationId);
  }
}
