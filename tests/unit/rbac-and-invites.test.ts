import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenError, ValidationError } from "@/core/errors/app-error";
import { resetEnvCacheForTesting } from "@/lib/env";
import {
  createSignedInviteToken,
  verifySignedInviteToken,
} from "@/modules/workspaces/invite-token";
import { WorkspaceService } from "@/modules/workspaces/service";
import type { UserActor } from "@/types/auth";

const OWNER_ACTOR: UserActor = {
  type: "user",
  userId: "user-owner",
  email: "owner@example.com",
  name: "Owner",
  ipAddress: "127.0.0.1",
};

const ADMIN_ACTOR: UserActor = {
  type: "user",
  userId: "user-admin",
  email: "admin@example.com",
  name: "Admin",
  ipAddress: "127.0.0.1",
};

describe("Multi-Account Provisioning, Invite Links & RBAC", () => {
  beforeEach(() => {
    process.env.DATABASE_URL = "postgres://postgres:postgres@localhost:5432/test";
    process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-32-chars-min";
    process.env.ENCRYPTION_MASTER_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    resetEnvCacheForTesting();
  });
  it("creates and verifies signed workspace invite tokens and rejects tampering", () => {
    const token = createSignedInviteToken({
      workspaceId: "ws-abc",
      workspaceName: "An Phúc Gia",
      roleSlug: "editor",
      invitedByUserId: "user-owner",
      expiresInHours: 24,
    });

    const verified = verifySignedInviteToken(token);
    expect(verified.workspaceId).toBe("ws-abc");
    expect(verified.workspaceName).toBe("An Phúc Gia");
    expect(verified.roleSlug).toBe("editor");

    const tampered = `${token.slice(0, -4)}zzzz`;
    expect(() => verifySignedInviteToken(tampered)).toThrow(ValidationError);
  });

  it("provisions new user accounts with hashed password and enforces role hierarchy", async () => {
    const repo = {
      ensureSystemRoles: vi.fn().mockResolvedValue(undefined),
      findUserByEmail: vi.fn().mockResolvedValue(null),
      findRoleBySlug: vi.fn().mockResolvedValue({
        id: "role-editor",
        slug: "editor",
        name: "Biên tập viên",
      }),
      provisionUserAndMember: vi.fn().mockImplementation(async (params) => ({
        user: {
          id: "user-new",
          name: params.name,
          email: params.email,
        },
        member: {
          id: "mem-new",
          status: "active",
          joinedAt: new Date("2026-12-02T00:00:00Z"),
        },
      })),
      updateMemberRoleAtomically: vi
        .fn()
        .mockImplementation(
          async (_wsId, _memberId, _roleId, nextSlug, assertFn) => {
            assertFn("owner", nextSlug);
            return {
              userId: "user-owner",
              previousRoleSlug: "owner",
              roleSlug: nextSlug,
            };
          },
        ),
    };

    const audit = vi.fn().mockResolvedValue(undefined);
    const service = new WorkspaceService(repo as never, audit);

    const provisioned = await service.provisionMember(
      OWNER_ACTOR,
      "owner",
      "ws-1",
      {
        name: "Nhân viên Content",
        email: "content@company.vn",
        password: "Password123!",
        roleSlug: "editor",
      },
      "corr-prov-1",
    );

    expect(provisioned.email).toBe("content@company.vn");
    expect(provisioned.roleSlug).toBe("editor");
    expect(repo.provisionUserAndMember).toHaveBeenCalledTimes(1);
    const callArg = repo.provisionUserAndMember.mock.calls[0]![0] as {
      passwordHash: string;
    };
    expect(callArg.passwordHash).not.toBe("Password123!");
    expect(callArg.passwordHash.length).toBeGreaterThan(20);

    await expect(
      service.updateMemberRole(
        ADMIN_ACTOR,
        "admin",
        "ws-1",
        "mem-owner",
        "viewer",
        "corr-role-esc",
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
