import type { Permission } from "@/core/security/permissions";

export interface UserActor {
  type: "user";
  userId: string;
  email: string;
  name: string;
  ipAddress: string | null;
}

export interface ServiceActor {
  type: "service";
  serviceAccountId: string;
  serviceAccountName: string;
  workspaceId: string;
  scopes: readonly string[];
  ipAddress: string | null;
}

export type RequestActor = UserActor | ServiceActor;

export interface WorkspaceAccessContext {
  actor: RequestActor;
  workspaceId: string;
  roleSlug: string;
  permissions: readonly string[];
  requiredPermission: Permission;
}
