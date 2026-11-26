import "server-only";
import crypto from "crypto";
import { getDb, type Database } from "@/database";
import { auditLogs } from "@/database/schema";
import { logger, redactSensitiveData } from "@/lib/logger";

export interface RecordAuditLogInput {
  workspaceId: string;
  actorType: "user" | "service" | "system";
  actorId: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  correlationId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}

type DbExecutor = Pick<Database, "insert">;

export async function recordAuditLog(
  input: RecordAuditLogInput,
  executor?: DbExecutor,
): Promise<void> {
  const db = executor ?? getDb();
  const safeMetadata = (redactSensitiveData(input.metadata ?? {}) ??
    {}) as Record<string, unknown>;

  try {
    await db.insert(auditLogs).values({
      id: crypto.randomUUID(),
      workspaceId: input.workspaceId,
      actorType: input.actorType,
      actorId: input.actorId,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      correlationId: input.correlationId ?? null,
      ipAddress: input.ipAddress ?? null,
      metadata: safeMetadata,
    });
  } catch (error) {
    logger.error("Failed to persist audit log", {
      workspaceId: input.workspaceId,
      action: input.action,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
