import "server-only";
import crypto from "crypto";
import { and, count, desc, eq, gte, inArray, isNull, or } from "drizzle-orm";
import { SYSTEM_ROLE_DEFINITIONS } from "@/config/permissions";
import { ConflictError, NotFoundError } from "@/core/errors/app-error";
import { getDb, type Database } from "@/database";
import {
  accounts,
  aiProviders,
  auditLogs,
  brands,
  platformIntegrations,
  roles,
  serviceAccounts,
  users,
  workspaceMembers,
  workspaces,
} from "@/database/schema";

type DbClient = Database;

export interface UserWorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  locale: string;
  plan: string;
  status: string;
  roleSlug: string;
  roleName: string;
  permissions: string[];
  createdAt: Date;
}

export interface BusinessChannelStatus {
  connected: boolean;
  integrationId: string | null;
  displayName: string | null;
  accountIdentifier: string | null;
  mode: string | null;
  healthStatus: string | null;
  autoReplyEnabled?: boolean;
}

export interface BusinessAiKeySummary {
  hasCustomKey: boolean;
  activeProviders: Array<{
    id: string;
    provider: string;
    displayName: string;
    keyHint: string | null;
    defaultModel: string;
  }>;
}

export interface UserBusinessOverview {
  id: string;
  name: string;
  slug: string;
  roleSlug: string;
  roleName: string;
  brandName: string;
  industry: string;
  websiteUrl: string | null;
  channels: {
    facebook: BusinessChannelStatus;
    website: BusinessChannelStatus;
    tiktok: BusinessChannelStatus;
  };
  aiKeys: BusinessAiKeySummary;
}

export interface WorkspaceMemberRecord {
  memberId: string;
  userId: string;
  name: string;
  email: string;
  roleSlug: string;
  roleName: string;
  status: string;
  joinedAt: Date;
}

export interface SafeServiceAccountRecord {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  tokenPrefix: string;
  scopes: string[];
  status: string;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface OverviewStatsOptions {
  includeMembers: boolean;
  includeServiceAccounts: boolean;
  includeAudit: boolean;
}

export class WorkspaceRepository {
  constructor(private readonly db: DbClient = getDb()) {}

  async ensureSystemRoles(): Promise<void> {
    for (const def of SYSTEM_ROLE_DEFINITIONS) {
      await this.db
        .insert(roles)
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
  }

  async findUserWorkspaces(userId: string): Promise<UserWorkspaceSummary[]> {
    return this.db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        slug: workspaces.slug,
        timezone: workspaces.timezone,
        locale: workspaces.locale,
        plan: workspaces.plan,
        status: workspaces.status,
        roleSlug: roles.slug,
        roleName: roles.name,
        permissions: roles.permissions,
        createdAt: workspaces.createdAt,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .where(
        and(
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.status, "active"),
          eq(workspaces.status, "active"),
        ),
      )
      .orderBy(desc(workspaces.createdAt));
  }

  async findUserBusinessesWithDetails(
    userId: string,
  ): Promise<UserBusinessOverview[]> {
    const baseWorkspaces = await this.findUserWorkspaces(userId);
    if (baseWorkspaces.length === 0) return [];

    const wsIds = baseWorkspaces.map((w) => w.id);
    const [brandRows, integrationRows, providerRows] = await Promise.all([
      this.db
        .select({
          workspaceId: brands.workspaceId,
          name: brands.name,
          industry: brands.industry,
          websiteUrl: brands.websiteUrl,
        })
        .from(brands)
        .where(inArray(brands.workspaceId, wsIds)),
      this.db
        .select({
          id: platformIntegrations.id,
          workspaceId: platformIntegrations.workspaceId,
          platform: platformIntegrations.platform,
          displayName: platformIntegrations.displayName,
          accountIdentifier: platformIntegrations.accountIdentifier,
          mode: platformIntegrations.mode,
          status: platformIntegrations.status,
          healthStatus: platformIntegrations.healthStatus,
          metadata: platformIntegrations.metadata,
        })
        .from(platformIntegrations)
        .where(
          and(
            inArray(platformIntegrations.workspaceId, wsIds),
            eq(platformIntegrations.status, "active"),
          ),
        ),
      this.db
        .select({
          id: aiProviders.id,
          workspaceId: aiProviders.workspaceId,
          provider: aiProviders.provider,
          displayName: aiProviders.displayName,
          encryptedApiKey: aiProviders.encryptedApiKey,
          keyHint: aiProviders.keyHint,
          defaultModel: aiProviders.defaultModel,
          status: aiProviders.status,
        })
        .from(aiProviders)
        .where(
          and(
            inArray(aiProviders.workspaceId, wsIds),
            eq(aiProviders.status, "active"),
          ),
        ),
    ]);

    const brandByWs = new Map(brandRows.map((b) => [b.workspaceId, b]));
    const emptyChannel = (): BusinessChannelStatus => ({
      connected: false,
      integrationId: null,
      displayName: null,
      accountIdentifier: null,
      mode: null,
      healthStatus: null,
    });

    return baseWorkspaces.map((ws) => {
      const brand = brandByWs.get(ws.id);
      const wsIntegrations = integrationRows.filter(
        (i) => i.workspaceId === ws.id,
      );
      const pickChannel = (platform: string): BusinessChannelStatus => {
        const match = wsIntegrations.find((i) => i.platform === platform);
        if (!match) return emptyChannel();
        return {
          connected: true,
          integrationId: match.id,
          displayName: match.displayName,
          accountIdentifier: match.accountIdentifier,
          mode: match.mode,
          healthStatus: match.healthStatus,
          autoReplyEnabled:
            (match.metadata as Record<string, unknown> | null)
              ?.autoReplyEnabled === true,
        };
      };

      const wsProviders = providerRows
        .filter(
          (p) =>
            p.workspaceId === ws.id &&
            p.provider !== "mock" &&
            Boolean(p.encryptedApiKey),
        )
        .map((p) => ({
          id: p.id,
          provider: p.provider,
          displayName: p.displayName,
          keyHint: p.keyHint,
          defaultModel: p.defaultModel,
        }));

      const websiteChannel = pickChannel("website_cms");
      if (!websiteChannel.connected && brand?.websiteUrl) {
        websiteChannel.displayName = brand.websiteUrl;
      }

      return {
        id: ws.id,
        name: ws.name,
        slug: ws.slug,
        roleSlug: ws.roleSlug,
        roleName: ws.roleName,
        brandName: brand?.name?.trim() || ws.name,
        industry: brand?.industry?.trim() || "",
        websiteUrl: brand?.websiteUrl ?? null,
        channels: {
          facebook: pickChannel("facebook"),
          website: websiteChannel,
          tiktok: pickChannel("tiktok"),
        },
        aiKeys: {
          hasCustomKey: wsProviders.length > 0,
          activeProviders: wsProviders,
        },
      };
    });
  }

  async findWorkspaceById(workspaceId: string) {
    const [ws] = await this.db
      .select()
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1);
    return ws ?? null;
  }

  async findWorkspaceBySlug(slug: string) {
    const [ws] = await this.db
      .select()
      .from(workspaces)
      .where(eq(workspaces.slug, slug))
      .limit(1);
    return ws ?? null;
  }

  async findActiveMembership(workspaceId: string, userId: string) {
    const [row] = await this.db
      .select({
        memberId: workspaceMembers.id,
        workspaceId: workspaceMembers.workspaceId,
        userId: workspaceMembers.userId,
        status: workspaceMembers.status,
        roleId: roles.id,
        roleSlug: roles.slug,
        roleName: roles.name,
        permissions: roles.permissions,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.status, "active"),
          eq(workspaces.status, "active"),
        ),
      )
      .limit(1);

    return row ?? null;
  }

  async findAnyMembership(workspaceId: string, userId: string) {
    const [row] = await this.db
      .select({
        memberId: workspaceMembers.id,
        status: workspaceMembers.status,
      })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, userId),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async findRoleBySlug(workspaceId: string, slug: string) {
    const rows = await this.db
      .select()
      .from(roles)
      .where(
        and(
          eq(roles.slug, slug),
          or(eq(roles.workspaceId, workspaceId), isNull(roles.workspaceId)),
        ),
      );
    return rows.find((r) => r.workspaceId === workspaceId) ?? rows[0] ?? null;
  }

  async createWorkspaceWithOwner(params: {
    name: string;
    slug: string;
    timezone: string;
    locale: string;
    ownerUserId: string;
  }) {
    await this.ensureSystemRoles();
    const ownerRole = await this.findRoleBySlug("", "owner");
    if (!ownerRole) {
      throw new Error("System owner role missing after initialization.");
    }

    const workspaceId = crypto.randomUUID();
    const now = new Date();

    return this.db.transaction(async (tx) => {
      const [workspace] = await tx
        .insert(workspaces)
        .values({
          id: workspaceId,
          name: params.name,
          slug: params.slug,
          timezone: params.timezone,
          locale: params.locale,
          plan: "starter",
          status: "active",
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await tx.insert(workspaceMembers).values({
        id: crypto.randomUUID(),
        workspaceId,
        userId: params.ownerUserId,
        roleId: ownerRole.id,
        status: "active",
        joinedAt: now,
        createdAt: now,
        updatedAt: now,
      });

      return workspace!;
    });
  }

  async updateWorkspace(
    workspaceId: string,
    patch: { name?: string; timezone?: string; locale?: string },
  ) {
    const [updated] = await this.db
      .update(workspaces)
      .set({
        ...patch,
        updatedAt: new Date(),
      })
      .where(eq(workspaces.id, workspaceId))
      .returning();

    return updated ?? null;
  }

  async listMembers(workspaceId: string): Promise<WorkspaceMemberRecord[]> {
    return this.db
      .select({
        memberId: workspaceMembers.id,
        userId: users.id,
        name: users.name,
        email: users.email,
        roleSlug: roles.slug,
        roleName: roles.name,
        status: workspaceMembers.status,
        joinedAt: workspaceMembers.joinedAt,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .where(eq(workspaceMembers.workspaceId, workspaceId))
      .orderBy(desc(workspaceMembers.joinedAt));
  }

  async findUserByEmail(email: string) {
    const [user] = await this.db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.email, email.toLowerCase()))
      .limit(1);
    return user ?? null;
  }

  async addMember(workspaceId: string, userId: string, roleId: string) {
    const [created] = await this.db
      .insert(workspaceMembers)
      .values({
        id: crypto.randomUUID(),
        workspaceId,
        userId,
        roleId,
        status: "active",
      })
      .returning();
    return created!;
  }

  async provisionUserAndMember(params: {
    workspaceId: string;
    name: string;
    email: string;
    passwordHash: string;
    roleId: string;
  }) {
    return this.db.transaction(async (tx) => {
      const now = new Date();
      const userId = crypto.randomUUID();
      const [createdUser] = await tx
        .insert(users)
        .values({
          id: userId,
          name: params.name,
          email: params.email.toLowerCase(),
          emailVerified: false,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await tx.insert(accounts).values({
        id: crypto.randomUUID(),
        accountId: userId,
        providerId: "credential",
        userId,
        password: params.passwordHash,
        createdAt: now,
        updatedAt: now,
      });

      const [member] = await tx
        .insert(workspaceMembers)
        .values({
          id: crypto.randomUUID(),
          workspaceId: params.workspaceId,
          userId,
          roleId: params.roleId,
          status: "active",
          joinedAt: now,
        })
        .returning();

      return { user: createdUser!, member: member! };
    });
  }

  async updateMemberRoleAtomically(
    workspaceId: string,
    memberId: string,
    newRoleId: string,
    newRoleSlug: string,
    assertCanManageRole: (currentRoleSlug: string, targetRoleSlug: string) => void,
  ): Promise<{ userId: string; previousRoleSlug: string; roleSlug: string }> {
    return this.db.transaction(async (tx) => {
      await tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .for("update");

      const [member] = await tx
        .select({
          memberId: workspaceMembers.id,
          userId: workspaceMembers.userId,
          roleSlug: roles.slug,
        })
        .from(workspaceMembers)
        .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(workspaceMembers.id, memberId),
          ),
        )
        .limit(1);

      if (!member) {
        throw new NotFoundError("Không tìm thấy thành viên trong workspace.");
      }

      assertCanManageRole(member.roleSlug, newRoleSlug);

      if (member.roleSlug === "owner" && newRoleSlug !== "owner") {
        const [ownerRow] = await tx
          .select({ value: count() })
          .from(workspaceMembers)
          .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
          .where(
            and(
              eq(workspaceMembers.workspaceId, workspaceId),
              eq(roles.slug, "owner"),
            ),
          );
        if (Number(ownerRow?.value ?? 0) <= 1) {
          throw new ConflictError(
            "Không thể hạ quyền chủ sở hữu cuối cùng của workspace.",
          );
        }
      }

      await tx
        .update(workspaceMembers)
        .set({ roleId: newRoleId })
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(workspaceMembers.id, memberId),
          ),
        );

      return {
        userId: member.userId,
        previousRoleSlug: member.roleSlug,
        roleSlug: newRoleSlug,
      };
    });
  }

  async findMemberById(workspaceId: string, memberId: string) {
    const [member] = await this.db
      .select({
        memberId: workspaceMembers.id,
        userId: workspaceMembers.userId,
        roleSlug: roles.slug,
        status: workspaceMembers.status,
      })
      .from(workspaceMembers)
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.id, memberId),
        ),
      )
      .limit(1);
    return member ?? null;
  }

  /**
   * Atomically locks the workspace row (`FOR UPDATE`), checks last-owner invariant,
   * and deletes the member to prevent concurrent TOCTOU workspace orphaning.
   */
  async removeMemberAtomically(
    workspaceId: string,
    memberId: string,
    assertCanManageRole: (targetRoleSlug: string) => void,
  ): Promise<{ userId: string; roleSlug: string }> {
    return this.db.transaction(async (tx) => {
      // Lock workspace row to serialize concurrent owner removals
      await tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .for("update");

      const [member] = await tx
        .select({
          memberId: workspaceMembers.id,
          userId: workspaceMembers.userId,
          roleSlug: roles.slug,
          status: workspaceMembers.status,
        })
        .from(workspaceMembers)
        .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(workspaceMembers.id, memberId),
          ),
        )
        .limit(1);

      if (!member) {
        throw new NotFoundError("Không tìm thấy thành viên trong workspace.");
      }

      assertCanManageRole(member.roleSlug);

      if (member.roleSlug === "owner" && member.status === "active") {
        const [ownerCountRow] = await tx
          .select({ value: count() })
          .from(workspaceMembers)
          .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
          .where(
            and(
              eq(workspaceMembers.workspaceId, workspaceId),
              eq(workspaceMembers.status, "active"),
              eq(roles.slug, "owner"),
            ),
          );

        if (Number(ownerCountRow?.value ?? 0) <= 1) {
          throw new ConflictError(
            "Không thể xóa chủ sở hữu duy nhất còn lại của workspace.",
          );
        }
      }

      await tx
        .delete(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(workspaceMembers.id, memberId),
          ),
        );

      return { userId: member.userId, roleSlug: member.roleSlug };
    });
  }

  async listServiceAccounts(
    workspaceId: string,
  ): Promise<SafeServiceAccountRecord[]> {
    return this.db
      .select({
        id: serviceAccounts.id,
        workspaceId: serviceAccounts.workspaceId,
        name: serviceAccounts.name,
        description: serviceAccounts.description,
        tokenPrefix: serviceAccounts.tokenPrefix,
        scopes: serviceAccounts.scopes,
        status: serviceAccounts.status,
        expiresAt: serviceAccounts.expiresAt,
        lastUsedAt: serviceAccounts.lastUsedAt,
        revokedAt: serviceAccounts.revokedAt,
        createdAt: serviceAccounts.createdAt,
      })
      .from(serviceAccounts)
      .where(eq(serviceAccounts.workspaceId, workspaceId))
      .orderBy(desc(serviceAccounts.createdAt));
  }

  async findServiceAccountByHash(tokenHash: string) {
    const [account] = await this.db
      .select()
      .from(serviceAccounts)
      .where(eq(serviceAccounts.tokenHash, tokenHash))
      .limit(1);
    return account ?? null;
  }

  async touchServiceAccountLastUsed(id: string): Promise<void> {
    await this.db
      .update(serviceAccounts)
      .set({ lastUsedAt: new Date() })
      .where(eq(serviceAccounts.id, id));
  }

  async createServiceAccount(params: {
    workspaceId: string;
    name: string;
    description: string;
    tokenPrefix: string;
    tokenHash: string;
    scopes: string[];
    expiresAt: Date | null;
    createdByUserId: string;
  }): Promise<SafeServiceAccountRecord> {
    const [created] = await this.db
      .insert(serviceAccounts)
      .values({
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        name: params.name,
        description: params.description,
        tokenPrefix: params.tokenPrefix,
        tokenHash: params.tokenHash,
        scopes: params.scopes,
        status: "active",
        expiresAt: params.expiresAt,
        createdByUserId: params.createdByUserId,
      })
      .returning({
        id: serviceAccounts.id,
        workspaceId: serviceAccounts.workspaceId,
        name: serviceAccounts.name,
        description: serviceAccounts.description,
        tokenPrefix: serviceAccounts.tokenPrefix,
        scopes: serviceAccounts.scopes,
        status: serviceAccounts.status,
        expiresAt: serviceAccounts.expiresAt,
        lastUsedAt: serviceAccounts.lastUsedAt,
        revokedAt: serviceAccounts.revokedAt,
        createdAt: serviceAccounts.createdAt,
      });
    return created!;
  }

  async revokeServiceAccount(
    workspaceId: string,
    accountId: string,
  ): Promise<boolean> {
    const now = new Date();
    const updated = await this.db
      .update(serviceAccounts)
      .set({
        status: "revoked",
        revokedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(serviceAccounts.workspaceId, workspaceId),
          eq(serviceAccounts.id, accountId),
          eq(serviceAccounts.status, "active"),
        ),
      )
      .returning({ id: serviceAccounts.id });
    return updated.length > 0;
  }

  async listAuditLogs(
    workspaceId: string,
    params: { limit: number; offset: number },
  ) {
    const items = await this.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.workspaceId, workspaceId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(params.limit)
      .offset(params.offset);

    const [totalRow] = await this.db
      .select({ value: count() })
      .from(auditLogs)
      .where(eq(auditLogs.workspaceId, workspaceId));

    return {
      items,
      total: Number(totalRow?.value ?? 0),
    };
  }

  async getOverviewStats(workspaceId: string, options: OverviewStatsOptions) {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [memberCount, activeServiceAccountCount, audit24hCount, recentAuditLogs] =
      await Promise.all([
        options.includeMembers
          ? this.db
              .select({ value: count() })
              .from(workspaceMembers)
              .where(
                and(
                  eq(workspaceMembers.workspaceId, workspaceId),
                  eq(workspaceMembers.status, "active"),
                ),
              )
              .then(([row]) => Number(row?.value ?? 0))
          : Promise.resolve(null),
        options.includeServiceAccounts
          ? this.db
              .select({ value: count() })
              .from(serviceAccounts)
              .where(
                and(
                  eq(serviceAccounts.workspaceId, workspaceId),
                  eq(serviceAccounts.status, "active"),
                ),
              )
              .then(([row]) => Number(row?.value ?? 0))
          : Promise.resolve(null),
        options.includeAudit
          ? this.db
              .select({ value: count() })
              .from(auditLogs)
              .where(
                and(
                  eq(auditLogs.workspaceId, workspaceId),
                  gte(auditLogs.createdAt, since24h),
                ),
              )
              .then(([row]) => Number(row?.value ?? 0))
          : Promise.resolve(null),
        options.includeAudit
          ? this.db
              .select()
              .from(auditLogs)
              .where(eq(auditLogs.workspaceId, workspaceId))
              .orderBy(desc(auditLogs.createdAt))
              .limit(8)
          : Promise.resolve(null),
      ]);

    return {
      memberCount,
      activeServiceAccountCount,
      auditEventsLast24h: audit24hCount,
      recentAuditLogs,
    };
  }
}
