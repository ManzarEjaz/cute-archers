import {
  Direction,
  GardenMazeData,
  MAZE_COLS,
  MAZE_ROWS,
  TILE_SIZE,
  TileKind,
} from './chaseTypes';
import { mulberry32 } from './physics';

/**
 * Pure formula-based procedural Pac-Man garden maze generator.
 * Never loads static saved maps — every seed builds a fresh braided maze
 * with BOTH left/right AND top/bottom infinite wrap-around garden gates,
 * closer high-intensity spawns, soft clover grass, and sparkling puddles.
 */
export function generateGardenMaze(seed: number): GardenMazeData {
  const rand = mulberry32(seed);
  const cols = MAZE_COLS; // 19 (odd)
  const rows = MAZE_ROWS; // 13 (odd)

  // Start filled with blooming hedges (1)
  const tiles: TileKind[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => 1 as TileKind)
  );

  const inBounds = (c: number, r: number) => c > 0 && c < cols - 1 && r > 0 && r < rows - 1;

  // 1) Procedural Recursive Backtracker carving odd-coordinate corridors
  const visited: boolean[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => false)
  );

  const stack: Array<{ c: number; r: number }> = [{ c: 1, r: 1 }];
  visited[1][1] = true;
  tiles[1][1] = 0;

  const dirs = [
    { dc: 2, dr: 0 },
    { dc: -2, dr: 0 },
    { dc: 0, dr: 2 },
    { dc: 0, dr: -2 },
  ];

  while (stack.length > 0) {
    const cur = stack[stack.length - 1];
    const shuffled = [...dirs];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    let carved = false;
    for (const d of shuffled) {
      const nc = cur.c + d.dc;
      const nr = cur.r + d.dr;
      if (inBounds(nc, nr) && !visited[nr][nc]) {
        visited[nr][nc] = true;
        tiles[cur.r + d.dr / 2][cur.c + d.dc / 2] = 0;
        tiles[nr][nc] = 0;
        stack.push({ c: nc, r: nr });
        carved = true;
        break;
      }
    }
    if (!carved) stack.pop();
  }

  // 2) Braid dead ends (~82% removed) so this plays like Pac-Man with thrilling loops
  const cardinals = [
    { dc: 1, dr: 0 },
    { dc: -1, dr: 0 },
    { dc: 0, dr: 1 },
    { dc: 0, dr: -1 },
  ];

  for (let r = 1; r < rows - 1; r += 2) {
    for (let c = 1; c < cols - 1; c += 2) {
      let openNeighbors = 0;
      const closedWalls: Array<{ c: number; r: number }> = [];
      for (const d of cardinals) {
        const wc = c + d.dc;
        const wr = r + d.dr;
        const bc = c + d.dc * 2;
        const br = r + d.dr * 2;
        if (tiles[wr][wc] === 0) {
          openNeighbors++;
        } else if (inBounds(bc, br)) {
          closedWalls.push({ c: wc, r: wr });
        }
      }
      if (openNeighbors <= 1 && closedWalls.length > 0 && rand() < 0.82) {
        const pick = closedWalls[Math.floor(rand() * closedWalls.length)];
        tiles[pick.r][pick.c] = 0;
      }
    }
  }

  // Extra scenic courtyard loops so chases stay fluid and high-energy
  for (let i = 0; i < 16; i++) {
    const r = 1 + Math.floor(rand() * (rows - 2));
    const c = 2 + Math.floor(rand() * (cols - 4));
    if (tiles[r][c] === 1) {
      const horizOpen = tiles[r][c - 1] === 0 && tiles[r][c + 1] === 0;
      const vertOpen = r > 1 && r < rows - 2 && tiles[r - 1][c] === 0 && tiles[r + 1][c] === 0;
      if (horizOpen !== vertOpen) {
        tiles[r][c] = 0;
      }
    }
  }

  // 3a) Left/Right infinite wrap-around garden gate on center odd row (row 5)
  const midRow = Math.floor(rows / 2);
  const gateRow = midRow % 2 === 1 ? midRow : midRow - 1; // 5
  tiles[gateRow][0] = 0;
  tiles[gateRow][1] = 0;
  tiles[gateRow][cols - 1] = 0;
  tiles[gateRow][cols - 2] = 0;

  // 3b) Top/Bottom infinite wrap-around garden gate on center odd col (col 9)
  const midCol = Math.floor(cols / 2);
  const gateCol = midCol % 2 === 1 ? midCol : midCol - 1; // 9
  tiles[0][gateCol] = 0;
  tiles[1][gateCol] = 0;
  tiles[rows - 1][gateCol] = 0;
  tiles[rows - 2][gateCol] = 0;

  // 4) High-intensity closer spawns near the heart of the garden (~4.5 tiles apart!)
  //    Both (7, 5) and (11, 7) are odd coordinates so always guaranteed carved & connected.
  const p1Spawn = { col: 7, row: 5 };
  const p2Spawn = { col: 11, row: 7 };
  tiles[p1Spawn.row][p1Spawn.col] = 0;
  tiles[p2Spawn.row][p2Spawn.col] = 0;

  // 5) Formulaic trigonometric noise field for organic Soft Clover Grass (2)
  //    and Sparkling Water Puddles (3) on open pathways
  const phaseA = rand() * Math.PI * 2;
  const phaseB = rand() * Math.PI * 2;
  const phaseC = rand() * Math.PI * 2;

  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      if (tiles[r][c] !== 0) continue;
      // Keep exact spawn launch tiles fast and clear
      if (Math.hypot(c - p1Spawn.col, r - p1Spawn.row) <= 1.2) continue;
      if (Math.hypot(c - p2Spawn.col, r - p2Spawn.row) <= 1.2) continue;

      const field =
        Math.sin(c * 0.65 + phaseA) * Math.cos(r * 0.72 + phaseB) +
        0.5 * Math.sin((c + r) * 0.55 + phaseC);

      if (field > 0.72) {
        tiles[r][c] = 3; // Sparkling garden puddle (stronger slow)
      } else if (field < -0.52) {
        tiles[r][c] = 2; // Soft clover grass (moderate slow)
      }
    }
  }

  // 6) Cute decorative flowers blooming on hedge tiles
  const flowerColors = ['#FFD1DC', '#FFE680', '#FFFFFF', '#C9E4FF', '#F9B2C2'];
  const flowerDecor: GardenMazeData['flowerDecor'] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (tiles[r][c] === 1 && rand() < 0.36) {
        flowerDecor.push({
          col: c,
          row: r,
          color: flowerColors[Math.floor(rand() * flowerColors.length)],
          offsetX: (rand() - 0.5) * 18,
          offsetY: (rand() - 0.5) * 16,
        });
      }
    }
  }

  return {
    seed,
    cols,
    rows,
    tiles,
    tunnelRow: gateRow,
    tunnelCol: gateCol,
    flowerDecor,
    p1Spawn,
    p2Spawn,
  };
}

export function tileCenterX(col: number): number {
  return col * TILE_SIZE + TILE_SIZE * 0.5;
}

export function tileCenterY(row: number): number {
  return row * TILE_SIZE + TILE_SIZE * 0.5;
}

export function worldToTile(x: number, y: number): { col: number; row: number } {
  return {
    col: Math.max(0, Math.min(MAZE_COLS - 1, Math.floor(x / TILE_SIZE))),
    row: Math.max(0, Math.min(MAZE_ROWS - 1, Math.floor(y / TILE_SIZE))),
  };
}

export function isWalkable(maze: GardenMazeData, col: number, row: number): boolean {
  // Left/Right infinite gate
  if (col < 0 || col >= maze.cols) {
    return row === maze.tunnelRow;
  }
  // Top/Bottom infinite gate
  if (row < 0 || row >= maze.rows) {
    return col === maze.tunnelCol;
  }
  return maze.tiles[row][col] !== 1;
}

export function getTerrainSpeedMultiplier(maze: GardenMazeData, x: number, y: number): number {
  const { col, row } = worldToTile(x, y);
  const tile = maze.tiles[row]?.[col] ?? 0;
  if (tile === 3) return 0.58; // Water puddle slows strongly
  if (tile === 2) return 0.74; // Soft clover grass slows gently
  return 1.0;
}

export function dirToDelta(dir: Direction): { dc: number; dr: number } {
  if (dir === 'up') return { dc: 0, dr: -1 };
  if (dir === 'down') return { dc: 0, dr: 1 };
  if (dir === 'left') return { dc: -1, dr: 0 };
  if (dir === 'right') return { dc: 1, dr: 0 };
  return { dc: 0, dr: 0 };
}

/**
 * Checks whether either player (Common Hedge Jump!) can leap over a hedge block
 * or puddle in `facing` direction and land safely on a walkable tile 2 tiles ahead.
 */
export function computeHedgeJumpTarget(
  maze: GardenMazeData,
  fromX: number,
  fromY: number,
  facing: Direction
): { toX: number; toY: number } | null {
  const { col, row } = worldToTile(fromX, fromY);
  const { dc, dr } = dirToDelta(facing);
  if (dc === 0 && dr === 0) return null;

  const landC = col + dc * 2;
  const landR = row + dr * 2;

  if (landC < 1 || landC >= maze.cols - 1 || landR < 1 || landR >= maze.rows - 1) return null;

  if (maze.tiles[landR]?.[landC] !== 1) {
    return { toX: tileCenterX(landC), toY: tileCenterY(landR) };
  }

  return null;
}

/**
 * Picks a random open tile in the garden far enough from occupied tiles.
 */
export function pickOpenGardenTile(
  maze: GardenMazeData,
  avoidTiles: Array<{ col: number; row: number }>,
  minDist = 2.4
): { col: number; row: number } | null {
  const candidates: Array<{ col: number; row: number }> = [];
  for (let r = 1; r < maze.rows - 1; r++) {
    for (let c = 1; c < maze.cols - 1; c++) {
      if (maze.tiles[r][c] === 1) continue;
      const ok = avoidTiles.every((a) => Math.hypot(a.col - c, a.row - r) >= minDist);
      if (ok) candidates.push({ col: c, row: r });
    }
  }
  if (candidates.length === 0) return null;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function wrapNeighbor(
  maze: GardenMazeData,
  c: number,
  r: number,
  dc: number,
  dr: number
): { nc: number; nr: number } | null {
  let nc = c + dc;
  let nr = r + dr;
  if (nr === maze.tunnelRow) {
    if (nc < 0) nc = maze.cols - 1;
    else if (nc >= maze.cols) nc = 0;
  }
  if (nc === maze.tunnelCol) {
    if (nr < 0) nr = maze.rows - 1;
    else if (nr >= maze.rows) nr = 0;
  }
  if (nr < 0 || nr >= maze.rows || nc < 0 || nc >= maze.cols) return null;
  if (maze.tiles[nr][nc] === 1) return null;
  return { nc, nr };
}

/**
 * Fast BFS shortest-path direction solver for the Cute Bot in Garden Chase.
 * Supports both Left/Right AND Top/Bottom infinite wrap-around gates!
 */
export function computeBotMazeDirection(
  maze: GardenMazeData,
  fromCol: number,
  fromRow: number,
  targetCol: number,
  targetRow: number,
  mode: 'chase' | 'flee'
): Direction {
  const allDirs: Direction[] = ['up', 'down', 'left', 'right'];

  const dist: number[][] = Array.from({ length: maze.rows }, () =>
    Array.from({ length: maze.cols }, () => -1)
  );
  const queue: Array<{ c: number; r: number }> = [{ c: targetCol, r: targetRow }];
  dist[targetRow][targetCol] = 0;

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    for (const d of allDirs) {
      const { dc, dr } = dirToDelta(d);
      const next = wrapNeighbor(maze, cur.c, cur.r, dc, dr);
      if (!next || dist[next.nr][next.nc] !== -1) continue;
      dist[next.nr][next.nc] = dist[cur.r][cur.c] + 1;
      queue.push({ c: next.nc, r: next.nr });
    }
  }

  if (mode === 'chase') {
    let bestDir: Direction = 'none';
    let bestScore = Infinity;
    for (const d of allDirs) {
      const { dc, dr } = dirToDelta(d);
      const next = wrapNeighbor(maze, fromCol, fromRow, dc, dr);
      if (!next) continue;
      const tileDist = dist[next.nr][next.nc];
      if (tileDist === -1) continue;
      const terrainPenalty = maze.tiles[next.nr][next.nc] === 3 ? 0.65 : maze.tiles[next.nr][next.nc] === 2 ? 0.3 : 0;
      const score = tileDist + terrainPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestDir = d;
      }
    }
    return bestDir;
  }

  // Flee mode: maximize BFS distance from catcher
  let bestDir: Direction = 'none';
  let bestScore = -Infinity;
  for (const d of allDirs) {
    const { dc, dr } = dirToDelta(d);
    const next = wrapNeighbor(maze, fromCol, fromRow, dc, dr);
    if (!next) continue;
    const safeDist = dist[next.nr][next.nc] === -1 ? 20 : dist[next.nr][next.nc];
    const terrainPenalty = maze.tiles[next.nr][next.nc] === 3 ? -0.9 : maze.tiles[next.nr][next.nc] === 2 ? -0.35 : 0;
    const score = safeDist + terrainPenalty + Math.random() * 0.25;
    if (score > bestScore) {
      bestScore = score;
      bestDir = d;
    }
  }
  return bestDir;
}
