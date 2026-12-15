"use client";

import * as THREE from "three";
import {
  createMonitorScreenTexture,
  createSignboardTexture,
  createWhiteboardTexture,
} from "./textures";

/**
 * Architectural 3D wall with top trim cap & baseboard so walls look crisp like a real 3D diorama game.
 */
export function addArchitecturalWall(
  scene: THREE.Scene,
  wallMat: THREE.Material,
  capMat: THREE.Material,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  doorCenter: number | null,
  doorWidth: number,
  wallHeight = 2.45,
  thickness = 0.26,
) {
  const isHorizontal = Math.abs(z1 - z2) < 0.01;

  const addSegment = (cx: number, cz: number, w: number, d: number) => {
    if (w <= 0.05 || d <= 0.05) return;

    // Main wall body
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, wallHeight, d),
      wallMat,
    );
    mesh.position.set(cx, wallHeight / 2, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);

    // Architectural top cap trim (makes diorama walls pop!)
    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.04, 0.09, d + 0.04),
      capMat,
    );
    cap.position.set(cx, wallHeight + 0.045, cz);
    scene.add(cap);

    // Subtle dark baseboard at bottom
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.03, 0.14, d + 0.03),
      capMat,
    );
    base.position.set(cx, 0.07, cz);
    scene.add(base);
  };

  if (isHorizontal) {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    if (doorCenter === null) {
      addSegment((minX + maxX) / 2, z1, maxX - minX, thickness);
    } else {
      const dLeft = doorCenter - doorWidth / 2;
      const dRight = doorCenter + doorWidth / 2;
      addSegment((minX + dLeft) / 2, z1, dLeft - minX, thickness);
      addSegment((dRight + maxX) / 2, z1, maxX - dRight, thickness);
    }
  } else {
    const minZ = Math.min(z1, z2);
    const maxZ = Math.max(z1, z2);
    if (doorCenter === null) {
      addSegment(x1, (minZ + maxZ) / 2, thickness, maxZ - minZ);
    } else {
      const dTop = doorCenter - doorWidth / 2;
      const dBot = doorCenter + doorWidth / 2;
      addSegment(x1, (minZ + dTop) / 2, thickness, dTop - minZ);
      addSegment(x1, (dBot + maxZ) / 2, thickness, maxZ - dBot);
    }
  }
}

/**
 * Aluminum-framed glass wall for the central Conference Room.
 */
export function addGlassFramedWall(
  scene: THREE.Scene,
  glassMat: THREE.Material,
  frameMat: THREE.Material,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  doorCenter: number | null,
  doorWidth: number,
  wallHeight = 2.25,
) {
  const isHorizontal = Math.abs(z1 - z2) < 0.01;

  const addPane = (cx: number, cz: number, w: number, d: number) => {
    if (w <= 0.1 || d <= 0.1) return;

    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(w, wallHeight - 0.18, d),
      glassMat,
    );
    glass.position.set(cx, wallHeight / 2, cz);
    scene.add(glass);

    // Top & bottom sleek aluminum rails
    const railW = isHorizontal ? w + 0.04 : 0.16;
    const railD = isHorizontal ? 0.16 : d + 0.04;
    const topRail = new THREE.Mesh(
      new THREE.BoxGeometry(railW, 0.1, railD),
      frameMat,
    );
    topRail.position.set(cx, wallHeight - 0.05, cz);
    scene.add(topRail);

    const botRail = new THREE.Mesh(
      new THREE.BoxGeometry(railW, 0.12, railD),
      frameMat,
    );
    botRail.position.set(cx, 0.06, cz);
    scene.add(botRail);
  };

  if (isHorizontal) {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    if (doorCenter === null) {
      addPane((minX + maxX) / 2, z1, maxX - minX, 0.08);
    } else {
      const dLeft = doorCenter - doorWidth / 2;
      const dRight = doorCenter + doorWidth / 2;
      addPane((minX + dLeft) / 2, z1, dLeft - minX, 0.08);
      addPane((dRight + maxX) / 2, z1, maxX - dRight, 0.08);
    }
  } else {
    const minZ = Math.min(z1, z2);
    const maxZ = Math.max(z1, z2);
    addPane(x1, (minZ + maxZ) / 2, 0.08, maxZ - minZ);
  }
}

/**
 * Upgraded high-craft 3D Workstation: wood-trim desk, live glowing dashboard screen,
 * RGB PC tower, keyboard + mouse + mousepad, coffee mug, and ergonomic 5-star chair!
 */
export function createUpgradedWorkstation(
  x: number,
  z: number,
  faceZ: number,
  accentHex: string,
  isExecutive = false,
): { group: THREE.Group; screenMat: THREE.MeshStandardMaterial } {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  if (faceZ === 1) {
    g.rotation.y = Math.PI;
  }

  const w = isExecutive ? 3.3 : 2.25;
  const d = isExecutive ? 1.4 : 1.08;

  const topMat = new THREE.MeshStandardMaterial({
    color: isExecutive ? 0x6b3e1f : 0xfaf7f2,
    roughness: 0.35,
    metalness: 0.05,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: isExecutive ? 0x451a03 : 0xd6b087,
    roughness: 0.45,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.35,
    metalness: 0.65,
  });

  // Main Desk Top + Front Modesty Edge
  const top = new THREE.Mesh(new THREE.BoxGeometry(w, 0.09, d), topMat);
  top.position.y = 0.78;
  top.castShadow = true;
  top.receiveShadow = true;
  g.add(top);

  const edgeTrim = new THREE.Mesh(
    new THREE.BoxGeometry(w + 0.02, 0.04, d + 0.02),
    trimMat,
  );
  edgeTrim.position.y = 0.74;
  g.add(edgeTrim);

  // Sleek metallic frame legs
  const legGeo = new THREE.BoxGeometry(0.08, 0.76, 0.08);
  for (const lx of [-w / 2 + 0.14, w / 2 - 0.14]) {
    for (const lz of [-d / 2 + 0.14, d / 2 - 0.14]) {
      const leg = new THREE.Mesh(legGeo, metalMat);
      leg.position.set(lx, 0.38, lz);
      leg.castShadow = true;
      g.add(leg);
    }
    // Side crossbar
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.06, d - 0.28),
      metalMat,
    );
    bar.position.set(lx, 0.18, 0);
    g.add(bar);
  }

  // Monitor Stand + Slim Bezel Display with Live UI Texture
  const standNeck = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.26, 0.08),
    metalMat,
  );
  standNeck.position.set(0, 0.94, -0.26);
  const standBase = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.03, 0.24),
    metalMat,
  );
  standBase.position.set(0, 0.84, -0.22);
  g.add(standNeck, standBase);

  const monW = isExecutive ? 1.55 : 1.04;
  const monH = isExecutive ? 0.62 : 0.56;
  const monitorFrame = new THREE.Mesh(
    new THREE.BoxGeometry(monW, monH, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.25, metalness: 0.4 }),
  );
  monitorFrame.position.set(0, 1.24, -0.22);
  monitorFrame.castShadow = true;
  g.add(monitorFrame);

  const screenTex = createMonitorScreenTexture(accentHex);
  const screenMat = new THREE.MeshStandardMaterial({
    map: screenTex,
    emissiveMap: screenTex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.42,
    roughness: 0.15,
  });
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(monW - 0.08, monH - 0.08),
    screenMat,
  );
  screen.position.set(0, 1.24, -0.193);
  g.add(screen);

  // PC Tower with RGB Accent Strip on desk corner
  const pcTower = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.46, 0.44),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.4 }),
  );
  pcTower.position.set(w / 2 - 0.24, 1.06, -0.15);
  pcTower.castShadow = true;
  const rgbStrip = new THREE.Mesh(
    new THREE.BoxGeometry(0.03, 0.36, 0.03),
    new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 1.2,
    }),
  );
  rgbStrip.position.set(w / 2 - 0.24, 1.06, 0.075);
  g.add(pcTower, rgbStrip);

  // Desk Mat + Keyboard + Wireless Mouse
  const matMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.96, 0.015, 0.38),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 }),
  );
  matMesh.position.set(-0.08, 0.832, 0.16);
  const kb = new THREE.Mesh(
    new THREE.BoxGeometry(0.54, 0.03, 0.18),
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4 }),
  );
  kb.position.set(-0.16, 0.85, 0.16);
  const mouse = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.035, 0.04, 4, 8),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 }),
  );
  mouse.rotation.x = Math.PI / 2;
  mouse.position.set(0.26, 0.85, 0.18);
  g.add(matMesh, kb, mouse);

  // Cute Coffee Mug on left side of desk
  const mug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.055, 0.12, 12),
    new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.25 }),
  );
  mug.position.set(-w / 2 + 0.28, 0.89, 0.14);
  mug.castShadow = true;
  g.add(mug);

  // Upgraded Ergonomic Swivel Chair (5-star base + armrests + cushion + headrest)
  const chairFabric = new THREE.MeshStandardMaterial({
    color: isExecutive ? 0x451a03 : 0x1e293b,
    roughness: 0.65,
  });
  const chairAccent = new THREE.MeshStandardMaterial({
    color: accentHex,
    roughness: 0.4,
  });
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.1, 0.62), chairFabric);
  seat.position.set(0, 0.48, 0.92);
  seat.castShadow = true;

  const back = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.66, 0.1), chairFabric);
  back.position.set(0, 0.84, 1.2);
  back.castShadow = true;

  const backStripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.08, 0.115),
    chairAccent,
  );
  backStripe.position.set(0, 1.06, 1.2);

  // Armrests
  for (const ax of [-0.36, 0.36]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 0.42), metalMat);
    arm.position.set(ax, 0.68, 0.94);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, 0.05), metalMat);
    post.position.set(ax, 0.58, 0.96);
    g.add(arm, post);
  }

  // Stem & 5-star caster legs
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.055, 0.42, 8),
    metalMat,
  );
  stem.position.set(0, 0.25, 0.92);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.34), metalMat);
    spoke.position.set(Math.sin(a) * 0.16, 0.06, 0.92 + Math.cos(a) * 0.16);
    spoke.rotation.y = a;
    g.add(spoke);
  }

  g.add(seat, back, backStripe, stem);
  return { group: g, screenMat };
}

/**
 * Lush stylized 3D Potted Plant (terracotta/ceramic pot + layered rounded foliage).
 */
export function createLushPottedPlant(x: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);

  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.24, 0.48, 16),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 }),
  );
  pot.position.y = 0.24;
  pot.castShadow = true;

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.34, 0.035, 8, 18),
    new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.4 }),
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.47;

  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.3, 0.3, 0.04, 14),
    new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.9 }),
  );
  soil.position.y = 0.46;

  const leafMat1 = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.55 });
  const leafMat2 = new THREE.MeshStandardMaterial({ color: 0x059669, roughness: 0.55 });
  const leafMat3 = new THREE.MeshStandardMaterial({ color: 0x34d399, roughness: 0.5 });

  const b1 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 1), leafMat1);
  b1.position.set(0, 0.78, 0);
  b1.castShadow = true;
  const b2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 1), leafMat2);
  b2.position.set(0.2, 1.02, 0.12);
  b2.castShadow = true;
  const b3 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 1), leafMat3);
  b3.position.set(-0.2, 0.96, -0.08);

  g.add(pot, rim, soil, b1, b2, b3);
  return g;
}

/**
 * Outdoor Stylized 3D Tree for the surrounding lawn courtyard.
 */
export function createOutdoorTree(x: number, z: number, scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.scale.setScalar(scale);

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.32, 1.8, 10),
    new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.85 }),
  );
  trunk.position.y = 0.9;
  trunk.castShadow = true;

  const crown1 = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.15, 1),
    new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.7 }),
  );
  crown1.position.set(0, 2.2, 0);
  crown1.castShadow = true;

  const crown2 = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.82, 1),
    new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.7 }),
  );
  crown2.position.set(0.55, 2.75, 0.25);
  crown2.castShadow = true;

  const crown3 = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.7, 1),
    new THREE.MeshStandardMaterial({ color: 0x4ade80, roughness: 0.65 }),
  );
  crown3.position.set(-0.48, 2.65, -0.2);

  g.add(trunk, crown1, crown2, crown3);
  return g;
}

export interface InteractivePropMeta {
  roomKey: string;
  href?: string;
  label: string;
  hint: string;
}

function tagInteractive(obj: THREE.Object3D, meta: InteractivePropMeta) {
  obj.userData.interactive = meta;
  obj.traverse((child) => {
    child.userData.interactive = meta;
  });
}

/**
 * Builds rich room-specific 3D interior props (bookshelf with colorful books, plush sofa,
 * espresso coffee lounge, glowing server rack, whiteboard, conference holo-table & 4K TV,
 * intelligence idea board, QA gate monitor, channels broadcast screen, and glowing front marquee!)
 * Every signature prop is tagged with `userData.interactive` for direct 3D Raycaster clicks!
 */
export function addRichOfficeProps(scene: THREE.Scene): {
  holoRing: THREE.Mesh;
  holoCrystal: THREE.Mesh;
  interactiveRoots: THREE.Object3D[];
} {
  const interactiveRoots: THREE.Object3D[] = [];

  // 1. Conference Room: Oval Walnut Table + Holographic Rotating Core + Wall KPI Screen
  const confTableGroup = new THREE.Group();
  const tableTop = new THREE.Mesh(
    new THREE.CylinderGeometry(2.05, 2.05, 0.12, 32),
    new THREE.MeshStandardMaterial({ color: 0x6b3e1f, roughness: 0.28, metalness: 0.08 }),
  );
  tableTop.scale.set(1.28, 1, 0.66);
  tableTop.position.set(0, 0.78, 1.2);
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  confTableGroup.add(tableTop);

  const tableInlay = new THREE.Mesh(
    new THREE.CylinderGeometry(1.1, 1.1, 0.13, 28),
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: 0x4f46e5,
      emissiveIntensity: 0.35,
      roughness: 0.2,
    }),
  );
  tableInlay.scale.set(1.25, 1, 0.6);
  tableInlay.position.set(0, 0.785, 1.2);
  confTableGroup.add(tableInlay);

  const tableBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 0.65, 0.74, 18),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.5, roughness: 0.3 }),
  );
  tableBase.position.set(0, 0.37, 1.2);
  confTableGroup.add(tableBase);

  // Floating holographic data crystal & orbit ring above the conference table!
  const holoRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.68, 0.025, 10, 32),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.1,
      transparent: true,
      opacity: 0.8,
    }),
  );
  holoRing.rotation.x = Math.PI / 2;
  holoRing.position.set(0, 1.32, 1.2);
  confTableGroup.add(holoRing);

  const holoCrystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.26, 0),
    new THREE.MeshStandardMaterial({
      color: 0x818cf8,
      emissive: 0x6366f1,
      emissiveIntensity: 1.3,
      transparent: true,
      opacity: 0.85,
      roughness: 0.1,
    }),
  );
  holoCrystal.position.set(0, 1.42, 1.2);
  confTableGroup.add(holoCrystal);

  tagInteractive(confTableGroup, {
    roomKey: "Conference",
    href: "/automation",
    label: "🔮 Bàn Họp Hologram",
    hint: "Mở Auto-Pilot, Workflows & Playground",
  });
  scene.add(confTableGroup);
  interactiveRoots.push(confTableGroup);

  // 4K Presentation Screen on South glass wall of Conference Room
  const confTvGroup = new THREE.Group();
  const confTvFrame = new THREE.Mesh(
    new THREE.BoxGeometry(3.4, 1.35, 0.1),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3 }),
  );
  confTvFrame.position.set(0, 1.45, 3.66);
  const confTvTex = createMonitorScreenTexture("#818cf8");
  const confTvScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 1.18),
    new THREE.MeshStandardMaterial({
      map: confTvTex,
      emissiveMap: confTvTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.55,
    }),
  );
  confTvScreen.position.set(0, 1.45, 3.6);
  confTvScreen.rotation.y = Math.PI;
  confTvGroup.add(confTvFrame, confTvScreen);
  tagInteractive(confTvGroup, {
    roomKey: "Conference",
    href: "/agent-playground",
    label: "📺 Màn Hình Phòng Họp",
    hint: "Mở Agent Playground & Nhật ký",
  });
  scene.add(confTvGroup);
  interactiveRoots.push(confTvGroup);

  // Conference Room Header Signboard
  const confSignTex = createSignboardTexture(
    "PHÒNG HỌP CHIẾN LƯỢC",
    "WAR-ROOM 4 AI • PHẢN BIỆN & CHỐT KPI",
    "#0f172a",
    "#818cf8",
  );
  const confSign = new THREE.Mesh(
    new THREE.BoxGeometry(3.8, 0.65, 0.14),
    new THREE.MeshStandardMaterial({ map: confSignTex, roughness: 0.3 }),
  );
  confSign.position.set(0, 2.55, -1.4);
  scene.add(confSign);

  // 2. Director Executive Room: Bookshelf (Knowledge Base) + Sofa (Business Profile) + Rug
  const directorRug = new THREE.Mesh(
    new THREE.PlaneGeometry(6.8, 4.2),
    new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.9 }),
  );
  directorRug.rotation.x = -Math.PI / 2;
  directorRug.position.set(0, 0.035, -7.4);
  directorRug.receiveShadow = true;
  scene.add(directorRug);

  const shelfGroup = new THREE.Group();
  shelfGroup.position.set(-3.3, 0, -10.45);
  const shelfFrame = new THREE.Mesh(
    new THREE.BoxGeometry(2.3, 1.95, 0.45),
    new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.55 }),
  );
  shelfFrame.position.y = 0.975;
  shelfFrame.castShadow = true;
  shelfGroup.add(shelfFrame);
  const bookColors = [0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0x8b5cf6, 0xec4899];
  for (let row = 0; row < 3; row++) {
    for (let b = 0; b < 7; b++) {
      const book = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.34 + ((b + row) % 2) * 0.08, 0.36),
        new THREE.MeshStandardMaterial({
          color: bookColors[(b + row * 2) % bookColors.length]!,
          roughness: 0.5,
        }),
      );
      book.position.set(-0.85 + b * 0.28, 0.42 + row * 0.54, 0.08);
      shelfGroup.add(book);
    }
  }
  tagInteractive(shelfGroup, {
    roomKey: "Strategy",
    href: "/knowledge-base",
    label: "📚 Tủ Sách Tri Thức",
    hint: "Mở Kho Tri thức & Tài liệu doanh nghiệp",
  });
  scene.add(shelfGroup);
  interactiveRoots.push(shelfGroup);

  // Plush Guest Sofa with Armrests & Colorful Pillows -> Business Profile & Campaigns
  const sofaGroup = new THREE.Group();
  sofaGroup.position.set(3.2, 0, -10.1);
  const sofaMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.75 });
  const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.42, 0.9), sofaMat);
  sofaBase.position.y = 0.24;
  sofaBase.castShadow = true;
  const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.56, 0.24), sofaMat);
  sofaBack.position.set(0, 0.58, -0.33);
  sofaBack.castShadow = true;
  const pillow1 = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.36, 0.16),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.7 }),
  );
  pillow1.position.set(-0.65, 0.56, -0.1);
  pillow1.rotation.z = 0.15;
  const pillow2 = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.36, 0.16),
    new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.7 }),
  );
  pillow2.position.set(0.65, 0.56, -0.1);
  pillow2.rotation.z = -0.15;
  sofaGroup.add(sofaBase, sofaBack, pillow1, pillow2);
  tagInteractive(sofaGroup, {
    roomKey: "Strategy",
    href: "/business-profile",
    label: "🛋️ Khu Tiếp Khách Giám Đốc",
    hint: "Mở Hồ sơ Thương hiệu, Chiến dịch & Cài đặt",
  });
  scene.add(sofaGroup);
  interactiveRoots.push(sofaGroup);

  // 3. Intelligence Room: Glowing Idea & Trend Radar Board on North Wall
  const ideaBoardGroup = new THREE.Group();
  const ideaFrame = new THREE.Mesh(
    new THREE.BoxGeometry(3.4, 1.38, 0.1),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.45 }),
  );
  ideaFrame.position.set(-11.5, 1.48, -10.82);
  const ideaTex = createMonitorScreenTexture("#0ea5e9");
  const ideaScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 1.2),
    new THREE.MeshStandardMaterial({
      map: ideaTex,
      emissiveMap: ideaTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.6,
    }),
  );
  ideaScreen.position.set(-11.5, 1.48, -10.76);
  ideaBoardGroup.add(ideaFrame, ideaScreen);
  tagInteractive(ideaBoardGroup, {
    roomKey: "Intelligence",
    href: "/idea-center",
    label: "💡 Bảng Ý Tưởng & Xu Hướng",
    hint: "Mở Trung tâm Ý tưởng, Nghiên cứu & Săn Trend",
  });
  scene.add(ideaBoardGroup);
  interactiveRoots.push(ideaBoardGroup);

  // 4. Content & SEO Room: Sticky-Notes Strategy Whiteboard on North Wall
  const wbGroup = new THREE.Group();
  const wbFrame = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 1.35, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.5 }),
  );
  wbFrame.position.set(11.6, 1.48, -10.82);
  const wbBoard = new THREE.Mesh(
    new THREE.PlaneGeometry(3.04, 1.2),
    new THREE.MeshStandardMaterial({ map: createWhiteboardTexture(), roughness: 0.2 }),
  );
  wbBoard.position.set(11.6, 1.48, -10.77);
  wbGroup.add(wbFrame, wbBoard);
  tagInteractive(wbGroup, {
    roomKey: "Content",
    href: "/content-studio",
    label: "📋 Bảng Trắng Content & SEO",
    hint: "Mở Content Studio, Trung tâm SEO & Lịch bài",
  });
  scene.add(wbGroup);
  interactiveRoots.push(wbGroup);

  // 5a. Media Studio Room: Video & Visual Monitor on North Wall (Left Middle)
  const mediaBoardGroup = new THREE.Group();
  const mediaFrame = new THREE.Mesh(
    new THREE.BoxGeometry(3.0, 1.25, 0.1),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.4 }),
  );
  mediaFrame.position.set(-11.6, 1.48, -1.24);
  const mediaTex = createMonitorScreenTexture("#ec4899");
  const mediaScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 1.08),
    new THREE.MeshStandardMaterial({
      map: mediaTex,
      emissiveMap: mediaTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.55,
    }),
  );
  mediaScreen.position.set(-11.6, 1.48, -1.18);
  mediaBoardGroup.add(mediaFrame, mediaScreen);
  tagInteractive(mediaBoardGroup, {
    roomKey: "MediaStudio",
    href: "/video-studio",
    label: "🎬 Màn Hình Studio Video & Ảnh",
    hint: "Mở Video Studio 9:16 & Thiết kế Hình ảnh",
  });
  scene.add(mediaBoardGroup);
  interactiveRoots.push(mediaBoardGroup);

  // 5b. QA & Critic Room: Quality Gate Wall Monitor on North Wall (Right Middle)
  const qaBoardGroup = new THREE.Group();
  const qaFrame = new THREE.Mesh(
    new THREE.BoxGeometry(2.8, 1.25, 0.1),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.4 }),
  );
  qaFrame.position.set(11.6, 1.48, -1.24);
  const qaTex = createMonitorScreenTexture("#f43f5e");
  const qaScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 1.08),
    new THREE.MeshStandardMaterial({
      map: qaTex,
      emissiveMap: qaTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.55,
    }),
  );
  qaScreen.position.set(11.6, 1.48, -1.18);
  qaBoardGroup.add(qaFrame, qaScreen);
  tagInteractive(qaBoardGroup, {
    roomKey: "QA",
    href: "/execution-logs",
    label: "🛡️ Màn Hình Kiểm Định QA",
    hint: "Mở Quality Gate & Nhật ký Thực thi AI",
  });
  scene.add(qaBoardGroup);
  interactiveRoots.push(qaBoardGroup);

  // 6. Analytics Room (Bottom Center): Detailed Server Rack on South Wall
  const rackGroup = new THREE.Group();
  rackGroup.position.set(0, 0, 10.55);
  const rackBody = new THREE.Mesh(
    new THREE.BoxGeometry(1.15, 2.05, 0.9),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3, metalness: 0.55 }),
  );
  rackBody.position.y = 1.025;
  rackBody.castShadow = true;
  rackGroup.add(rackBody);
  for (let i = 0; i < 6; i++) {
    const led = new THREE.Mesh(
      new THREE.BoxGeometry(0.86, 0.08, 0.04),
      new THREE.MeshStandardMaterial({
        color: i % 2 === 0 ? 0x38bdf8 : 0x34d399,
        emissive: i % 2 === 0 ? 0x38bdf8 : 0x34d399,
        emissiveIntensity: 1.1,
      }),
    );
    led.position.set(0, 0.35 + i * 0.28, 0.46);
    rackGroup.add(led);
  }
  tagInteractive(rackGroup, {
    roomKey: "Analytics",
    href: "/analytics",
    label: "🖥️ Tủ Server Dữ Liệu",
    hint: "Mở Phân tích Hiệu quả & Tăng trưởng",
  });
  scene.add(rackGroup);
  interactiveRoots.push(rackGroup);

  // 7. Channels Room: Multi-Channel Broadcast Screen on West Wall
  const chanGroup = new THREE.Group();
  const chanFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 1.35, 3.2),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.45 }),
  );
  chanFrame.position.set(-16.8, 1.48, 8.8);
  const chanTex = createMonitorScreenTexture("#10b981");
  const chanScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(3.0, 1.18),
    new THREE.MeshStandardMaterial({
      map: chanTex,
      emissiveMap: chanTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.6,
    }),
  );
  chanScreen.position.set(-16.72, 1.48, 8.8);
  chanScreen.rotation.y = Math.PI / 2;
  chanGroup.add(chanFrame, chanScreen);
  tagInteractive(chanGroup, {
    roomKey: "Channels",
    href: "/publishing",
    label: "📡 Màn Hình Phát Sóng Kênh",
    hint: "Mở Xuất bản Đa kênh, Facebook, TikTok & Website",
  });
  scene.add(chanGroup);
  interactiveRoots.push(chanGroup);

  // 8. CRM Lounge: Espresso Coffee Bar + Machine
  const barGroup = new THREE.Group();
  barGroup.position.set(11.6, 0, 10.55);
  const barCounter = new THREE.Mesh(
    new THREE.BoxGeometry(2.5, 0.96, 0.85),
    new THREE.MeshStandardMaterial({ color: 0x7c4a24, roughness: 0.4 }),
  );
  barCounter.position.y = 0.48;
  barCounter.castShadow = true;
  const barTop = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 0.08, 0.94),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.2 }),
  );
  barTop.position.y = 0.98;
  const espresso = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.52, 0.42),
    new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.25, metalness: 0.4 }),
  );
  espresso.position.set(-0.5, 1.28, 0);
  barGroup.add(barCounter, barTop, espresso);
  tagInteractive(barGroup, {
    roomKey: "CRM",
    href: "/leads",
    label: "☕ Quầy Cà Phê CRM",
    hint: "Mở Quản lý Leads & CRM Pipeline",
  });
  scene.add(barGroup);
  interactiveRoots.push(barGroup);

  // 9. Front Entrance Glowing Marquee ("AI MARKETING OS")
  const marqueeTex = createSignboardTexture(
    "AI MARKETING OS",
    "20 AI AGENTS • VĂN PHÒNG 3D TỰ ĐỘNG",
    "#1e1b4b",
    "#f472b6",
  );
  const marquee = new THREE.Mesh(
    new THREE.BoxGeometry(7.2, 1.3, 0.3),
    new THREE.MeshStandardMaterial({
      map: marqueeTex,
      emissiveMap: marqueeTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.35,
      roughness: 0.25,
    }),
  );
  marquee.position.set(0, 2.2, 11.45);
  marquee.castShadow = true;
  tagInteractive(marquee, {
    roomKey: "Strategy",
    href: "/settings",
    label: "🏢 Biển Hiệu AI Marketing OS",
    hint: "Mở Cài đặt Workspace & Hồ sơ Thương hiệu",
  });
  scene.add(marquee);
  interactiveRoots.push(marquee);

  return { holoRing, holoCrystal, interactiveRoots };
}
