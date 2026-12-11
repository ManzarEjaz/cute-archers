import {
  ArcherState,
  FIXED_DT,
  FloatingBalloon,
  GRAVITY,
  MAX_SHOT_SPEED,
  MIN_SHOT_SPEED,
  TerrainData,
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
  flattenPad(poleX, 34);

  // Decorate meadow with cute wildflowers, clovers, and tiny mushrooms
  const flowerColors = ['#FFFFFF', '#FFD1DC', '#FFE680', '#C9E4FF', '#F8BBD0'];
  const flowers: TerrainData['flowers'] = [];
  for (let i = 0; i < 34; i++) {
    const fx = 36 + rand() * (WORLD_WIDTH - 72);
    if (Math.abs(fx - p1X) < 34 || Math.abs(fx - p2X) < 34 || Math.abs(fx - poleX) < 22) continue;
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

export type HitResult =
  | { kind: 'none' }
  | { kind: 'ground'; x: number; y: number; nearMissTarget: 1 | 2 | null }
  | { kind: 'out' }
  | { kind: 'archer'; target: 1 | 2; headshot: boolean; x: number; y: number };

export function checkArrowCollision(
  x: number,
  y: number,
  shooter: 1 | 2,
  flightFrames: number,
  archers: [ArcherState, ArcherState],
  terrain: TerrainData
): HitResult {
  // Out of bounds
  if (x < -80 || x > WORLD_WIDTH + 80 || y > WORLD_HEIGHT + 80) {
    return { kind: 'out' };
  }

  // Check archers (ignore shooter for first 22 frames so arrow clears own bow)
  for (const archer of archers) {
    if (archer.slot === shooter && flightFrames < 22) continue;

    // Head hitbox (crit boop!)
    const headX = archer.x;
    const headY = archer.y - 50;
    const dxH = x - headX;
    const dyH = y - headY;
    if (dxH * dxH + dyH * dyH <= 21 * 21) {
      return { kind: 'archer', target: archer.slot, headshot: true, x, y };
    }

    // Body hitbox
    const bodyX = archer.x;
    const bodyY = archer.y - 24;
    const dxB = x - bodyX;
    const dyB = y - bodyY;
    if (dxB * dxB + dyB * dyB <= 24 * 24) {
      return { kind: 'archer', target: archer.slot, headshot: false, x, y };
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

/**
 * Cute Practice Bot solver: tests real wind-affected trajectories and picks a
 * fun, slightly imperfect shot so solo play feels engaging and fair.
 */
export function computeBotShot(
  bot: ArcherState,
  target: ArcherState,
  wind: number,
  terrain: TerrainData
): { angle: number; power: number } {
  const origin = getBowOrigin(bot);
  const targetX = target.x;
  const targetY = target.y - 36;

  let bestDist = Infinity;
  let bestAngle = Math.PI * 0.72;
  let bestPower = 0.72;

  // Sweep angles facing left (108 deg .. 160 deg)
  for (let deg = 108; deg <= 160; deg += 2) {
    const angle = (deg * Math.PI) / 180;
    for (let power = 0.35; power <= 0.98; power += 0.04) {
      const speed = powerToSpeed(power);
      let x = origin.x;
      let y = origin.y;
      let vx = Math.cos(angle) * speed;
      let vy = Math.sin(angle) * speed;

      for (let step = 0; step < 300; step++) {
        vx += wind * WIND_ACCEL_SCALE * FIXED_DT;
        vy += GRAVITY * FIXED_DT;
        vx *= 0.9992;
        vy *= 0.9992;
        x += vx * FIXED_DT;
        y += vy * FIXED_DT;

        const d = Math.hypot(x - targetX, y - targetY);
        if (d < bestDist) {
          bestDist = d;
          bestAngle = angle;
          bestPower = power;
        }

        if (x < -40 || x > WORLD_WIDTH + 40 || y > WORLD_HEIGHT + 40) break;
        if (x >= 0 && x <= WORLD_WIDTH && y >= getTerrainHeight(terrain, x)) break;
      }
    }
  }

  // Add gentle cozy imperfection so matches stay exciting and winnable
  const angleJitter = ((Math.random() - 0.5) * 6.5 * Math.PI) / 180;
  const powerJitter = (Math.random() - 0.5) * 0.11;

  return {
    angle: bestAngle + angleJitter,
    power: Math.max(0.28, Math.min(0.98, bestPower + powerJitter)),
  };
}
