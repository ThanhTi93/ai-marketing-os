import { and, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/database";
import { agentExecutions } from "@/database/schema";

/**
 * Returns the daily request quota threshold per provider/model tier.
 * Mirrors Google AI Studio Free/Pro tier limits (Lite = 500 RPD, Flash = 20 RPD, Pro = 25 RPD).
 */
export function getModelDailyLimit(provider: string, modelName: string): number {
  const p = provider.toLowerCase();
  const m = modelName.toLowerCase();

  if (p === "mock" || m.includes("mock")) {
    return 9999;
  }
  if (p === "gemini") {
    if (m.includes("lite")) return 500;
    if (m.includes("pro")) return 25;
    return 20;
  }
  return 1000;
}

/**
 * Counts how many executions each `modelName` has run today (UTC day) in the workspace.
 * Non-fatal in unit tests where DB isn't initialized.
 */
export async function getWorkspaceModelUsageToday(
  workspaceId: string,
): Promise<Record<string, number>> {
  try {
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);

    const db = getDb();
    const rows = await db
      .select({
        modelName: agentExecutions.modelName,
        count: sql<number>`count(*)::int`,
      })
      .from(agentExecutions)
      .where(
        and(
          eq(agentExecutions.workspaceId, workspaceId),
          gte(agentExecutions.startedAt, startOfDay),
        ),
      )
      .groupBy(agentExecutions.modelName);

    const out: Record<string, number> = {};
    for (const r of rows) {
      if (r.modelName) {
        out[r.modelName] = Number(r.count ?? 0);
      }
    }
    return out;
  } catch {
    return {};
  }
}
