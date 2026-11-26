import crypto from "crypto";
import fs from "fs";
import { hashPassword } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { DEFAULT_18_MARKETING_AGENTS } from "@/config/default-agents";
import { SYSTEM_ROLE_DEFINITIONS } from "@/core/security/permissions";
import * as schema from "@/database/schema";

if (fs.existsSync(".env") && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(".env");
}

async function seed() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to run database seed.");
  }

  const isProd = process.env.NODE_ENV === "production";
  const adminPassword =
    process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!@#";
  if (isProd) {
    if (process.env.ALLOW_PROD_SEED !== "true") {
      throw new Error(
        "Refusing to run dev seed in production without ALLOW_PROD_SEED=true.",
      );
    }
    if (adminPassword === "ChangeMe123!@#" || adminPassword.length < 16) {
      throw new Error(
        "Production seed requires a strong non-default SEED_ADMIN_PASSWORD (>= 16 chars).",
      );
    }
  }

  const pool = new Pool({ connectionString: databaseUrl });
  const db = drizzle({ client: pool, schema });

  try {
    // 1. Seed canonical RBAC system roles (idempotent)
    for (const def of SYSTEM_ROLE_DEFINITIONS) {
      await db
        .insert(schema.roles)
        .values({
          id: `sys-role-${def.slug}`,
          workspaceId: null,
          slug: def.slug,
          name: def.name,
          description: def.description,
          permissions: [...def.permissions],
          isSystem: true,
        })
        .onConflictDoNothing();
    }

    // 2. Seed development admin user (DEV ONLY, idempotent)
    const adminEmail = (
      process.env.SEED_ADMIN_EMAIL ?? "admin@aimarketingos.local"
    ).toLowerCase();
    const adminName =
      process.env.SEED_ADMIN_NAME ?? "Quản trị viên Hệ thống";

    let [adminUser] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, adminEmail))
      .limit(1);

    if (!adminUser) {
      const userId = crypto.randomUUID();
      const hashedPassword = await hashPassword(adminPassword);

      await db.transaction(async (tx) => {
        const [insertedUser] = await tx
          .insert(schema.users)
          .values({
            id: userId,
            name: adminName,
            email: adminEmail,
            emailVerified: true,
          })
          .returning();

        await tx.insert(schema.accounts).values({
          id: crypto.randomUUID(),
          accountId: userId,
          providerId: "credential",
          userId,
          password: hashedPassword,
        });

        adminUser = insertedUser;
      });
    }

    // 3. Seed default workspace (idempotent)
    const workspaceSlug =
      process.env.SEED_WORKSPACE_SLUG ?? "ai-marketing-studio";
    const workspaceName =
      process.env.SEED_WORKSPACE_NAME ?? "AI Marketing Studio";

    let [workspace] = await db
      .select()
      .from(schema.workspaces)
      .where(eq(schema.workspaces.slug, workspaceSlug))
      .limit(1);

    if (!workspace) {
      const [insertedWorkspace] = await db
        .insert(schema.workspaces)
        .values({
          id: crypto.randomUUID(),
          name: workspaceName,
          slug: workspaceSlug,
          timezone: "Asia/Ho_Chi_Minh",
          locale: "vi",
          plan: "starter",
          status: "active",
        })
        .returning();
      workspace = insertedWorkspace;
    }

    // 4. Attach admin as workspace owner (idempotent)
    if (adminUser && workspace) {
      const [existingMembership] = await db
        .select()
        .from(schema.workspaceMembers)
        .where(
          and(
            eq(schema.workspaceMembers.workspaceId, workspace.id),
            eq(schema.workspaceMembers.userId, adminUser.id),
          ),
        )
        .limit(1);

      if (!existingMembership) {
        await db.insert(schema.workspaceMembers).values({
          id: crypto.randomUUID(),
          workspaceId: workspace.id,
          userId: adminUser.id,
          roleId: "sys-role-owner",
          status: "active",
        });

        await db.insert(schema.auditLogs).values({
          id: crypto.randomUUID(),
          workspaceId: workspace.id,
          actorType: "system",
          actorId: "seed",
          action: "system.workspace_seeded",
          resourceType: "workspace",
          resourceId: workspace.id,
          metadata: { workspaceSlug, adminEmail },
        });
      }

      // 5. Seed default Knowledge Base for the workspace (idempotent)
      const [existingKb] = await db
        .select()
        .from(schema.knowledgeBases)
        .where(
          and(
            eq(schema.knowledgeBases.workspaceId, workspace.id),
            eq(schema.knowledgeBases.slug, "company-core-knowledge"),
          ),
        )
        .limit(1);

      let coreKbId = existingKb?.id;
      if (!coreKbId) {
        const [insertedKb] = await db
          .insert(schema.knowledgeBases)
          .values({
            id: crypto.randomUUID(),
            workspaceId: workspace.id,
            name: "Kho Tri Thức Doanh Nghiệp (Mặc định)",
            slug: "company-core-knowledge",
            category: "company",
            description:
              "Lưu trữ tài liệu sản phẩm, bảng giá, Brand Guidelines, FAQ và chính sách bán hàng/CSKH.",
            status: "active",
          })
          .returning();
        coreKbId = insertedKb?.id;
      }

      // 6. Seed all 18 Default AI Marketing Agents (idempotent)
      const existingAgents = await db
        .select({ slug: schema.aiAgents.slug })
        .from(schema.aiAgents)
        .where(eq(schema.aiAgents.workspaceId, workspace.id));
      const existingSlugs = new Set(existingAgents.map((a) => a.slug));
      let seededAgentsCount = 0;

      for (const bp of DEFAULT_18_MARKETING_AGENTS) {
        if (existingSlugs.has(bp.slug)) continue;
        const agentId = crypto.randomUUID();
        await db.transaction(async (tx) => {
          await tx.insert(schema.aiAgents).values({
            id: agentId,
            workspaceId: workspace!.id,
            name: bp.name,
            slug: bp.slug,
            description: bp.description,
            department: bp.department,
            role: bp.role,
            objective: bp.objective,
            responsibilities: [...bp.responsibilities],
            activePromptVersion: 1,
            modelProvider: "mock",
            modelName: "mock-marketing-v1",
            modelParams: { temperature: 0.4, maxOutputTokens: 2048 },
            inputSchemaKey: bp.inputSchemaKey,
            outputSchemaKey: bp.outputSchemaKey,
            knowledgeSourceIds: coreKbId ? [coreKbId] : [],
            allowedTools: [...bp.allowedTools],
            permissions: [...bp.permissions],
            evaluationCriteria: [...bp.evaluationCriteria],
            maxExecutionTimeMs: 30_000,
            maxTokenBudget: bp.maxTokenBudget,
            maxCostBudgetUsd: bp.maxCostBudgetUsd,
            status: "active",
          });

          await tx.insert(schema.agentPrompts).values({
            id: crypto.randomUUID(),
            workspaceId: workspace!.id,
            agentId,
            version: 1,
            systemPrompt: bp.systemPrompt,
            changelog: "Khởi tạo mặc định Phase 3 (18 AI Marketing Agents)",
            isActive: true,
            createdByUserId: adminUser!.id,
          });
        });
        seededAgentsCount++;
      }

      process.stdout.write(
        `Seed completed successfully (roles=${SYSTEM_ROLE_DEFINITIONS.length}, workspace=${workspaceSlug}, newAgents=${seededAgentsCount}).\n`,
      );
      return;
    }

    process.stdout.write(
      `Seed completed successfully (roles=${SYSTEM_ROLE_DEFINITIONS.length}, workspace=${workspaceSlug}).\n`,
    );
  } finally {
    await pool.end();
  }
}

seed().catch((error) => {
  console.error("Database seed failed:", error);
  process.exit(1);
});
