"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  Loader2,
  Package,
  Plus,
  Swords,
  Trash2,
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

interface BusinessProfilePanelProps {
  workspaceId: string;
  canManage: boolean;
  brand: {
    name: string;
    tagline: string;
    industry: string;
    websiteUrl: string | null;
    description: string;
    usp: string;
    brandVoice: string;
    brandGuidelines: {
      tone: string;
      vocabularyDo: string[];
      vocabularyDont: string[];
      writingRules: string[];
      complianceNotes: string;
    };
    salesPolicy: string;
    customerCarePolicy: string;
  } | null;
  offerings: Array<{
    id: string;
    type: string;
    name: string;
    sku: string;
    summary: string;
    pricingTiers: Array<{
      name: string;
      priceVnd: number | null;
      billingCycle: string;
      notes: string;
    }>;
    targetAudience: string;
    status: string;
  }>;
  personas: Array<{
    id: string;
    name: string;
    segment: string;
    painPoints: string[];
    goals: string[];
    preferredChannels: string[];
  }>;
  competitors: Array<{
    id: string;
    name: string;
    websiteUrl: string | null;
    positioning: string;
    strengths: string[];
    weaknesses: string[];
  }>;
}

function splitCsvLines(val: string): string[] {
  return val
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function BusinessProfilePanel({
  workspaceId,
  canManage,
  brand,
  offerings,
  personas,
  competitors,
}: BusinessProfilePanelProps) {
  const router = useRouter();

  // Brand form state
  const [name, setName] = React.useState(brand?.name ?? "");
  const [tagline, setTagline] = React.useState(brand?.tagline ?? "");
  const [industry, setIndustry] = React.useState(brand?.industry ?? "");
  const [websiteUrl, setWebsiteUrl] = React.useState(brand?.websiteUrl ?? "");
  const [description, setDescription] = React.useState(brand?.description ?? "");
  const [usp, setUsp] = React.useState(brand?.usp ?? "");
  const [brandVoice, setBrandVoice] = React.useState(brand?.brandVoice ?? "");
  const [tone, setTone] = React.useState(
    brand?.brandGuidelines.tone ?? "Chuyên nghiệp, thực tế, dễ hiểu",
  );
  const [salesPolicy, setSalesPolicy] = React.useState(
    brand?.salesPolicy ?? "",
  );
  const [carePolicy, setCarePolicy] = React.useState(
    brand?.customerCarePolicy ?? "",
  );

  React.useEffect(() => {
    setName(brand?.name ?? "");
    setTagline(brand?.tagline ?? "");
    setIndustry(brand?.industry ?? "");
    setWebsiteUrl(brand?.websiteUrl ?? "");
    setDescription(brand?.description ?? "");
    setUsp(brand?.usp ?? "");
    setBrandVoice(brand?.brandVoice ?? "");
    setTone(brand?.brandGuidelines.tone ?? "Chuyên nghiệp, thực tế, dễ hiểu");
    setSalesPolicy(brand?.salesPolicy ?? "");
    setCarePolicy(brand?.customerCarePolicy ?? "");
  }, [brand]);
  const [savingBrand, setSavingBrand] = React.useState(false);
  const [brandMsg, setBrandMsg] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Offering state
  const [offName, setOffName] = React.useState("");
  const [offType, setOffType] = React.useState<"service" | "product">("service");
  const [offSummary, setOffSummary] = React.useState("");
  const [offPriceVnd, setOffPriceVnd] = React.useState("");
  const [offCycle, setOffCycle] = React.useState("tháng");
  const [savingOff, setSavingOff] = React.useState(false);

  // Persona state
  const [pName, setPName] = React.useState("");
  const [pSegment, setPSegment] = React.useState("");
  const [pPain, setPPain] = React.useState("");
  const [pGoals, setPGoals] = React.useState("");
  const [savingPersona, setSavingPersona] = React.useState(false);

  // Competitor state
  const [cName, setCName] = React.useState("");
  const [cPos, setCPos] = React.useState("");
  const [cWeak, setCWeak] = React.useState("");
  const [savingComp, setSavingComp] = React.useState(false);
  const [sectionError, setSectionError] = React.useState<string | null>(null);

  async function handleSaveBrand(e: React.FormEvent) {
    e.preventDefault();
    setSavingBrand(true);
    setBrandMsg(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/business-profile`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            tagline,
            industry,
            websiteUrl: websiteUrl.trim() || null,
            description,
            usp,
            brandVoice,
            brandGuidelines: {
              tone,
              vocabularyDo: brand?.brandGuidelines.vocabularyDo ?? [],
              vocabularyDont: brand?.brandGuidelines.vocabularyDont ?? [],
              writingRules: brand?.brandGuidelines.writingRules ?? [],
              complianceNotes: brand?.brandGuidelines.complianceNotes ?? "",
            },
            salesPolicy,
            customerCarePolicy: carePolicy,
          }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setBrandMsg({
          type: "error",
          text: json.error?.message ?? "Lưu hồ sơ thương hiệu thất bại.",
        });
        return;
      }
      setBrandMsg({
        type: "success",
        text: "Đã lưu Hồ sơ doanh nghiệp. Toàn bộ AI Agent sẽ sử dụng dữ liệu này làm nguồn sự thật.",
      });
      router.refresh();
    } catch {
      setBrandMsg({ type: "error", text: "Lỗi kết nối máy chủ." });
    } finally {
      setSavingBrand(false);
    }
  }

  async function handleAddOffering(e: React.FormEvent) {
    e.preventDefault();
    setSavingOff(true);
    setSectionError(null);
    try {
      const parsedPrice = offPriceVnd.trim() ? Number(offPriceVnd) : null;
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/business-profile/offerings`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: offName,
            type: offType,
            summary: offSummary,
            pricingTiers: [
              {
                name: "Tiêu chuẩn",
                priceVnd:
                  parsedPrice !== null && !Number.isNaN(parsedPrice)
                    ? parsedPrice
                    : null,
                billingCycle: offCycle,
                notes: "",
              },
            ],
          }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setSectionError(json.error?.message ?? "Không thể thêm sản phẩm/dịch vụ.");
        return;
      }
      setOffName("");
      setOffSummary("");
      setOffPriceVnd("");
      router.refresh();
    } catch {
      setSectionError("Lỗi kết nối máy chủ.");
    } finally {
      setSavingOff(false);
    }
  }

  async function handleAddPersona(e: React.FormEvent) {
    e.preventDefault();
    setSavingPersona(true);
    setSectionError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/business-profile/personas`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: pName,
            segment: pSegment,
            painPoints: splitCsvLines(pPain),
            goals: splitCsvLines(pGoals),
          }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setSectionError(json.error?.message ?? "Không thể thêm Persona.");
        return;
      }
      setPName("");
      setPSegment("");
      setPPain("");
      setPGoals("");
      router.refresh();
    } catch {
      setSectionError("Lỗi kết nối máy chủ.");
    } finally {
      setSavingPersona(false);
    }
  }

  async function handleAddCompetitor(e: React.FormEvent) {
    e.preventDefault();
    setSavingComp(true);
    setSectionError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/business-profile/competitors`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: cName,
            positioning: cPos,
            weaknesses: splitCsvLines(cWeak),
          }),
        },
      );
      const json = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        setSectionError(json.error?.message ?? "Không thể thêm đối thủ.");
        return;
      }
      setCName("");
      setCPos("");
      setCWeak("");
      router.refresh();
    } catch {
      setSectionError("Lỗi kết nối máy chủ.");
    } finally {
      setSavingComp(false);
    }
  }

  async function handleDeleteItem(
    kind: "offerings" | "personas" | "competitors",
    id: string,
    label: string,
  ) {
    if (!window.confirm(`Xác nhận xóa "${label}"?`)) return;
    setSectionError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/business-profile/${kind}/${id}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        setSectionError("Không thể xóa bản ghi.");
        return;
      }
      router.refresh();
    } catch {
      setSectionError("Lỗi kết nối máy chủ.");
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Hồ sơ Doanh nghiệp & Thương hiệu
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Nguồn dữ liệu gốc cho toàn bộ 18 AI Agent: Thương hiệu, USP, Brand
          Voice, sản phẩm & bảng giá, chân dung khách hàng, đối thủ và chính
          sách.
        </p>
      </div>

      {sectionError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
          {sectionError}
        </div>
      )}

      {/* Brand Identity & Policies */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-primary" />
            <CardTitle>Thông tin Thương hiệu, Brand Voice & Chính sách</CardTitle>
          </div>
          <CardDescription>
            Agent tự động đọc dữ liệu này trước khi viết nội dung hoặc tư vấn để
            tránh bịa đặt thông tin.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveBrand} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <Label>Tên doanh nghiệp / Thương hiệu</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ví dụ: TechFlow Solutions"
                  disabled={!canManage}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>Ngành hàng</Label>
                <Input
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  placeholder="SaaS B2B / Bán lẻ / Giáo dục..."
                  disabled={!canManage}
                />
              </div>
              <div className="space-y-1">
                <Label>Tagline</Label>
                <Input
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  disabled={!canManage}
                />
              </div>
              <div className="space-y-1">
                <Label>Website (HTTPS)</Label>
                <Input
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  placeholder="https://doanhnghiep.vn"
                  disabled={!canManage}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label>Mô tả tổng quan doanh nghiệp</Label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={!canManage}
                placeholder="Lĩnh vực hoạt động, quy mô, sứ mệnh và giá trị cốt lõi..."
                className="w-full rounded-lg border border-border bg-background p-2.5 text-sm"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Lợi thế cạnh tranh độc nhất (USP)</Label>
                <textarea
                  rows={3}
                  value={usp}
                  onChange={(e) => setUsp(e.target.value)}
                  disabled={!canManage}
                  placeholder="Điểm khác biệt cốt lõi so với đối thủ..."
                  className="w-full rounded-lg border border-border bg-background p-2.5 text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label>Giọng văn thương hiệu (Brand Voice & Tone)</Label>
                <Input
                  className="mb-2"
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  disabled={!canManage}
                  placeholder="Tone giọng: Chuyên nghiệp, gần gũi..."
                />
                <textarea
                  rows={2}
                  value={brandVoice}
                  onChange={(e) => setBrandVoice(e.target.value)}
                  disabled={!canManage}
                  placeholder="Cách xưng hô, phong cách diễn đạt, quy tắc tránh..."
                  className="w-full rounded-lg border border-border bg-background p-2.5 text-sm"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Chính sách bán hàng & Bảo hành</Label>
                <textarea
                  rows={2}
                  value={salesPolicy}
                  onChange={(e) => setSalesPolicy(e.target.value)}
                  disabled={!canManage}
                  placeholder="Thanh toán, dùng thử, hoàn tiền, bảo hành..."
                  className="w-full rounded-lg border border-border bg-background p-2.5 text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label>Chính sách Chăm sóc khách hàng</Label>
                <textarea
                  rows={2}
                  value={carePolicy}
                  onChange={(e) => setCarePolicy(e.target.value)}
                  disabled={!canManage}
                  placeholder="SLA phản hồi, kênh hỗ trợ, quy trình tiếp nhận khiếu nại..."
                  className="w-full rounded-lg border border-border bg-background p-2.5 text-sm"
                />
              </div>
            </div>

            {brandMsg && (
              <p
                className={
                  brandMsg.type === "success"
                    ? "text-xs text-emerald-600 dark:text-emerald-400"
                    : "text-xs text-destructive"
                }
              >
                {brandMsg.text}
              </p>
            )}

            {canManage && (
              <Button type="submit" disabled={savingBrand}>
                {savingBrand && <Loader2 className="h-4 w-4 animate-spin" />}
                Lưu Hồ sơ Thương hiệu
              </Button>
            )}
          </form>
        </CardContent>
      </Card>

      {/* Offerings (Products/Services & Pricing) */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Package className="h-4 w-4 text-primary" />
            <CardTitle>Sản phẩm / Dịch vụ & Bảng giá ({offerings.length})</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {canManage && (
            <form
              onSubmit={handleAddOffering}
              className="grid gap-3 rounded-lg border border-border bg-muted/30 p-3 sm:grid-cols-6"
            >
              <Input
                placeholder="Tên sản phẩm / gói dịch vụ"
                value={offName}
                onChange={(e) => setOffName(e.target.value)}
                required
              />
              <select
                value={offType}
                onChange={(e) =>
                  setOffType(e.target.value as "service" | "product")
                }
                className="h-9 rounded-lg border border-border bg-background px-3 text-sm"
              >
                <option value="service">Dịch vụ</option>
                <option value="product">Sản phẩm</option>
              </select>
              <Input
                type="number"
                min={0}
                placeholder="Giá VND (trống = Liên hệ)"
                value={offPriceVnd}
                onChange={(e) => setOffPriceVnd(e.target.value)}
              />
              <select
                aria-label="Chu kỳ thanh toán"
                value={offCycle}
                onChange={(e) => setOffCycle(e.target.value)}
                className="h-9 rounded-lg border border-border bg-background px-3 text-sm"
              >
                <option value="tháng">/ tháng</option>
                <option value="năm">/ năm</option>
                <option value="một lần">một lần</option>
              </select>
              <Input
                placeholder="Mô tả ngắn lợi ích chính"
                value={offSummary}
                onChange={(e) => setOffSummary(e.target.value)}
              />
              <Button type="submit" disabled={savingOff}>
                {savingOff ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                Thêm
              </Button>
            </form>
          )}

          {offerings.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              Chưa có sản phẩm hoặc dịch vụ nào.
            </p>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {offerings.map((o) => (
                <div
                  key={o.id}
                  className="flex items-center justify-between gap-3 p-3 text-sm"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">
                        {o.type === "service" ? "Dịch vụ" : "Sản phẩm"}
                      </Badge>
                      <span className="font-medium">{o.name}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {o.summary || "—"} •{" "}
                      {o.pricingTiers
                        .map((t) =>
                          t.priceVnd !== null
                            ? `${t.priceVnd.toLocaleString("vi-VN")} VND/${t.billingCycle}`
                            : "Liên hệ báo giá",
                        )
                        .join(" | ")}
                    </p>
                  </div>
                  {canManage && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Xóa sản phẩm/dịch vụ ${o.name}`}
                      onClick={() => handleDeleteItem("offerings", o.id, o.name)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Personas & Competitors */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" />
              <CardTitle>Chân dung Khách hàng ({personas.length})</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {canManage && (
              <form
                onSubmit={handleAddPersona}
                className="space-y-2.5 rounded-lg border border-border bg-muted/30 p-3"
              >
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    placeholder="Tên Persona (vd: Chủ doanh nghiệp SME)"
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    required
                  />
                  <Input
                    placeholder="Phân khúc (vd: B2B 10-50 nhân sự)"
                    value={pSegment}
                    onChange={(e) => setPSegment(e.target.value)}
                  />
                </div>
                <Input
                  placeholder="Nỗi đau chính (cách nhau bằng dấu phẩy)"
                  value={pPain}
                  onChange={(e) => setPPain(e.target.value)}
                />
                <Input
                  placeholder="Mục tiêu mong muốn (cách nhau bằng dấu phẩy)"
                  value={pGoals}
                  onChange={(e) => setPGoals(e.target.value)}
                />
                <Button type="submit" size="sm" disabled={savingPersona}>
                  {savingPersona && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Thêm Persona
                </Button>
              </form>
            )}

            {personas.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                Chưa có Customer Persona nào.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {personas.map((p) => (
                  <li
                    key={p.id}
                    className="flex items-start justify-between gap-2 py-2.5 text-xs"
                  >
                    <div>
                      <p className="text-sm font-medium">
                        {p.name}{" "}
                        {p.segment && (
                          <span className="text-xs text-muted-foreground">
                            ({p.segment})
                          </span>
                        )}
                      </p>
                      {p.painPoints.length > 0 && (
                        <p className="text-muted-foreground">
                          Nỗi đau: {p.painPoints.join("; ")}
                        </p>
                      )}
                      {p.goals.length > 0 && (
                        <p className="text-muted-foreground">
                          Mục tiêu: {p.goals.join("; ")}
                        </p>
                      )}
                    </div>
                    {canManage && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDeleteItem("personas", p.id, p.name)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Swords className="h-4 w-4 text-primary" />
              <CardTitle>Đối thủ Cạnh tranh ({competitors.length})</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {canManage && (
              <form
                onSubmit={handleAddCompetitor}
                className="space-y-2.5 rounded-lg border border-border bg-muted/30 p-3"
              >
                <Input
                  placeholder="Tên đối thủ"
                  value={cName}
                  onChange={(e) => setCName(e.target.value)}
                  required
                />
                <Input
                  placeholder="Định vị thị trường của đối thủ"
                  value={cPos}
                  onChange={(e) => setCPos(e.target.value)}
                />
                <Input
                  placeholder="Điểm yếu / khoảng trống (cách nhau dấu phẩy)"
                  value={cWeak}
                  onChange={(e) => setCWeak(e.target.value)}
                />
                <Button type="submit" size="sm" disabled={savingComp}>
                  {savingComp && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Thêm đối thủ
                </Button>
              </form>
            )}

            {competitors.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                Chưa có dữ liệu đối thủ cạnh tranh.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {competitors.map((c) => (
                  <li
                    key={c.id}
                    className="flex items-start justify-between gap-2 py-2.5 text-xs"
                  >
                    <div>
                      <p className="text-sm font-medium">{c.name}</p>
                      {c.positioning && (
                        <p className="text-muted-foreground">{c.positioning}</p>
                      )}
                      {c.weaknesses.length > 0 && (
                        <p className="text-muted-foreground">
                          Điểm yếu: {c.weaknesses.join("; ")}
                        </p>
                      )}
                    </div>
                    {canManage && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          handleDeleteItem("competitors", c.id, c.name)
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
