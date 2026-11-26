"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  Bot,
  Building2,
  CalendarDays,
  ChevronDown,
  Globe,
  Kanban,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Megaphone,
  Menu,
  PenTool,
  ScrollText,
  SearchCheck,
  Send,
  Settings,
  Share2,
  TerminalSquare,
  TrendingUp,
  UserPlus,
  Workflow,
  X,
  type LucideIcon,
} from "lucide-react";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DASHBOARD_NAV_ITEMS, type NavItemConfig } from "@/config/navigation";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { signOut } from "@/modules/auth/auth-client";

const ICON_MAP: Record<NavItemConfig["icon"], LucideIcon> = {
  LayoutDashboard,
  Bot,
  TerminalSquare,
  BookOpen,
  Building2,
  SearchCheck,
  TrendingUp,
  Lightbulb,
  PenTool,
  Globe,
  CalendarDays,
  Megaphone,
  Share2,
  Send,
  UserPlus,
  Kanban,
  BarChart3,
  Workflow,
  ScrollText,
  Settings,
};

const GROUP_ORDER: NavItemConfig["group"][] = [
  "core",
  "aiWorkforce",
  "marketing",
  "distribution",
  "growth",
  "system",
];

export interface ShellWorkspaceItem {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  roleSlug: string;
  roleName: string;
}

interface DashboardShellProps {
  user: {
    id: string;
    name: string;
    email: string;
  };
  workspaces: ShellWorkspaceItem[];
  activeWorkspace: ShellWorkspaceItem | null;
  children: React.ReactNode;
}

export function DashboardShell({
  user,
  workspaces,
  activeWorkspace,
  children,
}: DashboardShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const t = getMessages("vi");
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [switching, setSwitching] = React.useState(false);
  const [switchError, setSwitchError] = React.useState<string | null>(null);
  const [signingOut, setSigningOut] = React.useState(false);

  async function handleWorkspaceChange(workspaceId: string) {
    if (!workspaceId || workspaceId === activeWorkspace?.id) return;
    setSwitching(true);
    setSwitchError(null);
    try {
      const res = await fetch("/api/v1/workspaces/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId }),
      });
      if (!res.ok) {
        setSwitchError("Không thể chuyển workspace. Vui lòng thử lại.");
        return;
      }
      router.refresh();
    } catch {
      setSwitchError("Lỗi kết nối khi chuyển workspace.");
    } finally {
      setSwitching(false);
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/v1/workspaces/switch", { method: "DELETE" }).catch(
        () => {},
      );
      await signOut();
      router.push("/login");
      router.refresh();
    } catch {
      router.push("/login");
    } finally {
      setSigningOut(false);
    }
  }

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-15 items-center justify-between border-b border-border px-4">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground font-bold text-sm">
            AI
          </div>
          <div className="flex flex-col">
            <span className="text-sm font-semibold leading-tight">
              {t.appName}
            </span>
            <span className="text-[11px] text-muted-foreground leading-tight">
              Phase 6 • Integrations & Publishing
            </span>
          </div>
        </Link>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-label="Đóng menu"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <nav
        className="flex-1 overflow-y-auto px-3 py-4 space-y-5"
        aria-label="Điều hướng chính"
      >
        {GROUP_ORDER.map((group) => {
          const items = DASHBOARD_NAV_ITEMS.filter((i) => i.group === group);
          return (
            <div key={group}>
              <p className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {t.nav.groups[group]}
              </p>
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const Icon = ICON_MAP[item.icon];
                  const isActive =
                    item.href === "/"
                      ? pathname === "/"
                      : pathname === item.href ||
                        pathname.startsWith(`${item.href}/`);

                  return (
                    <li key={item.key}>
                      <Link
                        href={item.href}
                        onClick={() => setMobileOpen(false)}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors",
                          isActive
                            ? "bg-accent text-accent-foreground font-medium"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground",
                        )}
                      >
                        <span className="flex items-center gap-2.5 truncate">
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className="truncate">
                            {t.nav.items[item.labelKey]}
                          </span>
                        </span>
                        {!item.implemented && (
                          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            P{item.phase}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-border p-3">
        <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/60 px-2.5 py-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-foreground">
              {user.name}
            </p>
            <p className="truncate text-[11px] text-muted-foreground">
              {user.email}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={handleSignOut}
            disabled={signingOut}
            title={t.common.signOut}
            aria-label={t.common.signOut}
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-68 lg:shrink-0 lg:flex-col border-r border-border bg-card">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-border bg-card shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-15 items-center justify-between gap-3 border-b border-border bg-card/95 px-4 backdrop-blur-xs lg:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Mở menu điều hướng"
            >
              <Menu className="h-5 w-5" />
            </Button>

            {workspaces.length > 0 && activeWorkspace ? (
              <div className="flex items-center gap-2 min-w-0">
                <div className="relative flex items-center">
                  <select
                    aria-label="Chọn workspace"
                    value={activeWorkspace.id}
                    disabled={switching}
                    onChange={(e) => handleWorkspaceChange(e.target.value)}
                    className="h-9 appearance-none rounded-lg border border-border bg-background pl-3 pr-8 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
                  >
                    {workspaces.map((ws) => (
                      <option key={ws.id} value={ws.id}>
                        {ws.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-muted-foreground" />
                </div>
                <Badge variant="secondary" className="hidden sm:inline-flex">
                  {activeWorkspace.roleName}
                </Badge>
                {switchError && (
                  <span className="text-xs text-destructive">{switchError}</span>
                )}
              </div>
            ) : (
              <span className="text-sm text-muted-foreground">
                Chưa có workspace hoạt động
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {activeWorkspace && (
              <Badge variant="outline" className="hidden md:inline-flex">
                {activeWorkspace.timezone}
              </Badge>
            )}
            <ThemeToggle />
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
