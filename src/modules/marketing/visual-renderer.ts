import "server-only";
import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { decryptSecret } from "@/core/security/encryption";
import { assertSafeOutboundUrlWithDns } from "@/core/security/ssrf";
import { getDb } from "@/database";
import { aiProviders } from "@/database/schema";
import { getEnv } from "@/lib/env";
import { collectWorkspaceRealPhotos } from "@/modules/video-studio/brand-media";

export interface RenderedVisualImage {
  imageId: string;
  imageUrl: string;
  width: number;
  height: number;
  imageSource: "ai_imagen" | "brand_compositor";
  imagePrompt: string;
  imageNote: string;
}

export function getWorkspaceImagesDir(workspaceId: string): string {
  const safeWs = workspaceId.replace(/[^a-zA-Z0-9_-]/g, "_");
  return path.join(process.cwd(), ".data", "generated-images", safeWs);
}

async function resolveProviderKeysForWorkspace(
  workspaceId: string,
  provider: "gemini" | "openai",
): Promise<string[]> {
  const keys: string[] = [];
  try {
    const db = getDb();
    const rows = await db
      .select({
        provider: aiProviders.provider,
        encryptedApiKey: aiProviders.encryptedApiKey,
        status: aiProviders.status,
      })
      .from(aiProviders)
      .where(eq(aiProviders.workspaceId, workspaceId));

    const masterKey = getEnv().ENCRYPTION_MASTER_KEY;
    for (const r of rows) {
      if (r.provider === provider && r.status === "active" && r.encryptedApiKey) {
        try {
          const dec = decryptSecret(r.encryptedApiKey, masterKey);
          if (dec && !keys.includes(dec)) keys.push(dec);
        } catch {
          // skip invalid key
        }
      }
    }
  } catch {
    // ignore key lookup error
  }
  return keys;
}

async function distillPhotoPromptFromContent(params: {
  geminiKey: string | null;
  preferredTextModel?: string;
  title: string;
  hook: string;
  body: string;
  visualPrompt: string;
  aspectRatio: "4:5" | "9:16" | "16:9";
}): Promise<string> {
  const fallbackPrompt = [
    `Photorealistic editorial lifestyle photography (${params.aspectRatio} framing) illustrating:`,
    params.title,
    "Modern Vietnamese workspace or learning environment, natural lighting, shallow depth of field, DSLR 35mm lens, high detail. Strictly NO text, NO letters, NO words, NO logos, NO watermarks.",
  ]
    .filter(Boolean)
    .join(" ");

  if (!params.geminiKey) return fallbackPrompt;

  const baseDistillModels = [
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash-lite",
    "gemini-flash-latest",
    "gemini-2.5-flash",
  ];
  const distillModels =
    params.preferredTextModel && !/image/i.test(params.preferredTextModel)
      ? [
          params.preferredTextModel,
          ...baseDistillModels.filter((m) => m !== params.preferredTextModel),
        ]
      : baseDistillModels;

  for (const distillModel of distillModels) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${distillModel}:generateContent?key=${encodeURIComponent(params.geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text: [
                      "Convert this Vietnamese social media post into ONE concise, vivid English photorealistic photography prompt (60-90 words) for an AI image generator.",
                      "Rules: depict a concrete real-world scene, people, expressions, lighting, camera angle, and setting that directly represent the post's core message.",
                      "NEVER include any text, words, letters, UI overlays, or logos in the image.",
                      `Aspect ratio: ${params.aspectRatio}`,
                      `Title: ${params.title}`,
                      params.hook ? `Hook: ${params.hook}` : "",
                      `Post body:\n${params.body.slice(0, 900)}`,
                      params.visualPrompt
                        ? `Designer notes: ${params.visualPrompt.slice(0, 350)}`
                        : "",
                    ]
                      .filter(Boolean)
                      .join("\n"),
                  },
                ],
              },
            ],
            generationConfig: { temperature: 0.5, maxOutputTokens: 180 },
          }),
        },
      );
      if (!res.ok) continue;
      const data = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (text && text.length >= 25) {
        return `${text} Strictly NO text, NO letters, NO watermarks.`;
      }
    } catch {
      // Try next distill model
    } finally {
      clearTimeout(timeout);
    }
  }
  return fallbackPrompt;
}

async function tryGenerateWithGeminiImage(params: {
  apiKey: string;
  prompt: string;
  aspectRatio: "4:5" | "9:16" | "16:9";
  preferredModel?: string;
}): Promise<{ buffer: Buffer | null; modelUsed?: string; lastError?: string }> {
  const defaultGeminiModels = [
    "gemini-3.1-flash-lite-image",
    "gemini-3.1-flash-image",
    "gemini-3.1-flash-image-preview",
    "gemini-2.5-flash-image",
    "gemini-2.5-flash-image-preview",
    "gemini-3-pro-image",
    "gemini-3-pro-image-preview",
    "gemini-2.0-flash-preview-image-generation",
  ];
  const geminiModels =
    params.preferredModel && /image/i.test(params.preferredModel)
      ? [
          params.preferredModel,
          ...defaultGeminiModels.filter((m) => m !== params.preferredModel),
        ]
      : defaultGeminiModels;
  let lastError = "";

  for (const model of geminiModels) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 24_000);
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const res = await fetch(
        `${endpoint}?key=${encodeURIComponent(params.apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: params.prompt }] }],
            generationConfig: {
              responseModalities: ["TEXT", "IMAGE"],
            },
          }),
        },
      );

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        lastError = `${model}: HTTP ${res.status}${errBody ? ` (${errBody.slice(0, 120)})` : ""}`;
        continue;
      }
      const data = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              inlineData?: { mimeType?: string; data?: string };
              inline_data?: { mime_type?: string; data?: string };
            }>;
          };
        }>;
      };
      const parts = data.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        const inline = part.inlineData ?? {
          mimeType: part.inline_data?.mime_type,
          data: part.inline_data?.data,
        };
        if (inline?.data && inline.mimeType?.startsWith("image/")) {
          return {
            buffer: Buffer.from(inline.data, "base64"),
            modelUsed: model,
          };
        }
      }
      lastError = `${model}: không trả về dữ liệu ảnh`;
    } catch (err) {
      lastError = `${model}: ${err instanceof Error ? err.message : "timeout"}`;
    } finally {
      clearTimeout(timeout);
    }
  }

  for (const imagenModel of [
    "imagen-4.0-generate-001",
    "imagen-4.0-fast-generate-001",
  ]) {
    const imagenController = new AbortController();
    const imagenTimeout = setTimeout(() => imagenController.abort(), 24_000);
    try {
      const imagenEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${imagenModel}:predict`;
      const res = await fetch(
        `${imagenEndpoint}?key=${encodeURIComponent(params.apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: imagenController.signal,
          body: JSON.stringify({
            instances: [{ prompt: params.prompt }],
            parameters: {
              sampleCount: 1,
              aspectRatio:
                params.aspectRatio === "4:5" ? "3:4" : params.aspectRatio,
            },
          }),
        },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          predictions?: Array<{ bytesBase64Encoded?: string }>;
        };
        const b64 = data.predictions?.[0]?.bytesBase64Encoded;
        if (b64) {
          return { buffer: Buffer.from(b64, "base64"), modelUsed: imagenModel };
        }
      } else {
        const errBody = await res.text().catch(() => "");
        if (!/429|quota/i.test(lastError)) {
          lastError = `${imagenModel}: HTTP ${res.status}${errBody ? ` (${errBody.slice(0, 120)})` : ""}`;
        }
      }
    } catch (err) {
      lastError = `${imagenModel}: ${err instanceof Error ? err.message : "timeout"}`;
    } finally {
      clearTimeout(imagenTimeout);
    }
  }

  return { buffer: null, lastError };
}

async function tryGenerateWithOpenAIImage(params: {
  apiKey: string;
  prompt: string;
  aspectRatio: "4:5" | "9:16" | "16:9";
}): Promise<Buffer | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 28_000);
  try {
    const size =
      params.aspectRatio === "16:9"
        ? "1536x1024"
        : params.aspectRatio === "9:16"
          ? "1024x1536"
          : "1024x1024";
    const res = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: "gpt-image-1",
        prompt: params.prompt.slice(0, 1500),
        size,
        n: 1,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      data?: Array<{ b64_json?: string; url?: string }>;
    };
    const first = data.data?.[0];
    if (first?.b64_json) return Buffer.from(first.b64_json, "base64");
    if (first?.url) {
      const imgRes = await fetch(first.url, { signal: controller.signal });
      if (imgRes.ok) return Buffer.from(await imgRes.arrayBuffer());
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function renderBrandedPhotoFallback(params: {
  workspaceId: string;
  width: number;
  height: number;
}): Promise<Buffer> {
  const { width, height } = params;

  try {
    const { photos } = await collectWorkspaceRealPhotos(params.workspaceId, 1);
    if (photos[0]) {
      return await sharp(photos[0])
        .resize(width, height, { fit: "cover", position: "center" })
        .modulate({ brightness: 0.98, saturation: 1.08 })
        .webp({ quality: 84 })
        .toBuffer();
    }
  } catch {
    // Fallback to clean abstract backdrop without any text overlay
  }

  const cleanBackdropSvg = `
<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="55%" stop-color="#1e293b"/>
      <stop offset="100%" stop-color="#0ea5e9"/>
    </linearGradient>
    <radialGradient id="glow" cx="72%" cy="28%" r="55%">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#0f172a" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#bg)"/>
  <rect width="${width}" height="${height}" fill="url(#glow)"/>
</svg>`.trim();

  return sharp(Buffer.from(cleanBackdropSvg, "utf8"))
    .webp({ quality: 82, effort: 4 })
    .toBuffer();
}

async function tryDownloadPreferredProductPhoto(
  urls: readonly string[],
): Promise<{ buffer: Buffer | null; failReason?: string }> {
  let failReason = "";
  for (const rawUrl of urls.slice(0, 5)) {
    try {
      await assertSafeOutboundUrlWithDns(rawUrl);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 14_000);
      try {
        const res = await fetch(rawUrl, {
          signal: controller.signal,
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
          },
        });
        if (!res.ok) {
          failReason = `HTTP ${res.status}`;
          continue;
        }
        const ctype = (res.headers.get("content-type") ?? "").toLowerCase();
        if (ctype.includes("text/html") || ctype.includes("application/json")) {
          failReason = `Content-Type ${ctype}`;
          continue;
        }
        const arr = await res.arrayBuffer();
        if (arr.byteLength < 512 || arr.byteLength > 15 * 1024 * 1024) {
          failReason = `Kích thước ảnh không hợp lệ (${arr.byteLength} bytes)`;
          continue;
        }
        const buf = Buffer.from(arr);
        await sharp(buf).metadata();
        return { buffer: buf };
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      failReason = err instanceof Error ? err.message : "lỗi tải ảnh";
    }
  }
  return { buffer: null, failReason };
}

async function tryGenerateWithPollinationsImage(params: {
  prompt: string;
  width: number;
  height: number;
}): Promise<Buffer | null> {
  const cleanPrompt = params.prompt
    .replace(/['"`\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
  if (!cleanPrompt) return null;

  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt)}?width=${params.width}&height=${params.height}&nologo=true&enhance=true&seed=${Date.now()}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18_000);
  try {
    const safe = await assertSafeOutboundUrlWithDns(url);
    const res = await fetch(safe.url.toString(), {
      signal: controller.signal,
      headers: { Accept: "image/*" },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") ?? "").toLowerCase();
    if (!ct.startsWith("image/")) return null;
    const arr = await res.arrayBuffer();
    if (arr.byteLength < 4_000 || arr.byteLength > 15 * 1024 * 1024) return null;
    const buf = Buffer.from(arr);
    await sharp(buf).metadata();
    return buf;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function tryApplyWebsiteLogoBadge(params: {
  baseBuffer: Buffer;
  width: number;
  logoUrl?: string;
  websiteUrl?: string;
}): Promise<{ buffer: Buffer; applied: boolean }> {
  const candidates: string[] = [];
  if (params.logoUrl && /^https?:\/\//i.test(params.logoUrl.trim())) {
    candidates.push(params.logoUrl.trim());
  }
  if (params.websiteUrl && /^https?:\/\//i.test(params.websiteUrl.trim())) {
    try {
      const origin = new URL(params.websiteUrl.trim()).origin;
      for (const p of [
        "/logo.png",
        "/icon.png",
        "/logo.webp",
        "/apple-touch-icon.png",
      ]) {
        candidates.push(`${origin}${p}`);
      }
    } catch {
      // ignore invalid websiteUrl
    }
  }

  let logoBuf: Buffer | null = null;
  for (const url of candidates.slice(0, 5)) {
    try {
      const safe = await assertSafeOutboundUrlWithDns(url);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6_000);
      try {
        const res = await fetch(safe.url.toString(), {
          signal: controller.signal,
          headers: { Accept: "image/*" },
          cache: "no-store",
        });
        if (!res.ok) continue;
        const ct = (res.headers.get("content-type") ?? "").toLowerCase();
        if (!ct.startsWith("image/") || ct.includes("svg")) continue;
        const arr = await res.arrayBuffer();
        if (arr.byteLength < 256 || arr.byteLength > 5 * 1024 * 1024) continue;
        const buf = Buffer.from(arr);
        await sharp(buf).metadata();
        logoBuf = buf;
        break;
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      // try next candidate
    }
  }

  if (!logoBuf) {
    return { buffer: params.baseBuffer, applied: false };
  }

  try {
    const maxLogoW = Math.min(160, Math.round(params.width * 0.14));
    const maxLogoH = 56;
    const resizedLogo = await sharp(logoBuf)
      .resize(maxLogoW, maxLogoH, { fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer();
    const logoMeta = await sharp(resizedLogo).metadata();
    const lw = logoMeta.width ?? 48;
    const lh = logoMeta.height ?? 48;
    const padX = 14;
    const padY = 10;
    const pillW = lw + padX * 2;
    const pillH = lh + padY * 2;

    const pillSvg = Buffer.from(
      `<svg width="${pillW}" height="${pillH}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${pillW}" height="${pillH}" rx="14" ry="14" fill="rgba(255,255,255,0.92)" stroke="rgba(15,23,42,0.14)" stroke-width="1.5"/></svg>`,
    );

    const badge = await sharp(pillSvg)
      .composite([{ input: resizedLogo, left: padX, top: padY }])
      .png()
      .toBuffer();

    const composited = await sharp(params.baseBuffer)
      .composite([{ input: badge, left: 24, top: 24 }])
      .webp({ quality: 84, effort: 4 })
      .toBuffer();

    return { buffer: composited, applied: true };
  } catch {
    return { buffer: params.baseBuffer, applied: false };
  }
}

export async function renderPostVisualImage(params: {
  workspaceId: string;
  channel: string;
  title: string;
  hook: string;
  body?: string;
  cta: string;
  visualPrompt: string;
  preferredImageUrls?: string[];
  preferredImageModel?: string;
  preferredTextModel?: string;
  websiteUrl?: string;
  logoUrl?: string;
}): Promise<RenderedVisualImage> {
  const dimensions =
    params.channel === "tiktok"
      ? { width: 1080, height: 1920, aspectRatio: "9:16" as const }
      : params.channel === "website" || params.channel === "landing_page"
        ? { width: 1200, height: 675, aspectRatio: "16:9" as const }
        : { width: 1080, height: 1350, aspectRatio: "4:5" as const };

  let outputBuffer: Buffer | null = null;
  let imageSource: "ai_imagen" | "brand_compositor" = "brand_compositor";
  let imagePrompt = params.visualPrompt || params.title;
  let imageNote = "Dùng ảnh thương hiệu dự phòng";

  let preferredFailNote = "";
  if (process.env.NODE_ENV !== "test") {
    if (params.preferredImageUrls && params.preferredImageUrls.length > 0) {
      const dl = await tryDownloadPreferredProductPhoto(
        params.preferredImageUrls,
      );
      if (dl.buffer) {
        outputBuffer = await sharp(dl.buffer)
          .resize(dimensions.width, dimensions.height, {
            fit: "cover",
            position: "center",
          })
          .webp({ quality: 84, effort: 4 })
          .toBuffer();
        imageSource = "brand_compositor";
        imageNote = "Ảnh thật của sản phẩm từ Kho tri thức ERP";
      } else if (dl.failReason) {
        preferredFailNote = ` (không tải được ảnh gốc trong Kho: ${dl.failReason})`;
      }
    }
  }

  if (process.env.NODE_ENV !== "test" && !outputBuffer) {
    const geminiKeys = await resolveProviderKeysForWorkspace(
      params.workspaceId,
      "gemini",
    );
    imagePrompt = await distillPhotoPromptFromContent({
      geminiKey: geminiKeys[0] ?? null,
      preferredTextModel: params.preferredTextModel,
      title: params.title,
      hook: params.hook,
      body: params.body ?? "",
      visualPrompt: params.visualPrompt,
      aspectRatio: dimensions.aspectRatio,
    });

    let rawAiImg: Buffer | null = null;
    let geminiErr = "";
    for (const geminiKey of geminiKeys) {
      const gemRes = await tryGenerateWithGeminiImage({
        apiKey: geminiKey,
        prompt: imagePrompt,
        aspectRatio: dimensions.aspectRatio,
        preferredModel: params.preferredImageModel,
      });
      rawAiImg = gemRes.buffer;
      if (rawAiImg) {
        imageNote = `AI tạo ảnh theo nội dung bài (${gemRes.modelUsed ?? "Gemini"})`;
        break;
      } else if (gemRes.lastError && !/429|quota/i.test(geminiErr)) {
        geminiErr = gemRes.lastError;
      }
    }

    if (!rawAiImg) {
      const openaiKeys = await resolveProviderKeysForWorkspace(
        params.workspaceId,
        "openai",
      );
      for (const openaiKey of openaiKeys) {
        rawAiImg = await tryGenerateWithOpenAIImage({
          apiKey: openaiKey,
          prompt: imagePrompt,
          aspectRatio: dimensions.aspectRatio,
        });
        if (rawAiImg) {
          imageNote = "AI tạo ảnh theo nội dung bài (gpt-image-1)";
          break;
        }
      }
    }

    if (!rawAiImg) {
      rawAiImg = await tryGenerateWithPollinationsImage({
        prompt: imagePrompt,
        width: dimensions.width,
        height: dimensions.height,
      });
      if (rawAiImg) {
        imageNote = "AI tạo ảnh tự động miễn phí theo nội dung bài (Pollinations AI)";
      }
    }

    if (rawAiImg) {
      outputBuffer = await sharp(rawAiImg)
        .resize(dimensions.width, dimensions.height, {
          fit: "cover",
          position: "center",
        })
        .webp({ quality: 78, effort: 4 })
        .toBuffer();
      imageSource = "ai_imagen";
    } else if (geminiErr) {
      imageNote = /429|quota/i.test(geminiErr)
        ? `Key Gemini Free Tier chưa mở quota tạo ảnh (429)${preferredFailNote}. Hãy bật Billing Google AI Studio hoặc thêm OpenAI API Key / ảnh thật vào Kho Tri thức.`
        : `Chưa tạo được ảnh AI${preferredFailNote} (${geminiErr.slice(0, 90)})`;
    } else if (preferredFailNote) {
      imageNote = `Dùng ảnh doanh nghiệp${preferredFailNote}`;
    }
  }

  if (!outputBuffer) {
    outputBuffer = await renderBrandedPhotoFallback({
      workspaceId: params.workspaceId,
      width: dimensions.width,
      height: dimensions.height,
    });
    imageSource = "brand_compositor";
  }

  // Overlay the real Website / Brand logo in the top-left corner when available
  if (process.env.NODE_ENV !== "test" && (params.logoUrl || params.websiteUrl)) {
    const logoResult = await tryApplyWebsiteLogoBadge({
      baseBuffer: outputBuffer,
      width: dimensions.width,
      logoUrl: params.logoUrl,
      websiteUrl: params.websiteUrl,
    });
    if (logoResult.applied) {
      outputBuffer = logoResult.buffer;
      imageNote = `${imageNote} · Đã gắn Logo thương hiệu`;
    }
  }

  const wsDir = getWorkspaceImagesDir(params.workspaceId);
  await fs.mkdir(wsDir, { recursive: true });
  const imageId = `img_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const outPath = path.join(wsDir, `${imageId}.webp`);
  await fs.writeFile(outPath, outputBuffer);

  return {
    imageId,
    imageUrl: `/api/v1/workspaces/${params.workspaceId}/content-images/${imageId}`,
    width: dimensions.width,
    height: dimensions.height,
    imageSource,
    imagePrompt,
    imageNote,
  };
}
