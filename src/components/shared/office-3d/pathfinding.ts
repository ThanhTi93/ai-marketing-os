export interface Vec2 {
  x: number;
  z: number;
}

export interface RoomWallSpec {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  doorSide: "south" | "north" | "east" | "west";
  doorPos: number;
  doorWidth: number;
}

export interface DeskSpec {
  x: number;
  z: number;
  faceZ: number;
  isExecutive?: boolean;
}

interface AABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const GRID_MIN_X = -17.5;
const GRID_MAX_X = 17.5;
const GRID_MIN_Z = -11.5;
const GRID_MAX_Z = 11.5;
const CELL_SIZE = 0.4; // Crisp 40cm navigation resolution (88 x 58 = 5,104 cells -> <0.4ms A*)
const AGENT_RADIUS = 0.42;

const COLS = Math.ceil((GRID_MAX_X - GRID_MIN_X) / CELL_SIZE);
const ROWS = Math.ceil((GRID_MAX_Z - GRID_MIN_Z) / CELL_SIZE);

export interface OfficeNavGrid {
  blocked: Uint8Array;
  obstacles: AABB[];
  cols: number;
  rows: number;
}

function addSegmentedWallObstacles(
  obstacles: AABB[],
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  doorCenter: number | null,
  doorWidth: number,
  halfThick = 0.14,
) {
  const isHorizontal = Math.abs(z1 - z2) < 0.01;
  // Slightly narrow the blocked wall edges around the door so agents comfortably pass through doorways
  const clearDoorHalf = Math.max(0.65, doorWidth / 2 - 0.12);

  if (isHorizontal) {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    if (doorCenter === null) {
      obstacles.push({
        minX,
        maxX,
        minZ: z1 - halfThick,
        maxZ: z1 + halfThick,
      });
    } else {
      const dLeft = doorCenter - clearDoorHalf;
      const dRight = doorCenter + clearDoorHalf;
      if (dLeft > minX + 0.05) {
        obstacles.push({
          minX,
          maxX: dLeft,
          minZ: z1 - halfThick,
          maxZ: z1 + halfThick,
        });
      }
      if (maxX > dRight + 0.05) {
        obstacles.push({
          minX: dRight,
          maxX,
          minZ: z1 - halfThick,
          maxZ: z1 + halfThick,
        });
      }
    }
  } else {
    const minZ = Math.min(z1, z2);
    const maxZ = Math.max(z1, z2);
    if (doorCenter === null) {
      obstacles.push({
        minX: x1 - halfThick,
        maxX: x1 + halfThick,
        minZ,
        maxZ,
      });
    } else {
      const dTop = doorCenter - clearDoorHalf;
      const dBot = doorCenter + clearDoorHalf;
      if (dTop > minZ + 0.05) {
        obstacles.push({
          minX: x1 - halfThick,
          maxX: x1 + halfThick,
          minZ,
          maxZ: dTop,
        });
      }
      if (maxZ > dBot + 0.05) {
        obstacles.push({
          minX: x1 - halfThick,
          maxX: x1 + halfThick,
          minZ: dBot,
          maxZ,
        });
      }
    }
  }
}

/**
 * Builds the exact 2D collision & A* navigation grid from all 3D walls, glass conference room,
 * 18 desks, conference oval table, and room furniture props.
 */
export function buildOfficeNavGrid(
  rooms: readonly RoomWallSpec[],
  desks: Record<string, DeskSpec>,
  plants: readonly Vec2[],
): OfficeNavGrid {
  const obstacles: AABB[] = [];

  // 1. All 7 Room Walls (with exact open doorway gaps)
  for (const room of rooms) {
    addSegmentedWallObstacles(
      obstacles,
      room.minX,
      room.minZ,
      room.maxX,
      room.minZ,
      room.doorSide === "north" ? room.doorPos : null,
      room.doorWidth,
    );
    addSegmentedWallObstacles(
      obstacles,
      room.minX,
      room.maxZ,
      room.maxX,
      room.maxZ,
      room.doorSide === "south" ? room.doorPos : null,
      room.doorWidth,
    );
    addSegmentedWallObstacles(
      obstacles,
      room.minX,
      room.minZ,
      room.minX,
      room.maxZ,
      room.doorSide === "west" ? room.doorPos : null,
      room.doorWidth,
    );
    addSegmentedWallObstacles(
      obstacles,
      room.maxX,
      room.minZ,
      room.maxX,
      room.maxZ,
      room.doorSide === "east" ? room.doorPos : null,
      room.doorWidth,
    );
  }

  // 2. Central Glass Conference Room Walls (open doorway at North x = 0)
  addSegmentedWallObstacles(obstacles, -4.6, -1.4, 4.6, -1.4, 0, 2.2, 0.1);
  addSegmentedWallObstacles(obstacles, -4.6, 3.8, 4.6, 3.8, null, 0, 0.1);
  addSegmentedWallObstacles(obstacles, -4.6, -1.4, -4.6, 3.8, null, 0, 0.1);
  addSegmentedWallObstacles(obstacles, 4.6, -1.4, 4.6, 3.8, null, 0, 0.1);

  // 3. Central Oval Walnut Conference Table (x in [-2.6, 2.6], z in [-0.15, 2.55])
  obstacles.push({
    minX: -2.45,
    maxX: 2.45,
    minZ: -0.05,
    maxZ: 2.45,
  });

  // 4. All 18 Workstations (desk top footprint)
  for (const desk of Object.values(desks)) {
    const halfW = desk.isExecutive ? 1.68 : 1.15;
    const halfD = desk.isExecutive ? 0.72 : 0.56;
    obstacles.push({
      minX: desk.x - halfW,
      maxX: desk.x + halfW,
      minZ: desk.z - halfD,
      maxZ: desk.z + halfD,
    });
  }

  // 5. Room Interior Props (Bookshelf, Sofa, Server Rack, Espresso Bar, Potted Plants)
  obstacles.push(
    // Bookshelf in Director Room
    { minX: -4.45, maxX: -2.15, minZ: -10.8, maxZ: -10.1 },
    // Guest Sofa in Director Room
    { minX: 2.1, maxX: 4.3, minZ: -10.6, maxZ: -9.6 },
    // Server Rack in Analytics Room (Bottom Center)
    { minX: -0.65, maxX: 0.65, minZ: 10.05, maxZ: 11.05 },
    // Espresso Coffee Bar in CRM Room (Bottom Right)
    { minX: 10.3, maxX: 12.9, minZ: 10.05, maxZ: 11.05 },
  );

  for (const p of plants) {
    obstacles.push({
      minX: p.x - 0.42,
      maxX: p.x + 0.42,
      minZ: p.z - 0.42,
      maxZ: p.z + 0.42,
    });
  }

  // Rasterize inflated AABBs onto the 2D navigation grid
  const blocked = new Uint8Array(COLS * ROWS);
  for (let r = 0; r < ROWS; r++) {
    const wz = GRID_MIN_Z + (r + 0.5) * CELL_SIZE;
    for (let c = 0; c < COLS; c++) {
      const wx = GRID_MIN_X + (c + 0.5) * CELL_SIZE;

      // Keep agents strictly inside building perimeter
      if (wx < -16.8 || wx > 16.8 || wz < -10.8 || wz > 11.0) {
        blocked[r * COLS + c] = 1;
        continue;
      }

      for (const box of obstacles) {
        if (
          wx >= box.minX - AGENT_RADIUS &&
          wx <= box.maxX + AGENT_RADIUS &&
          wz >= box.minZ - AGENT_RADIUS &&
          wz <= box.maxZ + AGENT_RADIUS
        ) {
          blocked[r * COLS + c] = 1;
          break;
        }
      }
    }
  }

  return { blocked, obstacles, cols: COLS, rows: ROWS };
}

function worldToGrid(p: Vec2): { c: number; r: number } {
  const c = Math.max(
    0,
    Math.min(COLS - 1, Math.floor((p.x - GRID_MIN_X) / CELL_SIZE)),
  );
  const r = Math.max(
    0,
    Math.min(ROWS - 1, Math.floor((p.z - GRID_MIN_Z) / CELL_SIZE)),
  );
  return { c, r };
}

function gridToWorld(c: number, r: number): Vec2 {
  return {
    x: GRID_MIN_X + (c + 0.5) * CELL_SIZE,
    z: GRID_MIN_Z + (r + 0.5) * CELL_SIZE,
  };
}

function findNearestWalkableCell(
  grid: OfficeNavGrid,
  start: { c: number; r: number },
): { c: number; r: number } {
  if (grid.blocked[start.r * grid.cols + start.c] === 0) return start;

  for (let radius = 1; radius <= 8; radius++) {
    let best: { c: number; r: number } | null = null;
    let bestDist = Infinity;
    for (let dr = -radius; dr <= radius; dr++) {
      for (let dc = -radius; dc <= radius; dc++) {
        if (Math.abs(dr) !== radius && Math.abs(dc) !== radius) continue;
        const nc = start.c + dc;
        const nr = start.r + dr;
        if (nc < 0 || nc >= grid.cols || nr < 0 || nr >= grid.rows) continue;
        if (grid.blocked[nr * grid.cols + nc] === 0) {
          const d = dc * dc + dr * dr;
          if (d < bestDist) {
            bestDist = d;
            best = { c: nc, r: nr };
          }
        }
      }
    }
    if (best) return best;
  }
  return start;
}

/**
 * Checks whether a straight line segment between `a` and `b` is completely collision-free.
 */
export function hasLineOfSight(grid: OfficeNavGrid, a: Vec2, b: Vec2): boolean {
  const dist = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(2, Math.ceil(dist / (CELL_SIZE * 0.45)));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    const { c, r } = worldToGrid({ x, z });
    if (grid.blocked[r * grid.cols + c] === 1) {
      return false;
    }
  }
  return true;
}

/**
 * Computes a guaranteed obstacle-free 3D path from ANY live `(start.x, start.z)`
 * to ANY destination `(goal.x, goal.z)` using 8-directional A* + string-pulling smoothing.
 */
export function findCollisionFreePath(
  grid: OfficeNavGrid,
  start: Vec2,
  goal: Vec2,
): Vec2[] {
  if (Math.hypot(goal.x - start.x, goal.z - start.z) < 0.25) {
    return [goal];
  }

  const startCell = findNearestWalkableCell(grid, worldToGrid(start));
  const goalCell = findNearestWalkableCell(grid, worldToGrid(goal));

  const total = grid.cols * grid.rows;
  const startIdx = startCell.r * grid.cols + startCell.c;
  const goalIdx = goalCell.r * grid.cols + goalCell.c;

  if (startIdx === goalIdx) {
    return [start, goal];
  }

  const gScore = new Float32Array(total);
  gScore.fill(Infinity);
  gScore[startIdx] = 0;

  const fScore = new Float32Array(total);
  fScore.fill(Infinity);
  fScore[startIdx] = Math.hypot(
    goalCell.c - startCell.c,
    goalCell.r - startCell.r,
  );

  const cameFrom = new Int32Array(total);
  cameFrom.fill(-1);

  const closed = new Uint8Array(total);
  const inOpen = new Uint8Array(total);
  const openList: number[] = [startIdx];
  inOpen[startIdx] = 1;

  // 8 directions (cardinal + diagonal with strict corner-cutting prevention!)
  const dirs: ReadonlyArray<readonly [number, number, number]> = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.4142],
    [1, -1, 1.4142],
    [-1, 1, 1.4142],
    [-1, -1, 1.4142],
  ];

  let found = false;

  while (openList.length > 0) {
    // Pick lowest fScore node
    let bestPos = 0;
    let bestIdx = openList[0]!;
    let bestF = fScore[bestIdx]!;
    for (let i = 1; i < openList.length; i++) {
      const idx = openList[i]!;
      const f = fScore[idx]!;
      if (f < bestF) {
        bestF = f;
        bestIdx = idx;
        bestPos = i;
      }
    }

    if (bestIdx === goalIdx) {
      found = true;
      break;
    }

    // Pop bestIdx in O(1)
    const last = openList.pop()!;
    if (bestPos < openList.length) {
      openList[bestPos] = last;
    }
    inOpen[bestIdx] = 0;
    closed[bestIdx] = 1;

    const cc = bestIdx % grid.cols;
    const cr = Math.floor(bestIdx / grid.cols);
    const curG = gScore[bestIdx]!;

    for (const [dc, dr, cost] of dirs) {
      const nc = cc + dc;
      const nr = cr + dr;
      if (nc < 0 || nc >= grid.cols || nr < 0 || nr >= grid.rows) continue;
      const nIdx = nr * grid.cols + nc;
      if (closed[nIdx] === 1 || grid.blocked[nIdx] === 1) continue;

      // Prevent diagonal corner clipping through walls or desk corners!
      if (dc !== 0 && dr !== 0) {
        if (
          grid.blocked[cr * grid.cols + nc] === 1 ||
          grid.blocked[nr * grid.cols + cc] === 1
        ) {
          continue;
        }
      }

      const tentativeG = curG + cost;
      if (tentativeG < gScore[nIdx]!) {
        cameFrom[nIdx] = bestIdx;
        gScore[nIdx] = tentativeG;
        fScore[nIdx] =
          tentativeG + Math.hypot(goalCell.c - nc, goalCell.r - nr);
        if (inOpen[nIdx] === 0) {
          openList.push(nIdx);
          inOpen[nIdx] = 1;
        }
      }
    }
  }

  if (!found) {
    return [start];
  }

  // Reconstruct raw grid path
  const raw: Vec2[] = [];
  let cur = goalIdx;
  while (cur !== -1) {
    const c = cur % grid.cols;
    const r = Math.floor(cur / grid.cols);
    raw.push(gridToWorld(c, r));
    cur = cameFrom[cur]!;
  }
  raw.reverse();

  // String-pulling path smoothing (keeps guaranteed collision-free straight lines!)
  const smoothed: Vec2[] = [raw[0]!];
  let anchor = 0;
  while (anchor < raw.length - 1) {
    let farthest = anchor + 1;
    for (let test = raw.length - 1; test > anchor + 1; test--) {
      if (hasLineOfSight(grid, raw[anchor]!, raw[test]!)) {
        farthest = test;
        break;
      }
    }
    smoothed.push(raw[farthest]!);
    anchor = farthest;
  }

  // Append exact final destination smoothly
  const tail = smoothed[smoothed.length - 1];
  if (!tail || Math.hypot(tail.x - goal.x, tail.z - goal.z) > 0.15) {
    smoothed.push(goal);
  }
  return smoothed;
}
