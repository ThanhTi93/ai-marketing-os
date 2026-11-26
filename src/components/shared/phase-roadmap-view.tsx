import Link from "next/link";
import { ArrowLeft, CheckCircle2, Layers } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { NavItemConfig } from "@/config/navigation";
import { getMessages } from "@/lib/i18n";

interface PhaseRoadmapViewProps {
  item: NavItemConfig;
  workspaceName: string;
}

export function PhaseRoadmapView({
  item,
  workspaceName,
}: PhaseRoadmapViewProps) {
  const t = getMessages("vi");
  const title = t.nav.items[item.labelKey];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
            <Badge variant="warning">Lộ trình Phase {item.phase}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {item.description}
          </p>
        </div>

        <Link
          href="/"
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3.5 text-sm font-medium text-foreground hover:bg-muted transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Quay về Tổng quan
        </Link>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-primary" />
            <CardTitle>Trạng thái triển khai theo từng Phase</CardTitle>
          </div>
          <CardDescription>
            Workspace hiện tại: <strong>{workspaceName}</strong>. Hệ thống đang
            vận hành ở <strong>Phase 6 — Platform Integrations &amp; Publishing</strong>{" "}
            (đã hoàn thiện RBAC, 18 AI Agents, Knowledge Base, Content Studio +
            Quality Gate 100 điểm, SEO Center, Content Calendar, Tự động hóa n8n
            và Tích hợp Nền tảng + Hàng đợi Xuất bản) và không hiển thị dữ liệu
            giả hoặc nút chức năng chưa kết nối backend.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg border border-border bg-muted/40 p-4 text-sm space-y-2">
            <p className="font-medium text-foreground">
              Hạ tầng đã sẵn sàng cho phân hệ này:
            </p>
            <ul className="space-y-1.5 text-muted-foreground">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                Cô lập dữ liệu đa Workspace (`workspace_id`) & phân quyền RBAC trên server.
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                Cơ sở dữ liệu PostgreSQL 16 (pgvector-ready) + Drizzle Migrations.
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                Service Account & Audit Logging chuẩn bị cho tích hợp n8n (`/api/v1/*`).
              </li>
            </ul>
          </div>

          <p className="text-xs text-muted-foreground">
            Phân hệ <strong>{title}</strong> sẽ được kích hoạt đầy đủ khi dự án
            chuyển sang <strong>Phase {item.phase}</strong> theo lộ trình trong{" "}
            <code>docs/ROADMAP.md</code>.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
