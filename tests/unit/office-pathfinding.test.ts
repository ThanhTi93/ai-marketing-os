import { describe, expect, it } from "vitest";
import {
  buildOfficeNavGrid,
  findCollisionFreePath,
  type DeskSpec,
  type RoomWallSpec,
  type Vec2,
} from "@/components/shared/office-3d/pathfinding";

const ROOMS: RoomWallSpec[] = [
  { minX: -17, maxX: -6, minZ: -11, maxZ: -4.2, doorSide: "south", doorPos: -11.5, doorWidth: 2.2 },
  { minX: -5, maxX: 5, minZ: -11, maxZ: -4.2, doorSide: "south", doorPos: 0, doorWidth: 2.4 },
  { minX: 6, maxX: 17, minZ: -11, maxZ: -4.2, doorSide: "south", doorPos: 11.5, doorWidth: 2.2 },
  { minX: -17, maxX: -7.2, minZ: -1.4, maxZ: 3.8, doorSide: "east", doorPos: 1.2, doorWidth: 2.0 },
  { minX: 7.2, maxX: 17, minZ: -1.4, maxZ: 3.8, doorSide: "west", doorPos: 1.2, doorWidth: 2.0 },
  { minX: -17, maxX: -0.8, minZ: 6.2, maxZ: 11.2, doorSide: "north", doorPos: -9, doorWidth: 2.4 },
  { minX: 0.8, maxX: 17, minZ: 6.2, maxZ: 11.2, doorSide: "north", doorPos: 9, doorWidth: 2.4 },
];

const DESKS: Record<string, DeskSpec> = {
  "market-researcher": { x: -14.8, z: -7.5, faceZ: -1 },
  "marketing-director": { x: 0, z: -7.5, faceZ: 1, isExecutive: true },
  "video-creator": { x: 8.6, z: -9.2, faceZ: -1 },
  "content-writer": { x: 8.6, z: -6.2, faceZ: -1 },
  "content-critic": { x: -14.4, z: 1.2, faceZ: -1 },
  "growth-optimizer": { x: 14.4, z: 1.2, faceZ: -1 },
  "website-manager": { x: -4.2, z: 8.8, faceZ: -1 },
  "lead-generation": { x: 4.2, z: 8.8, faceZ: -1 },
};

const PLANTS: Vec2[] = [
  { x: -16.1, z: -10.2 },
  { x: 16.1, z: 10.4 },
];

function pointHitsAnyObstacle(
  p: Vec2,
  obstacles: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>,
): boolean {
  return obstacles.some(
    (b) => p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ,
  );
}

function assertPathAvoidsAllObstacles(
  path: Vec2[],
  obstacles: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>,
) {
  expect(path.length).toBeGreaterThan(1);
  // Check every intermediate waypoint segment (skipping the tiny final snap into a seat)
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]!;
    const b = path[i + 1]!;
    const steps = Math.max(4, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.15));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const pt = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      expect(pointHitsAnyObstacle(pt, obstacles)).toBe(false);
    }
  }
}

describe("3D Office A* Collision-Free Pathfinding", () => {
  const nav = buildOfficeNavGrid(ROOMS, DESKS, PLANTS);

  it("routes Website Manager to Marketing Director and back without crossing any wall, desk, or conference table", () => {
    const start: Vec2 = { x: -4.2, z: 9.7 };
    const directorVisit: Vec2 = { x: 0, z: -5.6 };

    const toDirector = findCollisionFreePath(nav, start, directorVisit);
    assertPathAvoidsAllObstacles(toDirector, nav.obstacles);

    const backHome = findCollisionFreePath(nav, directorVisit, start);
    assertPathAvoidsAllObstacles(backHome, nav.obstacles);
  });

  it("routes Video Creator (back row) around Content Writer's desk and out the doorway", () => {
    const start: Vec2 = { x: 8.6, z: -8.3 };
    const goal: Vec2 = { x: 2.9, z: 1.2 }; // Conference room east seat

    const path = findCollisionFreePath(nav, start, goal);
    assertPathAvoidsAllObstacles(path, nav.obstacles);
  });

  it("routes agents inside the Conference Room cleanly around the oval table", () => {
    const northDoor: Vec2 = { x: 0, z: -1.4 };
    const westSeat: Vec2 = { x: -3.2, z: 1.2 };
    const eastSeat: Vec2 = { x: 3.2, z: 1.2 };

    assertPathAvoidsAllObstacles(
      findCollisionFreePath(nav, northDoor, westSeat),
      nav.obstacles,
    );
    assertPathAvoidsAllObstacles(
      findCollisionFreePath(nav, northDoor, eastSeat),
      nav.obstacles,
    );
  });
});
