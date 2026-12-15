import "server-only";
import crypto from "crypto";
import { ValidationError } from "@/core/errors/app-error";
import { getEnv } from "@/lib/env";

export type InvitableRoleSlug = "admin" | "editor" | "reviewer" | "viewer";

export interface WorkspaceInvitePayload {
  workspaceId: string;
  workspaceName: string;
  roleSlug: InvitableRoleSlug;
  invitedByUserId: string;
  exp: number;
}

function signPayload(encodedPayload: string): string {
  const secret = getEnv().ENCRYPTION_MASTER_KEY;
  return crypto
    .createHmac("sha256", `${secret}:workspace-invite-v1`)
    .update(encodedPayload)
    .digest("base64url");
}

export function createSignedInviteToken(params: {
  workspaceId: string;
  workspaceName: string;
  roleSlug: InvitableRoleSlug;
  invitedByUserId: string;
  expiresInHours?: number;
}): string {
  const hours = Math.min(168, Math.max(1, params.expiresInHours ?? 72));
  const payload: WorkspaceInvitePayload = {
    workspaceId: params.workspaceId,
    workspaceName: params.workspaceName.slice(0, 80),
    roleSlug: params.roleSlug,
    invitedByUserId: params.invitedByUserId,
    exp: Date.now() + hours * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sig = signPayload(encoded);
  return `${encoded}.${sig}`;
}

export function verifySignedInviteToken(token: string): WorkspaceInvitePayload {
  const parts = token.trim().split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new ValidationError("Mã mời tham gia workspace không hợp lệ.");
  }

  const [encoded, providedSig] = parts;
  const expectedSig = signPayload(encoded);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new ValidationError("Liên kết mời không hợp lệ hoặc đã bị thay đổi.");
  }

  let parsed: WorkspaceInvitePayload;
  try {
    parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as WorkspaceInvitePayload;
  } catch {
    throw new ValidationError("Không thể giải mã liên kết mời.");
  }

  if (
    !parsed.workspaceId ||
    !parsed.roleSlug ||
    !["admin", "editor", "reviewer", "viewer"].includes(parsed.roleSlug)
  ) {
    throw new ValidationError("Thông tin vai trò trong liên kết mời không hợp lệ.");
  }

  if (typeof parsed.exp !== "number" || parsed.exp < Date.now()) {
    throw new ValidationError(
      "Liên kết mời đã hết hạn. Vui lòng yêu cầu quản trị viên gửi link mới.",
    );
  }

  return parsed;
}
