"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BookOpen,
  Building2,
  CheckCircle2,
  Globe,
  Loader2,
  Package,
  Plus,
  Sparkles,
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
    features?: string[];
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

  // Import Offerings from JSON state
  const [showJsonImport, setShowJsonImport] = React.useState(false);
  const [jsonImportText, setJsonImportText] = React.useState("");
  const [referenceImageDataUrl, setReferenceImageDataUrl] = React.useState<
    string | null
  >(null);
  const [importingJson, setImportingJson] = React.useState(false);
  const [jsonImportMsg, setJsonImportMsg] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [analyzingJson, setAnalyzingJson] = React.useState(false);
  const [analyzedPreview, setAnalyzedPreview] = React.useState<{
    columns: Array<{ key: string; label: string }>;
    rows: Array<{
      sku: string;
      title: string;
      priceText: string;
      priceVnd: number | null;
      description: string;
      imageUrls: string[];
      attributes: Record<string, string>;
      existingStatus: "new" | "update";
    }>;
    analyzedBy: "ai" | "heuristic";
    imageUsedInAi?: boolean;
    aiStatusReason?: string;
  } | null>(null);
  const [creatingFbId, setCreatingFbId] = React.useState<string | null>(null);
  const [createdFbResult, setCreatedFbResult] = React.useState<{
    offeringId: string;
    contentId: string;
    title: string;
  } | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = React.useState<string | null>(
    null,
  );
  const [deletingKey, setDeletingKey] = React.useState<string | null>(null);
  const [deletedKeys, setDeletedKeys] = React.useState<Set<string>>(
    () => new Set(),
  );
  const [offSearch, setOffSearch] = React.useState("");

  React.useEffect(() => {
    setDeletedKeys(new Set());
  }, [offerings, personas, competitors]);

  // Auto-scan URLs state
  const [scanWebsiteUrl, setScanWebsiteUrl] = React.useState(
    brand?.websiteUrl ?? "",
  );
  const [scanFacebookUrl, setScanFacebookUrl] = React.useState("");
  const [scanTiktokUrl, setScanTiktokUrl] = React.useState("");
  const [scanningUrls, setScanningUrls] = React.useState(false);
  const [savingScannedKb, setSavingScannedKb] = React.useState(false);
  const [scanError, setScanError] = React.useState<string | null>(null);
  const [scanNotice, setScanNotice] = React.useState<string | null>(null);
  const [scanResult, setScanResult] = React.useState<{
    scanned: Array<{
      sourceType: "website" | "facebook" | "tiktok";
      url: string;
      finalUrl: string;
      status: "ok" | "blocked" | "error";
      title: string;
      description: string;
      note: string;
    }>;
    suggestion: {
      name: string;
      tagline: string;
      industry: string;
      websiteUrl: string;
      description: string;
      usp: string;
      brandVoice: string;
      knowledgeDocTitle: string;
      knowledgeDocContent: string;
    };
    savedDocumentId: string | null;
  } | null>(null);

  async function runUrlScan(saveToKnowledgeBase: boolean) {
    if (saveToKnowledgeBase) setSavingScannedKb(true);
    else setScanningUrls(true);
    setScanError(null);
    setScanNotice(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/business-profile/analyze-urls`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            websiteUrl: scanWebsiteUrl.trim(),
            facebookUrl: scanFacebookUrl.trim(),
            tiktokUrl: scanTiktokUrl.trim(),
            saveToKnowledgeBase,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message || "Không thể quét dữ liệu từ đường dẫn.",
        );
      }
      setScanResult(json.data);
      if (saveToKnowledgeBase && json.data.savedDocumentId) {
        setScanNotice(
          `Đã lưu tài liệu "${json.data.suggestion.knowledgeDocTitle}" vào Kho Tri Thức (tự động chia chunk cho 18 AI Agent)!`,
        );
        router.refresh();
      } else {
        setScanNotice(
          "Đã quét xong! Kiểm tra kết quả bên dưới rồi bấm 'Điền gợi ý vào Hồ sơ' hoặc 'Lưu vào Kho Tri Thức'.",
        );
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : "Lỗi quét đường dẫn.");
    } finally {
      setScanningUrls(false);
      setSavingScannedKb(false);
    }
  }

  function applySuggestionToBrandForm() {
    if (!scanResult) return;
    const s = scanResult.suggestion;
    if (s.name) setName(s.name);
    if (s.tagline) setTagline(s.tagline);
    if (s.websiteUrl) setWebsiteUrl(s.websiteUrl);
    if (s.description) setDescription(s.description);
    if (s.usp) setUsp(s.usp);
    if (s.brandVoice && !brandVoice) setBrandVoice(s.brandVoice);
    setScanNotice(
      "Đã điền thông tin gợi ý vào biểu mẫu Hồ sơ Thương hiệu bên dưới. Bạn hãy xem lại và bấm nút Lưu nhé!",
    );
  }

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
  ) {
    const key = `${kind}:${id}`;
    setDeletingKey(key);
    setSectionError(null);
    try {
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/business-profile/${kind}/${id}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        const errJson = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setSectionError(errJson?.error?.message ?? "Không thể xóa bản ghi.");
        return;
      }
      setDeletedKeys((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
      setConfirmDeleteKey(null);
      router.refresh();
    } catch {
      setSectionError("Lỗi kết nối máy chủ.");
    } finally {
      setDeletingKey(null);
    }
  }

  function renderDeleteAction(
    kind: "offerings" | "personas" | "competitors",
    id: string,
    label: string,
  ) {
    const key = `${kind}:${id}`;
    const isConfirming = confirmDeleteKey === key;
    const isDeleting = deletingKey === key;

    if (isConfirming) {
      return (
        <span className="inline-flex items-center gap-1">
          <Button
            type="button"
            variant="destructive"
            size="sm"
            className="h-7 px-2 text-[11px]"
            disabled={isDeleting}
            onClick={() => handleDeleteItem(kind, id)}
          >
            {isDeleting && <Loader2 className="h-3 w-3 animate-spin" />}
            Xóa
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-1.5 text-[11px]"
            disabled={isDeleting}
            onClick={() => setConfirmDeleteKey(null)}
          >
            Hủy
          </Button>
        </span>
      );
    }

    return (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        aria-label={`Xóa ${label}`}
        onClick={() => setConfirmDeleteKey(key)}
      >
        <Trash2 className="h-3.5 w-3.5 text-destructive" />
      </Button>
    );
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

      {/* Auto-scan Website / Facebook Page / TikTok */}
      {canManage && (
        <Card className="border-primary/30 bg-primary/[0.02]">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              <CardTitle>
                Quét tự động từ Link Website / Facebook Page / TikTok
              </CardTitle>
            </div>
            <CardDescription>
              Dán đường dẫn các kênh hiện có của bạn — hệ thống sẽ đọc an toàn
              (SSRF-protected) tiêu đề, mô tả, nội dung chính để gợi ý tự động
              Hồ sơ Thương hiệu và nạp thẳng vào Kho Tri Thức cho 18 AI Agent.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-3">
              <div className="space-y-1">
                <Label className="flex items-center gap-1.5">
                  <Globe className="h-3.5 w-3.5 text-primary" />
                  Link Website
                </Label>
                <Input
                  value={scanWebsiteUrl}
                  onChange={(e) => setScanWebsiteUrl(e.target.value)}
                  placeholder="https://tenmiencuaban.com"
                />
              </div>
              <div className="space-y-1">
                <Label>Link Facebook Page</Label>
                <Input
                  value={scanFacebookUrl}
                  onChange={(e) => setScanFacebookUrl(e.target.value)}
                  placeholder="https://facebook.com/tenpage"
                />
              </div>
              <div className="space-y-1">
                <Label>Link kênh TikTok</Label>
                <Input
                  value={scanTiktokUrl}
                  onChange={(e) => setScanTiktokUrl(e.target.value)}
                  placeholder="https://www.tiktok.com/@tenkenh"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={
                  scanningUrls ||
                  savingScannedKb ||
                  (!scanWebsiteUrl.trim() &&
                    !scanFacebookUrl.trim() &&
                    !scanTiktokUrl.trim())
                }
                onClick={() => runUrlScan(false)}
              >
                {scanningUrls ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                Quét &amp; Gợi ý tự động
              </Button>

              {scanResult && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={applySuggestionToBrandForm}
                  >
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Điền gợi ý vào Hồ sơ Thương hiệu
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={savingScannedKb || scanningUrls}
                    onClick={() => runUrlScan(true)}
                  >
                    {savingScannedKb ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <BookOpen className="h-4 w-4 text-primary" />
                    )}
                    Lưu nội dung vào Kho Tri Thức
                  </Button>
                </>
              )}
            </div>

            {scanError && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {scanError}
              </div>
            )}
            {scanNotice && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                {scanNotice}
              </div>
            )}

            {scanResult && (
              <div className="space-y-2.5 rounded-lg border border-border bg-card p-3.5 text-xs">
                <p className="font-semibold text-foreground">
                  Kết quả quét từng kênh:
                </p>
                <ul className="space-y-2">
                  {scanResult.scanned.map((item) => (
                    <li
                      key={`${item.sourceType}-${item.url}`}
                      className="flex flex-wrap items-start justify-between gap-2 rounded border border-border/70 p-2.5"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline">
                            {item.sourceType.toUpperCase()}
                          </Badge>
                          <span className="truncate font-medium">
                            {item.title || item.finalUrl}
                          </span>
                        </div>
                        {item.description && (
                          <p className="line-clamp-2 text-muted-foreground">
                            {item.description}
                          </p>
                        )}
                        <p className="text-[11px] text-muted-foreground">
                          {item.note}
                        </p>
                      </div>
                      <Badge
                        variant={
                          item.status === "ok"
                            ? "success"
                            : item.status === "blocked"
                              ? "warning"
                              : "destructive"
                        }
                      >
                        {item.status === "ok"
                          ? "Đọc thành công"
                          : item.status === "blocked"
                            ? "Nền tảng chặn"
                            : "Lỗi kết nối"}
                      </Badge>
                    </li>
                  ))}
                </ul>
                {scanResult.scanned.some((s) => s.status === "blocked") && (
                  <p className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    Facebook/TikTok thường chặn quét ẩn danh; hệ thống vẫn lưu
                    link kênh và ưu tiên dữ liệu đọc được từ Website.
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-primary" />
              <CardTitle>Sản phẩm / Dịch vụ & Bảng giá ({offerings.length})</CardTitle>
            </div>
            {canManage && (
              <Button
                type="button"
                size="sm"
                variant={showJsonImport ? "secondary" : "outline"}
                onClick={() => setShowJsonImport((v) => !v)}
              >
                <Plus className="h-3.5 w-3.5" />
                Import file JSON
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {showJsonImport && canManage && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-3 dark:border-indigo-900/60 dark:bg-indigo-950/25">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-indigo-900 dark:text-indigo-200">
                    📦 Phân tích file JSON thành Sản phẩm
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Chọn file <code>.json</code> (hoặc dán JSON từ ERP) để tự động tách tên sản phẩm, giá bán, mô tả, thông số và link ảnh. Nếu trùng mã/tên cũ, hệ thống tự động cập nhật thay thế bản cũ.
                  </p>
                </div>
                <label className="cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted">
                  Chọn file .json
                  <input
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const txt = await file.text();
                      setJsonImportText(txt);
                    }}
                  />
                </label>
              </div>

              <textarea
                rows={4}
                value={jsonImportText}
                onChange={(e) => setJsonImportText(e.target.value)}
                placeholder='Dán JSON sản phẩm dạng {"data": [...]} hoặc [...] hoặc chọn file .json ở góc phải...'
                className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs"
              />

              <div
                tabIndex={0}
                onPaste={async (e) => {
                  const items = e.clipboardData?.items;
                  if (!items) return;
                  for (const item of Array.from(items)) {
                    if (item.type.startsWith("image/")) {
                      const file = item.getAsFile();
                      if (!file) continue;
                      const reader = new FileReader();
                      reader.onload = () => {
                        if (typeof reader.result === "string") {
                          setReferenceImageDataUrl(reader.result);
                        }
                      };
                      reader.readAsDataURL(file);
                      e.preventDefault();
                      break;
                    }
                  }
                }}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-indigo-300 bg-background/80 px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-400 dark:border-indigo-800"
              >
                <div className="flex items-center gap-3">
                  {referenceImageDataUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={referenceImageDataUrl}
                      alt="Ảnh detail sản phẩm mẫu"
                      className="h-12 w-16 rounded border border-border object-cover"
                    />
                  ) : null}
                  <div>
                    <p className="text-xs font-medium text-foreground">
                      🖼️ Ảnh detail sản phẩm mẫu (tùy chọn — giúp AI đọc chuẩn trường &amp; giá)
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Chọn ảnh chụp trang chi tiết sản phẩm hoặc click vào khung này rồi nhấn{" "}
                      <kbd className="rounded border px-1 py-0.5 text-[10px]">Ctrl+V</kbd> để dán ảnh.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <label className="cursor-pointer rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted">
                    {referenceImageDataUrl ? "Đổi ảnh" : "Chọn ảnh detail"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === "string") {
                            setReferenceImageDataUrl(reader.result);
                          }
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                  </label>
                  {referenceImageDataUrl && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs text-destructive"
                      onClick={() => setReferenceImageDataUrl(null)}
                    >
                      Xóa ảnh
                    </Button>
                  )}
                </div>
              </div>

              {jsonImportMsg && (
                <p
                  className={
                    jsonImportMsg.type === "success"
                      ? "text-xs text-emerald-600 dark:text-emerald-400"
                      : "text-xs text-destructive"
                  }
                >
                  {jsonImportMsg.text}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={analyzedPreview ? "secondary" : "default"}
                  disabled={analyzingJson || !jsonImportText.trim()}
                  onClick={async () => {
                    setAnalyzingJson(true);
                    setJsonImportMsg(null);
                    setAnalyzedPreview(null);
                    try {
                      const res = await fetch(
                        `/api/v1/workspaces/${workspaceId}/business-profile/offerings/analyze-json`,
                        {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            rawJson: jsonImportText,
                            referenceImageDataUrl,
                          }),
                        },
                      );
                      const json = (await res.json().catch(() => null)) as {
                        data?: {
                          columns: Array<{ key: string; label: string }>;
                          rows: Array<{
                            sku: string;
                            title: string;
                            priceText: string;
                            priceVnd: number | null;
                            description: string;
                            imageUrls: string[];
                            attributes: Record<string, string>;
                            existingStatus: "new" | "update";
                          }>;
                          analyzedBy: "ai" | "heuristic";
                          imageUsedInAi?: boolean;
                          aiStatusReason?: string;
                        };
                        error?: { message?: string };
                      } | null;
                      if (!res.ok || !json?.data) {
                        setJsonImportMsg({
                          type: "error",
                          text:
                            json?.error?.message ??
                            "Không thể phân tích cấu trúc file JSON.",
                        });
                        return;
                      }
                      setAnalyzedPreview(json.data);
                      setJsonImportMsg({
                        type: "success",
                        text:
                          json.data.analyzedBy === "ai"
                            ? json.data.imageUsedInAi
                              ? `✨ AI Vision đã đối chiếu ảnh detail & phân tích ${json.data.rows.length} sản phẩm theo ${json.data.columns.length} trường dữ liệu. Kiểm tra bảng bên dưới rồi bấm Lưu.`
                              : `✨ AI đã phân tích ${json.data.rows.length} sản phẩm theo ${json.data.columns.length} trường dữ liệu riêng của file. Kiểm tra bảng bên dưới rồi bấm Lưu.`
                            : `⚙️ Phân tích tự động (${json.data.aiStatusReason ?? "không dùng AI"}): ${json.data.rows.length} sản phẩm theo ${json.data.columns.length} trường. Kiểm tra bảng bên dưới rồi bấm Lưu.`,
                      });
                    } catch {
                      setJsonImportMsg({
                        type: "error",
                        text: "Lỗi kết nối khi phân tích JSON.",
                      });
                    } finally {
                      setAnalyzingJson(false);
                    }
                  }}
                >
                  {analyzingJson ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {analyzedPreview
                    ? "Phân tích lại"
                    : "AI Đọc & Phân tích JSON"}
                </Button>

                {analyzedPreview && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={importingJson}
                    onClick={async () => {
                      setImportingJson(true);
                      setJsonImportMsg(null);
                      try {
                        const res = await fetch(
                          `/api/v1/workspaces/${workspaceId}/business-profile/offerings/import-json`,
                          {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              rows: analyzedPreview.rows,
                              defaultType: "product",
                            }),
                          },
                        );
                        const json = (await res.json().catch(() => null)) as {
                          data?: {
                            recordsCount?: number;
                            createdCount?: number;
                            updatedCount?: number;
                          };
                          error?: { message?: string };
                        } | null;
                        if (!res.ok) {
                          setJsonImportMsg({
                            type: "error",
                            text:
                              json?.error?.message ??
                              "Không thể lưu danh sách sản phẩm từ JSON.",
                          });
                          return;
                        }
                        setJsonImportMsg({
                          type: "success",
                          text: `Đã lưu ${json?.data?.recordsCount ?? 0} sản phẩm vào bảng (Thêm mới: ${json?.data?.createdCount ?? 0} • Cập nhật thay thế: ${json?.data?.updatedCount ?? 0}).`,
                        });
                        setJsonImportText("");
                        setReferenceImageDataUrl(null);
                        setAnalyzedPreview(null);
                        router.refresh();
                      } catch {
                        setJsonImportMsg({
                          type: "error",
                          text: "Lỗi kết nối máy chủ khi import JSON.",
                        });
                      } finally {
                        setImportingJson(false);
                      }
                    }}
                  >
                    {importingJson ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    {`Lưu ${analyzedPreview.rows.length} sản phẩm vào Bảng`}
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setShowJsonImport(false);
                    setAnalyzedPreview(null);
                  }}
                >
                  Đóng
                </Button>
              </div>

              {analyzedPreview && (
                <div className="max-h-72 overflow-auto rounded-lg border border-indigo-200 bg-background dark:border-indigo-900">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-border bg-muted/90 text-[11px] uppercase text-muted-foreground">
                      <tr>
                        <th className="px-2.5 py-2">Trạng thái</th>
                        <th className="px-2.5 py-2">Ảnh</th>
                        <th className="px-2.5 py-2">Mã</th>
                        <th className="px-2.5 py-2 min-w-[180px]">Tên sản phẩm</th>
                        <th className="px-2.5 py-2">Giá</th>
                        {analyzedPreview.columns.map((col) => (
                          <th key={col.key} className="px-2.5 py-2 whitespace-nowrap">
                            {col.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {analyzedPreview.rows.slice(0, 30).map((row, idx) => (
                        <tr key={`${row.sku}-${idx}`} className="align-top">
                          <td className="px-2.5 py-2 whitespace-nowrap">
                            <Badge
                              variant={
                                row.existingStatus === "update"
                                  ? "secondary"
                                  : "default"
                              }
                              className="text-[10px]"
                            >
                              {row.existingStatus === "update"
                                ? "♻️ Cập nhật"
                                : "🆕 Mới"}
                            </Badge>
                          </td>
                          <td className="px-2.5 py-2">
                            {row.imageUrls[0] ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={row.imageUrls[0]}
                                alt={row.title}
                                className="h-9 w-9 rounded object-cover border border-border"
                              />
                            ) : (
                              <span className="text-[10px] text-muted-foreground">
                                —
                              </span>
                            )}
                          </td>
                          <td className="px-2.5 py-2 font-mono text-[11px]">
                            {row.sku}
                          </td>
                          <td className="px-2.5 py-2 font-medium">{row.title}</td>
                          <td className="px-2.5 py-2 whitespace-nowrap font-semibold text-emerald-700 dark:text-emerald-400">
                            {row.priceText}
                          </td>
                          {analyzedPreview.columns.map((col) => (
                            <td
                              key={col.key}
                              className="px-2.5 py-2 text-[11px] text-muted-foreground max-w-[180px] truncate"
                              title={row.attributes[col.label] ?? ""}
                            >
                              {row.attributes[col.label] || "—"}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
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
                suppressHydrationWarning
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
                suppressHydrationWarning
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
          ) : (() => {
            const visibleOfferings = offerings.filter(
              (o) => !deletedKeys.has(`offerings:${o.id}`),
            );
            const q = offSearch.trim().toLowerCase();
            const filteredOfferings = q
              ? visibleOfferings.filter((o) =>
                  `${o.sku} ${o.name} ${o.summary} ${(o.features ?? []).join(" ")}`
                    .toLowerCase()
                    .includes(q),
                )
              : visibleOfferings;

            const extractFeature = (features: string[] | undefined, prefix: string) => {
              const hit = (features ?? []).find((f) =>
                f.toLowerCase().startsWith(prefix.toLowerCase()),
              );
              return hit ? hit.slice(prefix.length).trim() : "";
            };

            return (
              <div className="space-y-3">
                {sectionError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
                    {sectionError}
                  </div>
                )}
                {visibleOfferings.length > 4 && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Input
                      className="max-w-sm h-8 text-xs"
                      placeholder="Tìm sản phẩm theo mã, tên, mô tả, thông số..."
                      value={offSearch}
                      onChange={(e) => setOffSearch(e.target.value)}
                    />
                    <span className="text-xs text-muted-foreground">
                      Hiển thị {filteredOfferings.length} / {visibleOfferings.length} mục
                    </span>
                  </div>
                )}

                <div className="max-h-[480px] overflow-auto rounded-lg border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 z-10 border-b border-border bg-muted/90 backdrop-blur text-[11px] uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Ảnh</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Mã / Loại</th>
                        <th className="px-3 py-2.5 font-semibold min-w-[220px]">Tên &amp; Mô tả</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Giá bán</th>
                        <th className="px-3 py-2.5 font-semibold min-w-[200px]">Thông số theo JSON</th>
                        {canManage && (
                          <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">Thao tác</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredOfferings.map((o) => {
                        const priceFeature = extractFeature(o.features, "Giá bán:");
                        const imgFeature = extractFeature(o.features, "Ảnh sản phẩm:");
                        const allImgs = imgFeature
                          .split(",")
                          .map((u) => u.trim())
                          .filter((u) => /^https?:\/\//i.test(u));
                        const firstImg = allImgs[0];

                        const dynamicSpecs = (o.features ?? []).filter(
                          (f) =>
                            !f.toLowerCase().startsWith("giá bán:") &&
                            !f.toLowerCase().startsWith("ảnh sản phẩm:"),
                        );

                        const priceDisplay =
                          o.pricingTiers.length > 0 && o.pricingTiers[0]?.priceVnd !== null
                            ? o.pricingTiers
                                .map((t) =>
                                  t.priceVnd !== null
                                    ? `${t.priceVnd.toLocaleString("vi-VN")} đ`
                                    : "Liên hệ",
                                )
                                .join(" | ")
                            : priceFeature || "Liên hệ";

                        return (
                          <tr key={o.id} className="hover:bg-muted/30 align-top">
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              {firstImg ? (
                                <div className="flex items-center gap-1">
                                  <a href={firstImg} target="_blank" rel="noreferrer">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={firstImg}
                                      alt={o.name}
                                      className="h-10 w-10 rounded-md object-cover border border-border"
                                    />
                                  </a>
                                  {allImgs.length > 1 && (
                                    <span className="rounded bg-muted px-1 py-0.5 text-[10px] font-medium text-muted-foreground">
                                      +{allImgs.length - 1}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap space-y-1">
                              {o.sku && (
                                <div className="font-mono text-[11px] font-semibold text-primary">
                                  {o.sku}
                                </div>
                              )}
                              <Badge variant="secondary" className="text-[10px]">
                                {o.type === "service" ? "Dịch vụ" : "Sản phẩm"}
                              </Badge>
                            </td>
                            <td className="px-3 py-2.5">
                              <p className="font-semibold text-foreground">{o.name}</p>
                              {o.summary && (
                                <p
                                  className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground"
                                  title={o.summary}
                                >
                                  {o.summary}
                                </p>
                              )}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap font-semibold text-emerald-700 dark:text-emerald-400">
                              {priceDisplay}
                            </td>
                            <td className="px-3 py-2.5 text-[11px] text-muted-foreground space-y-0.5">
                              {dynamicSpecs.length > 0 ? (
                                dynamicSpecs.slice(0, 4).map((sp, i) => (
                                  <div key={i} className="truncate max-w-[260px]" title={sp}>
                                    • {sp}
                                  </div>
                                ))
                              ) : (
                                <span>—</span>
                              )}
                            </td>
                            {canManage && (
                              <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-7 px-2 text-[11px]"
                                    disabled={creatingFbId === o.id}
                                    onClick={async () => {
                                      setCreatingFbId(o.id);
                                      setCreatedFbResult(null);
                                      setSectionError(null);
                                      try {
                                        const res = await fetch(
                                          `/api/v1/workspaces/${workspaceId}/agents/command`,
                                          {
                                            method: "POST",
                                            headers: { "Content-Type": "application/json" },
                                            body: JSON.stringify({
                                              command: `Tạo bài đăng Facebook giới thiệu sản phẩm ${o.sku ? `${o.sku} ` : ""}${o.name} (lấy đúng thông số và ảnh sản phẩm)`,
                                              targetChannel: "facebook",
                                              executionMode: "auto_draft",
                                              offeringId: o.id,
                                            }),
                                          },
                                        );
                                        const json = (await res.json().catch(() => null)) as {
                                          data?: {
                                            savedArtifacts?: Array<{
                                              type: string;
                                              id: string;
                                              title: string;
                                            }>;
                                            director?: {
                                              status?: string;
                                              summary?: string;
                                            };
                                            delegations?: Array<{
                                              agentName?: string;
                                              agentSlug?: string;
                                              status?: string;
                                              summary?: string;
                                            }>;
                                          };
                                          error?: { message?: string };
                                        } | null;
                                        const art = json?.data?.savedArtifacts?.find(
                                          (a) => a.type === "content",
                                        );
                                        if (!res.ok) {
                                          setSectionError(
                                            json?.error?.message ??
                                              "Không thể tạo bài Facebook cho sản phẩm này.",
                                          );
                                          return;
                                        }
                                        if (art) {
                                          setCreatedFbResult({
                                            offeringId: o.id,
                                            contentId: art.id,
                                            title: art.title,
                                          });
                                        } else {
                                          const failedAgents = (
                                            json?.data?.delegations ?? []
                                          )
                                            .filter((d) => d.status === "failed")
                                            .map(
                                              (d) =>
                                                `${d.agentName ?? d.agentSlug}: ${d.summary ?? "Lỗi không xác định"}`,
                                            );
                                          const dirFail =
                                            json?.data?.director?.status ===
                                            "failed"
                                              ? `Director: ${json.data.director.summary ?? "Lỗi"}`
                                              : "";
                                          const detailMsg = [
                                            dirFail,
                                            ...failedAgents,
                                          ]
                                            .filter(Boolean)
                                            .join(" | ");
                                          setSectionError(
                                            detailMsg
                                              ? `Chưa tạo được bản nháp bài viết (${detailMsg}). Hãy kiểm tra API Key / Model của Agent.`
                                              : "Lệnh đã chạy nhưng chưa tạo được bản nháp bài viết. Hãy kiểm tra AI Provider trong Workspace.",
                                          );
                                        }
                                      } finally {
                                        setCreatingFbId(null);
                                      }
                                    }}
                                  >
                                    {creatingFbId === o.id ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <span>📣</span>
                                    )}
                                    Tạo bài FB
                                  </Button>
                                  {renderDeleteAction("offerings", o.id, o.name)}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {createdFbResult && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
                    <span>
                      ✅ Đã tạo bài Facebook cho sản phẩm{" "}
                      <strong>{createdFbResult.title}</strong> kèm ảnh!
                    </span>
                    <a
                      href={`/content-studio?selected=${createdFbResult.contentId}`}
                      className="font-semibold underline"
                    >
                      Mở Content Studio →
                    </a>
                  </div>
                )}
              </div>
            );
          })()}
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
                    {canManage && renderDeleteAction("personas", p.id, p.name)}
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
                    {canManage && renderDeleteAction("competitors", c.id, c.name)}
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
