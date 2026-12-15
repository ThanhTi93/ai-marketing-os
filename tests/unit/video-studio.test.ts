import { describe, expect, it } from "vitest";
import { extractImageUrlsFromHtml } from "@/modules/video-studio/brand-media";
import {
  generateVideoScriptSchema,
  renderVideoSchema,
} from "@/modules/video-studio/schemas";
import { buildSrtFromScenes, formatSrtTime } from "@/modules/video-studio/tts";

describe("AI Video Studio 9:16 (Schemas & CapCut SRT Timing)", () => {
  it("formats SRT timestamps accurately", () => {
    expect(formatSrtTime(0)).toBe("00:00:00,000");
    expect(formatSrtTime(4.5)).toBe("00:00:04,500");
    expect(formatSrtTime(65.25)).toBe("00:01:05,250");
  });

  it("generates a valid multi-scene SRT subtitle file", () => {
    const srt = buildSrtFromScenes([
      {
        onScreenText: "HOOK 3 GIÂY ĐẦU!",
        dialogue: "Bạn có đang mất thời gian dựng video?",
        actualDurationSec: 4,
      },
      {
        onScreenText: "AI TỰ XUẤT MP4 9:16",
        dialogue: "Chỉ cần 1 cú click là có ngay video TikTok.",
        actualDurationSec: 5.5,
      },
    ]);

    expect(srt).toContain("1\n00:00:00,000 --> 00:00:04,000\nHOOK 3 GIÂY ĐẦU!");
    expect(srt).toContain(
      "2\n00:00:04,000 --> 00:00:09,500\nAI TỰ XUẤT MP4 9:16",
    );
  });

  it("validates script generation and render payloads strictly", () => {
    const scriptParsed = generateVideoScriptSchema.safeParse({
      topic: "3 bí quyết tăng view TikTok",
      platform: "tiktok",
      targetDurationSec: 30,
    });
    expect(scriptParsed.success).toBe(true);

    const renderParsed = renderVideoSchema.safeParse({
      title: "Video TikTok 9:16",
      platform: "facebook_reels",
      voiceId: "vi-VN-HoaiMyNeural",
      brandName: "AI Marketing Studio",
      scenes: [
        {
          sceneNumber: 1,
          durationSec: 4,
          dialogue: "Mở đầu cuốn hút",
          onScreenText: "HOOK MỞ ĐẦU",
        },
        {
          sceneNumber: 2,
          durationSec: 5,
          dialogue: "Kêu gọi hành động ngay",
          onScreenText: "NHẮN TIN NGAY",
        },
      ],
    });
    expect(renderParsed.success).toBe(true);
  });

  it("extracts real brand photo URLs from HTML while filtering icons, logos, and SVGs", () => {
    const html = `
      <html>
        <head>
          <meta property="og:image" content="/images/hero-course.jpg" />
        </head>
        <body>
          <img src="/assets/logo.png" />
          <img src="/assets/icon-check.svg" />
          <img data-src="https://daykemit.edu.vn/uploads/mentor-1on1.webp" />
          <img src="data:image/png;base64,abc" />
        </body>
      </html>
    `;
    const urls = extractImageUrlsFromHtml(html, "https://daykemit.edu.vn");
    expect(urls).toContain("https://daykemit.edu.vn/images/hero-course.jpg");
    expect(urls).toContain("https://daykemit.edu.vn/uploads/mentor-1on1.webp");
    expect(urls.some((u) => u.includes("logo") || u.includes(".svg"))).toBe(false);
  });
});
