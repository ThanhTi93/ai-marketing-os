"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Plus,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import {
  ALLOWED_SERVICE_SCOPES,
  canManageTargetRole,
  SYSTEM_ROLE_DEFINITIONS,
} from "@/config/permissions";
import { formatDateTime } from "@/lib/utils";

interface SettingsPanelProps {
  workspace: {
    id: string;
    name: string;
    slug: string;
    timezone: string;
    locale: string;
    roleSlug: string;
    roleName: string;
  };
  canManageWorkspace: boolean;
  canReadMembers: boolean;
  canManageMembers: boolean;
  canManageServiceAccounts: boolean;
  members: Array<{
    memberId: string;
    userId: string;
    name: string;
    email: string;
    roleSlug: string;
    roleName: string;
    status: string;
    joinedAt: string;
  }>;
  serviceAccounts: Array<{
    id: string;
    name: string;
    description: string;
    tokenPrefix: string;
    scopes: string[];
    status: string;
    expiresAt: string | null;
    lastUsedAt: string | null;
    createdAt: string;
  }>;
}

export function SettingsWorkspacePanel({
  workspace,
  canManageWorkspace,
  canReadMembers,
  canManageMembers,
  canManageServiceAccounts,
  members,
  serviceAccounts,
}: SettingsPanelProps) {
  const router = useRouter();

  const assignableRoles = React.useMemo(
    () =>
      SYSTEM_ROLE_DEFINITIONS.filter((r) =>
        canManageTargetRole(workspace.roleSlug, r.slug),
      ),
    [workspace.roleSlug],
  );

  // Workspace update state
  const [wsName, setWsName] = React.useState(workspace.name);
  const [wsTimezone, setWsTimezone] = React.useState(workspace.timezone);
  const [wsSaving, setWsSaving] = React.useState(false);
  const [wsMessage, setWsMessage] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Create new workspace state (isolated feedback message)
  const [newWsName, setNewWsName] = React.useState("");
  const [creatingWs, setCreatingWs] = React.useState(false);
  const [createWsMessage, setCreateWsMessage] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Add/Remove member state
  const [memberEmail, setMemberEmail] = React.useState("");
  const [memberRole, setMemberRole] = React.useState<string>(
    assignableRoles.find((r) => r.slug === "editor")?.slug ??
      assignableRoles[0]?.slug ??
      "viewer",
  );
  const [addingMember, setAddingMember] = React.useState(false);
  const [removingMemberId, setRemovingMemberId] = React.useState<string | null>(
    null,
  );
  const [memberFeedback, setMemberFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [memberMode, setMemberMode] = React.useState<
    "provision" | "invite" | "existing"
  >("provision");
  const [provName, setProvName] = React.useState("");
  const [provEmail, setProvEmail] = React.useState("");
  const [provPassword, setProvPassword] = React.useState("");
  const [provRole, setProvRole] = React.useState<string>("editor");
  const [provisioning, setProvisioning] = React.useState(false);
  const [inviteRole, setInviteRole] = React.useState<string>("editor");
  const [creatingInvite, setCreatingInvite] = React.useState(false);
  const [generatedInviteUrl, setGeneratedInviteUrl] = React.useState<
    string | null
  >(null);
  const [updatingRoleId, setUpdatingRoleId] = React.useState<string | null>(
    null,
  );

  // Service account state
  const [saList, setSaList] = React.useState(serviceAccounts);
  React.useEffect(() => {
    setSaList(serviceAccounts);
  }, [serviceAccounts]);

  const [saName, setSaName] = React.useState("");
  const [saDesc, setSaDesc] = React.useState("");
  const [saScopes, setSaScopes] = React.useState<string[]>([
    "workspace:read",
    "agents:read",
    "agents:execute",
    "knowledge:read",
    "content:read",
    "content:write",
    "content:review",
    "publishing:read",
    "workflows:read",
    "workflows:write",
  ]);
  const [creatingSa, setCreatingSa] = React.useState(false);
  const [revokingSaId, setRevokingSaId] = React.useState<string | null>(null);
  const [saError, setSaError] = React.useState<string | null>(null);
  const [newRawToken, setNewRawToken] = React.useState<string | null>(null);
  const [copiedToken, setCopiedToken] = React.useState(false);

  async function handleSaveWorkspace(e: React.FormEvent) {
    e.preventDefault();
    setWsSaving(true);
    setWsMessage(null);
    try {
      const res = await fetch(`/api/v1/workspaces/${workspace.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: wsName, timezone: wsTimezone }),
      });
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setWsMessage({
          type: "error",
          text: json.error?.message ?? "Cập nhật thất bại.",
        });
        return;
      }
      setWsMessage({ type: "success", text: "Đã lưu cấu hình Workspace." });
      router.refresh();
    } catch {
      setWsMessage({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setWsSaving(false);
    }
  }

  async function handleCreateWorkspace(e: React.FormEvent) {
    e.preventDefault();
    if (!newWsName.trim()) return;
    setCreatingWs(true);
    setCreateWsMessage(null);
    try {
      const res = await fetch("/api/v1/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newWsName.trim(),
          timezone: "Asia/Ho_Chi_Minh",
          locale: "vi",
        }),
      });
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setCreateWsMessage({
          type: "error",
          text: json.error?.message ?? "Không thể tạo workspace mới.",
        });
        return;
      }
      setNewWsName("");
      setCreateWsMessage({
        type: "success",
        text: "Đã tạo và chuyển sang Workspace mới.",
      });
      router.refresh();
    } catch {
      setCreateWsMessage({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setCreatingWs(false);
    }
  }

  async function handleProvisionMember(e: React.FormEvent) {
    e.preventDefault();
    setProvisioning(true);
    setMemberFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspace.id}/members/provision`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: provName,
            email: provEmail,
            password: provPassword,
            roleSlug: provRole,
          }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setMemberFeedback({
          type: "error",
          text: json.error?.message ?? "Không thể cấp tài khoản mới.",
        });
        return;
      }
      setProvName("");
      setProvEmail("");
      setProvPassword("");
      setMemberFeedback({
        type: "success",
        text: "Đã cấp tài khoản mới và thêm vào Workspace thành công.",
      });
      router.refresh();
    } catch {
      setMemberFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setProvisioning(false);
    }
  }

  async function handleCreateInviteLink(e: React.FormEvent) {
    e.preventDefault();
    setCreatingInvite(true);
    setMemberFeedback(null);
    setGeneratedInviteUrl(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspace.id}/members/invite`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roleSlug: inviteRole, expiresInHours: 72 }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        data?: { invitePath?: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.success || !json.data?.invitePath) {
        setMemberFeedback({
          type: "error",
          text: json.error?.message ?? "Không thể tạo liên kết mời.",
        });
        return;
      }
      const fullUrl = `${window.location.origin}${json.data.invitePath}`;
      setGeneratedInviteUrl(fullUrl);
      setMemberFeedback({
        type: "success",
        text: "Đã tạo liên kết mời (hiệu lực 72 giờ). Hãy sao chép gửi cho thành viên.",
      });
    } catch {
      setMemberFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setCreatingInvite(false);
    }
  }

  async function handleUpdateMemberRole(memberId: string, nextRoleSlug: string) {
    setUpdatingRoleId(memberId);
    setMemberFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspace.id}/members/${memberId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roleSlug: nextRoleSlug }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setMemberFeedback({
          type: "error",
          text: json.error?.message ?? "Không thể cập nhật vai trò.",
        });
        return;
      }
      setMemberFeedback({
        type: "success",
        text: "Đã cập nhật vai trò thành viên.",
      });
      router.refresh();
    } catch {
      setMemberFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setUpdatingRoleId(null);
    }
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    setAddingMember(true);
    setMemberFeedback(null);
    try {
      const res = await fetch(`/api/v1/workspaces/${workspace.id}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: memberEmail, roleSlug: memberRole }),
      });
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setMemberFeedback({
          type: "error",
          text: json.error?.message ?? "Không thể thêm thành viên.",
        });
        return;
      }
      setMemberEmail("");
      setMemberFeedback({
        type: "success",
        text: "Đã thêm thành viên vào Workspace.",
      });
      router.refresh();
    } catch {
      setMemberFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setAddingMember(false);
    }
  }

  async function handleRemoveMember(memberId: string, memberEmailLabel: string) {
    const confirmed = window.confirm(
      `Xác nhận xóa thành viên ${memberEmailLabel} khỏi workspace này?`,
    );
    if (!confirmed) return;

    setRemovingMemberId(memberId);
    setMemberFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspace.id}/members/${memberId}`,
        { method: "DELETE" },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setMemberFeedback({
          type: "error",
          text: json.error?.message ?? "Không thể xóa thành viên.",
        });
        return;
      }
      setMemberFeedback({
        type: "success",
        text: "Đã xóa thành viên khỏi Workspace.",
      });
      router.refresh();
    } catch {
      setMemberFeedback({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setRemovingMemberId(null);
    }
  }

  function toggleScope(scope: string) {
    setSaScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  }

  async function handleCreateServiceAccount(e: React.FormEvent) {
    e.preventDefault();
    setCreatingSa(true);
    setSaError(null);
    setNewRawToken(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspace.id}/service-accounts`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: saName,
            description: saDesc,
            scopes: saScopes,
            expiresInDays: 90,
          }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        data?: { rawToken?: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setSaError(json.error?.message ?? "Không thể tạo Service Account.");
        return;
      }
      setSaName("");
      setSaDesc("");
      setNewRawToken(json.data?.rawToken ?? null);
      router.refresh();
    } catch {
      setSaError("Lỗi kết nối máy chủ khi tạo Service Account.");
    } finally {
      setCreatingSa(false);
    }
  }

  async function handleRevokeServiceAccount(accountId: string, name: string) {
    const confirmed = window.confirm(
      `Xác nhận thu hồi Service Account "${name}"? Các workflow n8n đang dùng token này sẽ ngừng truy cập ngay lập tức.`,
    );
    if (!confirmed) return;

    setRevokingSaId(accountId);
    setSaError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspace.id}/service-accounts/${accountId}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        setSaError("Không thể thu hồi Service Account.");
        return;
      }
      setSaList((prev) =>
        prev.map((sa) =>
          sa.id === accountId ? { ...sa, status: "revoked" } : sa,
        ),
      );
      router.refresh();
    } catch {
      setSaError("Lỗi kết nối máy chủ khi thu hồi Service Account.");
    } finally {
      setRevokingSaId(null);
    }
  }

  async function copyToken() {
    if (!newRawToken) return;
    try {
      await navigator.clipboard.writeText(newRawToken);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2000);
    } catch {
      setSaError(
        "Trình duyệt chặn tự động sao chép. Vui lòng bôi đen và copy thủ công.",
      );
    }
  }

  return (
    <div className="space-y-6">
      {/* General Workspace Settings & Create Workspace */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Thông tin Workspace</CardTitle>
            <CardDescription>
              Slug: <code>{workspace.slug}</code> • Vai trò của bạn:{" "}
              <strong>{workspace.roleName}</strong>
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveWorkspace} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="settings-ws-name">Tên Workspace</Label>
                <Input
                  id="settings-ws-name"
                  value={wsName}
                  onChange={(e) => setWsName(e.target.value)}
                  disabled={!canManageWorkspace || wsSaving}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="settings-ws-tz">Múi giờ (IANA)</Label>
                <Input
                  id="settings-ws-tz"
                  value={wsTimezone}
                  onChange={(e) => setWsTimezone(e.target.value)}
                  placeholder="Asia/Ho_Chi_Minh"
                  disabled={!canManageWorkspace || wsSaving}
                />
              </div>
              {wsMessage && (
                <p
                  className={
                    wsMessage.type === "success"
                      ? "text-xs text-emerald-600 dark:text-emerald-400"
                      : "text-xs text-destructive"
                  }
                >
                  {wsMessage.text}
                </p>
              )}
              {canManageWorkspace ? (
                <Button type="submit" disabled={wsSaving}>
                  {wsSaving && <Loader2 className="h-4 w-4 animate-spin" />}
                  Lưu thay đổi
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Bạn cần quyền <code>workspace:manage</code> để chỉnh sửa.
                </p>
              )}
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Tạo Workspace mới</CardTitle>
            <CardDescription>
              Tách biệt dữ liệu cho thương hiệu hoặc dự án marketing khác.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateWorkspace} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="new-ws-name">Tên Workspace mới</Label>
                <Input
                  id="new-ws-name"
                  placeholder="Ví dụ: Brand B — Ecommerce"
                  value={newWsName}
                  onChange={(e) => setNewWsName(e.target.value)}
                  disabled={creatingWs}
                />
              </div>
              {createWsMessage && (
                <p
                  className={
                    createWsMessage.type === "success"
                      ? "text-xs text-emerald-600 dark:text-emerald-400"
                      : "text-xs text-destructive"
                  }
                >
                  {createWsMessage.text}
                </p>
              )}
              <Button
                type="submit"
                variant="outline"
                disabled={creatingWs || newWsName.trim().length < 2}
              >
                {creatingWs ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                Khởi tạo Workspace
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Team Members & RBAC */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-primary" />
            <CardTitle>Thành viên & Phân quyền RBAC</CardTitle>
          </div>
          <CardDescription>
            Kiểm soát truy cập theo thứ bậc vai trò (owner &gt; admin &gt; editor
            &gt; reviewer &gt; viewer) được thực thi trên server.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!canReadMembers ? (
            <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
              <Lock className="h-4 w-4 shrink-0" />
              <span>
                Vai trò <strong>{workspace.roleName}</strong> không có quyền{" "}
                <code>members:read</code> để xem danh sách thành viên.
              </span>
            </div>
          ) : (
            <>
              {canManageMembers && assignableRoles.length > 0 && (
                <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant={memberMode === "provision" ? "default" : "outline"}
                      onClick={() => setMemberMode("provision")}
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      Cấp tài khoản mới
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={memberMode === "invite" ? "default" : "outline"}
                      onClick={() => setMemberMode("invite")}
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      Tạo Link mời
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={memberMode === "existing" ? "default" : "outline"}
                      onClick={() => setMemberMode("existing")}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Thêm Email có sẵn
                    </Button>
                  </div>

                  {memberMode === "provision" && (
                    <form
                      onSubmit={handleProvisionMember}
                      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end"
                    >
                      <div className="space-y-1">
                        <Label htmlFor="prov-name">Họ và tên</Label>
                        <Input
                          id="prov-name"
                          placeholder="Nguyễn Văn B"
                          value={provName}
                          onChange={(e) => setProvName(e.target.value)}
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="prov-email">Email đăng nhập</Label>
                        <Input
                          id="prov-email"
                          type="email"
                          placeholder="nhanvien@doanhnghiep.vn"
                          value={provEmail}
                          onChange={(e) => setProvEmail(e.target.value)}
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="prov-pass">Mật khẩu tạm (&ge; 8 ký tự)</Label>
                        <Input
                          id="prov-pass"
                          type="password"
                          minLength={8}
                          placeholder="••••••••"
                          value={provPassword}
                          onChange={(e) => setProvPassword(e.target.value)}
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="prov-role">Vai trò</Label>
                        <select
                          id="prov-role"
                          suppressHydrationWarning
                          value={provRole}
                          onChange={(e) => setProvRole(e.target.value)}
                          className="flex h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
                        >
                          {assignableRoles
                            .filter((r) => r.slug !== "owner")
                            .map((role) => (
                              <option key={role.slug} value={role.slug}>
                                {role.name}
                              </option>
                            ))}
                        </select>
                      </div>
                      <Button type="submit" disabled={provisioning}>
                        {provisioning && (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        )}
                        Cấp tài khoản
                      </Button>
                    </form>
                  )}

                  {memberMode === "invite" && (
                    <div className="space-y-2.5">
                      <form
                        onSubmit={handleCreateInviteLink}
                        className="flex flex-wrap items-end gap-3"
                      >
                        <div className="w-56 space-y-1">
                          <Label htmlFor="invite-role">Vai trò khi tham gia</Label>
                          <select
                            id="invite-role"
                            suppressHydrationWarning
                            value={inviteRole}
                            onChange={(e) => setInviteRole(e.target.value)}
                            className="flex h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
                          >
                            {assignableRoles
                              .filter((r) => r.slug !== "owner")
                              .map((role) => (
                                <option key={role.slug} value={role.slug}>
                                  {role.name}
                                </option>
                              ))}
                          </select>
                        </div>
                        <Button type="submit" disabled={creatingInvite}>
                          {creatingInvite && (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          )}
                          Tạo Link mời (72h)
                        </Button>
                      </form>
                      {generatedInviteUrl && (
                        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs dark:border-emerald-900 dark:bg-emerald-950/40">
                          <code className="flex-1 truncate font-mono text-[11px]">
                            {generatedInviteUrl}
                          </code>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              void navigator.clipboard?.writeText(
                                generatedInviteUrl,
                              );
                            }}
                          >
                            <Copy className="h-3.5 w-3.5" />
                            Sao chép
                          </Button>
                        </div>
                      )}
                    </div>
                  )}

                  {memberMode === "existing" && (
                    <form
                      onSubmit={handleAddMember}
                      className="flex flex-wrap items-end gap-3"
                    >
                      <div className="min-w-[220px] flex-1 space-y-1">
                        <Label htmlFor="add-member-email">
                          Email tài khoản đã đăng ký
                        </Label>
                        <Input
                          id="add-member-email"
                          type="email"
                          placeholder="thanhvien@doanhnghiep.vn"
                          value={memberEmail}
                          onChange={(e) => setMemberEmail(e.target.value)}
                          required
                        />
                      </div>
                      <div className="w-48 space-y-1">
                        <Label htmlFor="add-member-role">Vai trò</Label>
                        <select
                          id="add-member-role"
                          suppressHydrationWarning
                          value={memberRole}
                          onChange={(e) => setMemberRole(e.target.value)}
                          className="flex h-9 w-full rounded-lg border border-border bg-background px-3 text-sm"
                        >
                          {assignableRoles.map((role) => (
                            <option key={role.slug} value={role.slug}>
                              {role.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <Button type="submit" disabled={addingMember}>
                        {addingMember && (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        )}
                        Thêm thành viên
                      </Button>
                    </form>
                  )}
                </div>
              )}

              {memberFeedback && (
                <p
                  className={
                    memberFeedback.type === "success"
                      ? "text-xs text-emerald-600 dark:text-emerald-400"
                      : "text-xs text-destructive"
                  }
                >
                  {memberFeedback.text}
                </p>
              )}

              {members.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">
                  Chưa có thành viên nào trong workspace.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Thành viên</th>
                        <th className="px-4 py-2.5 font-medium">Vai trò</th>
                        <th className="px-4 py-2.5 font-medium">Tham gia</th>
                        {canManageMembers && (
                          <th className="px-4 py-2.5 text-right font-medium">
                            Thao tác
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {members.map((m) => {
                        const allowedToRemove =
                          canManageMembers &&
                          canManageTargetRole(workspace.roleSlug, m.roleSlug);
                        const isRemoving = removingMemberId === m.memberId;

                        return (
                          <tr key={m.memberId}>
                            <td className="px-4 py-2.5">
                              <p className="font-medium">{m.name}</p>
                              <p className="text-xs text-muted-foreground">
                                {m.email}
                              </p>
                            </td>
                            <td className="px-4 py-2.5">
                              {allowedToRemove ? (
                                <select
                                  suppressHydrationWarning
                                  value={m.roleSlug}
                                  disabled={updatingRoleId === m.memberId}
                                  onChange={(e) =>
                                    void handleUpdateMemberRole(
                                      m.memberId,
                                      e.target.value,
                                    )
                                  }
                                  className="h-8 rounded-md border border-border bg-background px-2 text-xs font-medium"
                                >
                                  {assignableRoles.map((r) => (
                                    <option key={r.slug} value={r.slug}>
                                      {r.name}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <Badge variant="secondary">{m.roleName}</Badge>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-xs text-muted-foreground">
                              {formatDateTime(m.joinedAt, workspace.timezone)}
                            </td>
                            {canManageMembers && (
                              <td className="px-4 py-2.5 text-right">
                                {allowedToRemove ? (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={isRemoving}
                                    onClick={() =>
                                      handleRemoveMember(m.memberId, m.email)
                                    }
                                    title="Xóa khỏi workspace"
                                  >
                                    {isRemoving ? (
                                      <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                      <Trash2 className="h-4 w-4 text-destructive" />
                                    )}
                                  </Button>
                                ) : (
                                  <span className="text-xs text-muted-foreground">
                                    —
                                  </span>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Shield className="h-3.5 w-3.5 text-primary" />
                  Ma trận Quyền hạn theo Vai trò
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                  {SYSTEM_ROLE_DEFINITIONS.map((role) => (
                    <div
                      key={role.slug}
                      className="rounded-md border border-border bg-background p-2.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold">{role.name}</span>
                        <Badge variant="outline" className="text-[10px]">
                          {role.slug}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-snug">
                        {role.description}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Service Accounts for n8n */}
      {canManageServiceAccounts && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-primary" />
              <CardTitle>
                Service Accounts (Tích hợp n8n & Automation)
              </CardTitle>
            </div>
            <CardDescription>
              Cấp token giới hạn phạm vi (scoped) cho workflow n8n gọi API{" "}
              <code>/api/v1/*</code>. Hệ thống chỉ lưu SHA-256 hash, không lưu
              token dạng plaintext.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {newRawToken && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/50">
                <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                  Sao chép Service Token ngay bây giờ (chỉ hiển thị một lần duy
                  nhất):
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <code className="flex-1 overflow-x-auto rounded border border-border bg-background px-2.5 py-1.5 font-mono text-xs">
                    {newRawToken}
                  </code>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={copyToken}
                  >
                    {copiedToken ? (
                      <Check className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    {copiedToken ? "Đã chép" : "Sao chép"}
                  </Button>
                </div>
              </div>
            )}

            <form
              onSubmit={handleCreateServiceAccount}
              className="space-y-3 rounded-lg border border-border bg-muted/30 p-4"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="sa-name">Tên Service Account</Label>
                  <Input
                    id="sa-name"
                    placeholder="Ví dụ: n8n-daily-marketing"
                    value={saName}
                    onChange={(e) => setSaName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sa-desc">Mô tả</Label>
                  <Input
                    id="sa-desc"
                    placeholder="Điều phối pipeline hàng ngày"
                    value={saDesc}
                    onChange={(e) => setSaDesc(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Quyền được cấp (Scopes)</Label>
                <div className="flex flex-wrap gap-1.5">
                  {ALLOWED_SERVICE_SCOPES.map((scope) => {
                    const selected = saScopes.includes(scope);
                    return (
                      <button
                        key={scope}
                        type="button"
                        onClick={() => toggleScope(scope)}
                        className={`cursor-pointer rounded-md border px-2 py-1 font-mono text-xs transition-colors ${
                          selected
                            ? "border-primary bg-accent font-medium text-accent-foreground"
                            : "border-border bg-background text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        {scope}
                      </button>
                    );
                  })}
                </div>
              </div>

              {saError && <p className="text-xs text-destructive">{saError}</p>}

              <Button
                type="submit"
                disabled={creatingSa || saScopes.length === 0}
              >
                {creatingSa && <Loader2 className="h-4 w-4 animate-spin" />}
                Tạo Service Account (hạn 90 ngày)
              </Button>
            </form>

            {saList.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                Chưa có Service Account nào trong workspace này.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Tên & Prefix</th>
                      <th className="px-4 py-2.5 font-medium">Scopes</th>
                      <th className="px-4 py-2.5 font-medium">Trạng thái</th>
                      <th className="px-4 py-2.5 text-right font-medium">
                        Thao tác
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {saList.map((sa) => (
                      <tr key={sa.id}>
                        <td className="px-4 py-2.5">
                          <p className="font-medium">{sa.name}</p>
                          <p className="font-mono text-xs text-muted-foreground">
                            {sa.tokenPrefix}…
                          </p>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {sa.scopes.map((s) => (
                              <Badge key={s} variant="outline">
                                {s}
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge
                            variant={
                              sa.status === "active" ? "success" : "destructive"
                            }
                          >
                            {sa.status === "active"
                              ? "Đang hoạt động"
                              : "Đã thu hồi"}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {sa.status === "active" && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={revokingSaId === sa.id}
                              onClick={() =>
                                handleRevokeServiceAccount(sa.id, sa.name)
                              }
                            >
                              {revokingSaId === sa.id && (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              )}
                              Thu hồi
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
