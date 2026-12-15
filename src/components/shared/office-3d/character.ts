"use client";

import * as THREE from "three";
import type { AgentFacialExpression } from "../rigged-3d-agent";
import { paintHiResVisorExpression } from "./textures";

export interface Rigged3DCharacter {
  slug: string;
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  antenna: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  visorCanvas: HTMLCanvasElement;
  visorCtx: CanvasRenderingContext2D;
  visorTexture: THREE.CanvasTexture;
  lastExpression: AgentFacialExpression | null;
  lastBlink: boolean;
}

type HeadArchetype =
  | "round"
  | "wide-oval"
  | "cube-tv"
  | "tall-dome"
  | "angular-mech"
  | "cute-chibi";

type BodyArchetype = "commanding" | "slim" | "sturdy" | "chibi" | "standard";

interface CharacterDesignProfile {
  primaryHex: string;
  secondaryHex: string;
  shellHex: string;
  headType: HeadArchetype;
  bodyType: BodyArchetype;
  scale: number;
}

const CHARACTER_PROFILES: Record<string, CharacterDesignProfile> = {
  "marketing-director": {
    primaryHex: "#d97706",
    secondaryHex: "#1e293b",
    shellHex: "#fffbeb",
    headType: "tall-dome",
    bodyType: "commanding",
    scale: 1.12,
  },
  "market-researcher": {
    primaryHex: "#0284c7",
    secondaryHex: "#38bdf8",
    shellHex: "#f0f9ff",
    headType: "round",
    bodyType: "standard",
    scale: 1.0,
  },
  "trend-hunter": {
    primaryHex: "#0ea5e9",
    secondaryHex: "#facc15",
    shellHex: "#ffffff",
    headType: "wide-oval",
    bodyType: "slim",
    scale: 1.02,
  },
  "idea-generator": {
    primaryHex: "#38bdf8",
    secondaryHex: "#f59e0b",
    shellHex: "#fefce8",
    headType: "cute-chibi",
    bodyType: "chibi",
    scale: 0.96,
  },
  "content-writer": {
    primaryHex: "#7c3aed",
    secondaryHex: "#fbbf24",
    shellHex: "#faf5ff",
    headType: "round",
    bodyType: "standard",
    scale: 1.0,
  },
  copywriter: {
    primaryHex: "#9333ea",
    secondaryHex: "#ec4899",
    shellHex: "#ffffff",
    headType: "wide-oval",
    bodyType: "slim",
    scale: 1.0,
  },
  "video-creator": {
    primaryHex: "#6d28d9",
    secondaryHex: "#f43f5e",
    shellHex: "#f8fafc",
    headType: "cube-tv",
    bodyType: "standard",
    scale: 1.02,
  },
  "seo-specialist": {
    primaryHex: "#5b21b6",
    secondaryHex: "#10b981",
    shellHex: "#f5f3ff",
    headType: "tall-dome",
    bodyType: "slim",
    scale: 1.0,
  },
  "visual-designer": {
    primaryHex: "#db2777",
    secondaryHex: "#f59e0b",
    shellHex: "#fdf2f8",
    headType: "wide-oval",
    bodyType: "slim",
    scale: 1.0,
  },
  "thumbnail-designer": {
    primaryHex: "#e11d48",
    secondaryHex: "#38bdf8",
    shellHex: "#fff1f2",
    headType: "cube-tv",
    bodyType: "standard",
    scale: 1.02,
  },
  "content-critic": {
    primaryHex: "#e11d48",
    secondaryHex: "#1e293b",
    shellHex: "#fff1f2",
    headType: "angular-mech",
    bodyType: "sturdy",
    scale: 1.05,
  },
  "quality-assurance": {
    primaryHex: "#f43f5e",
    secondaryHex: "#10b981",
    shellHex: "#ffffff",
    headType: "round",
    bodyType: "sturdy",
    scale: 1.02,
  },
  "data-analyst": {
    primaryHex: "#4f46e5",
    secondaryHex: "#22d3ee",
    shellHex: "#eef2ff",
    headType: "wide-oval",
    bodyType: "standard",
    scale: 1.02,
  },
  "growth-optimizer": {
    primaryHex: "#6366f1",
    secondaryHex: "#f97316",
    shellHex: "#ffffff",
    headType: "tall-dome",
    bodyType: "slim",
    scale: 1.05,
  },
  "facebook-manager": {
    primaryHex: "#2563eb",
    secondaryHex: "#10b981",
    shellHex: "#eff6ff",
    headType: "round",
    bodyType: "standard",
    scale: 1.0,
  },
  "tiktok-manager": {
    primaryHex: "#ec4899",
    secondaryHex: "#06b6d4",
    shellHex: "#ffffff",
    headType: "cute-chibi",
    bodyType: "slim",
    scale: 0.98,
  },
  "website-manager": {
    primaryHex: "#059669",
    secondaryHex: "#38bdf8",
    shellHex: "#ecfdf5",
    headType: "cube-tv",
    bodyType: "sturdy",
    scale: 1.02,
  },
  "lead-generation": {
    primaryHex: "#0d9488",
    secondaryHex: "#ef4444",
    shellHex: "#f0fdfa",
    headType: "angular-mech",
    bodyType: "standard",
    scale: 1.02,
  },
  "sales-assistant": {
    primaryHex: "#14b8a6",
    secondaryHex: "#f59e0b",
    shellHex: "#ffffff",
    headType: "tall-dome",
    bodyType: "commanding",
    scale: 1.03,
  },
  "customer-care": {
    primaryHex: "#2dd4bf",
    secondaryHex: "#f472b6",
    shellHex: "#fdf2f8",
    headType: "cute-chibi",
    bodyType: "chibi",
    scale: 0.97,
  },
  "xianxia-fairy": {
    primaryHex: "#ec4899",
    secondaryHex: "#fbbf24",
    shellHex: "#fdf4ff",
    headType: "round",
    bodyType: "slim",
    scale: 1.03,
  },
};

const DEFAULT_PROFILE: CharacterDesignProfile = {
  primaryHex: "#0ea5e9",
  secondaryHex: "#6366f1",
  shellHex: "#ffffff",
  headType: "round",
  bodyType: "standard",
  scale: 1.0,
};

export function getAgentAccentHex(slug: string): string {
  return (CHARACTER_PROFILES[slug] ?? DEFAULT_PROFILE).primaryHex;
}

/**
 * Adds a signature, immediately recognizable 3D role accessory & outfit detail
 * based on each AI agent's exact name & specialty.
 */
function addRoleSignatureAccessories(
  slug: string,
  head: THREE.Group,
  body: THREE.Group,
  antenna: THREE.Group,
  secondaryMat: THREE.Material,
  darkMat: THREE.Material,
  glowMat: THREE.Material,
) {
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xd97706,
    emissiveIntensity: 0.4,
    metalness: 0.8,
    roughness: 0.2,
  });

  switch (slug) {
    case "marketing-director": {
      // Golden Royal Crown + Executive Red Tie + Cape
      const crown = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.22, 0.2, 6),
        goldMat,
      );
      crown.position.set(0, 0.84, 0);
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.38, 0.03, 10, 24),
        goldMat,
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.set(0, 0.98, 0);
      head.add(crown, halo);

      const tie = new THREE.Mesh(
        new THREE.ConeGeometry(0.09, 0.34, 4),
        new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 }),
      );
      tie.rotation.x = Math.PI;
      tie.position.set(0, 0.86, 0.36);
      const cape = new THREE.Mesh(
        new THREE.BoxGeometry(0.68, 0.72, 0.06),
        new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.65 }),
      );
      cape.position.set(0, 0.76, -0.34);
      cape.rotation.x = 0.14;
      body.add(tie, cape);
      break;
    }

    case "market-researcher": {
      // Oversized Detective Glasses + Radar Dish on Head
      const lensRingL = new THREE.Mesh(
        new THREE.TorusGeometry(0.14, 0.025, 8, 18),
        goldMat,
      );
      lensRingL.position.set(-0.18, 0.36, 0.48);
      const lensRingR = new THREE.Mesh(
        new THREE.TorusGeometry(0.14, 0.025, 8, 18),
        goldMat,
      );
      lensRingR.position.set(0.18, 0.36, 0.48);
      const bridge = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.03, 0.03),
        goldMat,
      );
      bridge.position.set(0, 0.36, 0.48);
      head.add(lensRingL, lensRingR, bridge);

      const dish = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
        secondaryMat,
      );
      dish.rotation.x = Math.PI * 0.72;
      dish.position.set(0, 0.28, 0);
      antenna.add(dish);
      break;
    }

    case "trend-hunter": {
      // Sporty Cap Visor + Twin Lightning Antennas
      const capDome = new THREE.Mesh(
        new THREE.SphereGeometry(0.5, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.48),
        secondaryMat,
      );
      capDome.position.set(0, 0.42, 0);
      const capBrim = new THREE.Mesh(
        new THREE.BoxGeometry(0.62, 0.06, 0.36),
        darkMat,
      );
      capBrim.position.set(0, 0.56, -0.44); // cool backward cap!
      head.add(capDome, capBrim);

      const bolt = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 0),
        new THREE.MeshStandardMaterial({
          color: 0xfacc15,
          emissive: 0xfacc15,
          emissiveIntensity: 1.0,
        }),
      );
      bolt.scale.set(0.5, 1.8, 0.5);
      bolt.position.set(0, 0.32, 0);
      antenna.add(bolt);
      break;
    }

    case "idea-generator": {
      // Giant Glowing 3D Lightbulb Directly on Top of Head!
      const bulbBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.14, 12),
        darkMat,
      );
      bulbBase.position.set(0, 0.1, 0);
      const bulbGlass = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 16, 16),
        new THREE.MeshStandardMaterial({
          color: 0xfef08a,
          emissive: 0xfacc15,
          emissiveIntensity: 1.35,
          roughness: 0.1,
        }),
      );
      bulbGlass.position.set(0, 0.34, 0);
      antenna.add(bulbBase, bulbGlass);
      break;
    }

    case "content-writer": {
      // French Artist Beret + Giant Golden Quill Pen on Back
      const beret = new THREE.Mesh(
        new THREE.CylinderGeometry(0.46, 0.34, 0.14, 18),
        new THREE.MeshStandardMaterial({ color: 0x4c1d95, roughness: 0.7 }),
      );
      beret.position.set(0.08, 0.74, -0.02);
      beret.rotation.z = -0.22;
      const beretStem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8),
        goldMat,
      );
      beretStem.position.set(0.1, 0.84, -0.02);
      head.add(beret, beretStem);

      const quill = new THREE.Mesh(
        new THREE.ConeGeometry(0.11, 0.95, 8),
        goldMat,
      );
      quill.position.set(0.18, 1.05, -0.34);
      quill.rotation.z = -0.45;
      body.add(quill);
      break;
    }

    case "copywriter": {
      // Sleek Neon Shades + Shoulder Megaphone
      const shades = new THREE.Mesh(
        new THREE.BoxGeometry(0.84, 0.15, 0.12),
        new THREE.MeshStandardMaterial({
          color: 0xec4899,
          emissive: 0xec4899,
          emissiveIntensity: 0.55,
          transparent: true,
          opacity: 0.72,
        }),
      );
      shades.position.set(0, 0.42, 0.46);
      head.add(shades);

      const megaphone = new THREE.Mesh(
        new THREE.ConeGeometry(0.18, 0.36, 12),
        secondaryMat,
      );
      megaphone.rotation.x = Math.PI / 2;
      megaphone.position.set(0.42, 1.24, 0.12);
      body.add(megaphone);
      break;
    }

    case "video-creator": {
      // Studio Headphones + Cinema Camera Lens on Head
      const arch = new THREE.Mesh(
        new THREE.TorusGeometry(0.52, 0.05, 10, 24, Math.PI),
        darkMat,
      );
      arch.position.set(0, 0.38, 0);
      const lensBarrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.18, 0.26, 16),
        darkMat,
      );
      lensBarrel.rotation.x = Math.PI / 2;
      lensBarrel.position.set(0.32, 0.72, 0.18);
      const recLight = new THREE.Mesh(
        new THREE.SphereGeometry(0.06, 10, 10),
        new THREE.MeshStandardMaterial({
          color: 0xef4444,
          emissive: 0xef4444,
          emissiveIntensity: 1.5,
        }),
      );
      recLight.position.set(0.44, 0.78, 0.24);
      head.add(arch, lensBarrel, recLight);
      break;
    }

    case "seo-specialist": {
      // Tech Wizard Hat + Orbiting Search Ring
      const brim = new THREE.Mesh(
        new THREE.CylinderGeometry(0.62, 0.62, 0.05, 20),
        darkMat,
      );
      brim.position.set(0, 0.74, 0);
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.38, 0.62, 16),
        new THREE.MeshStandardMaterial({ color: 0x4c1d95, roughness: 0.4 }),
      );
      cone.position.set(0, 1.05, 0);
      const hatBand = new THREE.Mesh(
        new THREE.TorusGeometry(0.37, 0.04, 8, 20),
        glowMat,
      );
      hatBand.rotation.x = Math.PI / 2;
      hatBand.position.set(0, 0.78, 0);
      head.add(brim, cone, hatBand);
      break;
    }

    case "content-critic": {
      // Bold Red-Team Armored Samurai Horns + Shoulder Pauldrons
      const hornL = new THREE.Mesh(
        new THREE.ConeGeometry(0.09, 0.44, 6),
        goldMat,
      );
      hornL.position.set(-0.28, 0.82, 0.14);
      hornL.rotation.z = 0.45;
      const hornR = new THREE.Mesh(
        new THREE.ConeGeometry(0.09, 0.44, 6),
        goldMat,
      );
      hornR.position.set(0.28, 0.82, 0.14);
      hornR.rotation.z = -0.45;
      head.add(hornL, hornR);

      const shield = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 0),
        new THREE.MeshStandardMaterial({
          color: 0xf43f5e,
          emissive: 0xf43f5e,
          emissiveIntensity: 1.2,
        }),
      );
      shield.position.set(0, 0.72, 0.36);
      head.add(shield);
      break;
    }

    case "quality-assurance": {
      // Precision Safety Hard-Hat + Emerald Verified Shield Crest
      const helmet = new THREE.Mesh(
        new THREE.SphereGeometry(0.54, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
        new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.25 }),
      );
      helmet.position.set(0, 0.44, 0);
      const visorLip = new THREE.Mesh(
        new THREE.BoxGeometry(0.68, 0.06, 0.22),
        new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3 }),
      );
      visorLip.position.set(0, 0.56, 0.42);
      const badge = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.22, 0.08),
        new THREE.MeshStandardMaterial({
          color: 0x10b981,
          emissive: 0x10b981,
          emissiveIntensity: 0.9,
        }),
      );
      badge.rotation.z = Math.PI / 4;
      badge.position.set(0, 0.74, 0.36);
      head.add(helmet, visorLip, badge);
      break;
    }

    case "data-analyst": {
      // Twin Glowing Data-Bar Chart Spires on Head
      const heights = [0.22, 0.38, 0.3];
      heights.forEach((h, i) => {
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(0.09, h, 0.09),
          i === 1 ? glowMat : secondaryMat,
        );
        bar.position.set((i - 1) * 0.16, 0.72 + h / 2, 0);
        head.add(bar);
      });
      break;
    }

    case "growth-optimizer": {
      // Rocket Fin Helmet Crest + Twin Jet Thrusters on Back
      const fin = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.42, 0.48),
        secondaryMat,
      );
      fin.position.set(0, 0.84, -0.05);
      head.add(fin);

      for (const tx of [-0.15, 0.15]) {
        const thruster = new THREE.Mesh(
          new THREE.CylinderGeometry(0.09, 0.12, 0.42, 12),
          darkMat,
        );
        thruster.position.set(tx, 0.86, -0.34);
        const flame = new THREE.Mesh(
          new THREE.ConeGeometry(0.09, 0.22, 10),
          new THREE.MeshStandardMaterial({
            color: 0xf97316,
            emissive: 0xf97316,
            emissiveIntensity: 1.4,
          }),
        );
        flame.rotation.x = Math.PI;
        flame.position.set(tx, 0.56, -0.34);
        body.add(thruster, flame);
      }
      break;
    }

    case "facebook-manager": {
      // Social Cat-Ear Streaming Headphones
      const arch = new THREE.Mesh(
        new THREE.TorusGeometry(0.51, 0.045, 10, 24, Math.PI),
        darkMat,
      );
      arch.position.set(0, 0.38, 0);
      const catL = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.22, 4), glowMat);
      catL.position.set(-0.34, 0.84, 0);
      catL.rotation.z = 0.28;
      const catR = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.22, 4), glowMat);
      catR.position.set(0.34, 0.84, 0);
      catR.rotation.z = -0.28;
      head.add(arch, catL, catR);
      break;
    }

    case "tiktok-manager": {
      // Cozy Streetwear Beanie + Glowing Ring-Light Halo Behind Head!
      const beanie = new THREE.Mesh(
        new THREE.SphereGeometry(0.5, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
        darkMat,
      );
      beanie.position.set(0, 0.44, 0);
      const pom = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 12), secondaryMat);
      pom.position.set(0, 0.96, 0);
      const ringLight = new THREE.Mesh(
        new THREE.TorusGeometry(0.58, 0.035, 10, 28),
        new THREE.MeshStandardMaterial({
          color: 0x22d3ee,
          emissive: 0xec4899,
          emissiveIntensity: 1.1,
        }),
      );
      ringLight.position.set(0, 0.42, -0.42);
      head.add(beanie, pom, ringLight);
      break;
    }

    case "website-manager": {
      // Dual Retro TV Rabbit-Ear Antennas + Glowing Wireframe Globe
      const ear1 = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.42, 8), darkMat);
      ear1.position.set(-0.22, 0.86, 0);
      ear1.rotation.z = 0.4;
      const ear2 = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.42, 8), darkMat);
      ear2.position.set(0.22, 0.86, 0);
      ear2.rotation.z = -0.4;
      const globe = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.15, 1),
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x10b981,
          emissiveIntensity: 0.7,
          wireframe: true,
        }),
      );
      globe.position.set(0, 0.3, 0);
      head.add(ear1, ear2);
      antenna.add(globe);
      break;
    }

    case "lead-generation": {
      // Iconic Red/Silver U-Shaped Magnet Crest on Head (Attracting Leads!)
      const magArch = new THREE.Mesh(
        new THREE.TorusGeometry(0.2, 0.065, 10, 20, Math.PI),
        new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.3 }),
      );
      magArch.position.set(0, 0.84, 0);
      const tipMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.8,
        roughness: 0.2,
      });
      const tipL = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.12, 0.13), tipMat);
      tipL.position.set(-0.2, 0.78, 0);
      const tipR = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.12, 0.13), tipMat);
      tipR.position.set(0.2, 0.78, 0);
      head.add(magArch, tipL, tipR);
      break;
    }

    case "sales-assistant": {
      // Executive Golden Bowtie + Customer Sales Headset Mic
      const bowL = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.16, 4), goldMat);
      bowL.rotation.z = -Math.PI / 2;
      bowL.position.set(-0.08, 1.08, 0.35);
      const bowR = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.16, 4), goldMat);
      bowR.rotation.z = Math.PI / 2;
      bowR.position.set(0.08, 1.08, 0.35);
      body.add(bowL, bowR);

      const micBoom = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.38), darkMat);
      micBoom.position.set(0.46, 0.24, 0.24);
      micBoom.rotation.y = -0.45;
      const micTip = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), goldMat);
      micTip.position.set(0.35, 0.23, 0.42);
      head.add(micBoom, micTip);
      break;
    }

    case "customer-care": {
      // Floating Glowing Pink Heart Emblem + Cozy Support Halo
      const heartMat = new THREE.MeshStandardMaterial({
        color: 0xf472b6,
        emissive: 0xec4899,
        emissiveIntensity: 1.0,
        roughness: 0.2,
      });
      const hL = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 12), heartMat);
      hL.position.set(-0.08, 0.3, 0);
      const hR = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 12), heartMat);
      hR.position.set(0.08, 0.3, 0);
      const hBot = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.22, 10), heartMat);
      hBot.rotation.x = Math.PI;
      hBot.position.set(0, 0.18, 0);
      antenna.add(hL, hR, hBot);
      break;
    }

    default:
      break;
  }
}

function createXianxiaBeauty3DCharacter(slug: string): Rigged3DCharacter {
  const root = new THREE.Group();
  root.scale.setScalar(1.03);

  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xffdfc4,
    roughness: 0.38,
    metalness: 0.02,
  });
  const blushMat = new THREE.MeshStandardMaterial({
    color: 0xfda4af,
    transparent: true,
    opacity: 0.55,
    roughness: 0.5,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.28,
    metalness: 0.2,
  });
  const silkWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xfdf4ff,
    roughness: 0.35,
    metalness: 0.08,
  });
  const jadeMat = new THREE.MeshStandardMaterial({
    color: 0x2dd4bf,
    emissive: 0x0d9488,
    emissiveIntensity: 0.28,
    roughness: 0.25,
    metalness: 0.25,
  });
  const roseSilkMat = new THREE.MeshStandardMaterial({
    color: 0xf9a8d4,
    emissive: 0xec4899,
    emissiveIntensity: 0.2,
    transparent: true,
    opacity: 0.88,
    roughness: 0.3,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xd97706,
    emissiveIntensity: 0.35,
    metalness: 0.82,
    roughness: 0.2,
  });

  // Soft Lotus Shadow Ring on floor
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.56, 24),
    new THREE.MeshBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.24,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  root.add(shadow);

  // Subtle legs hidden under long flowing Xianxia skirt (kept for walk-cycle compatibility)
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.14, 0.44, 0);
  const footL = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.1, 0.22),
    silkWhiteMat,
  );
  footL.position.set(0, -0.38, 0.04);
  leftLeg.add(footL);
  root.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.14, 0.44, 0);
  const footR = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.1, 0.22),
    silkWhiteMat,
  );
  footR.position.set(0, -0.38, 0.04);
  rightLeg.add(footR);
  root.add(rightLeg);

  const body = new THREE.Group();
  root.add(body);

  // Long Flowing Multi-Layered Xianxia Tiên Y Skirt
  const innerSkirt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.48, 0.82, 22),
    silkWhiteMat,
  );
  innerSkirt.position.y = 0.45;
  innerSkirt.castShadow = true;
  const outerSkirt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.54, 0.72, 22, 1, true),
    roseSilkMat,
  );
  outerSkirt.position.y = 0.42;
  body.add(innerSkirt, outerSkirt);

  // Slender Bodice & Crossed Hanfu Collar (Giao Lĩnh)
  const bodice = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.21, 0.52, 18),
    silkWhiteMat,
  );
  bodice.scale.set(1.04, 1, 0.78);
  bodice.position.y = 1.08;
  bodice.castShadow = true;
  const sash = new THREE.Mesh(
    new THREE.CylinderGeometry(0.23, 0.23, 0.1, 18),
    jadeMat,
  );
  sash.scale.set(1.06, 1, 0.82);
  sash.position.y = 0.86;
  const jadePendant = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.075, 0),
    jadeMat,
  );
  jadePendant.position.set(0.08, 0.76, 0.22);
  const goldCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.21, 0.025, 10, 20),
    goldMat,
  );
  goldCollar.rotation.x = Math.PI / 2;
  goldCollar.position.y = 1.32;
  body.add(bodice, sash, jadePendant, goldCollar);

  // Floating Celestial Silk Ribbon (Phi Thiên Lăng) arching behind shoulders
  const celestialRibbon = new THREE.Mesh(
    new THREE.TorusGeometry(0.58, 0.032, 10, 32, Math.PI * 1.45),
    roseSilkMat,
  );
  celestialRibbon.position.set(0, 1.32, -0.18);
  celestialRibbon.rotation.z = -Math.PI * 0.22;
  celestialRibbon.rotation.x = 0.28;
  body.add(celestialRibbon);

  // Graceful Arms + Wide Fairy Sleeves (Tay Áo Tiên Nữ)
  const makeFairyArm = (side: -1 | 1) => {
    const armGroup = new THREE.Group();
    armGroup.position.set(side * 0.3, 1.28, 0);
    const sleeve = new THREE.Mesh(
      new THREE.ConeGeometry(0.16, 0.44, 14),
      silkWhiteMat,
    );
    sleeve.position.y = -0.22;
    sleeve.castShadow = true;
    const sleeveTrim = new THREE.Mesh(
      new THREE.TorusGeometry(0.14, 0.018, 8, 16),
      jadeMat,
    );
    sleeveTrim.rotation.x = Math.PI / 2;
    sleeveTrim.position.y = -0.43;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 12), skinMat);
    hand.position.y = -0.46;
    armGroup.add(sleeve, sleeveTrim, hand);
    return armGroup;
  };
  const leftArm = makeFairyArm(-1);
  const rightArm = makeFairyArm(1);
  body.add(leftArm, rightArm);

  // Head & Sculpted Beauty Face
  const head = new THREE.Group();
  head.position.set(0, 1.4, 0);

  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.11, 0.14, 12),
    skinMat,
  );
  neck.position.y = 0.02;

  const face = new THREE.Mesh(new THREE.SphereGeometry(0.34, 24, 20), skinMat);
  face.scale.set(0.96, 1.06, 0.92);
  face.position.y = 0.34;
  face.castShadow = true;
  head.add(neck, face);

  // Expressive Almond Eyes + Catchlights + Rosy Cheeks + Rose Lips + Forehead Hoa Điền
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15 });
  const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const ex of [-0.115, 0.115]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 12), eyeMat);
    eye.scale.set(1.15, 0.85, 0.6);
    eye.position.set(ex, 0.35, 0.295);
    const sparkle = new THREE.Mesh(
      new THREE.SphereGeometry(0.016, 8, 8),
      whiteMat,
    );
    sparkle.position.set(ex + 0.016, 0.365, 0.322);
    const cheek = new THREE.Mesh(new THREE.CircleGeometry(0.055, 12), blushMat);
    cheek.position.set(ex * 1.45, 0.26, 0.295);
    head.add(eye, sparkle, cheek);
  }

  const lips = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.018, 0.048, 6, 8),
    new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.3 }),
  );
  lips.rotation.z = Math.PI / 2;
  lips.position.set(0, 0.2, 0.305);

  const hoaDien = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.028, 0),
    new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0xf43f5e,
      emissiveIntensity: 0.65,
    }),
  );
  hoaDien.position.set(0, 0.45, 0.312);
  head.add(lips, hoaDien);

  // Long Jet-Black Xianxia Hair + High Fairy Bun + Twin Golden Phoenix Hairpins
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.36, 22, 18, 0, Math.PI * 2, 0, Math.PI * 0.62),
    hairMat,
  );
  hairCap.scale.set(1.0, 1.05, 0.98);
  hairCap.position.set(0, 0.37, -0.02);
  hairCap.rotation.x = -0.18;

  const backHair = new THREE.Mesh(
    new THREE.CylinderGeometry(0.3, 0.38, 0.92, 16),
    hairMat,
  );
  backHair.scale.set(1.05, 1, 0.45);
  backHair.position.set(0, 0.02, -0.22);

  for (const sx of [-0.28, 0.28]) {
    const sideLock = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.06, 0.42, 6, 10),
      hairMat,
    );
    sideLock.position.set(sx, 0.14, 0.1);
    head.add(sideLock);
  }

  const fairyBun = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 14), hairMat);
  fairyBun.position.set(0, 0.72, -0.04);
  const crownTiara = new THREE.Mesh(
    new THREE.TorusGeometry(0.16, 0.026, 8, 18),
    goldMat,
  );
  crownTiara.rotation.x = Math.PI / 2;
  crownTiara.position.set(0, 0.66, -0.02);

  for (const px of [-1, 1]) {
    const hairpin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.42, 8),
      goldMat,
    );
    hairpin.rotation.z = px * 0.75;
    hairpin.position.set(px * 0.14, 0.74, -0.03);
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 10), jadeMat);
    bead.position.set(px * 0.28, 0.84, -0.03);
    head.add(hairpin, bead);
  }
  head.add(hairCap, backHair, fairyBun, crownTiara);

  // Orbiting Jade Lotus Spirit Orb on `antenna` pivot (gently sways in render loop)
  const antenna = new THREE.Group();
  antenna.position.set(0.48, 0.56, 0.12);
  const lotusCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), jadeMat);
  const lotusRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.15, 0.015, 8, 20),
    goldMat,
  );
  lotusRing.rotation.x = Math.PI / 3;
  antenna.add(lotusCore, lotusRing);
  head.add(antenna);

  body.add(head);

  const visorCanvas = document.createElement("canvas");
  visorCanvas.width = 64;
  visorCanvas.height = 32;
  const visorCtx = visorCanvas.getContext("2d")!;
  const visorTexture = new THREE.CanvasTexture(visorCanvas);

  return {
    slug,
    root,
    body,
    head,
    antenna,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    visorCanvas,
    visorCtx,
    visorTexture,
    lastExpression: "happy",
    lastBlink: false,
  };
}

/**
 * Builds a unique, role-themed Pixar / Astro-Bot style 7-bone articulated 3D AI character!
 * Every single one of the 18 AI agents has its own head geometry, body proportions,
 * dual-tone color palette, and signature 3D role accessory based on its name & specialty.
 */
export function createPixar3DCharacter(slug: string): Rigged3DCharacter {
  if (slug === "xianxia-fairy") {
    return createXianxiaBeauty3DCharacter(slug);
  }
  const profile = CHARACTER_PROFILES[slug] ?? DEFAULT_PROFILE;
  const primaryColor = new THREE.Color(profile.primaryHex);
  const secondaryColor = new THREE.Color(profile.secondaryHex);

  const shellMat = new THREE.MeshStandardMaterial({
    color: profile.shellHex,
    roughness: 0.22,
    metalness: 0.1,
  });
  const suitMat = new THREE.MeshStandardMaterial({
    color: primaryColor,
    roughness: 0.32,
    metalness: 0.18,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: secondaryColor,
    roughness: 0.32,
    metalness: 0.22,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.28,
    metalness: 0.45,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: primaryColor,
    emissive: primaryColor,
    emissiveIntensity: 0.95,
    roughness: 0.15,
  });

  const root = new THREE.Group();
  root.scale.setScalar(profile.scale);

  // Soft ground contact shadow disc
  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.46, 20),
    new THREE.MeshBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    }),
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.04;
  root.add(shadowDisc);

  const body = new THREE.Group();
  root.add(body);

  // Body proportions based on BodyArchetype
  const torsoRadiusTop =
    profile.bodyType === "commanding" || profile.bodyType === "sturdy"
      ? 0.38
      : profile.bodyType === "slim"
        ? 0.27
        : profile.bodyType === "chibi"
          ? 0.34
          : 0.32;
  const torsoRadiusBot =
    profile.bodyType === "chibi"
      ? 0.42
      : profile.bodyType === "slim"
        ? 0.31
        : 0.36;
  const torsoH =
    profile.bodyType === "commanding"
      ? 0.68
      : profile.bodyType === "chibi"
        ? 0.52
        : 0.62;
  const armOffsetX = torsoRadiusTop + 0.11;

  // LEFT & RIGHT ARTICULATED LEGS
  const legGeo = new THREE.CapsuleGeometry(0.11, 0.24, 8, 12);
  const bootGeo = new THREE.SphereGeometry(0.15, 14, 10);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.19, 0.52, 0);
  const legL = new THREE.Mesh(legGeo, shellMat);
  legL.position.y = -0.2;
  legL.castShadow = true;
  const bootL = new THREE.Mesh(bootGeo, suitMat);
  bootL.scale.set(0.95, 0.65, 1.35);
  bootL.position.set(0, -0.42, 0.05);
  bootL.castShadow = true;
  leftLeg.add(legL, bootL);
  body.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.19, 0.52, 0);
  const legR = new THREE.Mesh(legGeo, shellMat);
  legR.position.y = -0.2;
  legR.castShadow = true;
  const bootR = new THREE.Mesh(bootGeo, suitMat);
  bootR.scale.set(0.95, 0.65, 1.35);
  bootR.position.set(0, -0.42, 0.05);
  bootR.castShadow = true;
  rightLeg.add(legR, bootR);
  body.add(rightLeg);

  // SCULPTED TORSO
  const torsoMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(torsoRadiusTop, torsoRadiusBot, torsoH, 20),
    suitMat,
  );
  torsoMesh.scale.set(1.08, 1, 0.78);
  torsoMesh.position.y = 0.52 + torsoH / 2;
  torsoMesh.castShadow = true;
  body.add(torsoMesh);

  const chestShell = new THREE.Mesh(
    new THREE.SphereGeometry(torsoRadiusTop * 0.92, 16, 14),
    shellMat,
  );
  chestShell.scale.set(1.02, 0.88, 0.76);
  chestShell.position.set(0, 0.56 + torsoH / 2, 0.08);
  body.add(chestShell);

  // Glowing Chest Core Emblem
  const coreRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.1, 0.024, 10, 20),
    secondaryMat,
  );
  coreRing.position.set(0, 0.58 + torsoH / 2, 0.31);
  const coreGem = new THREE.Mesh(new THREE.CircleGeometry(0.085, 16), glowMat);
  coreGem.position.set(0, 0.58 + torsoH / 2, 0.315);
  body.add(coreRing, coreGem);

  // Collar Ring
  const collarY = 0.52 + torsoH;
  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.24, 0.05, 10, 20),
    secondaryMat,
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.y = collarY;
  body.add(collar);

  // LEFT & RIGHT ARTICULATED ARMS
  const armGeo = new THREE.CapsuleGeometry(0.095, 0.28, 8, 12);
  const shoulderGeo = new THREE.SphereGeometry(
    profile.bodyType === "commanding" || profile.bodyType === "sturdy"
      ? 0.145
      : 0.12,
    12,
    12,
  );
  const handGeo = new THREE.SphereGeometry(0.115, 12, 12);

  const leftArm = new THREE.Group();
  leftArm.position.set(-armOffsetX, collarY - 0.08, 0);
  const shL = new THREE.Mesh(shoulderGeo, secondaryMat);
  const armL = new THREE.Mesh(armGeo, shellMat);
  armL.position.y = -0.21;
  armL.castShadow = true;
  const handL = new THREE.Mesh(handGeo, suitMat);
  handL.position.y = -0.42;
  leftArm.add(shL, armL, handL);
  body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(armOffsetX, collarY - 0.08, 0);
  const shR = new THREE.Mesh(shoulderGeo, secondaryMat);
  const armR = new THREE.Mesh(armGeo, shellMat);
  armR.position.y = -0.21;
  armR.castShadow = true;
  const handR = new THREE.Mesh(handGeo, suitMat);
  handR.position.y = -0.42;
  rightArm.add(shR, armR, handR);
  body.add(rightArm);

  // DISTINCT HEAD ARCHETYPE GEOMETRY
  const head = new THREE.Group();
  head.position.set(0, collarY + 0.08, 0);

  let cranium: THREE.Mesh;
  if (profile.headType === "cube-tv") {
    // Retro cute TV / Monitor head (Website Manager & Video Creator!)
    cranium = new THREE.Mesh(
      new THREE.BoxGeometry(0.96, 0.72, 0.72),
      shellMat,
    );
    cranium.position.y = 0.38;
  } else if (profile.headType === "angular-mech") {
    // Sleek faceted mecha head (Content Critic & Lead Gen!)
    cranium = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.52, 0.7, 8),
      shellMat,
    );
    cranium.scale.set(1.08, 1, 0.92);
    cranium.position.y = 0.37;
  } else if (profile.headType === "wide-oval") {
    // Wide sporty visor pod head (Trend Hunter, Copywriter, Data Analyst!)
    cranium = new THREE.Mesh(
      new THREE.SphereGeometry(0.47, 24, 18),
      shellMat,
    );
    cranium.scale.set(1.26, 0.8, 0.88);
    cranium.position.y = 0.36;
  } else if (profile.headType === "tall-dome") {
    // Sleek executive tall helmet (Director, SEO, Growth, Sales!)
    cranium = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.42, 0.16, 12, 20),
      shellMat,
    );
    cranium.scale.set(1.08, 1, 0.95);
    cranium.position.y = 0.42;
  } else if (profile.headType === "cute-chibi") {
    // Extra-big adorable chibi head (Idea Generator, TikTok, Customer Care!)
    cranium = new THREE.Mesh(
      new THREE.SphereGeometry(0.54, 24, 18),
      shellMat,
    );
    cranium.scale.set(1.14, 0.92, 0.96);
    cranium.position.y = 0.4;
  } else {
    // Classic smooth Astro-Bot rounded head
    cranium = new THREE.Mesh(
      new THREE.SphereGeometry(0.48, 24, 18),
      shellMat,
    );
    cranium.scale.set(1.12, 0.86, 0.94);
    cranium.position.y = 0.36;
  }
  cranium.castShadow = true;
  head.add(cranium);

  // Glossy Dark Visor Frame + Glowing Rim
  const visorZ = profile.headType === "cute-chibi" ? 0.38 : 0.33;
  const visorBezel = new THREE.Mesh(
    new THREE.BoxGeometry(0.82, 0.46, 0.22),
    darkTrimMat,
  );
  visorBezel.position.set(0, 0.36, visorZ);
  const visorRim = new THREE.Mesh(
    new THREE.BoxGeometry(0.85, 0.49, 0.14),
    glowMat,
  );
  visorRim.position.set(0, 0.36, visorZ - 0.02);
  head.add(visorBezel, visorRim);

  // Hi-Res 256x128 Dynamic OLED Facial Expression Plane
  const visorCanvas = document.createElement("canvas");
  visorCanvas.width = 256;
  visorCanvas.height = 128;
  const visorCtx = visorCanvas.getContext("2d")!;
  paintHiResVisorExpression(visorCtx, "happy", false);
  const visorTexture = new THREE.CanvasTexture(visorCanvas);
  visorTexture.colorSpace = THREE.SRGBColorSpace;

  const visorMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.74, 0.38),
    new THREE.MeshBasicMaterial({ map: visorTexture }),
  );
  visorMesh.position.set(0, 0.36, visorZ + 0.115);
  head.add(visorMesh);

  // Ear-Pods
  const earX = profile.headType === "wide-oval" ? 0.58 : 0.52;
  const earGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.1, 16);
  earGeo.rotateZ(Math.PI / 2);
  const earL = new THREE.Mesh(earGeo, suitMat);
  earL.position.set(-earX, 0.36, 0);
  const earR = new THREE.Mesh(earGeo, suitMat);
  earR.position.set(earX, 0.36, 0);
  head.add(earL, earR);

  // SPRING ANTENNA PIVOT
  const antenna = new THREE.Group();
  antenna.position.set(0, 0.76, -0.04);
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.028, 0.2, 10),
    darkTrimMat,
  );
  stem.position.y = 0.1;
  antenna.add(stem);

  // Add default orb only if role doesn't replace antenna top with custom prop
  const hasCustomAntennaTop = [
    "market-researcher",
    "trend-hunter",
    "idea-generator",
    "website-manager",
    "customer-care",
  ].includes(slug);
  if (!hasCustomAntennaTop) {
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 12), glowMat);
    orb.position.y = 0.23;
    antenna.add(orb);
  }
  head.add(antenna);

  // Attach Signature Role Accessories!
  addRoleSignatureAccessories(
    slug,
    head,
    body,
    antenna,
    secondaryMat,
    darkTrimMat,
    glowMat,
  );

  body.add(head);

  return {
    slug,
    root,
    body,
    head,
    antenna,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    visorCanvas,
    visorCtx,
    visorTexture,
    lastExpression: "happy",
    lastBlink: false,
  };
}
