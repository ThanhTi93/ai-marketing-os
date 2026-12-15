"use client";

import * as React from "react";
import {
  Check,
  Clapperboard,
  Copy,
  Download,
  FileText,
  Film,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Volume2,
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
  VIDEO_VOICES,
  type RenderedVideoRecord,
  type VideoSceneInput,
  type VideoVoiceId,
} from "@/modules/video-studio/schemas";

interface VideoStudioPanelProps {
  workspaceId: string;
  brandName: string;
  initialVideos: RenderedVideoRecord[];
}

const DEFAULT_SCENES: VideoSceneInput[] = [
  {
    sceneNumber: 1,
    durationSec: 4,
    visualShot: "Cảnh mở đầu ấn tượng",
    dialogue:
      "Bạn có đang tốn hàng giờ quay dựng video mỗi ngày mà lượt xem vẫn lẹt đẹt?",
    onScreenText: "ĐỪNG DỰNG VIDEO THEO CÁCH CŨ NỮA!",
    imageUrl: "",
  },
  {
    sceneNumber: 2,
    durationSec: 5,
    visualShot: "So sánh quy trình tự động AI",
    dialogue:
      "Chỉ với 1 chủ đề, đội ngũ AI tự lên ý tưởng, viết kịch bản, đọc giọng tiếng Việt và ghép phụ đề kiểu CapCut.",
    onScreenText: "AI TỰ LÊN KỊCH BẢN + GIỌNG ĐỌC + PHỤ ĐỀ",
    imageUrl: "",
  },
  {
    sceneNumber: 3,
    durationSec: 5,
    visualShot: "Kết quả video dọc 9:16 sắc nét & CTA",
    dialogue:
      "Bình luận ngay bên dưới hoặc nhấn link trong bio để nhận hướng dẫn chi tiết hôm nay!",
    onScreenText: "BÌNH LUẬN NGAY ĐỂ NHẬN BỘ QUY TRÌNH!",
    imageUrl: "",
  },
];

export function VideoStudioPanel({
  workspaceId,
  brandName,
  initialVideos,
}: VideoStudioPanelProps) {
  const [topic, setTopic] = React.useState(
    "3 bí quyết tăng lượt xem TikTok & thu khách hàng tự động cho doanh nghiệp",
  );
  const [platform, setPlatform] = React.useState<"tiktok" | "facebook_reels">(
    "tiktok",
  );
  const [targetDurationSec, setTargetDurationSec] = React.useState(30);
  const [voiceId, setVoiceId] = React.useState<VideoVoiceId>(
    "vi-VN-HoaiMyNeural",
  );
  const [bgMusicEnabled, setBgMusicEnabled] = React.useState(true);

  const [title, setTitle] = React.useState(
    "3 bí quyết tăng view TikTok & Facebook Reels tự động",
  );
  const [caption, setCaption] = React.useState(
    "Áp dụng ngay quy trình sản xuất video ngắn 9:16 giúp tăng trưởng tự nhiên mỗi ngày!",
  );
  const [hashtagsText, setHashtagsText] = React.useState(
    "#tiktok #reels #marketing #aimarketing",
  );
  const [cta, setCta] = React.useState(
    "Bình luận hoặc nhắn tin ngay để được tư vấn!",
  );
  const [scenes, setScenes] = React.useState<VideoSceneInput[]>(DEFAULT_SCENES);

  const [generatingScript, setGeneratingScript] = React.useState(false);
  const [renderingVideo, setRenderingVideo] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);

  const [videos, setVideos] = React.useState<RenderedVideoRecord[]>(initialVideos);
  const [selectedVideo, setSelectedVideo] =
    React.useState<RenderedVideoRecord | null>(initialVideos[0] ?? null);
  const [copiedCaption, setCopiedCaption] = React.useState(false);

  async function handleGenerateScript(e: React.FormEvent) {
    e.preventDefault();
    if (!topic.trim()) return;
    setGeneratingScript(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/videos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: topic.trim(),
          platform,
          targetDurationSec,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message ?? "Không thể tạo kịch bản video bằng AI.",
        );
      }
      const data = json.data as {
        title: string;
        caption: string;
        hashtags: string[];
        cta: string;
        scenes: VideoSceneInput[];
      };
      setTitle(data.title);
      setCaption(data.caption);
      setHashtagsText(data.hashtags.join(" "));
      setCta(data.cta);
      setScenes(data.scenes);
      setStatusMessage(
        `AI Video Creator đã lên xong kịch bản ${data.scenes.length} cảnh! Bạn có thể chỉnh chữ/ảnh sản phẩm rồi bấm Dựng Video .MP4 ngay.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Lỗi tạo kịch bản video.",
      );
    } finally {
      setGeneratingScript(false);
    }
  }

  async function handleRenderMp4() {
    if (scenes.length < 2) {
      setError("Cần tối thiểu 2 phân cảnh để dựng video.");
      return;
    }
    setRenderingVideo(true);
    setError(null);
    setStatusMessage(
      "Đang tạo giọng đọc AI tiếng Việt + ghép phụ đề kiểu CapCut + render file .MP4 1080x1920 bằng FFmpeg (khoảng 15–35 giây)...",
    );
    try {
      const hashtags = hashtagsText
        .split(/[\s,]+/)
        .map((h) => h.trim())
        .filter(Boolean)
        .map((h) => (h.startsWith("#") ? h : `#${h}`))
        .slice(0, 12);

      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/videos/render`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim() || topic.trim(),
            platform,
            voiceId,
            bgMusicEnabled,
            brandName,
            caption,
            hashtags,
            cta,
            scenes: scenes.map((s, idx) => ({
              ...s,
              sceneNumber: idx + 1,
              imageUrl: s.imageUrl?.trim() || "",
            })),
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message ?? "Lỗi dựng video .MP4.");
      }
      const created = json.data.video as RenderedVideoRecord;
      setVideos((prev) => [created, ...prev]);
      setSelectedVideo(created);
      setStatusMessage(
        `🎉 Đã xuất thành công video .MP4 (${created.durationSec}s, ${(created.fileSizeBytes / 1024 / 1024).toFixed(2)} MB${created.hasVoiceover ? ", có giọng đọc AI tiếng Việt" : ""})!`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể dựng video.");
      setStatusMessage(null);
    } finally {
      setRenderingVideo(false);
    }
  }

  function updateScene(index: number, patch: Partial<VideoSceneInput>) {
    setScenes((prev) =>
      prev.map((s, idx) => (idx === index ? { ...s, ...patch } : s)),
    );
  }

  function addScene() {
    if (scenes.length >= 10) return;
    setScenes((prev) => [
      ...prev,
      {
        sceneNumber: prev.length + 1,
        durationSec: 5,
        visualShot: "Cảnh bổ sung",
        dialogue: "Nhập lời thoại giọng đọc AI tiếng Việt cho cảnh này...",
        onScreenText: "CHỮ NỔI KIỂU CAPCUT",
        imageUrl: "",
      },
    ]);
  }

  function removeScene(index: number) {
    if (scenes.length <= 2) return;
    setScenes((prev) =>
      prev
        .filter((_, idx) => idx !== index)
        .map((s, idx) => ({ ...s, sceneNumber: idx + 1 })),
    );
  }

  function handleCopyCaption(v: RenderedVideoRecord) {
    const full = `${v.caption}\n\n${v.hashtags.join(" ")}`.trim();
    void navigator.clipboard.writeText(full);
    setCopiedCaption(true);
    setTimeout(() => setCopiedCaption(false), 2000);
  }

  const videoStreamUrl = selectedVideo
    ? `/api/v1/workspaces/${workspaceId}/videos/${selectedVideo.id}/file`
    : null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Clapperboard className="h-5 w-5 text-violet-500" />
            <h1 className="text-xl font-bold tracking-tight">
              AI Video Studio 9:16 (TikTok &amp; Facebook Reels)
            </h1>
            <Badge variant="secondary">FFmpeg + Voice AI + Phụ đề CapCut</Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            AI tự lên kịch bản 5–7 cảnh, tạo giọng đọc tiếng Việt tự nhiên, ghép
            phụ đề nổi bật và xuất thẳng file <code>.mp4</code> dọc{" "}
            <code>1080×1920</code> không cần mở CapCut.
          </p>
        </div>
      </div>

      {/* Step 1: AI Topic -> Storyboard Generator */}
      <Card className="border-violet-200/80 dark:border-violet-900/60">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">
            Bước 1: Cho AI Video Creator lên ý tưởng &amp; kịch bản tự động
          </CardTitle>
          <CardDescription className="text-xs">
            Nhập chủ đề hoặc sản phẩm muốn làm video ngắn, AI sẽ tự viết Hook 3
            giây đầu, lời thoại đọc voice và chữ phụ đề cho từng cảnh.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={handleGenerateScript}
            className="flex flex-wrap items-end gap-2.5"
          >
            <div className="min-w-[260px] flex-1 space-y-1">
              <Label className="text-xs">Chủ đề / Ý tưởng video</Label>
              <Input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="VD: 3 sai lầm phổ biến của khách hàng khi chọn mua sản phẩm/dịch vụ..."
                disabled={generatingScript || renderingVideo}
              />
            </div>

            <div className="w-44 space-y-1">
              <Label className="text-xs">Nền tảng</Label>
              <select
                suppressHydrationWarning
                value={platform}
                onChange={(e) =>
                  setPlatform(e.target.value as "tiktok" | "facebook_reels")
                }
                className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs font-medium"
                disabled={generatingScript || renderingVideo}
              >
                <option value="tiktok">TikTok (9:16)</option>
                <option value="facebook_reels">Facebook Reels (9:16)</option>
              </select>
            </div>

            <div className="w-28 space-y-1">
              <Label className="text-xs">Thời lượng (s)</Label>
              <Input
                type="number"
                min={15}
                max={90}
                value={targetDurationSec}
                onChange={(e) =>
                  setTargetDurationSec(Number(e.target.value) || 30)
                }
                disabled={generatingScript || renderingVideo}
              />
            </div>

            <Button
              type="submit"
              disabled={generatingScript || renderingVideo}
              className="bg-violet-600 text-white hover:bg-violet-700"
            >
              {generatingScript ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  AI đang viết kịch bản...
                </>
              ) : (
                <>
                  <Sparkles className="mr-1.5 h-4 w-4" />
                  AI Viết Kịch Bản
                </>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>

      {error && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
          {error}
        </div>
      )}
      {statusMessage && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300">
          {statusMessage}
        </div>
      )}

      {/* Main 2-Column Workspace: Left = Storyboard Editor, Right = 9:16 Phone Player */}
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        {/* Left: Scene Editor + Voice + Render Button */}
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-3">
              <div>
                <CardTitle className="text-sm">
                  Bước 2: Chỉnh kịch bản phân cảnh, giọng đọc &amp; ảnh sản phẩm
                </CardTitle>
                <CardDescription className="text-xs">
                  Bạn có thể dán URL ảnh thật của sản phẩm vào từng cảnh (để
                  trống AI tự tạo nền studio 9:16).
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={addScene}
                  disabled={scenes.length >= 10 || renderingVideo}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Thêm cảnh
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleRenderMp4}
                  disabled={renderingVideo || generatingScript}
                  className="bg-emerald-600 text-white hover:bg-emerald-700"
                >
                  {renderingVideo ? (
                    <>
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      Đang xuất .MP4...
                    </>
                  ) : (
                    <>
                      <Film className="mr-1.5 h-3.5 w-3.5" />
                      Dựng Video .MP4 9:16 Ngay
                    </>
                  )}
                </Button>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label className="text-xs">Tiêu đề video</Label>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    disabled={renderingVideo}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="flex items-center gap-1 text-xs">
                    <Volume2 className="h-3.5 w-3.5 text-indigo-500" />
                    Giọng đọc AI tiếng Việt
                  </Label>
                  <select
                    suppressHydrationWarning
                    value={voiceId}
                    onChange={(e) =>
                      setVoiceId(e.target.value as VideoVoiceId)
                    }
                    className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs font-medium"
                    disabled={renderingVideo}
                  >
                    {VIDEO_VOICES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <label className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 text-xs font-medium">
                    <input
                      type="checkbox"
                      checked={bgMusicEnabled}
                      onChange={(e) => setBgMusicEnabled(e.target.checked)}
                      disabled={renderingVideo}
                      className="h-4 w-4 rounded"
                    />
                    <span>🎵 Nhạc nền dịu (-22dB)</span>
                  </label>
                </div>
              </div>

              {/* Scenes List */}
              <div className="space-y-3">
                {scenes.map((scene, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-border bg-muted/30 p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-violet-700 dark:text-violet-300">
                        {idx === 0
                          ? "🔥 Cảnh 1 (Hook 3s đầu)"
                          : idx === scenes.length - 1
                            ? `🚀 Cảnh ${idx + 1} (Chốt CTA)`
                            : `🎬 Cảnh ${idx + 1}`}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-muted-foreground">
                          Tối thiểu (giây):
                        </span>
                        <Input
                          type="number"
                          min={2}
                          max={20}
                          value={scene.durationSec}
                          onChange={(e) =>
                            updateScene(idx, {
                              durationSec: Number(e.target.value) || 4,
                            })
                          }
                          className="h-7 w-16 text-xs"
                          disabled={renderingVideo}
                        />
                        {scenes.length > 2 && (
                          <button
                            type="button"
                            suppressHydrationWarning
                            onClick={() => removeScene(idx)}
                            className="rounded p-1 text-muted-foreground hover:bg-rose-100 hover:text-rose-600"
                            title="Xóa cảnh"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label className="text-[11px]">
                          Chữ nổi giữa màn hình (kiểu CapCut)
                        </Label>
                        <Input
                          value={scene.onScreenText}
                          onChange={(e) =>
                            updateScene(idx, { onScreenText: e.target.value })
                          }
                          placeholder="Câu chữ ngắn gọn nổi bật..."
                          className="h-8 text-xs font-semibold"
                          disabled={renderingVideo}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px]">
                          URL ảnh sản phẩm / B-roll (tùy chọn)
                        </Label>
                        <Input
                          value={scene.imageUrl ?? ""}
                          onChange={(e) =>
                            updateScene(idx, { imageUrl: e.target.value })
                          }
                          placeholder="https://... (để trống dùng nền studio)"
                          className="h-8 text-xs"
                          disabled={renderingVideo}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-[11px]">
                        Lời thoại AI đọc giọng tiếng Việt
                      </Label>
                      <textarea
                        rows={2}
                        value={scene.dialogue}
                        onChange={(e) =>
                          updateScene(idx, { dialogue: e.target.value })
                        }
                        disabled={renderingVideo}
                        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* Caption & Hashtags */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">Caption đăng TikTok / Reels</Label>
                  <Input
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    disabled={renderingVideo}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Hashtags</Label>
                  <Input
                    value={hashtagsText}
                    onChange={(e) => setHashtagsText(e.target.value)}
                    disabled={renderingVideo}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right: 9:16 Vertical Phone Preview Player + Rendered Library */}
        <div className="space-y-4">
          <Card className="overflow-hidden border-slate-800 bg-slate-950 text-white">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center justify-between text-xs text-slate-200">
                <span>📱 Xem trước Video 9:16</span>
                {selectedVideo && (
                  <Badge variant="success">
                    {selectedVideo.durationSec}s •{" "}
                    {(selectedVideo.fileSizeBytes / 1024 / 1024).toFixed(1)} MB
                  </Badge>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="mx-auto aspect-[9/16] w-full max-w-[270px] overflow-hidden rounded-2xl border border-white/15 bg-slate-900 shadow-2xl">
                {videoStreamUrl ? (
                  <video
                    key={videoStreamUrl}
                    src={videoStreamUrl}
                    controls
                    playsInline
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs text-slate-400">
                    <Film className="mb-2 h-8 w-8 text-violet-400/70" />
                    Bấm <strong>“Dựng Video .MP4 9:16 Ngay”</strong> để xuất
                    video dọc có giọng đọc &amp; phụ đề kiểu CapCut.
                  </div>
                )}
              </div>

              {selectedVideo && videoStreamUrl && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    <a
                      href={`${videoStreamUrl}?download=1`}
                      download={`${selectedVideo.id}.mp4`}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-500"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Tải .MP4
                    </a>
                    <a
                      href={`${videoStreamUrl}?format=srt&download=1`}
                      download={`${selectedVideo.id}.srt`}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2.5 text-[11px] font-semibold text-white hover:bg-white/20"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Tải .SRT
                    </a>
                  </div>
                  <button
                    type="button"
                    suppressHydrationWarning
                    onClick={() => handleCopyCaption(selectedVideo)}
                    className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 text-[11px] font-medium text-slate-200 hover:bg-white/15"
                  >
                    {copiedCaption ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        Đã chép Caption &amp; Hashtags!
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Chép Caption + Hashtags đăng bài
                      </>
                    )}
                  </button>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Rendered Video History */}
          {videos.length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs">
                  Thư viện Video đã xuất ({videos.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="max-h-60 space-y-1.5 overflow-y-auto">
                {videos.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    suppressHydrationWarning
                    onClick={() => setSelectedVideo(v)}
                    className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                      selectedVideo?.id === v.id
                        ? "border-violet-500 bg-violet-50/70 dark:bg-violet-950/40"
                        : "border-border hover:bg-muted"
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate font-semibold">{v.title}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {v.platform === "tiktok" ? "TikTok" : "FB Reels"} •{" "}
                        {v.durationSec}s • {v.sceneCount} cảnh
                      </p>
                    </div>
                    <Film className="h-3.5 w-3.5 shrink-0 text-violet-500" />
                  </button>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
