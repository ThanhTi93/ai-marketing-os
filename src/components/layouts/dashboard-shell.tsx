"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";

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

/**
 * Spatial-OS-Only Shell (Hydration-Safe):
 * - `/` always renders the Full-Screen 3D Virtual Office wrapper identically on SSR & client.
 * - Sub-routes always render the chromeless embedded module wrapper identically on SSR & client.
 * - Client-only `useEffect` handles redirecting direct legacy URL visits into `/?open=<path>`
 *   and prevents nesting `/` inside the OS drawer iframe.
 */
export function DashboardShell({ children }: DashboardShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  React.useEffect(() => {
    const inIframe = window.self !== window.top;
    if (pathname === "/") {
      if (inIframe) {
        window.parent.postMessage(
          { type: "AMOS_CLOSE_OS_WINDOW" },
          window.location.origin,
        );
      }
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const embedded = params.get("embed") === "1" || inIframe;
    if (!embedded) {
      router.replace(`/?open=${encodeURIComponent(pathname)}`);
    }
  }, [pathname, router]);

  const isHome = pathname === "/";

  return (
    <div
      className={
        isHome
          ? "min-h-screen w-full bg-slate-950 text-foreground"
          : "min-h-screen bg-background text-foreground"
      }
    >
      <main className={isHome ? undefined : "p-4 sm:p-5"}>
        {isHome ? (
          children
        ) : (
          <div className="mx-auto max-w-7xl">{children}</div>
        )}
      </main>
    </div>
  );
}
