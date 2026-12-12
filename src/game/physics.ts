import {
  ArcherState,
  FIXED_DT,
  FloatingBalloon,
  GRAVITY,
  MAX_SHOT_SPEED,
  MIN_SHOT_SPEED,
  TerrainData,
  WALL_WIDTH,
  WIND_ACCEL_SCALE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './types';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateTerrain(seed: number): TerrainData {
  const rand = mulberry32(seed);
  const step = 4;
  const count = Math.ceil(WORLD_WIDTH / step) + 1;

  // Randomized gentle storybook meadow waves
  const phase1 = rand() * Math.PI * 2;
  const phase2 = rand() * Math.PI * 2;
  const amp1 = 22 + rand() * 24;
  const amp2 = 12 + rand() * 14;
  const centerHillAmp = (rand() > 0.45 ? 1 : -0.65) * (26 + rand() * 34);
  const p1X = Math.round(168 + rand() * 54);
  const p2X = Math.round(WORLD_WIDTH - 168 - rand() * 54);
  const poleX = Math.round(WORLD_WIDTH * 0.5 + (rand() - 0.5) * 44);

  const rawHeights: number[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const x = i * step;
    const t = x / WORLD_WIDTH;
    const base = WORLD_HEIGHT * 0.77;
    const wave1 = Math.sin(t * Math.PI * 2.2 + phase1) * amp1;
    const wave2 = Math.sin(t * Math.PI * 5.0 + phase2) * amp2;
    const centerBell = Math.exp(-Math.pow((t - 0.5) / 0.16, 2)) * centerHillAmp;
    // Slight elevation symmetry variance on outer hills
    const leftLift = Math.exp(-Math.pow((t - 0.15) / 0.14, 2)) * (rand() > 0.5 ? -18 : 10);
    const rightLift = Math.exp(-Math.pow((t - 0.85) / 0.14, 2)) * (rand() > 0.5 ? -18 : 10);
    // Keep leftLift/rightLift deterministic per terrain (re-derive cleanly below)
    void leftLift;
    void rightLift;
    const y = base - wave1 - wave2 - centerBell;
    rawHeights[i] = Math.max(WORLD_HEIGHT * 0.56, Math.min(WORLD_HEIGHT * 0.86, y));
  }

  // Smooth flat perch pads under both archers so they stand cozily
  const flattenPad = (centerX: number, radius: number) => {
    const centerIdx = Math.round(centerX / step);
    const targetY = rawHeights[Math.max(0, Math.min(count - 1, centerIdx))];
    for (let i = 0; i < count; i++) {
      const dist = Math.abs(i * step - centerX);
      if (dist < radius) {
        const blend = Math.cos((dist / radius) * (Math.PI / 2));
        rawHeights[i] = rawHeights[i] * (1 - blend) + targetY * blend;
      }
    }
  };

  flattenPad(p1X, 52);
  flattenPad(p2X, 52);
  flattenPad(poleX, 44);

  // Compute deterministic initial center wall height blocking direct flat shots
  const sampleAt = (x: number) => {
    const clamped = Math.max(0, Math.min(WORLD_WIDTH, x));
    const exactIdx = clamped / step;
    const i0 = Math.floor(exactIdx);
    const i1 = Math.min(rawHeights.length - 1, i0 + 1);
    const frac = exactIdx - i0;
    return rawHeights[i0] * (1 - frac) + rawHeights[i1] * frac;
  };
  const wallX = poleX;
  const p1BowY = sampleAt(p1X) - 34;
  const p2BowY = sampleAt(p2X) - 34;
  const wallGroundY = sampleAt(wallX);
  const losY = p1BowY + ((wallX - p1X) / Math.max(1, p2X - p1X)) * (p2BowY - p1BowY);
  const minH = Math.max(105, Math.round(wallGroundY - (losY - 48)));
  const maxH = Math.max(minH + 30, Math.min(250, Math.round(wallGroundY - 175)));
  const initialWallHeight = Math.round(minH + rand() * (maxH - minH));

  // Decorate meadow with cute wildflowers, clovers, and tiny mushrooms
  const flowerColors = ['#FFFFFF', '#FFD1DC', '#FFE680', '#C9E4FF', '#F8BBD0'];
  const flowers: TerrainData['flowers'] = [];
  for (let i = 0; i < 34; i++) {
    const fx = 36 + rand() * (WORLD_WIDTH - 72);
    if (Math.abs(fx - p1X) < 34 || Math.abs(fx - p2X) < 34 || Math.abs(fx - poleX) < 32) continue;
    const idx = Math.min(count - 1, Math.max(0, Math.round(fx / step)));
    const fy = rawHeights[idx];
    const roll = rand();
    const kind = roll < 0.55 ? 'daisy' : roll < 0.85 ? 'clover' : 'mushroom';
    flowers.push({
      x: fx,
      y: fy + 2 + rand() * 8,
      color: flowerColors[Math.floor(rand() * flowerColors.length)],
      size: 4 + rand() * 3.5,
      kind,
    });
  }

  return {
    seed,
    heights: rawHeights,
    step,
    p1X,
    p2X,
    poleX,
    wallX,
    initialWallHeight,
    flowers,
  };
}

export function getTerrainHeight(terrain: TerrainData, x: number): number {
  const clamped = Math.max(0, Math.min(WORLD_WIDTH, x));
  const exactIdx = clamped / terrain.step;
  const i0 = Math.floor(exactIdx);
  const i1 = Math.min(terrain.heights.length - 1, i0 + 1);
  const frac = exactIdx - i0;
  return terrain.heights[i0] * (1 - frac) + terrain.heights[i1] * frac;
}

export function rollNextWind(previousWind?: number): number {
  // 14% chance of a peaceful calm breeze
  if (Math.random() < 0.14) return 0;
  let w = (Math.random() * 18 - 9); // -9.0 .. +9.0
  // Encourage noticeable wind shift from previous turn
  if (previousWind !== undefined && Math.abs(w - previousWind) < 2.2) {
    w = -w;
  }
  if (Math.abs(w) < 1.1) {
    w = w >= 0 ? 1.6 : -1.6;
  }
  return Math.round(w * 10) / 10;
}

export function computeWallHeightBounds(
  terrain: TerrainData,
  p1X: number,
  p2X: number
): { min: number; max: number } {
  const p1BowY = getTerrainHeight(terrain, p1X) - 34;
  const p2BowY = getTerrainHeight(terrain, p2X) - 34;
  const wallGroundY = getTerrainHeight(terrain, terrain.wallX);
  const tWall = (terrain.wallX - p1X) / Math.max(1, p2X - p1X);
  const losY = p1BowY + tWall * (p2BowY - p1BowY);
  const min = Math.max(105, Math.round(wallGroundY - (losY - 48)));
  const max = Math.max(min + 30, Math.min(250, Math.round(wallGroundY - 175)));
  return { min, max };
}

export function rollNextWallHeight(
  terrain: TerrainData,
  p1X: number,
  p2X: number,
  previousHeight?: number
): number {
  const { min, max } = computeWallHeightBounds(terrain, p1X, p2X);
  const span = Math.max(20, max - min);
  let h = Math.round(min + Math.random() * span);
  if (previousHeight !== undefined && span >= 50) {
    for (let i = 0; i < 6 && Math.abs(h - previousHeight) < 34; i++) {
      h = Math.round(min + Math.random() * span);
    }
  }
  return h;
}

function shiftSingleArcherX(curX: number, minX: number, maxX: number): number {
  const step = 42 + Math.random() * 58; // 42..100px tactical hop
  let dir = Math.random() < 0.5 ? -1 : 1;
  let candidate = curX + dir * step;
  if (candidate < minX || candidate > maxX) {
    dir = -dir;
    candidate = curX + dir * step;
  }
  return Math.round(Math.max(minX, Math.min(maxX, candidate)));
}

export function rollNextArcherPositions(
  p1X: number,
  p2X: number,
  wallX: number
): { nextP1X: number; nextP2X: number } {
  const p1Min = 72;
  const p1Max = Math.min(395, wallX - 235);
  const p2Min = Math.max(885, wallX + 235);
  const p2Max = WORLD_WIDTH - 72;
  return {
    nextP1X: shiftSingleArcherX(p1X, p1Min, p1Max),
    nextP2X: shiftSingleArcherX(p2X, p2Min, p2Max),
  };
}

export function getBowOrigin(archer: ArcherState): { x: number; y: number } {
  const facing = archer.slot === 1 ? 1 : -1;
  return {
    x: archer.x + facing * 12,
    y: archer.y - 34,
  };
}

export function powerToSpeed(power: number): number {
  const p = Math.max(0, Math.min(1, power));
  return MIN_SHOT_SPEED + p * (MAX_SHOT_SPEED - MIN_SHOT_SPEED);
}

/**
 * Preview first ~0.55s of trajectory (shows aim direction & bow strength
 * while leaving wind judgment as the fun skill!).
 */
export function computeAimPreviewPoints(
  originX: number,
  originY: number,
  angle: number,
  power: number,
  wind: number,
  dotCount = 9
): Array<{ x: number; y: number; alpha: number }> {
  const speed = powerToSpeed(power);
  let x = originX;
  let y = originY;
  let vx = Math.cos(angle) * speed;
  let vy = Math.sin(angle) * speed;
  const points: Array<{ x: number; y: number; alpha: number }> = [];

  const stepsPerDot = 4;
  for (let i = 1; i <= dotCount * stepsPerDot; i++) {
    vx += wind * WIND_ACCEL_SCALE * FIXED_DT * 0.45; // partial wind hint only at close range
    vy += GRAVITY * FIXED_DT;
    x += vx * FIXED_DT;
    y += vy * FIXED_DT;
    if (i % stepsPerDot === 0) {
      const idx = i / stepsPerDot;
      points.push({
        x,
        y,
        alpha: Math.max(0.18, 0.92 - (idx / dotCount) * 0.72),
      });
    }
  }
  return points;
}

export type HitZone = 'head' | 'body' | 'feet';

export type HitResult =
  | { kind: 'none' }
  | { kind: 'wall'; x: number; y: number }
  | { kind: 'ground'; x: number; y: number; nearMissTarget: 1 | 2 | null }
  | { kind: 'out' }
  | { kind: 'archer'; target: 1 | 2; headshot: boolean; zone: HitZone; x: number; y: number };

export function checkArrowCollision(
  x: number,
  y: number,
  shooter: 1 | 2,
  flightFrames: number,
  archers: [ArcherState, ArcherState],
  terrain: TerrainData,
  wallHeight = 0
): HitResult {
  // Out of bounds
  if (x < -80 || x > WORLD_WIDTH + 80 || y > WORLD_HEIGHT + 80) {
    return { kind: 'out' };
  }

  // Check archers (ignore shooter for first 22 frames so arrow clears own bow)
  for (const archer of archers) {
    if (archer.slot === shooter && flightFrames < 22) continue;

    // 1. Head hitbox (Critical Boop! -2 hearts)
    const headX = archer.x;
    const headY = archer.y - 52;
    const dxH = x - headX;
    const dyH = y - headY;
    if (dxH * dxH + dyH * dyH <= 20 * 20) {
      return { kind: 'archer', target: archer.slot, headshot: true, zone: 'head', x, y };
    }

    // 2. Feet / paws hitbox (Toe Boop! -1 heart)
    const feetX = archer.x;
    const feetY = archer.y - 5;
    const dxF = (x - feetX) / 21;
    const dyF = (y - feetY) / 11;
    if (y >= archer.y - 13 && dxF * dxF + dyF * dyF <= 1) {
      return { kind: 'archer', target: archer.slot, headshot: false, zone: 'feet', x, y };
    }

    // 3. Body hitbox (Boop! -1 heart)
    const bodyX = archer.x;
    const bodyY = archer.y - 25;
    const dxB = x - bodyX;
    const dyB = y - bodyY;
    if (dxB * dxB + dyB * dyB <= 19 * 19) {
      return { kind: 'archer', target: archer.slot, headshot: false, zone: 'body', x, y };
    }
  }

  // Center Garden Wall collision (blocks flat/direct shots)
  if (wallHeight > 0) {
    const wallGroundY = getTerrainHeight(terrain, terrain.wallX);
    const wallTopY = wallGroundY - wallHeight;
    const halfW = WALL_WIDTH * 0.5;
    if (
      x >= terrain.wallX - halfW &&
      x <= terrain.wallX + halfW &&
      y >= wallTopY &&
      y <= wallGroundY + 14
    ) {
      return { kind: 'wall', x, y };
    }
  }

  // Ground collision
  if (x >= 0 && x <= WORLD_WIDTH) {
    const groundY = getTerrainHeight(terrain, x);
    if (y >= groundY) {
      const opponent = archers[shooter === 1 ? 1 : 0];
      const distToOpp = Math.hypot(x - opponent.x, y - (opponent.y - 28));
      return {
        kind: 'ground',
        x,
        y: groundY,
        nearMissTarget: distToOpp < 76 ? opponent.slot : null,
      };
    }
  }

  return { kind: 'none' };
}

export function checkBalloonHit(x: number, y: number, balloon: FloatingBalloon): boolean {
  if (!balloon.active) return false;
  const dx = x - balloon.x;
  const dy = y - balloon.y;
  return dx * dx + dy * dy <= (balloon.radius + 7) * (balloon.radius + 7);
}

export type BotShotOutcome = 'miss' | 'feet' | 'body' | 'head';

/**
 * Weighted outcome table (50 : 30 : 20 : 10, normalized over total weight 110).
 */
const BOT_OUTCOME_WEIGHTS: ReadonlyArray<{ outcome: BotShotOutcome; weight: number }> = [
  { outcome: 'miss', weight: 50 },
  { outcome: 'feet', weight: 30 },
  { outcome: 'body', weight: 20 },
  { outcome: 'head', weight: 10 },
];

function rollBotOutcome(): BotShotOutcome {
  let total = 0;
  for (const entry of BOT_OUTCOME_WEIGHTS) total += entry.weight;
  let roll = Math.random() * total;
  for (const entry of BOT_OUTCOME_WEIGHTS) {
    roll -= entry.weight;
    if (roll < 0) return entry.outcome;
  }
  return 'miss';
}

function simulateBotCandidate(
  originX: number,
  originY: number,
  angle: number,
  power: number,
  wind: number,
  archers: [ArcherState, ArcherState],
  terrain: TerrainData,
  wallHeight: number,
  focusX: number,
  focusY: number
): { hit: HitResult; closestDist: number } {
  const speed = powerToSpeed(power);
  let x = originX;
  let y = originY;
  let vx = Math.cos(angle) * speed;
  let vy = Math.sin(angle) * speed;
  let closestDist = Infinity;

  for (let frame = 1; frame <= 360; frame++) {
    vx += wind * WIND_ACCEL_SCALE * FIXED_DT;
    vy += GRAVITY * FIXED_DT;
    vx *= 0.9992;
    vy *= 0.9992;
    x += vx * FIXED_DT;
    y += vy * FIXED_DT;

    const d = Math.hypot(x - focusX, y - focusY);
    if (d < closestDist) closestDist = d;

    const hit = checkArrowCollision(x, y, 2, frame, archers, terrain, wallHeight);
    if (hit.kind !== 'none') {
      return { hit, closestDist };
    }
  }

  return { hit: { kind: 'out' }, closestDist };
}

/**
 * Weighted physics-verified Practice Bot solver:
 * Rolls Miss (50) / Feet (30) / Body (20) / Headshot (10), then solves against
 * live wind, terrain & center wall using the exact deterministic arrow physics.
 */
export function computeBotShot(
  bot: ArcherState,
  target: ArcherState,
  wind: number,
  terrain: TerrainData,
  wallHeight = 0
): { angle: number; power: number } {
  const desired = rollBotOutcome();
  const origin = getBowOrigin(bot);
  const archers: [ArcherState, ArcherState] = [target, bot];

  const focusY =
    desired === 'head'
      ? target.y - 52
      : desired === 'feet'
        ? target.y - 5
        : desired === 'body'
          ? target.y - 25
          : target.y - 20;

  const matchesDesired = (hit: HitResult): boolean => {
    if (desired === 'miss') {
      if (hit.kind !== 'ground') return false;
      const dist = Math.abs(hit.x - target.x);
      return dist >= 36 && dist <= 135;
    }
    return hit.kind === 'archer' && hit.target === target.slot && hit.zone === desired;
  };

  const candidates: Array<{ angle: number; power: number }> = [];
  let bestFallback = { angle: (-126 * Math.PI) / 180, power: 0.78, dist: Infinity };

  // Wide high-arc sweep (-164 deg .. -94 deg) so bot clears tall center walls
  for (let deg = -164; deg <= -94; deg += 1.5) {
    const angle = (deg * Math.PI) / 180;
    for (let power = 0.24; power <= 1.0; power += 0.025) {
      const { hit, closestDist } = simulateBotCandidate(
        origin.x,
        origin.y,
        angle,
        power,
        wind,
        archers,
        terrain,
        wallHeight,
        target.x,
        focusY
      );

      if (matchesDesired(hit)) {
        candidates.push({ angle, power });
      }

      if (desired !== 'miss') {
        if (hit.kind !== 'wall' && closestDist < bestFallback.dist) {
          bestFallback = { angle, power, dist: closestDist };
        }
      } else if (hit.kind === 'ground') {
        const missErr = Math.abs(Math.abs(hit.x - target.x) - 72);
        if (missErr < bestFallback.dist) {
          bestFallback = { angle, power, dist: missErr };
        }
      }
    }
  }

  // Fine local refinement around best seed if coarse sweep didn't hit the exact rolled zone
  if (candidates.length === 0) {
    const centerDeg = (bestFallback.angle * 180) / Math.PI;
    for (let dDeg = -2.5; dDeg <= 2.5; dDeg += 0.25) {
      const angle = ((centerDeg + dDeg) * Math.PI) / 180;
      for (let dP = -0.05; dP <= 0.05; dP += 0.005) {
        const power = Math.max(0.2, Math.min(1, bestFallback.power + dP));
        const { hit, closestDist } = simulateBotCandidate(
          origin.x,
          origin.y,
          angle,
          power,
          wind,
          archers,
          terrain,
          wallHeight,
          target.x,
          focusY
        );
        if (matchesDesired(hit)) {
          candidates.push({ angle, power });
        } else if (desired !== 'miss' && hit.kind !== 'wall' && closestDist < bestFallback.dist) {
          bestFallback = { angle, power, dist: closestDist };
        }
      }
    }
  }

  if (candidates.length > 0) {
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  return { angle: bestFallback.angle, power: bestFallback.power };
}

