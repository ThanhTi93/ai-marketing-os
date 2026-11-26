import { describe, expect, it, vi } from "vitest";
import {
  ConflictError,
  ForbiddenError,
  UnauthorizedError,
} from "@/core/errors/app-error";
import {
  assertSameOriginForCookieAuth,
  evaluateWorkspaceAccess,
  resolveRequestActor,
} from "@/core/security/guard";
import {
  generateServiceToken,
  SERVICE_TOKEN_PREFIX,
} from "@/core/security/tokens";
import type { WorkspaceRepository } from "@/modules/workspaces/repository";
import {
  createServiceAccountSchema,
  updateWorkspaceSchema,
} from "@/modules/workspaces/schemas";
import { WorkspaceService } from "@/modules/workspaces/service";
import type { ServiceActor, UserActor } from "@/types/auth";

describe("Workspace Isolation, RBAC Guard, Auth & Service Rules", () => {
  const userActor: UserActor = {
    type: "user",
    userId: "user-1",
    email: "owner@example.com",
    name: "Owner User",
    ipAddress: "127.0.0.1",
  };

  const serviceActor: ServiceActor = {
    type: "service",
    serviceAccountId: "sa-1",
    serviceAccountName: "n8n-worker",
    workspaceId: "ws-a",
    scopes: ["workspace:read", "agents:execute"],
    ipAddress: "127.0.0.1",
  };

  describe("evaluateWorkspaceAccess (Multi-Tenant Isolation)", () => {
    it("allows member with required permission and blocks missing permission", () => {
      const ctx = evaluateWorkspaceAccess({
        actor: userActor,
        workspaceId: "ws-a",
        requiredPermission: "workspace:read",
        membership: {
          roleSlug: "viewer",
          permissions: ["workspace:read", "analytics:read"],
        },
      });
      expect(ctx.workspaceId).toBe("ws-a");

      expect(() =>
        evaluateWorkspaceAccess({
          actor: userActor,
          workspaceId: "ws-a",
          requiredPermission: "workspace:manage",
          membership: {
            roleSlug: "viewer",
            permissions: ["workspace:read"],
          },
        }),
      ).toThrow(ForbiddenError);
    });

    it("denies cross-workspace access when user is not a member", () => {
      expect(() =>
        evaluateWorkspaceAccess({
          actor: userActor,
          workspaceId: "ws-b",
          requiredPermission: "workspace:read",
          membership: null,
        }),
      ).toThrow(ForbiddenError);
    });

    it("pins Service Account strictly to its own workspace and granted scopes", () => {
      const allowed = evaluateWorkspaceAccess({
        actor: serviceActor,
        workspaceId: "ws-a",
        requiredPermission: "agents:execute",
        membership: null,
      });
      expect(allowed.roleSlug).toBe("service");

      expect(() =>
        evaluateWorkspaceAccess({
          actor: serviceActor,
          workspaceId: "ws-a",
          requiredPermission: "service_accounts:manage",
          membership: null,
        }),
      ).toThrow(ForbiddenError);

      expect(() =>
        evaluateWorkspaceAccess({
          actor: serviceActor,
          workspaceId: "ws-b",
          requiredPermission: "agents:execute",
          membership: null,
        }),
      ).toThrow(ForbiddenError);
    });
  });

  describe("resolveRequestActor & CSRF Defense", () => {
    it("authenticates case-insensitive Bearer service tokens and rejects revoked/expired tokens", async () => {
      const generated = generateServiceToken();
      const touchServiceAccountLastUsed = vi.fn().mockResolvedValue(undefined);

      const repoActive = {
        findServiceAccountByHash: vi.fn().mockResolvedValue({
          id: "sa-live",
          name: "n8n-prod",
          workspaceId: "ws-a",
          tokenHash: generated.tokenHash,
          scopes: ["agents:execute"],
          status: "active",
          expiresAt: new Date(Date.now() + 60_000),
        }),
        touchServiceAccountLastUsed,
      } as unknown as WorkspaceRepository;

      const req = new Request("http://localhost:3000/api/v1/workspaces/ws-a", {
        headers: { authorization: `bearer ${generated.rawToken}` },
      });
      const actor = await resolveRequestActor(req, repoActive);
      expect(actor?.type).toBe("service");
      expect(touchServiceAccountLastUsed).toHaveBeenCalledWith("sa-live");

      // Expired token -> 401
      const repoExpired = {
        findServiceAccountByHash: vi.fn().mockResolvedValue({
          id: "sa-exp",
          name: "n8n-exp",
          workspaceId: "ws-a",
          tokenHash: generated.tokenHash,
          scopes: ["agents:execute"],
          status: "active",
          expiresAt: new Date(Date.now() - 10_000),
        }),
        touchServiceAccountLastUsed,
      } as unknown as WorkspaceRepository;

      await expect(resolveRequestActor(req, repoExpired)).rejects.toThrow(
        UnauthorizedError,
      );

      // Revoked token -> 401
      const repoRevoked = {
        findServiceAccountByHash: vi.fn().mockResolvedValue({
          id: "sa-rev",
          name: "n8n-rev",
          workspaceId: "ws-a",
          tokenHash: generated.tokenHash,
          scopes: ["agents:execute"],
          status: "revoked",
          expiresAt: null,
        }),
        touchServiceAccountLastUsed,
      } as unknown as WorkspaceRepository;

      await expect(resolveRequestActor(req, repoRevoked)).rejects.toThrow(
        UnauthorizedError,
      );
    });

    it("blocks cross-origin cookie mutations while allowing same-origin and Bearer requests", () => {
      const evilReq = new Request("http://localhost:3000/api/v1/workspaces", {
        method: "POST",
        headers: { origin: "https://evil.example.com" },
      });
      expect(() => assertSameOriginForCookieAuth(evilReq)).toThrow(
        ForbiddenError,
      );

      const crossSiteReq = new Request(
        "http://localhost:3000/api/v1/workspaces",
        {
          method: "POST",
          headers: { "sec-fetch-site": "cross-site" },
        },
      );
      expect(() => assertSameOriginForCookieAuth(crossSiteReq)).toThrow(
        ForbiddenError,
      );

      const sameOriginReq = new Request(
        "http://localhost:3000/api/v1/workspaces",
        {
          method: "POST",
          headers: { origin: "http://localhost:3000" },
        },
      );
      expect(() => assertSameOriginForCookieAuth(sameOriginReq)).not.toThrow();

      const bearerReq = new Request("http://localhost:3000/api/v1/workspaces", {
        method: "POST",
        headers: {
          authorization: "Bearer amos_sk_1234",
          origin: "https://n8n.internal",
        },
      });
      expect(() => assertSameOriginForCookieAuth(bearerReq)).not.toThrow();
    });
  });

  describe("WorkspaceService business & privilege invariants", () => {
    it("creates workspace with Vietnamese slugify and rejects duplicate slugs", async () => {
      const findWorkspaceBySlug = vi
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: "ws-existing", slug: "cong-ty-viet" });
      const createWorkspaceWithOwner = vi.fn().mockResolvedValue({
        id: "ws-new",
        name: "Công Ty Việt",
        slug: "cong-ty-viet",
        timezone: "Asia/Ho_Chi_Minh",
        locale: "vi",
      });
      const audit = vi.fn().mockResolvedValue(undefined);

      const service = new WorkspaceService(
        {
          findWorkspaceBySlug,
          createWorkspaceWithOwner,
        } as unknown as WorkspaceRepository,
        audit,
      );

      const created = await service.createWorkspace(
        userActor,
        {
          name: "Công Ty Việt",
          timezone: "Asia/Ho_Chi_Minh",
          locale: "vi",
        },
        "corr-create",
      );

      expect(created.slug).toBe("cong-ty-viet");
      expect(audit).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: "ws-new",
          action: "workspace.created",
          correlationId: "corr-create",
        }),
      );

      await expect(
        service.createWorkspace(
          userActor,
          {
            name: "Công Ty Việt",
            timezone: "Asia/Ho_Chi_Minh",
            locale: "vi",
          },
          "corr-dup",
        ),
      ).rejects.toThrow(ConflictError);
    });

    it("blocks admin from adding an owner or removing an owner (vertical escalation prevention)", async () => {
      const service = new WorkspaceService(
        {
          removeMemberAtomically: vi.fn().mockImplementation(
            async (
              _wsId: string,
              _memberId: string,
              assertCanManage: (role: string) => void,
            ) => {
              assertCanManage("owner");
              return { userId: "u-owner", roleSlug: "owner" };
            },
          ),
        } as unknown as WorkspaceRepository,
        vi.fn(),
      );

      await expect(
        service.addMember(
          userActor,
          "admin",
          "ws-a",
          { email: "accomplice@example.com", roleSlug: "owner" },
          "corr-esc",
        ),
      ).rejects.toThrow(ForbiddenError);

      await expect(
        service.removeMember(
          userActor,
          "admin",
          "ws-a",
          "member-owner-1",
          "corr-esc-rm",
        ),
      ).rejects.toThrow(ForbiddenError);
    });

    it("rejects invalid IANA timezones in workspace update schema", () => {
      expect(
        updateWorkspaceSchema.safeParse({ timezone: "Asia/Ho_Chi_Minh" }).success,
      ).toBe(true);
      expect(
        updateWorkspaceSchema.safeParse({ timezone: "Asia/Saigon_Typo" }).success,
      ).toBe(false);
    });

    it("rejects privileged wildcard scopes on Service Accounts and preserves tokenPrefix in audit without rawToken", async () => {
      const invalidWildcard = createServiceAccountSchema.safeParse({
        name: "bad-bot",
        scopes: ["*"],
      });
      expect(invalidWildcard.success).toBe(false);

      const invalidDelete = createServiceAccountSchema.safeParse({
        name: "bad-bot",
        scopes: ["workspace:delete"],
      });
      expect(invalidDelete.success).toBe(false);

      const createServiceAccount = vi.fn().mockImplementation(async (params) => ({
        id: "sa-created",
        workspaceId: params.workspaceId,
        name: params.name,
        description: params.description,
        tokenPrefix: params.tokenPrefix,
        scopes: params.scopes,
        status: "active",
        expiresAt: params.expiresAt,
        lastUsedAt: null,
        revokedAt: null,
        createdAt: new Date(),
      }));
      const audit = vi.fn().mockResolvedValue(undefined);

      const service = new WorkspaceService(
        { createServiceAccount } as unknown as WorkspaceRepository,
        audit,
      );

      const result = await service.createServiceAccount(
        userActor,
        "ws-a",
        {
          name: "n8n-daily",
          description: "Daily pipeline",
          scopes: ["agents:execute", "workflows:write"],
          expiresInDays: 90,
        },
        "corr-sa",
      );

      expect(result.rawToken.startsWith(SERVICE_TOKEN_PREFIX)).toBe(true);
      const persistedArgs = createServiceAccount.mock.calls[0]?.[0];
      expect(persistedArgs.tokenHash).toHaveLength(64);
      expect(persistedArgs.tokenHash).not.toBe(result.rawToken);
      expect(JSON.stringify(audit.mock.calls[0])).not.toContain(result.rawToken);
    });
  });
});
