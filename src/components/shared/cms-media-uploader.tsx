"use client";

import * as React from "react";
import { Loader2, Trash2, Upload, FolderUp, Film } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface CmsMediaFieldSpec {
  key: string;
  type: "image" | "image_gallery" | "video";
  label: string;
  aspect?: string;
  allowLogo?: boolean;
  maxFiles?: number;
  uploadMode?: "direct" | "presign";
}

interface CmsMediaUploaderProps {
  workspaceId: string;
  contentId: string;
  integrationId: string;
  collection: string;
  values: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
  onHasSchemaChange?: (hasSchema: boolean) => void;
}

export function CmsMediaUploader({
  workspaceId,
  contentId,
  integrationId,
  collection,
  values,
  onChange,
  onHasSchemaChange,
}: CmsMediaUploaderProps) {
  const [loadingSchema, setLoadingSchema] = React.useState(false);
  const [mediaFields, setMediaFields] = React.useState<CmsMediaFieldSpec[] | null>(
    null,
  );
  const [uploadingKey, setUploadingKey] = React.useState<string | null>(null);
  const [progressText, setProgressText] = React.useState<string>("");
  const [uploadError, setUploadError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!integrationId || !collection) {
      setMediaFields(null);
      onHasSchemaChange?.(false);
      return;
    }
    let cancelled = false;
    setLoadingSchema(true);
    setUploadError(null);

    fetch(
      `/api/v1/workspaces/${workspaceId}/contents/${contentId}/cms-media?integrationId=${encodeURIComponent(integrationId)}&collection=${encodeURIComponent(collection)}`,
      { cache: "no-store" },
    )
      .then((r) => r.json())
      .then(
        (json: {
          data?: {
            supportsWebsiteMediaApi?: boolean;
            mediaFields?: CmsMediaFieldSpec[] | null;
          };
        }) => {
          if (cancelled) return;
          if (
            json?.data?.supportsWebsiteMediaApi &&
            Array.isArray(json.data.mediaFields)
          ) {
            setMediaFields(json.data.mediaFields);
            onHasSchemaChange?.(true);
          } else {
            setMediaFields(null);
            onHasSchemaChange?.(false);
          }
        },
      )
      .catch(() => {
        if (!cancelled) {
          setMediaFields(null);
          onHasSchemaChange?.(false);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSchema(false);
      });

    return () => {
      cancelled = true;
    };
  }, [workspaceId, contentId, integrationId, collection, onHasSchemaChange]);

  async function uploadSingleFileToWebsite(
    file: File,
    field: CmsMediaFieldSpec,
  ): Promise<string> {
    const endpoint = `/api/v1/workspaces/${workspaceId}/contents/${contentId}/cms-media`;

    // Presigned direct upload (used for videos or large files)
    if (field.uploadMode === "presign" || field.type === "video") {
      const presignRes = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "presign",
          integrationId,
          collection,
          fieldKey: field.key,
          filename: file.name,
          contentType: file.type || "video/mp4",
        }),
      });
      const presignJson = (await presignRes.json().catch(() => null)) as {
        data?: { presignedUrl?: string; url?: string };
        error?: { message?: string };
      } | null;

      if (presignRes.ok && presignJson?.data?.presignedUrl && presignJson.data.url) {
        const putRes = await fetch(presignJson.data.presignedUrl, {
          method: "PUT",
          headers: {
            "Content-Type": file.type || "video/mp4",
          },
          body: file,
        });
        if (!putRes.ok) {
          throw new Error(
            `Không thể đẩy file lên kho lưu trữ Website (HTTP ${putRes.status}). Hãy kiểm tra CORS trên R2/S3 hoặc dán link trực tiếp.`,
          );
        }
        return presignJson.data.url;
      }
      // If presign failed and file is <= 25MB, fall through to direct multipart upload
      if (file.size > 25 * 1024 * 1024) {
        throw new Error(
          presignJson?.error?.message ??
            "Không thể tạo link upload cho video lớn. Hãy dán link CDN trực tiếp.",
        );
      }
    }

    const fd = new FormData();
    fd.append("file", file, file.name);
    fd.append("integrationId", integrationId);
    fd.append("collection", collection);
    fd.append("fieldKey", field.key);

    const res = await fetch(endpoint, { method: "POST", body: fd });
    const json = (await res.json().catch(() => null)) as {
      data?: { url?: string };
      error?: { message?: string };
    } | null;
    if (!res.ok || !json?.data?.url) {
      throw new Error(
        json?.error?.message ?? `Tải file "${file.name}" lên Website thất bại.`,
      );
    }
    return json.data.url;
  }

  async function handleFileSelect(
    field: CmsMediaFieldSpec,
    files: FileList | null,
  ) {
    if (!files || files.length === 0) return;
    setUploadError(null);
    setUploadingKey(field.key);
    try {
      if (field.type === "image_gallery") {
        const imageFiles = Array.from(files)
          .filter((f) => f.type.startsWith("image/") || /\.(webp|png|jpe?g|gif)$/i.test(f.name))
          .slice(0, field.maxFiles ?? 60);
        if (imageFiles.length === 0) {
          setUploadError("Không tìm thấy file ảnh hợp lệ trong lựa chọn.");
          return;
        }
        const existing = Array.isArray(values[field.key])
          ? (values[field.key] as string[])
          : [];
        const uploadedUrls: string[] = [...existing];
        for (let i = 0; i < imageFiles.length; i++) {
          const f = imageFiles[i]!;
          setProgressText(`Đang đẩy ${i + 1}/${imageFiles.length} ảnh lên kho Website...`);
          const url = await uploadSingleFileToWebsite(f, field);
          uploadedUrls.push(url);
          onChange({ ...values, [field.key]: [...uploadedUrls] });
        }
      } else {
        const f = files[0]!;
        setProgressText(
          field.type === "video"
            ? `Đang đẩy video "${f.name}" lên kho Website...`
            : `Đang đẩy ảnh "${f.name}" lên kho Website...`,
        );
        const url = await uploadSingleFileToWebsite(f, field);
        onChange({ ...values, [field.key]: url });
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Lỗi khi tải media lên Website.");
    } finally {
      setUploadingKey(null);
      setProgressText("");
    }
  }

  if (loadingSchema) {
    return (
      <div className="flex items-center gap-2 rounded-md border border-indigo-200/80 bg-background/80 p-3 text-xs text-muted-foreground dark:border-indigo-900">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Đang đọc cấu hình Media (Ảnh / Thư mục / Video) của bảng &apos;{collection}&apos;...
      </div>
    );
  }

  if (mediaFields === null) {
    return null;
  }

  if (mediaFields.length === 0) {
    return (
      <div className="rounded-md border border-indigo-200/70 bg-background/70 px-3 py-2 text-xs text-muted-foreground dark:border-indigo-900">
        ℹ️ Bảng <strong>{collection}</strong> không yêu cầu đính kèm ảnh hoặc video.
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-md border border-indigo-200/80 bg-background/80 p-3 dark:border-indigo-900">
      <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
        📦 Media theo cấu trúc bảng &apos;{collection}&apos; (tự đẩy lên kho lưu trữ của Website)
      </div>

      {uploadError && (
        <div className="rounded border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
          {uploadError}
        </div>
      )}

      {mediaFields.map((field) => {
        const isBusy = uploadingKey === field.key;
        const currentVal = values[field.key];

        if (field.type === "image_gallery") {
          const urls = Array.isArray(currentVal) ? (currentVal as string[]) : [];
          return (
            <div key={field.key} className="space-y-2 rounded border p-2.5">
              <Label className="text-xs font-medium">{field.label}</Label>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-muted">
                  {isBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  Chọn nhiều ảnh
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    multiple
                    disabled={isBusy}
                    onChange={(e) => {
                      void handleFileSelect(field, e.target.files);
                      e.target.value = "";
                    }}
                    className="hidden"
                  />
                </label>

                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200">
                  {isBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FolderUp className="h-3.5 w-3.5" />
                  )}
                  Chọn cả thư mục ảnh
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={isBusy}
                    ref={(el) => {
                      if (el) {
                        el.setAttribute("webkitdirectory", "");
                        el.setAttribute("directory", "");
                      }
                    }}
                    onChange={(e) => {
                      void handleFileSelect(field, e.target.files);
                      e.target.value = "";
                    }}
                    className="hidden"
                  />
                </label>

                {urls.length > 0 && (
                  <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    ✅ Đã sẵn sàng {urls.length} ảnh trên Website
                  </span>
                )}
              </div>

              {isBusy && progressText && (
                <p className="text-[11px] text-indigo-600 dark:text-indigo-300">
                  {progressText}
                </p>
              )}

              {urls.length > 0 && (
                <div className="grid max-h-48 grid-cols-4 gap-2 overflow-y-auto pt-1 sm:grid-cols-6">
                  {urls.map((u, idx) => (
                    <div
                      key={`${u}-${idx}`}
                      className="group relative overflow-hidden rounded border bg-muted"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={u}
                        alt={`Gallery ${idx + 1}`}
                        className="h-16 w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...values,
                            [field.key]: urls.filter((_, i) => i !== idx),
                          })
                        }
                        className="absolute right-0.5 top-0.5 rounded bg-black/70 p-0.5 text-white opacity-80 hover:opacity-100"
                        title="Gỡ ảnh này"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        }

        const strVal = typeof currentVal === "string" ? currentVal : "";
        const isVideo = field.type === "video";

        return (
          <div key={field.key} className="space-y-1.5 rounded border p-2.5">
            <Label className="text-xs font-medium">{field.label}</Label>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-muted">
                {isBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : isVideo ? (
                  <Film className="h-3.5 w-3.5" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                {isBusy
                  ? progressText || "Đang đẩy lên Website..."
                  : isVideo
                    ? "Chọn file Video (đẩy thẳng lên Website)"
                    : "Chọn ảnh từ máy (đẩy thẳng lên Website)"}
                <input
                  type="file"
                  accept={isVideo ? "video/mp4,video/webm,video/*" : "image/png,image/jpeg,image/webp"}
                  disabled={isBusy}
                  onChange={(e) => {
                    void handleFileSelect(field, e.target.files);
                    e.target.value = "";
                  }}
                  className="hidden"
                />
              </label>

              {strVal && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs text-rose-600"
                  onClick={() => onChange({ ...values, [field.key]: "" })}
                >
                  Gỡ
                </Button>
              )}
            </div>

            <Input
              value={strVal}
              onChange={(e) => onChange({ ...values, [field.key]: e.target.value })}
              placeholder={
                isVideo
                  ? "Hoặc dán link Video HTTPS / HLS (.mp4 / .m3u8)..."
                  : "Hoặc dán link ảnh HTTPS trực tiếp..."
              }
              className="h-8 text-xs"
            />

            {!isVideo && strVal && /^https?:\/\//i.test(strVal) && (
              <div className="flex items-center gap-2 pt-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={strVal}
                  alt={field.label}
                  className="h-14 w-auto max-w-[140px] rounded border object-contain bg-muted"
                />
                <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  ✅ Đã sẵn sàng trên kho Website (giữ nguyên tỷ lệ gốc)
                </span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
