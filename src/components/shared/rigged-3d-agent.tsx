"use client";

import * as React from "react";

export type AgentAnimState =
  | "idle"
  | "typing"
  | "walking"
  | "debating"
  | "talking"
  | "celebrating"
  | "sleeping";

export type AgentFacialExpression =
  | "happy"
  | "focused"
  | "thinking"
  | "debating"
  | "talking"
  | "celebrate";

interface CharacterPalette {
  primary: string;
  secondary: string;
  accent: string;
  eyeColor: string;
}

function getAgentPalette(slug: string): CharacterPalette {
  switch (slug) {
    case "marketing-director":
      return {
        primary: "#f59e0b",
        secondary: "#b45309",
        accent: "#fde68a",
        eyeColor: "#fef08a",
      };
    case "market-researcher":
    case "trend-hunter":
    case "idea-generator":
      return {
        primary: "#0ea5e9",
        secondary: "#0369a1",
        accent: "#bae6fd",
        eyeColor: "#38bdf8",
      };
    case "content-writer":
    case "copywriter":
    case "video-creator":
    case "seo-specialist":
      return {
        primary: "#8b5cf6",
        secondary: "#5b21b6",
        accent: "#ddd6fe",
        eyeColor: "#c4b5fd",
      };
    case "content-critic":
    case "quality-assurance":
      return {
        primary: "#f43f5e",
        secondary: "#be123c",
        accent: "#fecdd3",
        eyeColor: "#fda4af",
      };
    case "facebook-manager":
    case "tiktok-manager":
    case "website-manager":
      return {
        primary: "#10b981",
        secondary: "#047857",
        accent: "#a7f3d0",
        eyeColor: "#34d399",
      };
    case "data-analyst":
    case "growth-optimizer":
      return {
        primary: "#6366f1",
        secondary: "#3730a3",
        accent: "#c7d2fe",
        eyeColor: "#818cf8",
      };
    default:
      // CRM (lead-generation, sales-assistant, customer-care)
      return {
        primary: "#14b8a6",
        secondary: "#0f766e",
        accent: "#99f6e4",
        eyeColor: "#5eead4",
      };
  }
}

/**
 * Global CSS Keyframes for the 7-Bone Articulated Skeleton Rig
 * (head, antenna, torso, leftArm, rightArm, leftLeg, rightLeg + blinking & talking mouth).
 */
export function RiggedAgentStyles() {
  return (
    <style>{`
      /* ---- IDLE: gentle breathing + subtle arm sway + eye blink ---- */
      @keyframes rigIdleBody {
        0%, 100% { transform: translateY(0px); }
        50% { transform: translateY(-1.8px); }
      }
      @keyframes rigIdleHead {
        0%, 100% { transform: rotate(0deg); }
        35% { transform: rotate(-3deg); }
        70% { transform: rotate(3deg); }
      }
      @keyframes rigIdleArmL {
        0%, 100% { transform: rotate(4deg); }
        50% { transform: rotate(-4deg); }
      }
      @keyframes rigIdleArmR {
        0%, 100% { transform: rotate(-4deg); }
        50% { transform: rotate(4deg); }
      }

      /* ---- TYPING: rapid alternating arms at keyboard + focused head nod ---- */
      @keyframes rigTypeArmL {
        0%, 100% { transform: rotate(-32deg); }
        50% { transform: rotate(-10deg); }
      }
      @keyframes rigTypeArmR {
        0%, 100% { transform: rotate(10deg); }
        50% { transform: rotate(32deg); }
      }
      @keyframes rigTypeHead {
        0%, 100% { transform: translateY(0px) rotate(-2deg); }
        50% { transform: translateY(1.5px) rotate(2deg); }
      }

      /* ---- WALKING: true opposite-phase 4-limb stride cycle + vertical bounce ---- */
      @keyframes rigWalkBody {
        0%, 100% { transform: translateY(0px); }
        50% { transform: translateY(-4px); }
      }
      @keyframes rigWalkLegL {
        0%, 100% { transform: rotate(-28deg); }
        50% { transform: rotate(28deg); }
      }
      @keyframes rigWalkLegR {
        0%, 100% { transform: rotate(28deg); }
        50% { transform: rotate(-28deg); }
      }
      @keyframes rigWalkArmL {
        0%, 100% { transform: rotate(32deg); }
        50% { transform: rotate(-32deg); }
      }
      @keyframes rigWalkArmR {
        0%, 100% { transform: rotate(-32deg); }
        50% { transform: rotate(32deg); }
      }

      /* ---- DEBATING: emphatic pointing arms + fiery head shake + hop ---- */
      @keyframes rigDebateBody {
        0%, 100% { transform: translateY(0px); }
        35% { transform: translateY(-5px); }
        70% { transform: translateY(-1px); }
      }
      @keyframes rigDebateArmL {
        0%, 100% { transform: rotate(15deg); }
        50% { transform: rotate(62deg); }
      }
      @keyframes rigDebateArmR {
        0%, 100% { transform: rotate(-55deg); }
        50% { transform: rotate(-18deg); }
      }
      @keyframes rigDebateHead {
        0%, 100% { transform: rotate(-6deg); }
        50% { transform: rotate(6deg); }
      }

      /* ---- TALKING / CHATTING: friendly gesturing arm + head nod ---- */
      @keyframes rigTalkArmR {
        0%, 100% { transform: rotate(-18deg); }
        50% { transform: rotate(-48deg); }
      }
      @keyframes rigTalkMouth {
        0%, 100% { transform: scaleY(0.45); }
        50% { transform: scaleY(1.15); }
      }

      /* ---- CELEBRATING: both arms raised high + happy jump ---- */
      @keyframes rigCelebrateBody {
        0%, 100% { transform: translateY(0px); }
        45% { transform: translateY(-7px); }
      }
      @keyframes rigCelebrateArmL {
        0%, 100% { transform: rotate(125deg); }
        50% { transform: rotate(148deg); }
      }
      @keyframes rigCelebrateArmR {
        0%, 100% { transform: rotate(-125deg); }
        50% { transform: rotate(-148deg); }
      }

      /* ---- BLINKING & ANTENNA SECONDARY MOTION ---- */
      @keyframes rigBlink {
        0%, 92%, 100% { transform: scaleY(1); }
        96% { transform: scaleY(0.12); }
      }
      @keyframes rigAntennaWiggle {
        0%, 100% { transform: rotate(-8deg); }
        50% { transform: rotate(8deg); }
      }
      @keyframes aiSparkFloat {
        0% { opacity: 0; transform: translateY(4px) scale(0.7); }
        40% { opacity: 1; transform: translateY(-6px) scale(1); }
        100% { opacity: 0; transform: translateY(-16px) scale(0.85); }
      }

      .rig-state-idle .rig-body { animation: rigIdleBody 2.6s ease-in-out infinite; }
      .rig-state-idle .rig-head { animation: rigIdleHead 4.2s ease-in-out infinite; }
      .rig-state-idle .rig-arm-l { animation: rigIdleArmL 2.6s ease-in-out infinite; }
      .rig-state-idle .rig-arm-r { animation: rigIdleArmR 2.6s ease-in-out infinite; }

      .rig-state-typing .rig-head { animation: rigTypeHead 0.55s ease-in-out infinite; }
      .rig-state-typing .rig-arm-l { animation: rigTypeArmL 0.28s ease-in-out infinite; }
      .rig-state-typing .rig-arm-r { animation: rigTypeArmR 0.28s ease-in-out infinite; }

      .rig-state-walking .rig-body { animation: rigWalkBody 0.34s ease-in-out infinite; }
      .rig-state-walking .rig-leg-l { animation: rigWalkLegL 0.34s ease-in-out infinite; }
      .rig-state-walking .rig-leg-r { animation: rigWalkLegR 0.34s ease-in-out infinite; }
      .rig-state-walking .rig-arm-l { animation: rigWalkArmL 0.34s ease-in-out infinite; }
      .rig-state-walking .rig-arm-r { animation: rigWalkArmR 0.34s ease-in-out infinite; }

      .rig-state-debating .rig-body { animation: rigDebateBody 0.52s ease-in-out infinite; }
      .rig-state-debating .rig-head { animation: rigDebateHead 0.42s ease-in-out infinite; }
      .rig-state-debating .rig-arm-l { animation: rigDebateArmL 0.42s ease-in-out infinite; }
      .rig-state-debating .rig-arm-r { animation: rigDebateArmR 0.36s ease-in-out infinite; }

      .rig-state-talking .rig-head { animation: rigIdleHead 1.6s ease-in-out infinite; }
      .rig-state-talking .rig-arm-r { animation: rigTalkArmR 0.7s ease-in-out infinite; }

      .rig-state-celebrating .rig-body { animation: rigCelebrateBody 0.55s ease-in-out infinite; }
      .rig-state-celebrating .rig-arm-l { animation: rigCelebrateArmL 0.55s ease-in-out infinite; }
      .rig-state-celebrating .rig-arm-r { animation: rigCelebrateArmR 0.55s ease-in-out infinite; }

      .rig-eyes-blink { transform-box: fill-box; transform-origin: center; animation: rigBlink 4.2s ease-in-out infinite; }
      .rig-mouth-talk { transform-box: fill-box; transform-origin: center; animation: rigTalkMouth 0.26s ease-in-out infinite; }
      .rig-antenna { transform-box: fill-box; transform-origin: bottom center; animation: rigAntennaWiggle 1.8s ease-in-out infinite; }
      .ai-spark-float { animation: aiSparkFloat 1.4s ease-out infinite; }
    `}</style>
  );
}

interface Rigged3DGameAgentProps {
  slug: string;
  animState: AgentAnimState;
  expression: AgentFacialExpression;
  facing?: "left" | "right";
  size?: number;
  staggerDelaySec?: number;
}

/**
 * 7-Bone Articulated 3D-Shaded Game Character with live facial expressions
 * (head, antenna, torso, left/right shoulders & arms, left/right hips & legs).
 */
export function Rigged3DGameAgent({
  slug,
  animState,
  expression,
  facing = "right",
  size = 54,
  staggerDelaySec = 0,
}: Rigged3DGameAgentProps) {
  const palette = getAgentPalette(slug);
  const uid = React.useId().replace(/:/g, "");

  return (
    <svg
      width={size}
      height={Math.round(size * 1.15)}
      viewBox="0 0 80 92"
      className={`rig-state-${animState} select-none overflow-visible`}
      style={{
        transform: facing === "left" ? "scaleX(-1)" : undefined,
        animationDelay: `${staggerDelaySec}s`,
      }}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`shell-${uid}`} cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="68%" stopColor="#e2e8f0" />
          <stop offset="100%" stopColor="#94a3b8" />
        </radialGradient>
        <linearGradient id={`suit-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={palette.primary} />
          <stop offset="100%" stopColor={palette.secondary} />
        </linearGradient>
        <linearGradient id={`visor-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#0f172a" />
          <stop offset="100%" stopColor="#1e293b" />
        </linearGradient>
      </defs>

      {/* Soft elliptical ground contact shadow */}
      <ellipse cx="40" cy="87" rx="18" ry="4.5" fill="rgba(15,23,42,0.34)" />

      {/* ROOT BODY BONE */}
      <g className="rig-body">
        {/* LEFT LEG BONE (pivots at hip 33,67) */}
        <g
          className="rig-leg-l"
          style={{ transformOrigin: "33px 67px" }}
        >
          <rect
            x="28"
            y="66"
            width="10"
            height="14"
            rx="5"
            fill={`url(#shell-${uid})`}
            stroke="#94a3b8"
            strokeWidth="0.7"
          />
          {/* Boot */}
          <rect
            x="26.5"
            y="77"
            width="13"
            height="8"
            rx="4"
            fill={`url(#suit-${uid})`}
          />
        </g>

        {/* RIGHT LEG BONE (pivots at hip 47,67) */}
        <g
          className="rig-leg-r"
          style={{ transformOrigin: "47px 67px" }}
        >
          <rect
            x="42"
            y="66"
            width="10"
            height="14"
            rx="5"
            fill={`url(#shell-${uid})`}
            stroke="#94a3b8"
            strokeWidth="0.7"
          />
          <rect
            x="40.5"
            y="77"
            width="13"
            height="8"
            rx="4"
            fill={`url(#suit-${uid})`}
          />
        </g>

        {/* LEFT ARM BONE (pivots at shoulder 24,49) */}
        <g
          className="rig-arm-l"
          style={{ transformOrigin: "24px 49px" }}
        >
          <rect
            x="16"
            y="47"
            width="9.5"
            height="19"
            rx="4.8"
            fill={`url(#shell-${uid})`}
            stroke="#94a3b8"
            strokeWidth="0.7"
          />
          <circle cx="20.7" cy="65" r="4.5" fill={`url(#suit-${uid})`} />
        </g>

        {/* TORSO BONE (glossy 3D armor + department chest core) */}
        <rect
          x="24"
          y="44"
          width="32"
          height="26"
          rx="11"
          fill={`url(#suit-${uid})`}
          stroke="rgba(255,255,255,0.65)"
          strokeWidth="1"
        />
        {/* Glossy white chest plate */}
        <rect
          x="28"
          y="47"
          width="24"
          height="14"
          rx="6"
          fill={`url(#shell-${uid})`}
        />
        {/* Glowing chest energy core */}
        <circle
          cx="40"
          cy="54"
          r="3.2"
          fill={palette.accent}
          stroke={palette.primary}
          strokeWidth="1.2"
        />

        {/* RIGHT ARM BONE (pivots at shoulder 56,49) */}
        <g
          className="rig-arm-r"
          style={{ transformOrigin: "56px 49px" }}
        >
          <rect
            x="54.5"
            y="47"
            width="9.5"
            height="19"
            rx="4.8"
            fill={`url(#shell-${uid})`}
            stroke="#94a3b8"
            strokeWidth="0.7"
          />
          <circle cx="59.3" cy="65" r="4.5" fill={`url(#suit-${uid})`} />
        </g>

        {/* HEAD BONE (pivots at neck 40,44) */}
        <g
          className="rig-head"
          style={{ transformOrigin: "40px 44px" }}
        >
          {/* Spring Antenna Bone */}
          <g className="rig-antenna">
            <line
              x1="40"
              y1="10"
              x2="40"
              y2="3.5"
              stroke={palette.secondary}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <circle cx="40" cy="3" r="3" fill={palette.primary} />
            <circle cx="39" cy="2" r="1" fill="#ffffff" />
          </g>

          {/* Headset Earcups */}
          <rect x="13" y="22" width="5" height="12" rx="2.5" fill={`url(#suit-${uid})`} />
          <rect x="62" y="22" width="5" height="12" rx="2.5" fill={`url(#suit-${uid})`} />

          {/* Glossy 3D Rounded Helmet Head */}
          <rect
            x="17"
            y="10"
            width="46"
            height="34"
            rx="15"
            fill={`url(#shell-${uid})`}
            stroke="#ffffff"
            strokeWidth="1.2"
          />
          {/* Specular helmet highlight */}
          <ellipse cx="32" cy="14" rx="10" ry="2.6" fill="#ffffff" fillOpacity="0.8" />

          {/* Dark Glossy Digital Visor */}
          <rect
            x="22"
            y="16"
            width="36"
            height="23"
            rx="9.5"
            fill={`url(#visor-${uid})`}
            stroke={palette.primary}
            strokeWidth="1.1"
          />

          {/* ==== 6 LIVE FACIAL EXPRESSIONS ON VISOR ==== */}
          {expression === "happy" && (
            <g className="rig-eyes-blink">
              <path
                d="M28 27 Q32 22 36 27"
                fill="none"
                stroke={palette.eyeColor}
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <path
                d="M44 27 Q48 22 52 27"
                fill="none"
                stroke={palette.eyeColor}
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <circle cx="27" cy="31" r="2" fill="#f472b6" fillOpacity="0.45" />
              <circle cx="53" cy="31" r="2" fill="#f472b6" fillOpacity="0.45" />
              <path
                d="M36 32 Q40 35.5 44 32"
                fill="none"
                stroke={palette.eyeColor}
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </g>
          )}

          {expression === "focused" && (
            <g>
              {/* Narrowed concentrated glowing visor eyes */}
              <rect x="27.5" y="23.5" width="9" height="4.5" rx="2" fill={palette.eyeColor} />
              <rect x="43.5" y="23.5" width="9" height="4.5" rx="2" fill={palette.eyeColor} />
              <line x1="27" y1="22.5" x2="37" y2="24" stroke="#ffffff" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="53" y1="22.5" x2="43" y2="24" stroke="#ffffff" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="36.5" y1="33" x2="43.5" y2="33" stroke={palette.eyeColor} strokeWidth="1.8" strokeLinecap="round" />
            </g>
          )}

          {expression === "thinking" && (
            <g>
              <circle cx="32" cy="25" r="3.4" fill={palette.eyeColor} />
              <circle cx="48" cy="24" r="3.4" fill={palette.eyeColor} />
              {/* Glancing pupils up-right */}
              <circle cx="33.2" cy="23.8" r="1.3" fill="#0f172a" />
              <circle cx="49.2" cy="22.8" r="1.3" fill="#0f172a" />
              {/* One raised eyebrow */}
              <path d="M44 19.5 Q48 17.5 52 19.5" fill="none" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" />
              <circle cx="42" cy="33" r="1.8" fill="none" stroke={palette.eyeColor} strokeWidth="1.6" />
            </g>
          )}

          {expression === "debating" && (
            <g>
              {/* Fierce angled debate eyebrows + fiery orange-red eyes + open arguing mouth */}
              <rect x="27.5" y="23.5" width="9" height="5" rx="2" fill="#fb7185" />
              <rect x="43.5" y="23.5" width="9" height="5" rx="2" fill="#fb7185" />
              <line x1="27" y1="21" x2="37" y2="24.5" stroke="#fde047" strokeWidth="2" strokeLinecap="round" />
              <line x1="53" y1="21" x2="43" y2="24.5" stroke="#fde047" strokeWidth="2" strokeLinecap="round" />
              <ellipse
                cx="40"
                cy="33.5"
                rx="4.2"
                ry="2.8"
                fill="#fb7185"
                className="rig-mouth-talk"
              />
            </g>
          )}

          {expression === "talking" && (
            <g className="rig-eyes-blink">
              <circle cx="32" cy="25" r="3.3" fill={palette.eyeColor} />
              <circle cx="48" cy="25" r="3.3" fill={palette.eyeColor} />
              <circle cx="33" cy="24" r="1.1" fill="#ffffff" />
              <circle cx="49" cy="24" r="1.1" fill="#ffffff" />
              <ellipse
                cx="40"
                cy="33"
                rx="3.6"
                ry="2.4"
                fill={palette.eyeColor}
                className="rig-mouth-talk"
              />
            </g>
          )}

          {expression === "celebrate" && (
            <g>
              {/* Starry sparkling happy eyes + big grin */}
              <path
                d="M32 21 L33.2 24 L36 25 L33.2 26 L32 29 L30.8 26 L28 25 L30.8 24 Z"
                fill="#fde047"
              />
              <path
                d="M48 21 L49.2 24 L52 25 L49.2 26 L48 29 L46.8 26 L44 25 L46.8 24 Z"
                fill="#fde047"
              />
              <path
                d="M34 31.5 Q40 37.5 46 31.5 Z"
                fill="#34d399"
              />
            </g>
          )}
        </g>
      </g>
    </svg>
  );
}
