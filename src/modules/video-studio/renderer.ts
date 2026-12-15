import "server-only";
import { execFile } from "child_process";
import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { promisify } from "util";
import sharp from "sharp";
import { assertSafeOutboundUrlWithDns } from "@/core/security/ssrf";
import type {
  RenderedVideoRecord,
  RenderVideoInput,
  VideoSceneInput,
} from "./schemas";
import { collectWorkspaceRealPhotos } from "./brand-media";
import { buildSrtFromScenes, synthesizeVietnameseVoiceMp3 } from "./tts";

const execFileAsync = promisify(execFile);

const VIDEO_W = 1080;
const VIDEO_H = 1920;

const SCENE_PALETTES: ReadonlyArray<{
  bg1: string;
  bg2: string;
  accent: string;
  badge: string;
}> = [
  { bg1: "#0f172a", bg2: "#1e1b4b", accent: "#facc15", badge: "#6366f1" },
  { bg1: "#0c1f2e", bg2: "#134e4a", accent: "#38bdf8", badge: "#0ea5e9" },
  { bg1: "#1e1033", bg2: "#4c1d95", accent: "#f472b6", badge: "#a855f7" },
  { bg1: "#1f120b", bg2: "#7c2d12", accent: "#fbbf24", badge: "#f97316" },
  { bg1: "#0b1f1a", bg2: "#065f46", accent: "#34d399", badge: "#10b981" },
  { bg1: "#270d18", bg2: "#881337", accent: "#fda4af", badge: "#f43f5e" },
];

export function resolveFfmpegPath(): string {
  const localWin = path.join(
    process.cwd(),
    "node_modules",
    "ffmpeg-static",
    process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg",
  );
  return localWin;
}

export function getWorkspaceVideosDir(workspaceId: string): string {
  const safeWs = workspaceId.replace(/[^a-zA-Z0-9_-]/g, "");
  return path.join(process.cwd(), "storage", "videos", safeWs);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapTextLines(text: string, maxCharsPerLine: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxCharsPerLine) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 5);
}

/**
 * Optionally fetches a vertical 9:16 HD stock photo from Pexels when PEXELS_API_KEY is configured
 * and the user did not supply a custom imageUrl for the scene.
 */
async function tryFetchPexelsVerticalImage(
  visualQuery: string,
  sceneIndex: number,
): Promise<Buffer | null> {
  const apiKey = process.env.PEXELS_API_KEY?.trim();
  if (!apiKey || !visualQuery.trim()) return null;
  try {
    const q = encodeURIComponent(visualQuery.trim().slice(0, 80));
    const searchUrl = `https://api.pexels.com/v1/search?query=${q}&orientation=portrait&per_page=3`;
    const res = await fetch(searchUrl, {
      headers: { Authorization: apiKey },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      photos?: Array<{ src?: { large2x?: string; portrait?: string } }>;
    };
    const photo = json.photos?.[sceneIndex % Math.max(1, json.photos?.length ?? 1)];
    const imgUrl = photo?.src?.portrait ?? photo?.src?.large2x;
    if (!imgUrl) return null;

    await assertSafeOutboundUrlWithDns(imgUrl);
    const imgRes = await fetch(imgUrl, {
      signal: AbortSignal.timeout(8000),
      redirect: "error",
    });
    if (!imgRes.ok) return null;
    const buf = await imgRes.arrayBuffer();
    if (buf.byteLength < 1000 || buf.byteLength > 8 * 1024 * 1024) return null;
    return sharp(Buffer.from(buf))
      .resize(VIDEO_W, VIDEO_H, { fit: "cover", position: "center" })
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}

/**
 * Generates a crisp 1080x1920 vertical CapCut-style scene PNG frame via Sharp + SVG.
 * Supports optional real product/B-roll image URLs (SSRF-checked!) or rich studio gradients.
 */
async function renderSceneFramePng(params: {
  scene: VideoSceneInput;
  sceneIndex: number;
  totalScenes: number;
  title: string;
  brandName: string;
  platform: "tiktok" | "facebook_reels";
  brandPhotoBuffer?: Buffer | null;
  outputPath: string;
}): Promise<void> {
  const palette = SCENE_PALETTES[params.sceneIndex % SCENE_PALETTES.length]!;
  const isHook = params.sceneIndex === 0;
  const isLast = params.sceneIndex === params.totalScenes - 1;

  const mainText = (
    params.scene.onScreenText?.trim() || params.scene.dialogue
  ).trim();
  const subtitleLines = wrapTextLines(mainText, isHook ? 18 : 22);
  const voicePreviewLines = wrapTextLines(params.scene.dialogue, 30).slice(0, 3);
  const progressPct = Math.round(
    ((params.sceneIndex + 1) / params.totalScenes) * 100,
  );
  const progressWidth = Math.round(((VIDEO_W - 140) * progressPct) / 100);

  // Build CapCut-style bold SVG overlay (crisp Vietnamese glyphs, thick black outline, bright highlight)
  const subFontSize = isHook ? 78 : 66;
  const subLineHeight = isHook ? 96 : 84;
  const subStartY = Math.round(
    VIDEO_H * 0.48 - ((subtitleLines.length - 1) * subLineHeight) / 2,
  );

  const subtitleSvg = subtitleLines
    .map((line, i) => {
      const y = subStartY + i * subLineHeight;
      const fill = i === 0 ? palette.accent : "#ffffff";
      return `
        <text x="540" y="${y}" text-anchor="middle"
          font-family="Segoe UI, Arial, sans-serif" font-size="${subFontSize}" font-weight="900"
          stroke="#000000" stroke-width="14" stroke-linejoin="round" paint-order="stroke"
          fill="${fill}">${escapeXml(line)}</text>
      `;
    })
    .join("\n");

  const captionBoxY = 1430;
  const voiceSvg = voicePreviewLines
    .map(
      (line, i) => `
      <text x="540" y="${captionBoxY + 56 + i * 44}" text-anchor="middle"
        font-family="Segoe UI, Arial, sans-serif" font-size="34" font-weight="700"
        fill="#f8fafc">${escapeXml(line)}</text>
    `,
    )
    .join("\n");

  const badgeLabel = isHook
    ? "🔥 HOOK 3 GIÂY ĐẦU"
    : isLast
      ? "🚀 HÀNH ĐỘNG NGAY (CTA)"
      : `CẢNH ${params.sceneIndex + 1} / ${params.totalScenes}`;

  const overlaySvg = Buffer.from(`
    <svg width="${VIDEO_W}" height="${VIDEO_H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="vignette" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#020617" stop-opacity="0.62"/>
          <stop offset="35%" stop-color="#020617" stop-opacity="0.14"/>
          <stop offset="68%" stop-color="#020617" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="#020617" stop-opacity="0.82"/>
        </linearGradient>
      </defs>

      <rect width="${VIDEO_W}" height="${VIDEO_H}" fill="url(#vignette)" />

      <!-- Top Platform & Brand Header -->
      <rect x="70" y="96" width="380" height="64" rx="32" fill="${palette.badge}" fill-opacity="0.92"/>
      <text x="260" y="138" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="28" font-weight="800" fill="#ffffff">${escapeXml(badgeLabel)}</text>

      <rect x="730" y="96" width="280" height="64" rx="32" fill="#0f172a" fill-opacity="0.78" stroke="#ffffff" stroke-opacity="0.3" stroke-width="2"/>
      <text x="870" y="138" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="26" font-weight="700" fill="#e2e8f0">${params.platform === "tiktok" ? "TikTok 9:16" : "FB Reels 9:16"}</text>

      <!-- Main CapCut-Style Bold Centered Headline / Subtitle -->
      ${subtitleSvg}

      <!-- Bottom Subtitle Pill (CapCut Karaoke Style) -->
      <rect x="70" y="${captionBoxY}" width="940" height="${Math.max(120, voicePreviewLines.length * 46 + 50)}" rx="28" fill="#020617" fill-opacity="0.76" stroke="${palette.accent}" stroke-opacity="0.65" stroke-width="3"/>
      ${voiceSvg}

      <!-- Progress Bar & Brand Footer -->
      <rect x="70" y="1760" width="${VIDEO_W - 140}" height="12" rx="6" fill="#ffffff" fill-opacity="0.22"/>
      <rect x="70" y="1760" width="${progressWidth}" height="12" rx="6" fill="${palette.accent}"/>

      <text x="70" y="1825" font-family="Segoe UI, Arial, sans-serif" font-size="30" font-weight="800" fill="#ffffff">${escapeXml(params.brandName.slice(0, 36))}</text>
      <text x="1010" y="1825" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-size="26" font-weight="600" fill="#cbd5e1">${escapeXml(params.title.slice(0, 34))}</text>
    </svg>
  `);

  // Try loading user-supplied product/B-roll image if provided (DNS SSRF-checked!)
  let baseImageBuffer: Buffer | null = null;
  if (params.scene.imageUrl && params.scene.imageUrl.trim()) {
    try {
      const targetUrl = params.scene.imageUrl.trim();
      await assertSafeOutboundUrlWithDns(targetUrl);
      const res = await fetch(targetUrl, {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const arrBuf = await res.arrayBuffer();
        if (arrBuf.byteLength > 500 && arrBuf.byteLength <= 6 * 1024 * 1024) {
          baseImageBuffer = await sharp(Buffer.from(arrBuf))
            .resize(VIDEO_W, VIDEO_H, { fit: "cover", position: "center" })
            .png()
            .toBuffer();
        }
      }
    } catch {
      baseImageBuffer = null;
    }
  }

  // Priority 2: Authentic brand photo harvested from workspace Facebook Page / Website!
  if (!baseImageBuffer && params.brandPhotoBuffer) {
    baseImageBuffer = params.brandPhotoBuffer;
  }

  // Priority 3: Optional automatic Pexels 9:16 B-roll photo if PEXELS_API_KEY is configured
  if (!baseImageBuffer) {
    baseImageBuffer = await tryFetchPexelsVerticalImage(
      params.scene.visualShot || params.title,
      params.sceneIndex,
    );
  }

  // Fallback: rich studio editorial 9:16 backdrop with glowing bokeh orbs
  if (!baseImageBuffer) {
    const backdropSvg = Buffer.from(`
      <svg width="${VIDEO_W}" height="${VIDEO_H}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="${palette.bg1}"/>
            <stop offset="100%" stop-color="${palette.bg2}"/>
          </linearGradient>
          <radialGradient id="orb1" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="${palette.badge}" stop-opacity="0.55"/>
            <stop offset="100%" stop-color="${palette.badge}" stop-opacity="0"/>
          </radialGradient>
          <radialGradient id="orb2" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="${palette.accent}" stop-opacity="0.35"/>
            <stop offset="100%" stop-color="${palette.accent}" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="${VIDEO_W}" height="${VIDEO_H}" fill="url(#bg)"/>
        <circle cx="${220 + (params.sceneIndex % 3) * 280}" cy="460" r="420" fill="url(#orb1)"/>
        <circle cx="${860 - (params.sceneIndex % 3) * 240}" cy="1380" r="460" fill="url(#orb2)"/>
      </svg>
    `);
    baseImageBuffer = await sharp(backdropSvg).png().toBuffer();
  }

  await sharp(baseImageBuffer)
    .composite([{ input: overlaySvg, top: 0, left: 0 }])
    .png({ compressionLevel: 6 })
    .toFile(params.outputPath);
}

/**
 * Probes exact audio duration in seconds using FFmpeg stderr output (avoids needing ffprobe binary!).
 */
async function probeAudioDurationSec(
  ffmpegBin: string,
  audioPath: string,
): Promise<number | null> {
  const parseDuration = (stderr: string): number | null => {
    const match = /Duration:\s*(\d{2}):(\d{2}):(\d{2})\.(\d{2})/.exec(stderr);
    if (!match) return null;
    const hrs = Number(match[1]);
    const mins = Number(match[2]);
    const secs = Number(match[3]);
    const centis = Number(match[4]);
    return hrs * 3600 + mins * 60 + secs + centis / 100;
  };
  try {
    const { stderr } = await execFileAsync(
      ffmpegBin,
      ["-i", audioPath, "-f", "null", "-"],
      { timeout: 10_000 },
    );
    return parseDuration(String(stderr ?? ""));
  } catch (err) {
    const stderr =
      err && typeof err === "object" && "stderr" in err
        ? String((err as { stderr?: unknown }).stderr ?? "")
        : "";
    return parseDuration(stderr);
  }
}

/**
 * Renders a complete 1080x1920 9:16 H.264/AAC `.mp4` video with Vietnamese TTS voiceover,
 * CapCut-style bold subtitles, smooth Ken Burns zoom motion, and accompanying `.srt` file!
 */
export async function renderVerticalMp4Video(params: {
  workspaceId: string;
  input: RenderVideoInput;
}): Promise<RenderedVideoRecord> {
  const ffmpegBin = resolveFfmpegPath();
  const videoId = `vid_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
  const wsDir = getWorkspaceVideosDir(params.workspaceId);
  const workDir = path.join(wsDir, `.tmp_${videoId}`);
  await fs.mkdir(workDir, { recursive: true });

  const sceneClips: string[] = [];
  const srtEntries: Array<{
    onScreenText: string;
    dialogue: string;
    actualDurationSec: number;
  }> = [];
  let anyVoiceOk = false;
  let totalDurationSec = 0;

  // Automatically harvest real photos from the workspace's Facebook Page & Website
  const { photos: brandPhotos } = await collectWorkspaceRealPhotos(
    params.workspaceId,
    Math.max(4, params.input.scenes.length),
  );

  try {
    for (let i = 0; i < params.input.scenes.length; i++) {
      const scene = params.input.scenes[i]!;
      const sceneDir = path.join(workDir, `scene_${i}`);
      await fs.mkdir(sceneDir, { recursive: true });

      const framePath = path.join(sceneDir, "frame.png");
      const clipPath = path.join(sceneDir, "clip.mp4");
      const brandPhotoBuffer =
        brandPhotos.length > 0 ? brandPhotos[i % brandPhotos.length]! : null;

      // Run frame rendering & Vietnamese neural TTS in parallel for speed!
      const [, ttsRes] = await Promise.all([
        renderSceneFramePng({
          scene,
          sceneIndex: i,
          totalScenes: params.input.scenes.length,
          title: params.input.title,
          brandName: params.input.brandName || "AI Marketing OS",
          platform: params.input.platform,
          brandPhotoBuffer,
          outputPath: framePath,
        }),
        synthesizeVietnameseVoiceMp3({
          text: scene.dialogue,
          voiceId: params.input.voiceId,
          outputDir: sceneDir,
        }),
      ]);

      let clipDuration = Math.max(2.5, scene.durationSec);
      if (ttsRes.ok && ttsRes.filePath) {
        anyVoiceOk = true;
        const probed = await probeAudioDurationSec(ffmpegBin, ttsRes.filePath);
        if (probed && probed > 0.8) {
          clipDuration = Math.max(2.2, Math.min(22, probed + 0.35));
        }
      }

      const fps = 25;
      const totalFrames = Math.max(50, Math.round(clipDuration * fps));
      // Gentle Ken Burns zoom-in animation (1.0 -> 1.08) at 1080x1920!
      const zoomFilter = `scale=1188:2112,zoompan=z='min(zoom+0.0006,1.08)':d=${totalFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=${fps},format=yuv420p`;

      const args: string[] = ["-y", "-loop", "1", "-i", framePath];
      if (ttsRes.ok && ttsRes.filePath) {
        args.push("-i", ttsRes.filePath);
      } else {
        args.push("-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100");
      }

      args.push(
        "-vf",
        zoomFilter,
        "-t",
        clipDuration.toFixed(2),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-ar",
        "44100",
        "-ac",
        "2",
        "-shortest",
        clipPath,
      );

      await execFileAsync(ffmpegBin, args, { timeout: 90_000 });
      sceneClips.push(clipPath);
      srtEntries.push({
        onScreenText: scene.onScreenText,
        dialogue: scene.dialogue,
        actualDurationSec: clipDuration,
      });
      totalDurationSec += clipDuration;
    }

    // Concatenate all vertical scene clips into final `.mp4` with `+faststart`
    const concatListPath = path.join(workDir, "concat.txt");
    const concatLines = sceneClips
      .map((p) => `file '${p.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`)
      .join("\n");
    await fs.writeFile(concatListPath, concatLines, "utf8");

    const finalMp4Path = path.join(wsDir, `${videoId}.mp4`);
    if (params.input.bgMusicEnabled !== false) {
      // Mix a warm, copyright-free synthesized lo-fi ambient harmonic bed (-22dB) under voiceover!
      const rawConcatPath = path.join(workDir, "raw_concat.mp4");
      await execFileAsync(
        ffmpegBin,
        [
          "-y",
          "-f",
          "concat",
          "-safe",
          "0",
          "-i",
          concatListPath,
          "-c",
          "copy",
          rawConcatPath,
        ],
        { timeout: 60_000 },
      );
      await execFileAsync(
        ffmpegBin,
        [
          "-y",
          "-i",
          rawConcatPath,
          "-f",
          "lavfi",
          "-i",
          `aevalsrc=0.055*sin(2*PI*220*t)+0.04*sin(2*PI*277.18*t)+0.035*sin(2*PI*329.63*t):s=44100:d=${totalDurationSec.toFixed(2)}`,
          "-filter_complex",
          "[1:a]lowpass=f=780,volume=0.14[bg];[0:a][bg]amix=inputs=2:duration=first:dropout_transition=2[aout]",
          "-map",
          "0:v",
          "-map",
          "[aout]",
          "-c:v",
          "copy",
          "-c:a",
          "aac",
          "-b:a",
          "128k",
          "-movflags",
          "+faststart",
          finalMp4Path,
        ],
        { timeout: 60_000 },
      );
    } else {
      await execFileAsync(
        ffmpegBin,
        [
          "-y",
          "-f",
          "concat",
          "-safe",
          "0",
          "-i",
          concatListPath,
          "-c",
          "copy",
          "-movflags",
          "+faststart",
          finalMp4Path,
        ],
        { timeout: 60_000 },
      );
    }

    const srtContent = buildSrtFromScenes(srtEntries);
    await fs.writeFile(path.join(wsDir, `${videoId}.srt`), srtContent, "utf8");

    const stat = await fs.stat(finalMp4Path);
    const record: RenderedVideoRecord = {
      id: videoId,
      workspaceId: params.workspaceId,
      title: params.input.title,
      platform: params.input.platform,
      voiceId: params.input.voiceId,
      durationSec: Math.round(totalDurationSec * 10) / 10,
      sceneCount: params.input.scenes.length,
      fileSizeBytes: stat.size,
      caption: params.input.caption,
      hashtags: params.input.hashtags,
      cta: params.input.cta,
      hasVoiceover: anyVoiceOk,
      createdAt: new Date().toISOString(),
    };

    await fs.writeFile(
      path.join(wsDir, `${videoId}.json`),
      JSON.stringify(record, null, 2),
      "utf8",
    );

    return record;
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function listWorkspaceRenderedVideos(
  workspaceId: string,
): Promise<RenderedVideoRecord[]> {
  const wsDir = getWorkspaceVideosDir(workspaceId);
  try {
    const files = await fs.readdir(wsDir);
    const jsonFiles = files.filter((f) => f.endsWith(".json"));
    const records: RenderedVideoRecord[] = [];
    for (const f of jsonFiles) {
      try {
        const raw = await fs.readFile(path.join(wsDir, f), "utf8");
        const parsed = JSON.parse(raw) as RenderedVideoRecord;
        if (parsed && parsed.workspaceId === workspaceId && parsed.id) {
          records.push(parsed);
        }
      } catch {
        // ignore corrupt metadata file
      }
    }
    return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20);
  } catch {
    return [];
  }
}
