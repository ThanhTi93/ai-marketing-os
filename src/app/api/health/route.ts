import { NextResponse } from "next/server";
import { extractCorrelationId } from "@/core/errors/api-response";
import { checkDatabaseHealth } from "@/database";
import { checkEnvHealth } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const correlationId = extractCorrelationId(request);
  const envHealth = checkEnvHealth();
  const dbHealth = envHealth.valid
    ? await checkDatabaseHealth()
    : { connected: false, error: "Environment not configured" };

  const healthy = envHealth.valid && dbHealth.connected;

  return NextResponse.json(
    {
      success: healthy,
      data: {
        status: healthy ? "ok" : "degraded",
        phase: 1,
        environment: envHealth.valid ? "configured" : "invalid",
        database: {
          connected: dbHealth.connected,
          latencyMs: dbHealth.latencyMs ?? null,
        },
      },
      meta: {
        correlationId,
        timestamp: new Date().toISOString(),
      },
    },
    {
      status: healthy ? 200 : 503,
      headers: { "x-correlation-id": correlationId },
    },
  );
}
