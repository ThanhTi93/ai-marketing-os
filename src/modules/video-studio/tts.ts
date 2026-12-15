import "server-only";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import type { VideoSceneInput, VideoVoiceId } from "./schemas";

/**
 * Formats seconds into standard SRT timestamp `HH:MM:SS,mmm`.
 */
export function formatSrtTime(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)},${pad(ms, 3)}`;
}

/**
 * Builds a complete CapCut-compatible `.srt` subtitle file from scene timings.
 */
export function buildSrtFromScenes(
  scenes: ReadonlyArray<Pick<VideoSceneInput, "onScreenText" | "dialogue"> & { actualDurationSec: number }>,
): string {
  const blocks: string[] = [];
  let cursor = 0;
  scenes.forEach((scene, idx) => {
    const start = cursor;
    const end = cursor + Math.max(1.5, scene.actualDurationSec);
    cursor = end;
    const text = (scene.onScreenText || scene.dialogue).trim();
    blocks.push(
      `${idx + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${text}`,
    );
  });
  return blocks.join("\n\n") + "\n";
}

/**
 * Synthesizes natural Vietnamese neural voiceover `.mp3` via Microsoft Edge Neural TTS.
 * Returns `true` if audio was written, or `false` if offline/unavailable (caller falls back to silent track).
 */
export async function synthesizeVietnameseVoiceMp3(params: {
  text: string;
  voiceId: VideoVoiceId;
  outputDir: string;
  timeoutMs?: number;
}): Promise<{ filePath: string | null; ok: boolean }> {
  const cleanText = params.text.replace(/\s+/g, " ").trim().slice(0, 480);
  if (!cleanText) return { filePath: null, ok: false };

  const tts = new MsEdgeTTS();
  const timeoutMs = params.timeoutMs ?? 15_000;

  try {
    await Promise.race([
      (async () => {
        await tts.setMetadata(
          params.voiceId,
          OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
        );
        await tts.toFile(params.outputDir, cleanText);
      })(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("TTS timeout")), timeoutMs),
      ),
    ]);
    // msedge-tts writes `audio.mp3` inside `outputDir`
    return { filePath: `${params.outputDir}/audio.mp3`, ok: true };
  } catch {
    return { filePath: null, ok: false };
  } finally {
    try {
      tts.close();
    } catch {
      // ignore close errors
    }
  }
}
