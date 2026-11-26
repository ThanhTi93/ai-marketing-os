import "server-only";
import { canManageTargetRole } from "@/config/permissions";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/core/errors/app-error";
import { recordAuditLog } from "@/core/security/audit";
import { generateServiceToken } from "@/core/security/tokens";
import { slugify } from "@/lib/utils";
import type { RequestActor, UserActor } from "@/types/auth";
import {
  WorkspaceRepository,
  type OverviewStatsOptions,
  type SafeServiceAccountRecord,
  type UserWorkspaceSummary,
  type WorkspaceMemberRecord,
} from "./repository";
import type {
  AddWorkspaceMemberInput,
  CreateServiceAccountInput,
  CreateWorkspaceInput,
  UpdateWorkspaceInput,
} from "./schemas";

type AuditRecorder = typeof recordAuditLog;

export class WorkspaceService {
  constructor(
    private readonly repo: WorkspaceRepository = new WorkspaceRepository(),
    private readonly audit: AuditRecorder = recordAuditLog,
  ) {}

  async listUserWorkspaces(userId: string): Promise<UserWorkspaceSummary[]> {
    return this.repo.findUserWorkspaces(userId);
  }

  async createWorkspace(
    actor: UserActor,
    input: CreateWorkspaceInput,
    correlationId: string,
  ) {
    const baseSlug = input.slug ?? slugify(input.name);
    if (!baseSlug || baseSlug.length < 2) {
      throw new ValidationError("Không thể tạo slug hợp lệ từ tên workspace.");
    }

    const existing = await this.repo.findWorkspaceBySlug(baseSlug);
    if (existing) {
      throw new ConflictError(`Slug workspace '${baseSlug}' đã tồn tại.`);
    }

    const workspace = await this.repo.createWorkspaceWithOwner({
      name: input.name,
      slug: baseSlug,
      timezone: input.timezone,
      locale: input.locale,
      ownerUserId: actor.userId,
    });

    await this.audit({
      workspaceId: workspace.id,
      actorType: "user",
      actorId: actor.userId,
      action: "workspace.created",
      resourceType: "workspace",
      resourceId: workspace.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { name: workspace.name, slug: workspace.slug },
    });

    return workspace;
  }

  async getWorkspace(workspaceId: string) {
    const workspace = await this.repo.findWorkspaceById(workspaceId);
    if (!workspace) {
      throw new NotFoundError("Không tìm thấy workspace.");
    }
    return workspace;
  }

  async updateWorkspace(
    actor: RequestActor,
    workspaceId: string,
    input: UpdateWorkspaceInput,
    correlationId: string,
  ) {
    if (
      input.name === undefined &&
      input.timezone === undefined &&
      input.locale === undefined
    ) {
      throw new ValidationError("Cần cung cấp ít nhất một trường để cập nhật.");
    }

    const updated = await this.repo.updateWorkspace(workspaceId, input);
    if (!updated) {
      throw new NotFoundError("Không tìm thấy workspace.");
    }

    await this.audit({
      workspaceId,
      actorType: actor.type,
      actorId: actor.type === "user" ? actor.userId : actor.serviceAccountId,
      action: "workspace.updated",
      resourceType: "workspace",
      resourceId: workspaceId,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { updatedFields: Object.keys(input) },
    });

    return updated;
  }

  async listMembers(workspaceId: string): Promise<WorkspaceMemberRecord[]> {
    return this.repo.listMembers(workspaceId);
  }

  async addMember(
    actor: UserActor,
    actorRoleSlug: string,
    workspaceId: string,
    input: AddWorkspaceMemberInput,
    correlationId: string,
  ) {
    // Enforce vertical privilege hierarchy: prevent admin -> owner escalation
    if (!canManageTargetRole(actorRoleSlug, input.roleSlug)) {
      throw new ForbiddenError(
        `Vai trò '${actorRoleSlug}' không được phép gán vai trò '${input.roleSlug}'.`,
      );
    }

    await this.repo.ensureSystemRoles();
    const targetUser = await this.repo.findUserByEmail(input.email);
    if (!targetUser) {
      throw new NotFoundError(
        "Không thể thêm thành viên. Vui lòng kiểm tra email đã đăng ký tài khoản.",
      );
    }

    const existingMembership = await this.repo.findAnyMembership(
      workspaceId,
      targetUser.id,
    );
    if (existingMembership) {
      throw new ConflictError("Người dùng này đã thuộc workspace.");
    }

    const role = await this.repo.findRoleBySlug(workspaceId, input.roleSlug);
    if (!role) {
      throw new NotFoundError(`Vai trò '${input.roleSlug}' không tồn tại.`);
    }

    const member = await this.repo.addMember(
      workspaceId,
      targetUser.id,
      role.id,
    );

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "member.added",
      resourceType: "workspace_member",
      resourceId: member.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { targetEmail: targetUser.email, roleSlug: role.slug },
    });

    return {
      memberId: member.id,
      email: targetUser.email,
      roleSlug: role.slug,
      roleName: role.name,
      status: member.status,
      joinedAt: member.joinedAt,
    };
  }

  async removeMember(
    actor: UserActor,
    actorRoleSlug: string,
    workspaceId: string,
    memberId: string,
    correlationId: string,
  ): Promise<void> {
    const removed = await this.repo.removeMemberAtomically(
      workspaceId,
      memberId,
      (targetRoleSlug) => {
        if (!canManageTargetRole(actorRoleSlug, targetRoleSlug)) {
          throw new ForbiddenError(
            `Vai trò '${actorRoleSlug}' không được phép xóa thành viên có vai trò '${targetRoleSlug}'.`,
          );
        }
      },
    );

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "member.removed",
      resourceType: "workspace_member",
      resourceId: memberId,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: {
        removedUserId: removed.userId,
        roleSlug: removed.roleSlug,
      },
    });
  }

  async listServiceAccounts(
    workspaceId: string,
  ): Promise<SafeServiceAccountRecord[]> {
    return this.repo.listServiceAccounts(workspaceId);
  }

  async createServiceAccount(
    actor: UserActor,
    workspaceId: string,
    input: CreateServiceAccountInput,
    correlationId: string,
  ): Promise<{ account: SafeServiceAccountRecord; rawToken: string }> {
    const generated = generateServiceToken();
    const expiresAt = input.expiresInDays
      ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

    const account = await this.repo.createServiceAccount({
      workspaceId,
      name: input.name,
      description: input.description,
      tokenPrefix: generated.tokenPrefix,
      tokenHash: generated.tokenHash,
      scopes: [...input.scopes],
      expiresAt,
      createdByUserId: actor.userId,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "service_account.created",
      resourceType: "service_account",
      resourceId: account.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: {
        name: account.name,
        tokenPrefix: account.tokenPrefix,
        scopes: account.scopes,
        expiresAt: expiresAt?.toISOString() ?? null,
      },
    });

    return {
      account,
      rawToken: generated.rawToken,
    };
  }

  async revokeServiceAccount(
    actor: UserActor,
    workspaceId: string,
    accountId: string,
    correlationId: string,
  ): Promise<void> {
    const revoked = await this.repo.revokeServiceAccount(
      workspaceId,
      accountId,
    );
    if (!revoked) {
      throw new NotFoundError(
        "Không tìm thấy Service Account đang hoạt động để thu hồi.",
      );
    }

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "service_account.revoked",
      resourceType: "service_account",
      resourceId: accountId,
      correlationId,
      ipAddress: actor.ipAddress,
    });
  }

  async listAuditLogs(
    workspaceId: string,
    params: { limit: number; offset: number },
  ) {
    return this.repo.listAuditLogs(workspaceId, params);
  }

  async getOverviewStats(workspaceId: string, options: OverviewStatsOptions) {
    return this.repo.getOverviewStats(workspaceId, options);
  }
}
