"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  Share2,
  ShieldCheck,
  Trash2,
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDateTime } from "@/lib/utils";

export interface PlatformIntegrationRow {
  id: string;
  platform: string;
  displayName: string;
  accountIdentifier: string;
  endpointUrl: string | null;
  mode: string;
  hasCredentials: boolean;
  credentialHint: string | null;
  scopes: string[];
  status: string;
  healthStatus: string;
  lastHealthCheckAt: string | Date | null;
  lastHealthError: string | null;
  tokenExpiresAt: string | Date | null;
  createdAt: string | Date;
}

const PLATFORM_META: Record<string, { label: string; idPlaceholder: string }> = {
  facebook: {
    label: "Facebook Page (Meta Graph)",
    idPlaceholder: "Page ID (VD: 109283746501)",
  },
  tiktok: {
    label: "TikTok Business / Creator",
    idPlaceholder: "Open ID / Handle (VD: @thuonghieu)",
  },
  website_cms: {
    label: "Website CMS (WordPress / API)",
    idPlaceholder: "Domain (VD: blog.doanhnghiep.vn)",
  },
  ga4: {
    label: "Google Analytics 4 (GA4)",
    idPlaceholder: "Property ID (VD: properties/123456789)",
  },
  gsc: {
    label: "Google Search Console (GSC)",
    idPlaceholder: "Site URL (VD: https://doanhnghiep.vn/)",
  },
};

const STATUS_LABEL: Record<string, string> = {
  active: "Đang hoạt động",
  paused: "Tạm dừng",
  disconnected: "Ngắt kết nối",
};

const HEALTH_BADGE: Record<
  string,
  {
    label: string;
    variant: "success" | "warning" | "destructive" | "secondary" | "outline";
  }
> = {
  healthy: { label: "Khỏe mạnh (LIVE)", variant: "success" },
  mock_sandbox: { label: "MOCK_SANDBOX", variant: "secondary" },
  degraded: { label: "Cần kiểm tra / Suy giảm", variant: "warning" },
  expired: { label: "Hết hạn Token", variant: "destructive" },
  disconnected: { label: "Ngắt kết nối", variant: "destructive" },
};

interface SocialAccountsPanelProps {
  workspaceId: string;
  timezone: string;
  canManage: boolean;
  canCheckHealth: boolean;
  integrations: PlatformIntegrationRow[];
}

export function SocialAccountsPanel({
  workspaceId,
  timezone,
  canManage,
  canCheckHealth,
  integrations: initialIntegrations,
}: SocialAccountsPanelProps) {
  const router = useRouter();
  const [items, setItems] = React.useState(initialIntegrations);
  const [platform, setPlatform] = React.useState<
    "facebook" | "tiktok" | "website_cms" | "ga4" | "gsc"
  >("facebook");
  const [mode, setMode] = React.useState<"mock_sandbox" | "live">("mock_sandbox");
  const [displayName, setDisplayName] = React.useState("");
  const [accountIdentifier, setAccountIdentifier] = React.useState("");
  const [endpointUrl, setEndpointUrl] = React.useState("");
  const [accessToken, setAccessToken] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [appPassword, setAppPassword] = React.useState("");
  const [creating, setCreating] = React.useState(false);

  // Inline edit / token rotation state
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editMode, setEditMode] = React.useState<"mock_sandbox" | "live">("live");
  const [editEndpointUrl, setEditEndpointUrl] = React.useState("");
  const [editAccessToken, setEditAccessToken] = React.useState("");
  const [editUsername, setEditUsername] = React.useState("");
  const [editAppPassword, setEditAppPassword] = React.useState("");

  const [busyIds, setBusyIds] = React.useState<Set<string>>(() => new Set());
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  React.useEffect(() => {
    setItems(initialIntegrations);
  }, [initialIntegrations]);

  function setBusy(id: string, busy: boolean) {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function handlePlatformChange(
    next: "facebook" | "tiktok" | "website_cms" | "ga4" | "gsc",
  ) {
    setPlatform(next);
    if (next !== "website_cms") {
      setEndpointUrl("");
      setUsername("");
      setAppPassword("");
    }
  }

  function openRotatePanel(item: PlatformIntegrationRow) {
    if (editingId === item.id) {
      setEditingId(null);
      return;
    }
    setEditingId(item.id);
    setEditMode(item.mode === "live" ? "live" : "mock_sandbox");
    setEditEndpointUrl(item.endpointUrl ?? "");
    setEditAccessToken("");
    setEditUsername("");
    setEditAppPassword("");
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setSuccess(null);
    try {
      const credentials =
        mode === "live"
          ? {
              ...(accessToken.trim() ? { accessToken: accessToken.trim() } : {}),
              ...(platform === "website_cms" && username.trim()
                ? { username: username.trim() }
                : {}),
              ...(platform === "website_cms" && appPassword.trim()
                ? { appPassword: appPassword.trim() }
                : {}),
            }
          : undefined;

      const res = await fetch(`/api/v1/workspaces/${workspaceId}/integrations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform,
          mode,
          displayName,
          accountIdentifier,
          endpointUrl:
            platform === "website_cms" ? endpointUrl.trim() || null : null,
          credentials,
        }),
      });
      const json = (await res.json()) as {
        data?: { integration: PlatformIntegrationRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể kết nối tài khoản nền tảng.");
        return;
      }
      setItems((prev) => [json.data!.integration, ...prev]);
      setDisplayName("");
      setAccountIdentifier("");
      setEndpointUrl("");
      setAccessToken("");
      setUsername("");
      setAppPassword("");
      setSuccess(
        mode === "mock_sandbox"
          ? `Đã thêm kênh "${json.data.integration.displayName}" ở chế độ MOCK_SANDBOX (an toàn, không đăng thật).`
          : `Đã kết nối kênh LIVE "${json.data.integration.displayName}" (token mã hóa AES-256-GCM). Hãy bấm "Kiểm tra sức khỏe" để xác minh.`,
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi lưu tích hợp.");
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveRotate(item: PlatformIntegrationRow) {
    setBusy(item.id, true);
    setError(null);
    setSuccess(null);
    try {
      const credentials =
        editAccessToken.trim() || editUsername.trim() || editAppPassword.trim()
          ? {
              ...(editAccessToken.trim()
                ? { accessToken: editAccessToken.trim() }
                : {}),
              ...(item.platform === "website_cms" && editUsername.trim()
                ? { username: editUsername.trim() }
                : {}),
              ...(item.platform === "website_cms" && editAppPassword.trim()
                ? { appPassword: editAppPassword.trim() }
                : {}),
            }
          : undefined;

      const payload: Record<string, unknown> = {
        mode: editMode,
        ...(credentials ? { credentials } : {}),
        ...(item.platform === "website_cms"
          ? { endpointUrl: editEndpointUrl.trim() || null }
          : {}),
      };

      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/integrations/${item.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const json = (await res.json()) as {
        data?: { integration: PlatformIntegrationRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể cập nhật cấu hình kết nối.");
        return;
      }
      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? json.data!.integration : x)),
      );
      setEditingId(null);
      setEditAccessToken("");
      setEditUsername("");
      setEditAppPassword("");
      setSuccess(
        `Đã cập nhật thông tin kết nối cho "${json.data.integration.displayName}".`,
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi cập nhật thông tin xác thực.");
    } finally {
      setBusy(item.id, false);
    }
  }

  async function handleHealthCheck(item: PlatformIntegrationRow) {
    setBusy(item.id, true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/integrations/${item.id}/health`,
        { method: "POST" },
      );
      const json = (await res.json()) as {
        data?: {
          integration: PlatformIntegrationRow;
          health: { message: string; healthStatus: string };
        };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể kiểm tra sức khỏe kết nối.");
        return;
      }
      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? json.data!.integration : x)),
      );
      if (
        json.data.health.healthStatus === "healthy" ||
        json.data.health.healthStatus === "mock_sandbox"
      ) {
        setSuccess(`Kiểm tra "${item.displayName}": ${json.data.health.message}`);
      } else {
        setError(`Kiểm tra "${item.displayName}": ${json.data.health.message}`);
      }
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi kiểm tra sức khỏe.");
    } finally {
      setBusy(item.id, false);
    }
  }

  async function handleToggleStatus(item: PlatformIntegrationRow) {
    setBusy(item.id, true);
    setError(null);
    setSuccess(null);
    const nextStatus = item.status === "active" ? "paused" : "active";
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/integrations/${item.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        },
      );
      const json = (await res.json()) as {
        data?: { integration: PlatformIntegrationRow };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Không thể đổi trạng thái kết nối.");
        return;
      }
      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? json.data!.integration : x)),
      );
      setSuccess(
        nextStatus === "active"
          ? `Đã kích hoạt lại kết nối "${item.displayName}".`
          : `Đã tạm dừng kết nối "${item.displayName}".`,
      );
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi cập nhật trạng thái.");
    } finally {
      setBusy(item.id, false);
    }
  }

  async function handleDelete(item: PlatformIntegrationRow) {
    if (
      !window.confirm(
        `Xác nhận gỡ kết nối "${item.displayName}" (${item.platform}) khỏi workspace?`,
      )
    ) {
      return;
    }
    setBusy(item.id, true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/integrations/${item.id}`,
        { method: "DELETE" },
      );
      const json = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Không thể gỡ kết nối nền tảng.");
        return;
      }
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      setSuccess(`Đã gỡ kết nối "${item.displayName}".`);
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi gỡ tài khoản.");
    } finally {
      setBusy(item.id, false);
    }
  }

  const healthyCount = items.filter((i) => i.healthStatus === "healthy").length;
  const sandboxCount = items.filter((i) => i.mode === "mock_sandbox").length;
  const issueCount = items.filter(
    (i) =>
      i.healthStatus === "degraded" ||
      i.healthStatus === "expired" ||
      i.healthStatus === "disconnected" ||
      i.status === "disconnected",
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Share2 className="h-6 w-6 text-primary" />
            Tài khoản MXH &amp; Tích hợp Nền tảng
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Quản lý kết nối Facebook, TikTok, Website CMS, GA4 &amp; GSC. Hỗ trợ
            minh bạch 2 chế độ: <strong>MOCK_SANDBOX</strong> (kiểm thử an toàn)
            và <strong>LIVE</strong> (mã hóa AES-256-GCM).
          </p>
        </div>
        <Badge variant="outline">{items.length} kết nối</Badge>
      </div>

      {/* Health Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Kết nối LIVE khỏe mạnh</CardDescription>
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{healthyCount}</div>
            <p className="mt-1 text-xs text-muted-foreground">
              OAuth / API Token mã hóa AES-256-GCM đã xác minh
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Kết nối MOCK_SANDBOX</CardDescription>
            <Activity className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{sandboxCount}</div>
            <p className="mt-1 text-xs text-muted-foreground">
              An toàn để kiểm thử luồng xuất bản không đăng thật
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardDescription>Cảnh báo / Chưa xác minh / Ngắt kết nối</CardDescription>
            <AlertCircle className="h-4 w-4 text-amber-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{issueCount}</div>
            <p className="mt-1 text-xs text-muted-foreground">
              Cần kiểm tra sức khỏe hoặc xoay vòng OAuth token
            </p>
          </CardContent>
        </Card>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div
          aria-live="polite"
          className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {canManage && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Thêm kết nối nền tảng mới</CardTitle>
            <CardDescription>
              Chọn <strong>MOCK_SANDBOX</strong> nếu chưa gắn OAuth token thật,
              hoặc chọn <strong>LIVE</strong> và nhập token HTTPS chính thức.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="int-platform">Nền tảng</Label>
                  <select
                    id="int-platform"
                    value={platform}
                    onChange={(e) =>
                      handlePlatformChange(
                        e.target.value as
                          | "facebook"
                          | "tiktok"
                          | "website_cms"
                          | "ga4"
                          | "gsc",
                      )
                    }
                    className="flex h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    {Object.entries(PLATFORM_META).map(([key, meta]) => (
                      <option key={key} value={key}>
                        {meta.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="int-mode">Chế độ vận hành</Label>
                  <select
                    id="int-mode"
                    value={mode}
                    onChange={(e) =>
                      setMode(e.target.value as "mock_sandbox" | "live")
                    }
                    className="flex h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="mock_sandbox">MOCK_SANDBOX (Kiểm thử $0)</option>
                    <option value="live">LIVE (Kết nối OAuth/API thật)</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="int-name">Tên hiển thị *</Label>
                  <Input
                    id="int-name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="VD: Fanpage Chính Thức"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="int-acc-id">ID Tài khoản / Page / Site *</Label>
                  <Input
                    id="int-acc-id"
                    value={accountIdentifier}
                    onChange={(e) => setAccountIdentifier(e.target.value)}
                    placeholder={PLATFORM_META[platform]?.idPlaceholder ?? "ID"}
                    required
                  />
                </div>
              </div>

              {platform === "website_cms" && (
                <div className="space-y-1.5">
                  <Label htmlFor="int-endpoint">
                    HTTPS REST Endpoint {mode === "live" ? "*" : "(tùy chọn ở Sandbox)"}
                  </Label>
                  <Input
                    id="int-endpoint"
                    type="url"
                    value={endpointUrl}
                    onChange={(e) => setEndpointUrl(e.target.value)}
                    placeholder="https://example.com/wp-json/wp/v2/posts"
                    required={mode === "live"}
                  />
                </div>
              )}

              {mode === "live" && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/40 dark:border-amber-900 dark:bg-amber-950/20 p-4 space-y-3">
                  <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                    Thông tin xác thực LIVE sẽ được mã hóa AES-256-GCM trước khi
                    lưu và KHÔNG BAO GIỜ hiển thị lại dạng văn bản thuần.
                  </p>
                  <div className="grid gap-3 md:grid-cols-3">
                    <div className="space-y-1">
                      <Label htmlFor="int-token">OAuth Access / Bearer Token</Label>
                      <Input
                        id="int-token"
                        type="password"
                        value={accessToken}
                        onChange={(e) => setAccessToken(e.target.value)}
                        placeholder="EAAB... / Bearer token"
                      />
                    </div>
                    {platform === "website_cms" && (
                      <>
                        <div className="space-y-1">
                          <Label htmlFor="int-user">WP Username (tùy chọn)</Label>
                          <Input
                            id="int-user"
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            placeholder="wp-editor"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="int-app-pass">WP App Password</Label>
                          <Input
                            id="int-app-pass"
                            type="password"
                            value={appPassword}
                            onChange={(e) => setAppPassword(e.target.value)}
                            placeholder="xxxx xxxx xxxx"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              <Button type="submit" disabled={creating}>
                {creating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                Lưu kết nối nền tảng
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Chưa có tài khoản nền tảng nào được kết nối. Hãy thêm kênh ở trên (có
            thể bắt đầu bằng <strong>MOCK_SANDBOX</strong> để kiểm thử Hàng đợi
            Xuất bản).
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((item) => {
            const isBusy = busyIds.has(item.id);
            const isEditing = editingId === item.id;
            const hb = HEALTH_BADGE[item.healthStatus] ?? {
              label: item.healthStatus,
              variant: "outline" as const,
            };
            return (
              <Card key={item.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="text-base truncate">
                        {item.displayName}
                      </CardTitle>
                      <CardDescription>
                        {PLATFORM_META[item.platform]?.label ?? item.platform} •{" "}
                        <code>{item.accountIdentifier}</code>
                      </CardDescription>
                    </div>
                    <Badge
                      variant={hb.variant}
                      className="shrink-0 whitespace-nowrap"
                    >
                      {hb.label}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="flex flex-wrap gap-1.5">
                    <Badge
                      variant={item.status === "active" ? "success" : "outline"}
                    >
                      {STATUS_LABEL[item.status] ?? item.status}
                    </Badge>
                    <Badge variant="outline">
                      {item.mode === "live" ? "LIVE" : "MOCK_SANDBOX"}
                    </Badge>
                    {item.hasCredentials && item.credentialHint && (
                      <Badge variant="outline">Key: {item.credentialHint}</Badge>
                    )}
                  </div>

                  {item.endpointUrl && (
                    <p className="text-muted-foreground truncate">
                      Endpoint: <code>{item.endpointUrl}</code>
                    </p>
                  )}
                  {item.lastHealthCheckAt && (
                    <p className="text-muted-foreground">
                      Kiểm tra gần nhất:{" "}
                      {formatDateTime(item.lastHealthCheckAt, timezone)}
                    </p>
                  )}
                  {item.lastHealthError && (
                    <p className="rounded bg-red-50 dark:bg-red-950/40 p-2 text-red-700 dark:text-red-300">
                      {item.lastHealthError}
                    </p>
                  )}

                  {isEditing && canManage && (
                    <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2.5">
                      <p className="font-medium text-foreground">
                        Cập nhật chế độ / Xoay vòng OAuth Token
                      </p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label htmlFor={`edit-mode-${item.id}`}>Chế độ</Label>
                          <select
                            id={`edit-mode-${item.id}`}
                            value={editMode}
                            onChange={(e) =>
                              setEditMode(
                                e.target.value as "mock_sandbox" | "live",
                              )
                            }
                            className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                          >
                            <option value="mock_sandbox">MOCK_SANDBOX</option>
                            <option value="live">LIVE</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`edit-token-${item.id}`}>
                            Access / Bearer Token mới
                          </Label>
                          <Input
                            id={`edit-token-${item.id}`}
                            type="password"
                            value={editAccessToken}
                            onChange={(e) => setEditAccessToken(e.target.value)}
                            placeholder="Để trống nếu giữ nguyên"
                            className="h-8 text-xs"
                          />
                        </div>
                      </div>
                      {item.platform === "website_cms" && (
                        <div className="grid gap-2 sm:grid-cols-3">
                          <div className="space-y-1 sm:col-span-3">
                            <Label htmlFor={`edit-ep-${item.id}`}>
                              HTTPS Endpoint
                            </Label>
                            <Input
                              id={`edit-ep-${item.id}`}
                              type="url"
                              value={editEndpointUrl}
                              onChange={(e) => setEditEndpointUrl(e.target.value)}
                              className="h-8 text-xs"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`edit-user-${item.id}`}>
                              WP Username
                            </Label>
                            <Input
                              id={`edit-user-${item.id}`}
                              value={editUsername}
                              onChange={(e) => setEditUsername(e.target.value)}
                              className="h-8 text-xs"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-2">
                            <Label htmlFor={`edit-pass-${item.id}`}>
                              WP App Password
                            </Label>
                            <Input
                              id={`edit-pass-${item.id}`}
                              type="password"
                              value={editAppPassword}
                              onChange={(e) => setEditAppPassword(e.target.value)}
                              className="h-8 text-xs"
                            />
                          </div>
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleSaveRotate(item)}
                        >
                          Lưu cập nhật
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditingId(null)}
                        >
                          Hủy
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {canCheckHealth && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => handleHealthCheck(item)}
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`}
                        />
                        Kiểm tra sức khỏe
                      </Button>
                    )}
                    {canManage && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => openRotatePanel(item)}
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          Xoay vòng Token
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => handleToggleStatus(item)}
                        >
                          <Power className="h-3.5 w-3.5" />
                          {item.status === "active" ? "Tạm dừng" : "Kích hoạt"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Gỡ kết nối ${item.displayName}`}
                          disabled={isBusy}
                          onClick={() => handleDelete(item)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
