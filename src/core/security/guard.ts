import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import {
  ForbiddenError,
  RateLimitError,
  UnauthorizedError,
} from "@/core/errors/app-error";
import { hasPermission, type Permission } from "@/core/security/permissions";
import type { SlidingWindowRateLimiter } from "@/core/security/rate-limit";
import {
  hashServiceToken,
  SERVICE_TOKEN_PREFIX,
  verifyServiceTokenHash,
} from "@/core/security/tokens";
import { getAuth } from "@/modules/auth/auth";
import {
  WorkspaceRepository,
  type UserWorkspaceSummary,
} from "@/modules/workspaces/repository";
import type {
  RequestActor,
  ServiceActor,
  UserActor,
  WorkspaceAccessContext,
} from "@/types/auth";

export const ACTIVE_WORKSPACE_COOKIE = "amos_workspace_id";

const BEARER_PATTERN = /^Bearer\s+(.+)$/i;

export function extractClientIp(hdrs: Headers): string | null {
  if (process.env.TRUST_PROXY !== "true") {
    return "direct-client";
  }
  const realIp = hdrs.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }
  const forwarded = hdrs.get("x-forwarded-for");
  if (forwarded) {
    // Use the rightmost entry appended by the trusted reverse proxy
    const hops = forwarded
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return hops[hops.length - 1] ?? null;
  }
  return null;
}

export function enforceRateLimit(
  request: Request,
  limiter: SlidingWindowRateLimiter,
  scopeKey: string,
): void {
  const ip = extractClientIp(request.headers) ?? "unknown";
  const result = limiter.check(`${scopeKey}:${ip}`);
  if (!result.allowed) {
    throw new RateLimitError(result.retryAfterSeconds);
  }
}

/**
 * Defense-in-depth CSRF check for cookie-authenticated mutating API requests.
 * Bearer-token (service account) requests are exempt because browsers never attach Bearer automatically.
 */
export function assertSameOriginForCookieAuth(request: Request): void {
  const authHeader = request.headers.get("authorization");
  if (authHeader && BEARER_PATTERN.test(authHeader)) {
    return;
  }

  const secFetchSite = request.headers.get("sec-fetch-site")?.toLowerCase();
  if (secFetchSite === "cross-site") {
    throw new ForbiddenError("Yêu cầu cross-site không được phép (CSRF protection).");
  }

  const origin = request.headers.get("origin");
  if (!origin) {
    return;
  }

  const allowedOrigins = new Set<string>();
  try {
    allowedOrigins.add(new URL(request.url).origin);
  } catch {
    // ignore malformed request URL
  }
  for (const configured of [
    process.env.BETTER_AUTH_URL,
    process.env.NEXT_PUBLIC_APP_URL,
  ]) {
    if (configured) {
      try {
        allowedOrigins.add(new URL(configured).origin);
      } catch {
        // ignore invalid configured URL
      }
    }
  }

  if (!allowedOrigins.has(origin)) {
    throw new ForbiddenError("Origin không hợp lệ (CSRF protection).");
  }
}

export async function resolveRequestActor(
  request: Request,
  repo: WorkspaceRepository = new WorkspaceRepository(),
): Promise<RequestActor | null> {
  const ipAddress = extractClientIp(request.headers);
  const authHeader = request.headers.get("authorization");
  const bearerMatch = authHeader ? BEARER_PATTERN.exec(authHeader) : null;

  if (bearerMatch) {
    const rawToken = bearerMatch[1]?.trim() ?? "";
    if (!rawToken.startsWith(SERVICE_TOKEN_PREFIX)) {
      throw new UnauthorizedError("Service token không đúng định dạng.");
    }

    const tokenHash = hashServiceToken(rawToken);
    const account = await repo.findServiceAccountByHash(tokenHash);
    if (
      !account ||
      account.status !== "active" ||
      !verifyServiceTokenHash(rawToken, account.tokenHash)
    ) {
      throw new UnauthorizedError(
        "Service token không hợp lệ hoặc đã bị thu hồi.",
      );
    }

    if (account.expiresAt && account.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedError("Service token đã hết hạn.");
    }

    void repo.touchServiceAccountLastUsed(account.id).catch(() => {});

    const serviceActor: ServiceActor = {
      type: "service",
      serviceAccountId: account.id,
      serviceAccountName: account.name,
      workspaceId: account.workspaceId,
      scopes: account.scopes,
      ipAddress,
    };
    return serviceActor;
  }

  const session = await getAuth().api.getSession({
    headers: request.headers,
  });

  if (!session?.user) {
    return null;
  }

  const userActor: UserActor = {
    type: "user",
    userId: session.user.id,
    email: session.user.email,
    name: session.user.name,
    ipAddress,
  };
  return userActor;
}

export async function requireUserActor(
  request: Request,
  repo: WorkspaceRepository = new WorkspaceRepository(),
): Promise<UserActor> {
  const actor = await resolveRequestActor(request, repo);
  if (!actor) {
    throw new UnauthorizedError();
  }
  if (actor.type !== "user") {
    throw new ForbiddenError(
      "Thao tác này yêu cầu phiên đăng nhập của người dùng.",
    );
  }
  return actor;
}

export function evaluateWorkspaceAccess(params: {
  actor: RequestActor;
  workspaceId: string;
  requiredPermission: Permission;
  membership: {
    roleSlug: string;
    permissions: readonly string[];
  } | null;
}): WorkspaceAccessContext {
  const { actor, workspaceId, requiredPermission, membership } = params;

  if (actor.type === "service") {
    if (actor.workspaceId !== workspaceId) {
      throw new ForbiddenError(
        "Service Account không được phép truy cập workspace khác.",
      );
    }
    if (!hasPermission(actor.scopes, requiredPermission)) {
      throw new ForbiddenError(
        `Service Account thiếu quyền '${requiredPermission}'.`,
      );
    }
    return {
      actor,
      workspaceId,
      roleSlug: "service",
      permissions: actor.scopes,
      requiredPermission,
    };
  }

  if (!membership) {
    throw new ForbiddenError("Bạn không phải thành viên của workspace này.");
  }

  if (!hasPermission(membership.permissions, requiredPermission)) {
    throw new ForbiddenError(
      `Bạn không có quyền '${requiredPermission}' trong workspace này.`,
    );
  }

  return {
    actor,
    workspaceId,
    roleSlug: membership.roleSlug,
    permissions: membership.permissions,
    requiredPermission,
  };
}

export async function requireWorkspaceAccess(
  request: Request,
  workspaceId: string,
  requiredPermission: Permission,
  repo: WorkspaceRepository = new WorkspaceRepository(),
): Promise<WorkspaceAccessContext> {
  const actor = await resolveRequestActor(request, repo);
  if (!actor) {
    throw new UnauthorizedError();
  }

  const membership =
    actor.type === "user"
      ? await repo.findActiveMembership(workspaceId, actor.userId)
      : null;

  return evaluateWorkspaceAccess({
    actor,
    workspaceId,
    requiredPermission,
    membership,
  });
}

export interface DashboardContext {
  user: {
    id: string;
    name: string;
    email: string;
  };
  workspaces: UserWorkspaceSummary[];
  activeWorkspace: UserWorkspaceSummary | null;
}

export const getDashboardContext = cache(
  async (): Promise<DashboardContext | null> => {
    const hdrs = await headers();
    const session = await getAuth().api.getSession({
      headers: hdrs,
    });

    if (!session?.user) {
      return null;
    }

    const repo = new WorkspaceRepository();
    const userWorkspaces = await repo.findUserWorkspaces(session.user.id);
    const cookieStore = await cookies();
    const preferredWorkspaceId = cookieStore.get(ACTIVE_WORKSPACE_COOKIE)?.value;

    const activeWorkspace =
      userWorkspaces.find((w) => w.id === preferredWorkspaceId) ??
      userWorkspaces[0] ??
      null;

    return {
      user: {
        id: session.user.id,
        name: session.user.name,
        email: session.user.email,
      },
      workspaces: userWorkspaces,
      activeWorkspace,
    };
  },
);
