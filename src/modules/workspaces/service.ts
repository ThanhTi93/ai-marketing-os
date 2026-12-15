import "server-only";
import { hashPassword } from "better-auth/crypto";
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
  createSignedInviteToken,
  verifySignedInviteToken,
} from "./invite-token";
import {
  WorkspaceRepository,
  type OverviewStatsOptions,
  type SafeServiceAccountRecord,
  type UserBusinessOverview,
  type UserWorkspaceSummary,
  type WorkspaceMemberRecord,
} from "./repository";
import type {
  AddWorkspaceMemberInput,
  CreateInviteLinkInput,
  CreateServiceAccountInput,
  CreateWorkspaceInput,
  ProvisionWorkspaceMemberInput,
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

  async listUserBusinesses(userId: string): Promise<UserBusinessOverview[]> {
    return this.repo.findUserBusinessesWithDetails(userId);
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
      metadata: {
        name: workspace.name,
        slug: workspace.slug,
        industry: input.industry ?? "",
        hasCustomAiKey: Boolean(input.aiProvider?.apiKey),
      },
    });

    // Provision Business Profile, 18 dedicated AI Agents, and optional per-business AI API Key
    if (process.env.NODE_ENV !== "test") {
      try {
        const [{ KnowledgeService }, { AgentService }] = await Promise.all([
          import("@/modules/knowledge/service"),
          import("@/modules/agents/service"),
        ]);
        const kbService = new KnowledgeService();
        const agentService = new AgentService();

        await kbService
          .upsertBrand(
            actor,
            workspace.id,
            {
              name: workspace.name,
              tagline: "",
              industry: input.industry?.trim() || "",
              websiteUrl:
                input.websiteUrl && input.websiteUrl.trim().startsWith("http")
                  ? input.websiteUrl.trim()
                  : null,
              description: "",
              usp: "",
              brandVoice: "",
              brandGuidelines: {
                tone: "Chuyên nghiệp, thực tế, dễ hiểu",
                vocabularyDo: [],
                vocabularyDont: [],
                writingRules: [],
                complianceNotes: "",
              },
              salesPolicy: "",
              customerCarePolicy: "",
            },
            correlationId,
          )
          .catch(() => {});

        await agentService
          .seedDefault18Agents(actor, workspace.id, correlationId)
          .catch(() => {});

        if (input.aiProvider?.apiKey) {
          const defaultModelMap: Record<string, string> = {
            gemini: "gemini-2.5-flash",
            openai: "gpt-4o-mini",
            anthropic: "claude-3-5-sonnet-latest",
          };
          const displayNameMap: Record<string, string> = {
            gemini: "Google Gemini (Riêng DN)",
            openai: "OpenAI (Riêng DN)",
            anthropic: "Anthropic Claude (Riêng DN)",
          };
          await agentService.upsertProvider(
            actor,
            workspace.id,
            {
              provider: input.aiProvider.provider,
              displayName:
                displayNameMap[input.aiProvider.provider] ??
                input.aiProvider.provider,
              apiKey: input.aiProvider.apiKey,
              defaultModel:
                input.aiProvider.defaultModel ||
                defaultModelMap[input.aiProvider.provider] ||
                "gemini-2.5-flash",
              status: "active",
            },
            correlationId,
          );
        }
      } catch {
        // Non-fatal: workspace itself is already created and usable
      }
    }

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

  async provisionMember(
    actor: UserActor,
    actorRoleSlug: string,
    workspaceId: string,
    input: ProvisionWorkspaceMemberInput,
    correlationId: string,
  ) {
    if (!canManageTargetRole(actorRoleSlug, input.roleSlug)) {
      throw new ForbiddenError(
        `Vai trò '${actorRoleSlug}' không được phép tạo tài khoản với vai trò '${input.roleSlug}'.`,
      );
    }

    await this.repo.ensureSystemRoles();
    const existingUser = await this.repo.findUserByEmail(input.email);
    if (existingUser) {
      throw new ConflictError(
        "Email này đã tồn tại tài khoản. Hãy dùng mục 'Thêm thành viên theo Email' để thêm vào workspace.",
      );
    }

    const role = await this.repo.findRoleBySlug(workspaceId, input.roleSlug);
    if (!role) {
      throw new NotFoundError(`Vai trò '${input.roleSlug}' không tồn tại.`);
    }

    const passwordHash = await hashPassword(input.password);
    const { user, member } = await this.repo.provisionUserAndMember({
      workspaceId,
      name: input.name,
      email: input.email,
      passwordHash,
      roleId: role.id,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "member.provisioned",
      resourceType: "workspace_member",
      resourceId: member.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { targetEmail: user.email, roleSlug: role.slug },
    });

    return {
      memberId: member.id,
      userId: user.id,
      name: user.name,
      email: user.email,
      roleSlug: role.slug,
      roleName: role.name,
      status: member.status,
      joinedAt: member.joinedAt,
    };
  }

  async updateMemberRole(
    actor: UserActor,
    actorRoleSlug: string,
    workspaceId: string,
    memberId: string,
    roleSlug: string,
    correlationId: string,
  ) {
    await this.repo.ensureSystemRoles();
    const role = await this.repo.findRoleBySlug(workspaceId, roleSlug);
    if (!role) {
      throw new NotFoundError(`Vai trò '${roleSlug}' không tồn tại.`);
    }

    const updated = await this.repo.updateMemberRoleAtomically(
      workspaceId,
      memberId,
      role.id,
      role.slug,
      (currentRoleSlug, nextRoleSlug) => {
        if (!canManageTargetRole(actorRoleSlug, currentRoleSlug)) {
          throw new ForbiddenError(
            `Vai trò '${actorRoleSlug}' không được phép thay đổi quyền của '${currentRoleSlug}'.`,
          );
        }
        if (!canManageTargetRole(actorRoleSlug, nextRoleSlug)) {
          throw new ForbiddenError(
            `Vai trò '${actorRoleSlug}' không được phép gán vai trò '${nextRoleSlug}'.`,
          );
        }
      },
    );

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "member.role_updated",
      resourceType: "workspace_member",
      resourceId: memberId,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: {
        targetUserId: updated.userId,
        previousRoleSlug: updated.previousRoleSlug,
        roleSlug: updated.roleSlug,
      },
    });

    return {
      memberId,
      roleSlug: role.slug,
      roleName: role.name,
    };
  }

  async createInviteLink(
    actor: UserActor,
    actorRoleSlug: string,
    workspaceId: string,
    input: CreateInviteLinkInput,
    correlationId: string,
  ) {
    if (!canManageTargetRole(actorRoleSlug, input.roleSlug)) {
      throw new ForbiddenError(
        `Vai trò '${actorRoleSlug}' không được phép tạo link mời vai trò '${input.roleSlug}'.`,
      );
    }

    const ws = await this.repo.findWorkspaceById(workspaceId);
    if (!ws) {
      throw new NotFoundError("Không tìm thấy workspace.");
    }

    const token = createSignedInviteToken({
      workspaceId: ws.id,
      workspaceName: ws.name,
      roleSlug: input.roleSlug,
      invitedByUserId: actor.userId,
      expiresInHours: input.expiresInHours,
    });

    await this.audit({
      workspaceId,
      actorType: "user",
      actorId: actor.userId,
      action: "member.invite_created",
      resourceType: "workspace",
      resourceId: ws.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { roleSlug: input.roleSlug, expiresInHours: input.expiresInHours },
    });

    return {
      token,
      invitePath: `/register?invite=${encodeURIComponent(token)}`,
      roleSlug: input.roleSlug,
      expiresInHours: input.expiresInHours,
    };
  }

  async acceptInvite(
    actor: UserActor,
    token: string,
    correlationId: string,
  ) {
    const payload = verifySignedInviteToken(token);
    const ws = await this.repo.findWorkspaceById(payload.workspaceId);
    if (!ws) {
      throw new NotFoundError("Workspace trong liên kết mời không còn tồn tại.");
    }

    await this.repo.ensureSystemRoles();
    const existing = await this.repo.findAnyMembership(
      ws.id,
      actor.userId,
    );
    if (existing) {
      return {
        alreadyMember: true,
        workspaceId: ws.id,
        workspaceName: ws.name,
        roleSlug: payload.roleSlug,
      };
    }

    const role = await this.repo.findRoleBySlug(ws.id, payload.roleSlug);
    if (!role) {
      throw new NotFoundError(`Vai trò '${payload.roleSlug}' không tồn tại.`);
    }

    const member = await this.repo.addMember(ws.id, actor.userId, role.id);

    await this.audit({
      workspaceId: ws.id,
      actorType: "user",
      actorId: actor.userId,
      action: "member.invite_accepted",
      resourceType: "workspace_member",
      resourceId: member.id,
      correlationId,
      ipAddress: actor.ipAddress,
      metadata: { roleSlug: role.slug },
    });

    return {
      alreadyMember: false,
      workspaceId: ws.id,
      workspaceName: ws.name,
      roleSlug: role.slug,
      roleName: role.name,
    };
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
