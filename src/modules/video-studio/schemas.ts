import { z } from "zod";

export const VIDEO_VOICES = [
  {
    id: "vi-VN-HoaiMyNeural",
    label: "Hoài My (Nữ tiếng Việt — Tự nhiên)",
  },
  {
    id: "vi-VN-NamMinhNeural",
    label: "Nam Minh (Nam tiếng Việt — Truyền cảm)",
  },
] as const;

export type VideoVoiceId = (typeof VIDEO_VOICES)[number]["id"];

export const videoSceneInputSchema = z.object({
  sceneNumber: z.number().int().min(1).max(12),
  durationSec: z.number().min(2).max(20).default(5),
  visualShot: z.string().trim().max(400).default(""),
  dialogue: z.string().trim().min(2).max(500),
  onScreenText: z.string().trim().max(180).default(""),
  imageUrl: z
    .string()
    .trim()
    .url("URL hình ảnh không hợp lệ.")
    .optional()
    .or(z.literal("")),
});

export type VideoSceneInput = z.infer<typeof videoSceneInputSchema>;

export const generateVideoScriptSchema = z.object({
  topic: z
    .string()
    .trim()
    .min(3, "Chủ đề video cần ít nhất 3 ký tự.")
    .max(300),
  platform: z.enum(["tiktok", "facebook_reels"]).default("tiktok"),
  targetDurationSec: z.number().int().min(15).max(90).default(35),
  autoIdea: z.boolean().default(false),
});

export const renderVideoSchema = z.object({
  title: z.string().trim().min(2).max(180),
  platform: z.enum(["tiktok", "facebook_reels"]).default("tiktok"),
  voiceId: z
    .enum(["vi-VN-HoaiMyNeural", "vi-VN-NamMinhNeural"])
    .default("vi-VN-HoaiMyNeural"),
  bgMusicEnabled: z.boolean().default(true),
  brandName: z.string().trim().max(80).default("AI Marketing OS"),
  hookFirst3Seconds: z.string().trim().max(220).default(""),
  caption: z.string().trim().max(1500).default(""),
  hashtags: z.array(z.string().trim().max(50)).max(15).default([]),
  cta: z.string().trim().max(200).default(""),
  scenes: z.array(videoSceneInputSchema).min(2).max(10),
});

export type RenderVideoInput = z.infer<typeof renderVideoSchema>;

export interface RenderedVideoRecord {
  id: string;
  workspaceId: string;
  title: string;
  platform: "tiktok" | "facebook_reels";
  voiceId: VideoVoiceId;
  durationSec: number;
  sceneCount: number;
  fileSizeBytes: number;
  caption: string;
  hashtags: string[];
  cta: string;
  hasVoiceover: boolean;
  createdAt: string;
}
