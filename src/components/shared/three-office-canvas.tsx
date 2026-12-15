"use client";

import * as React from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type {
  AgentAnimState,
  AgentFacialExpression,
} from "./rigged-3d-agent";
import {
  createPixar3DCharacter,
  getAgentAccentHex,
  type Rigged3DCharacter,
} from "./office-3d/character";
import {
  addArchitecturalWall,
  addGlassFramedWall,
  addRichOfficeProps,
  createLushPottedPlant,
  createOutdoorTree,
  createUpgradedWorkstation,
  type InteractivePropMeta,
} from "./office-3d/furniture";
import {
  createCarpetTexture,
  createCorridorTileTexture,
  createSignboardTexture,
  createWoodFloorTexture,
  paintHiResVisorExpression,
} from "./office-3d/textures";
import {
  buildOfficeNavGrid,
  findCollisionFreePath,
  type Vec2,
} from "./office-3d/pathfinding";
import { getRoomPortalByKey } from "./office-3d/system-rooms";

export interface ThreeOfficeAgentInput {
  id: string;
  slug: string;
  name: string;
  role: string;
  modelName: string;
  animState: AgentAnimState;
  expression: AgentFacialExpression;
  isRunning: boolean;
  isSleeping?: boolean;
  isDebating: boolean;
  isWalking: boolean;
  bubbleText: string;
  bubbleBadge: string;
  bubbleTone: "blue" | "rose" | "emerald" | "amber";
  emoteBadge: string;
  targetSlug: string;
}

interface Room3DSpec {
  key: string;
  title: string;
  accentHex: string;
  floorType: "wood-light" | "wood-rich" | "carpet-cool" | "carpet-warm";
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  doorSide: "south" | "north" | "east" | "west";
  doorPos: number;
  doorWidth: number;
  doorPoint: Vec2;
  corridorEntry: Vec2;
  slugs: string[];
}

const ROOMS_3D: Room3DSpec[] = [
  {
    key: "Intelligence",
    title: "NGHIÊN CỨU & Ý TƯỞNG",
    accentHex: "#0ea5e9",
    floorType: "wood-light",
    minX: -17,
    maxX: -6.2,
    minZ: -11,
    maxZ: -4.2,
    doorSide: "south",
    doorPos: -11.6,
    doorWidth: 2.2,
    doorPoint: { x: -11.6, z: -4.2 },
    corridorEntry: { x: -11.6, z: -2.8 },
    slugs: ["market-researcher", "trend-hunter", "idea-generator"],
  },
  {
    key: "Strategy",
    title: "GIÁM ĐỐC CHIẾN LƯỢC",
    accentHex: "#f59e0b",
    floorType: "wood-rich",
    minX: -5.2,
    maxX: 5.2,
    minZ: -11,
    maxZ: -4.2,
    doorSide: "south",
    doorPos: 0,
    doorWidth: 2.4,
    doorPoint: { x: 0, z: -4.2 },
    corridorEntry: { x: 0, z: -2.8 },
    slugs: ["marketing-director", "xianxia-fairy"],
  },
  {
    key: "Content",
    title: "NỘI DUNG & SEO",
    accentHex: "#8b5cf6",
    floorType: "wood-light",
    minX: 6.2,
    maxX: 17,
    minZ: -11,
    maxZ: -4.2,
    doorSide: "south",
    doorPos: 11.6,
    doorWidth: 2.2,
    doorPoint: { x: 11.6, z: -4.2 },
    corridorEntry: { x: 11.6, z: -2.8 },
    slugs: ["content-writer", "copywriter", "seo-specialist"],
  },
  {
    key: "MediaStudio",
    title: "STUDIO VIDEO & ẢNH",
    accentHex: "#ec4899",
    floorType: "carpet-cool",
    minX: -17,
    maxX: -6.2,
    minZ: -1.4,
    maxZ: 3.8,
    doorSide: "east",
    doorPos: 1.2,
    doorWidth: 2.0,
    doorPoint: { x: -6.2, z: 1.2 },
    corridorEntry: { x: -5.2, z: 1.2 },
    slugs: ["video-creator", "visual-designer", "thumbnail-designer"],
  },
  {
    key: "QA",
    title: "KIỂM ĐỊNH & PHẢN BIỆN",
    accentHex: "#f43f5e",
    floorType: "carpet-cool",
    minX: 6.2,
    maxX: 17,
    minZ: -1.4,
    maxZ: 3.8,
    doorSide: "west",
    doorPos: 1.2,
    doorWidth: 2.0,
    doorPoint: { x: 6.2, z: 1.2 },
    corridorEntry: { x: 5.2, z: 1.2 },
    slugs: ["content-critic", "quality-assurance"],
  },
  {
    key: "Channels",
    title: "QUẢN TRỊ KÊNH & XUẤT BẢN",
    accentHex: "#10b981",
    floorType: "wood-light",
    minX: -17,
    maxX: -6.2,
    minZ: 6.2,
    maxZ: 11.2,
    doorSide: "north",
    doorPos: -11.6,
    doorWidth: 2.2,
    doorPoint: { x: -11.6, z: 6.2 },
    corridorEntry: { x: -11.6, z: 5.0 },
    slugs: ["facebook-manager", "tiktok-manager", "website-manager"],
  },
  {
    key: "Analytics",
    title: "DỮ LIỆU & TĂNG TRƯỞNG",
    accentHex: "#6366f1",
    floorType: "carpet-cool",
    minX: -5.2,
    maxX: 5.2,
    minZ: 6.2,
    maxZ: 11.2,
    doorSide: "north",
    doorPos: 0,
    doorWidth: 2.2,
    doorPoint: { x: 0, z: 6.2 },
    corridorEntry: { x: 0, z: 5.0 },
    slugs: ["data-analyst", "growth-optimizer"],
  },
  {
    key: "CRM",
    title: "KHÁCH HÀNG & CRM",
    accentHex: "#14b8a6",
    floorType: "carpet-warm",
    minX: 6.2,
    maxX: 17,
    minZ: 6.2,
    maxZ: 11.2,
    doorSide: "north",
    doorPos: 11.6,
    doorWidth: 2.2,
    doorPoint: { x: 11.6, z: 6.2 },
    corridorEntry: { x: 11.6, z: 5.0 },
    slugs: ["lead-generation", "sales-assistant", "customer-care"],
  },
];

const DESK_3D_POSITIONS: Record<string, { x: number; z: number; faceZ: number }> = {
  // Top Row: Intelligence (Left) | Strategy (Center) | Content & SEO (Right)
  "market-researcher": { x: -14.8, z: -7.5, faceZ: -1 },
  "trend-hunter": { x: -11.6, z: -7.5, faceZ: -1 },
  "idea-generator": { x: -8.4, z: -7.5, faceZ: -1 },
  "marketing-director": { x: 0, z: -7.5, faceZ: 1 },
  "xianxia-fairy": { x: 3.2, z: -7.5, faceZ: 1 },
  "content-writer": { x: 8.4, z: -7.5, faceZ: -1 },
  "seo-specialist": { x: 11.6, z: -7.5, faceZ: -1 },
  "copywriter": { x: 14.8, z: -7.5, faceZ: -1 },

  // Middle Row: Media Studio (Left) | Conference (Center) | QA & Critic (Right)
  "video-creator": { x: -14.8, z: 1.2, faceZ: -1 },
  "visual-designer": { x: -11.6, z: 1.2, faceZ: -1 },
  "thumbnail-designer": { x: -8.4, z: 1.2, faceZ: -1 },
  "content-critic": { x: 9.4, z: 1.2, faceZ: -1 },
  "quality-assurance": { x: 13.8, z: 1.2, faceZ: -1 },

  // Bottom Row: Channels (Left) | Analytics (Center) | CRM (Right)
  "facebook-manager": { x: -14.8, z: 8.6, faceZ: -1 },
  "tiktok-manager": { x: -11.6, z: 8.6, faceZ: -1 },
  "website-manager": { x: -8.4, z: 8.6, faceZ: -1 },
  "data-analyst": { x: -2.2, z: 8.6, faceZ: -1 },
  "growth-optimizer": { x: 2.2, z: 8.6, faceZ: -1 },
  "lead-generation": { x: 8.4, z: 8.3, faceZ: -1 },
  "sales-assistant": { x: 11.6, z: 8.3, faceZ: -1 },
  "customer-care": { x: 14.8, z: 8.3, faceZ: -1 },
};

const MEETING_SEATS_3D: Record<string, Vec2> = {
  "marketing-director": { x: -1.6, z: -0.65 },
  "growth-optimizer": { x: 1.6, z: -0.65 },
  "market-researcher": { x: -3.2, z: 1.2 },
  "content-critic": { x: 3.2, z: 1.2 },
};

function getGoalPosition3D(fromSlug: string, toSlug: string): Vec2 {
  const home = DESK_3D_POSITIONS[fromSlug];
  if (toSlug === fromSlug && home) {
    return { x: home.x, z: home.z + (home.faceZ === 1 ? -1.05 : 1.05) };
  }
  if (toSlug === "conference-table") {
    return MEETING_SEATS_3D[fromSlug] ?? { x: 0, z: -0.7 };
  }
  const targetDesk = DESK_3D_POSITIONS[toSlug];
  if (targetDesk) {
    // Stand neatly in the open walkway in front of/beside the target desk (never inside desk!)
    if (toSlug === "marketing-director") {
      return { x: 0, z: -5.6 };
    }
    return {
      x: targetDesk.x,
      z: targetDesk.z + (targetDesk.faceZ === 1 ? -1.55 : 1.55),
    };
  }
  return home
    ? { x: home.x, z: home.z + (home.faceZ === 1 ? -1.05 : 1.05) }
    : { x: 0, z: -2.8 };
}

interface AgentRuntime extends Rigged3DCharacter {
  waypoints: Vec2[];
  wpIndex: number;
  currentTargetSlug: string;
  monitorScreenMat: THREE.MeshStandardMaterial | null;
}

interface ThreeOfficeCanvasProps {
  agents: ThreeOfficeAgentInput[];
  isMeetingActive: boolean;
  activeRoomKey?: string | null;
  onSelectAgent: (slug: string) => void;
  onOpenRoom?: (roomKey: string, href?: string) => void;
}

export function ThreeOfficeCanvas({
  agents,
  isMeetingActive,
  activeRoomKey = null,
  onSelectAgent,
  onOpenRoom,
}: ThreeOfficeCanvasProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const agentsRef = React.useRef<ThreeOfficeAgentInput[]>(agents);
  agentsRef.current = agents;
  const isMeetingRef = React.useRef<boolean>(isMeetingActive);
  isMeetingRef.current = isMeetingActive;
  const onOpenRoomRef = React.useRef(onOpenRoom);
  onOpenRoomRef.current = onOpenRoom;
  const onSelectAgentRef = React.useRef(onSelectAgent);
  onSelectAgentRef.current = onSelectAgent;

  const labelRefs = React.useRef<Record<string, HTMLDivElement | null>>({});
  const cameraPresetRef = React.useRef<
    ((preset: "overview" | "meeting" | "front") => void) | null
  >(null);
  const focusRoomRef = React.useRef<((roomKey: string) => void) | null>(null);
  const [activePreset, setActivePreset] = React.useState<
    "overview" | "meeting" | "front"
  >("overview");
  const [hoveredProp, setHoveredProp] = React.useState<{
    meta: InteractivePropMeta;
    x: number;
    y: number;
  } | null>(null);

  React.useEffect(() => {
    if (activeRoomKey) {
      focusRoomRef.current?.(activeRoomKey);
    }
  }, [activeRoomKey]);

  React.useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || 1000;
    const height = container.clientHeight || 660;

    // 1. REAL WebGL Scene with Warm Daylight Sky & Cinematic Tone Mapping
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xcfe4f8);
    scene.fog = new THREE.Fog(0xcfe4f8, 52, 108);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.5, 160);
    camera.position.set(0, 22, 24);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.appendChild(renderer.domElement);

    // 2. Smooth OrbitControls + Animated Camera Preset Lerping
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2.22;
    controls.minDistance = 8;
    controls.maxDistance = 48;
    controls.target.set(0, 0.6, 0.6);

    let camGoalPos: THREE.Vector3 | null = null;
    let camGoalTarget: THREE.Vector3 | null = null;

    controls.addEventListener("start", () => {
      // User grabbed camera manually -> cancel preset lerp immediately
      camGoalPos = null;
      camGoalTarget = null;
    });

    cameraPresetRef.current = (preset) => {
      setActivePreset(preset);
      if (preset === "meeting") {
        camGoalPos = new THREE.Vector3(0, 9.8, 10.2);
        camGoalTarget = new THREE.Vector3(0, 0.9, 1.2);
      } else if (preset === "front") {
        camGoalPos = new THREE.Vector3(0, 12.5, 27.5);
        camGoalTarget = new THREE.Vector3(0, 0.8, 1.0);
      } else {
        camGoalPos = new THREE.Vector3(0, 22, 24);
        camGoalTarget = new THREE.Vector3(0, 0.6, 0.6);
      }
    };

    focusRoomRef.current = (roomKey) => {
      const portal = getRoomPortalByKey(roomKey);
      if (!portal) return;
      camGoalPos = new THREE.Vector3(
        portal.cameraPos.x,
        portal.cameraPos.y,
        portal.cameraPos.z,
      );
      camGoalTarget = new THREE.Vector3(
        portal.cameraTarget.x,
        portal.cameraTarget.y,
        portal.cameraTarget.z,
      );
    };

    // 3. Studio Daylight + Warm Golden Sun + Cool Sky Rim Light
    const hemiLight = new THREE.HemisphereLight(0xf0f9ff, 0x94a3b8, 0.95);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff7ed, 1.45);
    sunLight.position.set(18, 30, 19);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 80;
    sunLight.shadow.camera.left = -26;
    sunLight.shadow.camera.right = 26;
    sunLight.shadow.camera.top = 20;
    sunLight.shadow.camera.bottom = -20;
    sunLight.shadow.bias = -0.0004;
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0xbae6fd, 0.42);
    rimLight.position.set(-18, 14, -18);
    scene.add(rimLight);

    const conferenceLight = new THREE.PointLight(0x818cf8, 0.7, 13);
    conferenceLight.position.set(0, 3.2, 1.2);
    scene.add(conferenceLight);

    // 4. Procedural Textures (Hardwood, Terrazzo Corridor Tiles, Tech Carpet)
    const woodLightTex = createWoodFloorTexture("#e9c394", "#a97142", 4, 3);
    const woodRichTex = createWoodFloorTexture("#be814f", "#6b3e1f", 4, 3);
    const corridorTex = createCorridorTileTexture(14, 9);
    const carpetCoolTex = createCarpetTexture("#dbe4f0", "#94a3b8", 4, 3);
    const carpetWarmTex = createCarpetTexture("#f5e7da", "#d6b087", 5, 3);

    // Outdoor Lush Grass Lawn + Stylized 3D Trees
    const lawn = new THREE.Mesh(
      new THREE.PlaneGeometry(96, 72),
      new THREE.MeshStandardMaterial({ color: 0x7cb342, roughness: 0.92 }),
    );
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.y = -0.09;
    lawn.receiveShadow = true;
    scene.add(lawn);

    const treeSpots: Array<{ x: number; z: number; s: number }> = [
      { x: -21.5, z: -13.5, s: 1.15 },
      { x: -22.2, z: 2.0, s: 1.0 },
      { x: -20.5, z: 13.5, s: 1.1 },
      { x: 21.5, z: -13.5, s: 1.1 },
      { x: 22.0, z: 1.5, s: 1.05 },
      { x: 20.5, z: 13.5, s: 1.15 },
      { x: -10.5, z: -14.8, s: 0.95 },
      { x: 10.5, z: -14.8, s: 1.0 },
    ];
    for (const t of treeSpots) {
      scene.add(createOutdoorTree(t.x, t.z, t.s));
    }

    // Main Building Foundation Slab with Polished Terrazzo Corridor Floor
    const buildingBase = new THREE.Mesh(
      new THREE.BoxGeometry(35.2, 0.22, 23.6),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.6 }),
    );
    buildingBase.position.set(0, -0.13, 0.1);
    buildingBase.receiveShadow = true;
    scene.add(buildingBase);

    const corridorFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(34.6, 23.0),
      new THREE.MeshStandardMaterial({
        map: corridorTex,
        roughness: 0.42,
        metalness: 0.05,
      }),
    );
    corridorFloor.rotation.x = -Math.PI / 2;
    corridorFloor.position.set(0, 0.005, 0.1);
    corridorFloor.receiveShadow = true;
    scene.add(corridorFloor);

    // 5. Build All 7 Private Architectural 3D Rooms with Textured Floors, Trim Caps & Banners
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.42,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.4,
      metalness: 0.2,
    });

    const floorMats = {
      "wood-light": new THREE.MeshStandardMaterial({
        map: woodLightTex,
        roughness: 0.5,
      }),
      "wood-rich": new THREE.MeshStandardMaterial({
        map: woodRichTex,
        roughness: 0.45,
      }),
      "carpet-cool": new THREE.MeshStandardMaterial({
        map: carpetCoolTex,
        roughness: 0.82,
      }),
      "carpet-warm": new THREE.MeshStandardMaterial({
        map: carpetWarmTex,
        roughness: 0.82,
      }),
    };

    for (const room of ROOMS_3D) {
      const rw = room.maxX - room.minX;
      const rd = room.maxZ - room.minZ;
      const cx = (room.minX + room.maxX) / 2;
      const cz = (room.minZ + room.maxZ) / 2;

      const floorMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(rw, rd),
        floorMats[room.floorType],
      );
      floorMesh.rotation.x = -Math.PI / 2;
      floorMesh.position.set(cx, 0.02, cz);
      floorMesh.receiveShadow = true;
      scene.add(floorMesh);

      addArchitecturalWall(
        scene,
        wallMat,
        capMat,
        room.minX,
        room.minZ,
        room.maxX,
        room.minZ,
        room.doorSide === "north" ? room.doorPos : null,
        room.doorWidth,
      );
      addArchitecturalWall(
        scene,
        wallMat,
        capMat,
        room.minX,
        room.maxZ,
        room.maxX,
        room.maxZ,
        room.doorSide === "south" ? room.doorPos : null,
        room.doorWidth,
      );
      addArchitecturalWall(
        scene,
        wallMat,
        capMat,
        room.minX,
        room.minZ,
        room.minX,
        room.maxZ,
        room.doorSide === "west" ? room.doorPos : null,
        room.doorWidth,
      );
      addArchitecturalWall(
        scene,
        wallMat,
        capMat,
        room.maxX,
        room.minZ,
        room.maxX,
        room.maxZ,
        room.doorSide === "east" ? room.doorPos : null,
        room.doorWidth,
      );

      // Crisp Department Name Signboard mounted on each room's top wall!
      const signTex = createSignboardTexture(
        room.title,
        "",
        "#0f172a",
        room.accentHex,
      );
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(Math.min(rw - 1.2, 4.6), 0.56, 0.14),
        new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.35 }),
      );
      sign.position.set(cx, 2.75, room.minZ + 0.05);
      scene.add(sign);
    }

    // 6. Central Aluminum-Framed Glass Conference Room + Rich Interior Props
    const confFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(9.2, 5.2),
      floorMats["wood-rich"],
    );
    confFloor.rotation.x = -Math.PI / 2;
    confFloor.position.set(0, 0.025, 1.2);
    confFloor.receiveShadow = true;
    scene.add(confFloor);

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.26,
      roughness: 0.08,
      metalness: 0.12,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.65,
    });

    addGlassFramedWall(scene, glassMat, frameMat, -4.6, -1.4, 4.6, -1.4, 0, 2.2);
    addGlassFramedWall(scene, glassMat, frameMat, -4.6, 3.8, 4.6, 3.8, null, 0);
    addGlassFramedWall(scene, glassMat, frameMat, -4.6, -1.4, -4.6, 3.8, null, 0);
    addGlassFramedWall(scene, glassMat, frameMat, 4.6, -1.4, 4.6, 3.8, null, 0);

    const { holoRing, holoCrystal, interactiveRoots } =
      addRichOfficeProps(scene);

    // Lush Potted Plants in room corners & corridor
    const plantCoords: Vec2[] = [
      { x: -16.1, z: -10.2 },
      { x: -6.8, z: -10.2 },
      { x: 16.1, z: -10.2 },
      { x: -16.1, z: 3.0 },
      { x: 16.1, z: 3.0 },
      { x: -16.1, z: 10.4 },
      { x: 16.1, z: 10.4 },
      { x: -5.6, z: -3.5 },
      { x: 5.6, z: -3.5 },
    ];
    for (const p of plantCoords) {
      scene.add(createLushPottedPlant(p.x, p.z));
    }

    // Build exact 2D A* Navigation Grid from all walls, desks, conference table & props
    const navGrid = buildOfficeNavGrid(
      ROOMS_3D,
      Object.fromEntries(
        Object.entries(DESK_3D_POSITIONS).map(([slug, pos]) => [
          slug,
          { ...pos, isExecutive: slug === "marketing-director" },
        ]),
      ),
      plantCoords,
    );

    // 7. Create All 18 Upgraded 3D Workstations + 18 Pixar-Style Articulated AI Agents
    const rigMap = new Map<string, AgentRuntime>();

    for (const [slug, pos] of Object.entries(DESK_3D_POSITIONS)) {
      const accentHex = getAgentAccentHex(slug);
      const ws = createUpgradedWorkstation(
        pos.x,
        pos.z,
        pos.faceZ,
        accentHex,
        slug === "marketing-director",
      );
      scene.add(ws.group);

      const rig = createPixar3DCharacter(slug);
      rig.root.traverse((child) => {
        child.userData.agentSlug = slug;
      });
      const seatZ = pos.z + (pos.faceZ === 1 ? -1.05 : 1.05);
      rig.root.position.set(pos.x, 0, seatZ);
      rig.root.rotation.y = pos.faceZ === 1 ? 0 : Math.PI;
      scene.add(rig.root);

      rigMap.set(slug, {
        ...rig,
        waypoints: [{ x: pos.x, z: seatZ }],
        wpIndex: 0,
        currentTargetSlug: slug,
        monitorScreenMat: ws.screenMat,
      });
    }

    // 7b. Real-Time 3D Raycaster for Direct Hover & Click on 3D Furniture Props & AI Characters!
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const allPickable: THREE.Object3D[] = [
      ...interactiveRoots,
      ...Array.from(rigMap.values()).map((r) => r.root),
    ];
    let pointerDownX = 0;
    let pointerDownY = 0;

    const pickAtEvent = (
      e: PointerEvent,
    ): { prop?: InteractivePropMeta; agentSlug?: string } => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(allPickable, true);
      for (const hit of hits) {
        const meta = hit.object.userData.interactive as
          | InteractivePropMeta
          | undefined;
        if (meta) return { prop: meta };
        const agentSlug = hit.object.userData.agentSlug as string | undefined;
        if (agentSlug) return { agentSlug };
      }
      return {};
    };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
    };

    const handlePointerMove = (e: PointerEvent) => {
      const { prop, agentSlug } = pickAtEvent(e);
      if (prop) {
        const rect = renderer.domElement.getBoundingClientRect();
        renderer.domElement.style.cursor = "pointer";
        setHoveredProp({
          meta: prop,
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
        });
      } else if (agentSlug) {
        renderer.domElement.style.cursor = "pointer";
        setHoveredProp(null);
      } else {
        renderer.domElement.style.cursor = "grab";
        setHoveredProp(null);
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      // Ignore camera orbit drags (> 6px movement)
      if (Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) > 6) {
        return;
      }
      const { prop, agentSlug } = pickAtEvent(e);
      if (prop) {
        focusRoomRef.current?.(prop.roomKey);
        onOpenRoomRef.current?.(prop.roomKey, prop.href);
      } else if (agentSlug) {
        onSelectAgentRef.current(agentSlug);
      }
    };

    renderer.domElement.addEventListener("pointerdown", handlePointerDown);
    renderer.domElement.addEventListener("pointermove", handlePointerMove);
    renderer.domElement.addEventListener("pointerup", handlePointerUp);

    // 8. 60FPS Real-Time Loop with GPU Auto-Pause (IntersectionObserver + visibilitychange)
    const clock = new THREE.Clock();
    const projVec = new THREE.Vector3();
    let rafId = 0;
    let isInViewport = true;
    let isTabVisible = !document.hidden;

    const shouldRender = () => isInViewport && isTabVisible;

    const startLoop = () => {
      if (rafId !== 0 || !shouldRender()) return;
      clock.getDelta(); // reset dt spike after pause
      rafId = window.requestAnimationFrame(animate);
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const animate = () => {
      if (!shouldRender()) {
        rafId = 0;
        return;
      }
      rafId = window.requestAnimationFrame(animate);

      const dt = Math.min(0.05, clock.getDelta());
      const elapsed = clock.elapsedTime;
      const liveList = agentsRef.current;
      const liveBySlug = new Map(liveList.map((a) => [a.slug, a]));

      // Smooth Camera Preset Lerp
      if (camGoalPos && camGoalTarget) {
        const lerpAlpha = Math.min(1, dt * 5.5);
        camera.position.lerp(camGoalPos, lerpAlpha);
        controls.target.lerp(camGoalTarget, lerpAlpha);
        if (
          camera.position.distanceTo(camGoalPos) < 0.08 &&
          controls.target.distanceTo(camGoalTarget) < 0.08
        ) {
          camGoalPos = null;
          camGoalTarget = null;
        }
      }

      // Animate Conference Room Holographic Data Crystal & Light
      const meetingNow = isMeetingRef.current;
      const spinSpeed = meetingNow ? 2.4 : 0.75;
      holoCrystal.rotation.y += dt * spinSpeed;
      holoCrystal.rotation.x = Math.sin(elapsed * 1.4) * 0.25;
      holoCrystal.position.y = 1.42 + Math.sin(elapsed * 2.5) * 0.08;
      holoRing.rotation.z -= dt * (meetingNow ? 1.8 : 0.5);
      conferenceLight.intensity = meetingNow
        ? 1.55 + Math.sin(elapsed * 4.5) * 0.45
        : 0.55;

      let idx = 0;
      for (const [slug, rig] of rigMap.entries()) {
        idx++;
        const state = liveBySlug.get(slug);
        const desiredTarget = state?.targetSlug ?? slug;

        if (desiredTarget !== rig.currentTargetSlug) {
          rig.currentTargetSlug = desiredTarget;
          const curPos: Vec2 = {
            x: rig.root.position.x,
            z: rig.root.position.z,
          };
          const goalPos = getGoalPosition3D(slug, desiredTarget);
          const path = findCollisionFreePath(navGrid, curPos, goalPos);
          rig.waypoints = path.length > 0 ? path : [curPos];
          rig.wpIndex = 0;
        }

        let isMovingPhysically = false;
        const nextWp = rig.waypoints[rig.wpIndex];
        if (nextWp) {
          const dx = nextWp.x - rig.root.position.x;
          const dz = nextWp.z - rig.root.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.14) {
            isMovingPhysically = true;
            const step = Math.min(dist, dt * 5.4);
            rig.root.position.x += (dx / dist) * step;
            rig.root.position.z += (dz / dist) * step;

            const targetAngle = Math.atan2(dx, dz);
            let angleDiff = targetAngle - rig.root.rotation.y;
            while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
            while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
            rig.root.rotation.y += angleDiff * Math.min(1, dt * 10);
          } else if (rig.wpIndex + 1 < rig.waypoints.length) {
            rig.wpIndex += 1;
          } else {
            const home = DESK_3D_POSITIONS[slug];
            const desiredRot =
              desiredTarget === "conference-table"
                ? Math.atan2(0 - rig.root.position.x, 1.2 - rig.root.position.z)
                : home?.faceZ === 1
                  ? 0
                  : Math.PI;
            let diff = desiredRot - rig.root.rotation.y;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            rig.root.rotation.y += diff * Math.min(1, dt * 6);
          }
        }

        // Drive all 7 3D Skeleton Joints smoothly
        const t = elapsed + idx * 0.7;
        const effectiveAnim: AgentAnimState = isMovingPhysically
          ? "walking"
          : (state?.animState ?? "idle");

        rig.body.rotation.x = 0;
        rig.head.rotation.z = 0;

        if (effectiveAnim === "walking") {
          const stride = Math.sin(t * 12);
          rig.leftLeg.rotation.x = stride * 0.65;
          rig.rightLeg.rotation.x = -stride * 0.65;
          rig.leftArm.rotation.x = -stride * 0.55;
          rig.rightArm.rotation.x = stride * 0.55;
          rig.body.position.y = Math.abs(Math.cos(t * 12)) * 0.12;
          rig.head.rotation.y = Math.sin(t * 6) * 0.08;
        } else if (effectiveAnim === "typing") {
          rig.leftLeg.rotation.x = 0;
          rig.rightLeg.rotation.x = 0;
          rig.leftArm.rotation.x = -0.95 + Math.sin(t * 18) * 0.22;
          rig.rightArm.rotation.x = -0.95 + Math.cos(t * 18) * 0.22;
          rig.head.rotation.x = 0.12 + Math.sin(t * 6) * 0.06;
          rig.head.rotation.y = Math.sin(t * 3.5) * 0.12;
          rig.body.position.y = 0;
        } else if (effectiveAnim === "debating") {
          rig.leftLeg.rotation.x = 0;
          rig.rightLeg.rotation.x = 0;
          rig.leftArm.rotation.x = -1.1 + Math.sin(t * 11) * 0.45;
          rig.rightArm.rotation.x = -1.4 + Math.cos(t * 12) * 0.5;
          rig.head.rotation.y = Math.sin(t * 9) * 0.22;
          rig.body.position.y = Math.abs(Math.sin(t * 7)) * 0.16;
        } else if (effectiveAnim === "celebrating") {
          rig.leftArm.rotation.x = -2.6 + Math.sin(t * 10) * 0.2;
          rig.rightArm.rotation.x = -2.6 - Math.sin(t * 10) * 0.2;
          rig.body.position.y = Math.abs(Math.sin(t * 8)) * 0.24;
        } else if (effectiveAnim === "talking") {
          rig.leftArm.rotation.x = -0.25;
          rig.rightArm.rotation.x = -0.85 + Math.sin(t * 8) * 0.3;
          rig.head.rotation.y = Math.sin(t * 4) * 0.16;
          rig.body.position.y = 0;
        } else if (effectiveAnim === "sleeping") {
          // Deep desk-nap pose: torso slumped forward onto desk, arms resting forward, head tilted & bobbing with breath
          const breath = Math.sin(t * 1.25);
          rig.leftLeg.rotation.x = 0;
          rig.rightLeg.rotation.x = 0;
          rig.leftArm.rotation.x = -0.82;
          rig.rightArm.rotation.x = -0.82;
          rig.body.rotation.x = 0.24 + breath * 0.045;
          rig.body.position.y = -0.06 + breath * 0.035;
          rig.head.rotation.x = 0.54 + breath * 0.08;
          rig.head.rotation.y = 0;
          rig.head.rotation.z = 0.16 + Math.cos(t * 0.9) * 0.05;
        } else {
          rig.leftLeg.rotation.x = 0;
          rig.rightLeg.rotation.x = 0;
          rig.leftArm.rotation.x = Math.sin(t * 1.8) * 0.08;
          rig.rightArm.rotation.x = -Math.sin(t * 1.8) * 0.08;
          rig.head.rotation.x = 0;
          rig.head.rotation.y = Math.sin(t * 1.2) * 0.18;
          rig.body.position.y = Math.sin(t * 2.2) * 0.03;
        }
        rig.antenna.rotation.z =
          effectiveAnim === "sleeping" ? 0.28 : Math.sin(t * 4) * 0.14;

        // Glow computer monitor brighter when AI is actively running, dim to standby when sleeping!
        if (rig.monitorScreenMat) {
          rig.monitorScreenMat.emissiveIntensity = state?.isSleeping
            ? 0.08
            : state?.isRunning
              ? 0.95 + Math.sin(elapsed * 8) * 0.25
              : 0.42;
        }

        // Update Hi-Res OLED Visor Facial Expression + Natural Eye Blink (keep eyes closed while sleeping)
        const expr: AgentFacialExpression = state?.expression ?? "happy";
        const blinkClosed = state?.isSleeping
          ? true
          : Math.sin(t * 0.75) > 0.97;
        if (rig.lastExpression !== expr || rig.lastBlink !== blinkClosed) {
          paintHiResVisorExpression(rig.visorCtx, expr, blinkClosed);
          rig.visorTexture.needsUpdate = true;
          rig.lastExpression = expr;
          rig.lastBlink = blinkClosed;
        }

        // Project 3D Head Coordinate -> Crisp 2D HTML Name Tag & Speech Bubble
        const labelEl = labelRefs.current[slug];
        if (labelEl) {
          projVec.set(
            rig.root.position.x,
            rig.root.position.y + 2.35,
            rig.root.position.z,
          );
          projVec.project(camera);
          if (projVec.z < 1) {
            const sx = (projVec.x * 0.5 + 0.5) * container.clientWidth;
            const sy = (-projVec.y * 0.5 + 0.5) * container.clientHeight;
            labelEl.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -100%)`;
            labelEl.style.opacity = "1";
          } else {
            labelEl.style.opacity = "0";
          }
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        isInViewport = entries[0]?.isIntersecting ?? true;
        if (shouldRender()) startLoop();
        else stopLoop();
      },
      { threshold: 0.05 },
    );
    observer.observe(container);

    const handleVisibility = () => {
      isTabVisible = !document.hidden;
      if (shouldRender()) startLoop();
      else stopLoop();
    };
    document.addEventListener("visibilitychange", handleVisibility);

    startLoop();

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", handleResize);

    return () => {
      stopLoop();
      observer.disconnect();
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("resize", handleResize);
      renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerup", handlePointerUp);
      controls.dispose();
      woodLightTex.dispose();
      woodRichTex.dispose();
      corridorTex.dispose();
      carpetCoolTex.dispose();
      carpetWarmTex.dispose();
      for (const rig of rigMap.values()) {
        rig.visorTexture.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#cfe4f8]">
      {/* Real WebGL Three.js Canvas Mount */}
      <div
        ref={containerRef}
        className="h-full w-full cursor-grab active:cursor-grabbing"
      />

      {/* Camera Preset Controls (top-right) */}
      <div className="absolute right-3.5 top-3.5 z-30 flex items-center gap-1 rounded-xl border border-white/60 bg-slate-950/80 p-1 text-[11px] font-semibold text-white shadow-lg backdrop-blur-md">
        {(
          [
            { id: "overview", label: "Toàn cảnh 3D" },
            { id: "meeting", label: "Zoom Phòng Họp" },
            { id: "front", label: "Góc thấp" },
          ] as const
        ).map((btn) => (
          <button
            key={btn.id}
            type="button"
            onClick={() => cameraPresetRef.current?.(btn.id)}
            className={`rounded-lg px-2.5 py-1 transition-colors ${
              activePreset === btn.id
                ? "bg-indigo-500 text-white shadow-xs"
                : "text-white/85 hover:bg-white/15"
            }`}
          >
            {btn.label}
          </button>
        ))}
      </div>

      {/* Interaction Hint (bottom-right) */}
      <div className="pointer-events-none absolute bottom-14 right-3.5 z-30 hidden rounded-lg bg-slate-950/70 px-2.5 py-1 text-[10px] font-medium text-white/90 backdrop-blur-xs sm:block">
        Bấm trực tiếp vào đồ vật 3D (Tủ sách, Bảng trắng, Server, Bàn họp, Quầy cafe...) hoặc AI để mở chức năng
      </div>

      {/* Hover Tooltip when pointing at an Interactive 3D Object */}
      {hoveredProp && (
        <div
          style={{
            left: hoveredProp.x + 14,
            top: hoveredProp.y - 12,
          }}
          className="pointer-events-none absolute z-40 rounded-xl border border-indigo-400/70 bg-slate-950/92 px-3 py-1.5 text-white shadow-2xl backdrop-blur-md"
        >
          <p className="text-[11px] font-bold">{hoveredProp.meta.label}</p>
          <p className="text-[10px] text-indigo-200">{hoveredProp.meta.hint}</p>
        </div>
      )}

      {/* Projected Razor-Sharp 3D-Anchored Name Tags (ABOVE head, NO circles!) & Speech Bubbles */}
      <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
        {agents.map((agent) => (
          <div
            key={agent.id}
            ref={(el) => {
              labelRefs.current[agent.slug] = el;
            }}
            style={{ left: 0, top: 0, opacity: 0 }}
            className="pointer-events-auto absolute flex flex-col items-center will-change-transform"
          >
            {agent.bubbleText && (
              <div
                className={`mb-1.5 w-56 rounded-xl border p-2 text-left shadow-xl backdrop-blur-md ${
                  agent.bubbleTone === "rose"
                    ? "border-rose-500 bg-rose-50/95 text-rose-950"
                    : agent.bubbleTone === "emerald"
                      ? "border-emerald-500 bg-emerald-50/95 text-emerald-950"
                      : "border-blue-400 bg-white/95 text-slate-900"
                }`}
              >
                <div className="mb-0.5 flex items-center justify-between gap-1">
                  <span className="truncate text-[9px] font-bold">
                    {agent.name}
                  </span>
                  <span className="shrink-0 rounded-full bg-black/10 px-1.5 py-0.5 text-[8px] font-semibold">
                    {agent.bubbleBadge}
                  </span>
                </div>
                <p className="line-clamp-3 text-[10px] leading-snug">
                  {agent.bubbleText}
                </p>
              </div>
            )}

            {!agent.bubbleText && agent.isSleeping ? (
              <div className="mb-1 flex flex-col items-center">
                {/* Floating Z z z particles */}
                <div className="relative h-6 w-14 overflow-visible">
                  <span
                    className="animate-sleep-z absolute left-2 bottom-0 text-[10px] font-black text-sky-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]"
                    style={{ animationDelay: "0s" }}
                  >
                    z
                  </span>
                  <span
                    className="animate-sleep-z absolute left-5 bottom-0 text-xs font-black text-amber-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]"
                    style={{ animationDelay: "0.75s" }}
                  >
                    Z
                  </span>
                  <span
                    className="animate-sleep-z absolute left-8 bottom-0 text-sm font-black text-indigo-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]"
                    style={{ animationDelay: "1.5s" }}
                  >
                    Z
                  </span>
                </div>
                {/* Animated translucent cartoon sleep bubble + cloud pill */}
                <div className="flex items-center gap-1.5 rounded-full border border-sky-300/60 bg-slate-950/90 px-2 py-0.5 shadow-lg backdrop-blur-sm">
                  <span
                    className="animate-sleep-bubble relative inline-block h-3 w-3 rounded-full border border-sky-200/90 shadow-[0_0_8px_rgba(56,189,248,0.75)]"
                    style={{
                      background:
                        "radial-gradient(circle at 30% 30%, rgba(255,255,255,0.95), rgba(125,211,252,0.75) 55%, rgba(56,189,248,0.45))",
                    }}
                  />
                  <span className="whitespace-nowrap text-[9px] font-semibold text-amber-200">
                    Đang ngủ...
                  </span>
                </div>
              </div>
            ) : (
              !agent.bubbleText &&
              agent.emoteBadge && (
                <span className="mb-0.5 whitespace-nowrap rounded-full border border-white/80 bg-white/95 px-2 py-0.5 text-[9px] font-semibold text-slate-800 shadow-sm">
                  {agent.emoteBadge}
                </span>
              )
            )}

            <button
              type="button"
              onClick={() => onSelectAgent(agent.slug)}
              className={`max-w-[114px] truncate rounded-md px-1.5 py-0.5 text-[9px] font-bold shadow-md transition-transform hover:scale-105 ${
                agent.isSleeping
                  ? "border border-amber-400/60 bg-amber-950/90 text-amber-200"
                  : agent.isDebating
                    ? "bg-rose-600 text-white"
                    : agent.isWalking
                      ? "bg-amber-500 text-white"
                      : agent.isRunning
                        ? "bg-blue-600 text-white"
                        : "bg-slate-900/85 text-white"
              }`}
            >
              {agent.isSleeping
                ? `💤 ${agent.name.replace(/^AI\s+/i, "")}`
                : agent.isDebating
                  ? `🔥 ${agent.name.replace(/^AI\s+/i, "")}`
                  : agent.isRunning
                    ? `⌨️ ${agent.name.replace(/^AI\s+/i, "")}`
                    : agent.name.replace(/^AI\s+/i, "")}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
