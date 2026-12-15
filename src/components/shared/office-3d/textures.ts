"use client";

import * as THREE from "three";
import type { AgentFacialExpression } from "../rigged-3d-agent";

/**
 * Generates a warm procedural hardwood plank texture (zero external image downloads).
 */
export function createWoodFloorTexture(
  baseHex: string,
  grainHex: string,
  repeatX = 4,
  repeatY = 3,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  const plankH = 32;
  for (let row = 0; row < 8; row++) {
    const y = row * plankH;
    // Slight per-plank tone variation
    ctx.fillStyle =
      row % 2 === 0 ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.04)";
    ctx.fillRect(0, y, 256, plankH);

    // Subtle wood grain streaks
    ctx.strokeStyle = grainHex;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 1.2;
    for (let g = 0; g < 4; g++) {
      const gy = y + 5 + g * 7;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(85, gy + (g % 2 ? 2 : -2), 170, gy - 1.5, 256, gy);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Plank horizontal seam
    ctx.strokeStyle = "rgba(60,30,10,0.22)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();

    // Staggered vertical plank joint
    const jointX = ((row * 97 + 43) % 210) + 20;
    ctx.beginPath();
    ctx.moveTo(jointX, y);
    ctx.lineTo(jointX, y + plankH);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

/**
 * Generates a clean architectural marble/terrazzo tile floor for main corridors.
 */
export function createCorridorTileTexture(
  repeatX = 12,
  repeatY = 8,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(0, 0, 256, 256);

  // Subtle checkerboard polish
  const tile = 128;
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? "#e6ecf5" : "#dce4f0";
      ctx.fillRect(c * tile, r * tile, tile, tile);
    }
  }

  // Subtle terrazzo speckles
  const speckles = ["#cbd5e1", "#f8fafc", "#94a3b8"];
  for (let i = 0; i < 65; i++) {
    const sx = (i * 53 + 17) % 250;
    const sy = (i * 89 + 31) % 250;
    ctx.fillStyle = speckles[i % speckles.length]!;
    ctx.globalAlpha = 0.45;
    ctx.fillRect(sx, sy, 3, 2);
  }
  ctx.globalAlpha = 1;

  // Crisp grout lines
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 126, 126);
  ctx.strokeRect(129, 1, 126, 126);
  ctx.strokeRect(1, 129, 126, 126);
  ctx.strokeRect(129, 129, 126, 126);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

/**
 * Generates a woven modern office carpet texture for Analytics & QA rooms.
 */
export function createCarpetTexture(
  baseHex: string,
  accentHex: string,
  repeatX = 4,
  repeatY = 3,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);

  ctx.fillStyle = accentHex;
  ctx.globalAlpha = 0.2;
  for (let y = 0; y < 128; y += 8) {
    for (let x = 0; x < 128; x += 8) {
      if ((x + y) % 16 === 0) {
        ctx.fillRect(x, y, 4, 4);
      }
    }
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = "rgba(15,23,42,0.08)";
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, 127, 127);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

/**
 * Generates a glowing live dashboard UI texture for workstation monitors.
 */
export function createMonitorScreenTexture(
  accentHex = "#38bdf8",
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;

  // Dark IDE / analytics background
  const grad = ctx.createLinearGradient(0, 0, 256, 128);
  grad.addColorStop(0, "#0f172a");
  grad.addColorStop(1, "#1e293b");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  // Top app bar
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(0, 0, 256, 16);
  ctx.fillStyle = "#f43f5e";
  ctx.beginPath();
  ctx.arc(10, 8, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f59e0b";
  ctx.beginPath();
  ctx.arc(20, 8, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#10b981";
  ctx.beginPath();
  ctx.arc(30, 8, 3, 0, Math.PI * 2);
  ctx.fill();

  // Left sidebar
  ctx.fillStyle = "rgba(255,255,255,0.05)";
  ctx.fillRect(6, 22, 46, 98);
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i === 1 ? accentHex : "rgba(148,163,184,0.35)";
    ctx.fillRect(12, 30 + i * 13, 34, 6);
  }

  // Main bar chart panel
  ctx.fillStyle = "rgba(255,255,255,0.04)";
  ctx.fillRect(60, 22, 118, 60);
  const heights = [22, 36, 28, 46, 40, 50, 34];
  heights.forEach((h, i) => {
    ctx.fillStyle = i % 2 === 0 ? accentHex : "#818cf8";
    ctx.fillRect(68 + i * 15, 76 - h, 10, h);
  });

  // Right metric card
  ctx.fillStyle = "rgba(255,255,255,0.04)";
  ctx.fillRect(184, 22, 64, 60);
  ctx.strokeStyle = "#34d399";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(216, 52, 18, -Math.PI / 2, Math.PI * 1.1);
  ctx.stroke();

  // Bottom code / log lines
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i === 0 ? "#34d399" : "rgba(226,232,240,0.4)";
    ctx.fillRect(60, 90 + i * 10, 120 + (i % 2) * 55, 5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a crisp signboard texture for walls, conference room, and entrance marquee.
 */
export function createSignboardTexture(
  title: string,
  subtitle: string,
  bgHex: string,
  accentHex: string,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;

  // Rounded banner
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 128);

  // Glowing top & bottom border
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 512, 10);
  ctx.fillRect(0, 118, 512, 10);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 40px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(title, 256, subtitle ? 52 : 66);

  if (subtitle) {
    ctx.fillStyle = accentHex;
    ctx.font = "600 22px system-ui, -apple-system, sans-serif";
    ctx.fillText(subtitle, 256, 94);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a colorful office whiteboard with sticky notes and strategy diagram.
 */
export function createWhiteboardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, 256, 128);

  // Sticky notes
  const notes = [
    { x: 18, y: 18, c: "#fde047" },
    { x: 52, y: 20, c: "#fb7185" },
    { x: 86, y: 17, c: "#38bdf8" },
    { x: 20, y: 54, c: "#4ade80" },
    { x: 54, y: 56, c: "#c084fc" },
  ];
  for (const n of notes) {
    ctx.fillStyle = n.c;
    ctx.fillRect(n.x, n.y, 26, 26);
  }

  // Growth arrow graph on right side
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(132, 104);
  ctx.lineTo(236, 104);
  ctx.moveTo(132, 104);
  ctx.lineTo(132, 24);
  ctx.stroke();

  ctx.strokeStyle = "#0ea5e9";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(138, 94);
  ctx.lineTo(168, 72);
  ctx.lineTo(196, 80);
  ctx.lineTo(230, 32);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-resolution 256x128 Pixar / Astro-Bot style neon visor facial expressions!
 */
export function paintHiResVisorExpression(
  ctx: CanvasRenderingContext2D,
  expression: AgentFacialExpression,
  blinkClosed: boolean,
) {
  // Deep glossy OLED visor backdrop
  const bg = ctx.createRadialGradient(128, 64, 10, 128, 64, 140);
  bg.addColorStop(0, "#111c33");
  bg.addColorStop(1, "#060b16");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 128);

  // Subtle top glass reflection arc
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.beginPath();
  ctx.ellipse(128, 12, 110, 22, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (blinkClosed && expression !== "debating") {
    ctx.shadowColor = "#38bdf8";
    ctx.shadowBlur = 12;
    ctx.strokeStyle = "#7dd3fc";
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(52, 64);
    ctx.quadraticCurveTo(76, 72, 100, 64);
    ctx.moveTo(156, 64);
    ctx.quadraticCurveTo(180, 72, 204, 64);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (expression === "happy") {
    // Cute glowing curved happy eyes
    ctx.shadowColor = "#38bdf8";
    ctx.shadowBlur = 16;
    ctx.strokeStyle = "#7dd3fc";
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.arc(76, 68, 22, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(180, 68, 22, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();

    // Warm rosy pixel-blush cheeks
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(244, 114, 182, 0.45)";
    ctx.beginPath();
    ctx.ellipse(46, 86, 14, 8, 0, 0, Math.PI * 2);
    ctx.ellipse(210, 86, 14, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cute smile
    ctx.shadowColor = "#38bdf8";
    ctx.shadowBlur = 10;
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(128, 82, 18, 0.16 * Math.PI, 0.84 * Math.PI);
    ctx.stroke();
  } else if (expression === "focused") {
    // Determined glowing eyes with white catchlights
    ctx.shadowColor = "#0ea5e9";
    ctx.shadowBlur = 14;
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath();
    ctx.roundRect(52, 42, 48, 26, 10);
    ctx.roundRect(156, 42, 48, 26, 10);
    ctx.fill();

    // Glossy eye catchlights
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(88, 50, 5, 0, Math.PI * 2);
    ctx.arc(192, 50, 5, 0, Math.PI * 2);
    ctx.fill();

    // Focused eyebrows
    ctx.strokeStyle = "#e0f2fe";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(48, 35);
    ctx.lineTo(104, 44);
    ctx.moveTo(208, 35);
    ctx.lineTo(152, 44);
    ctx.stroke();

    // Calm focused mouth
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(108, 92);
    ctx.lineTo(148, 92);
    ctx.stroke();
  } else if (expression === "thinking") {
    ctx.shadowColor = "#7dd3fc";
    ctx.shadowBlur = 14;
    ctx.fillStyle = "#7dd3fc";
    ctx.beginPath();
    ctx.arc(76, 56, 19, 0, Math.PI * 2);
    ctx.arc(180, 52, 19, 0, Math.PI * 2);
    ctx.fill();

    // Pupils glancing upward-right
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(83, 49, 8, 0, Math.PI * 2);
    ctx.arc(187, 45, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(86, 46, 3.5, 0, Math.PI * 2);
    ctx.arc(190, 42, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // Raised thinking eyebrow
    ctx.strokeStyle = "#e0f2fe";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(180, 26, 22, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();

    // Small wavy mouth
    ctx.strokeStyle = "#7dd3fc";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(112, 92);
    ctx.quadraticCurveTo(128, 84, 144, 92);
    ctx.stroke();
  } else if (expression === "debating") {
    // Fiery rose/amber debating eyes
    ctx.shadowColor = "#fb7185";
    ctx.shadowBlur = 18;
    ctx.fillStyle = "#fb7185";
    ctx.beginPath();
    ctx.roundRect(50, 44, 50, 26, 8);
    ctx.roundRect(156, 44, 50, 26, 8);
    ctx.fill();

    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(46, 32);
    ctx.lineTo(106, 48);
    ctx.moveTo(210, 32);
    ctx.lineTo(150, 48);
    ctx.stroke();

    // Open passionate debating mouth
    ctx.fillStyle = "#fb7185";
    ctx.beginPath();
    ctx.ellipse(128, 94, 24, 14, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (expression === "talking") {
    ctx.shadowColor = "#38bdf8";
    ctx.shadowBlur = 14;
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath();
    ctx.arc(76, 54, 18, 0, Math.PI * 2);
    ctx.arc(180, 54, 18, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(82, 48, 5, 0, Math.PI * 2);
    ctx.arc(186, 48, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowColor = "#38bdf8";
    ctx.shadowBlur = 10;
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath();
    ctx.ellipse(128, 92, 18, 13, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Celebrate: star-bright golden eyes + huge happy grin
    ctx.shadowColor = "#fde047";
    ctx.shadowBlur = 18;
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.arc(76, 52, 20, 0, Math.PI * 2);
    ctx.arc(180, 52, 20, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowColor = "#34d399";
    ctx.fillStyle = "#34d399";
    ctx.beginPath();
    ctx.arc(128, 80, 26, 0, Math.PI);
    ctx.fill();
  }
  ctx.restore();
}
