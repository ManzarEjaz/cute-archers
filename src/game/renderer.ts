import { computeAimPreviewPoints, getBowOrigin, getTerrainHeight } from './physics';
import {
  ArcherState,
  ArrowState,
  FloatingBalloon,
  FloatingBanner,
  getCritterById,
  Particle,
  StuckArrow,
  TerrainData,
  WALL_WIDTH,
  WindPetal,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './types';

export interface RenderSceneState {
  time: number;
  terrain: TerrainData;
  wallHeight: number;
  wind: number;
  activeTurn: 1 | 2;
  canLocalControlTurn: boolean;
  archers: [ArcherState, ArcherState];
  arrow: ArrowState | null;
  stuckArrows: StuckArrow[];
  balloon: FloatingBalloon;
  particles: Particle[];
  banners: FloatingBanner[];
  petals: WindPetal[];
  winner: 1 | 2 | null;
}

const OUTLINE = '#4A3832';

function drawHeartShape(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.beginPath();
  const topCurveHeight = size * 0.35;
  ctx.moveTo(x, y + topCurveHeight);
  ctx.bezierCurveTo(x, y, x - size, y, x - size, y + topCurveHeight);
  ctx.bezierCurveTo(x - size, y + size * 0.9, x, y + size * 1.25, x, y + size * 1.55);
  ctx.bezierCurveTo(x, y + size * 1.25, x + size, y + size * 0.9, x + size, y + topCurveHeight);
  ctx.bezierCurveTo(x + size, y, x, y, x, y + topCurveHeight);
  ctx.closePath();
}

function drawStarShape(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, spikes = 5) {
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const rad = i % 2 === 0 ? r : r * 0.48;
    const ang = (i * Math.PI) / spikes - Math.PI / 2;
    const px = x + Math.cos(ang) * rad;
    const py = y + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawCloud(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = 'rgba(255, 253, 248, 0.92)';
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.arc(24, -8, 30, 0, Math.PI * 2);
  ctx.arc(54, -2, 24, 0, Math.PI * 2);
  ctx.arc(28, 12, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSun(ctx: CanvasRenderingContext2D, time: number) {
  const sx = 1140;
  const sy = 104;
  ctx.save();
  ctx.translate(sx, sy);

  // Soft warm glow
  const glow = ctx.createRadialGradient(0, 0, 22, 0, 0, 96);
  glow.addColorStop(0, 'rgba(255, 232, 158, 0.55)');
  glow.addColorStop(1, 'rgba(255, 232, 158, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 96, 0, Math.PI * 2);
  ctx.fill();

  // Gently turning pastel rays
  ctx.save();
  ctx.rotate(time * 0.12);
  ctx.fillStyle = '#FFE499';
  for (let i = 0; i < 12; i++) {
    ctx.rotate((Math.PI * 2) / 12);
    ctx.beginPath();
    ctx.ellipse(0, -48, 6, 12, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Sun body
  ctx.fillStyle = '#FFF0B8';
  ctx.strokeStyle = '#F2C96B';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawBackgroundHills(ctx: CanvasRenderingContext2D) {
  // Distant pastel hills
  ctx.fillStyle = '#CBEAD6';
  ctx.beginPath();
  ctx.moveTo(0, WORLD_HEIGHT);
  for (let x = 0; x <= WORLD_WIDTH; x += 24) {
    const t = x / WORLD_WIDTH;
    const y = 455 - Math.sin(t * Math.PI * 2.1 + 0.5) * 44 - Math.cos(t * Math.PI * 4.2) * 16;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(WORLD_WIDTH, WORLD_HEIGHT);
  ctx.closePath();
  ctx.fill();

  // Midground sage rolling hills
  ctx.fillStyle = '#A7DDB8';
  ctx.beginPath();
  ctx.moveTo(0, WORLD_HEIGHT);
  for (let x = 0; x <= WORLD_WIDTH; x += 20) {
    const t = x / WORLD_WIDTH;
    const y = 515 - Math.sin(t * Math.PI * 1.7 + 2.2) * 38 - Math.sin(t * Math.PI * 3.8) * 14;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(WORLD_WIDTH, WORLD_HEIGHT);
  ctx.closePath();
  ctx.fill();
}

function drawTerrain(ctx: CanvasRenderingContext2D, terrain: TerrainData, time: number, wind: number) {
  const { heights, step } = terrain;

  // Biscuit soil body
  ctx.beginPath();
  ctx.moveTo(0, WORLD_HEIGHT);
  for (let i = 0; i < heights.length; i++) {
    ctx.lineTo(i * step, heights[i] + 18);
  }
  ctx.lineTo(WORLD_WIDTH, WORLD_HEIGHT);
  ctx.closePath();
  const soilGrad = ctx.createLinearGradient(0, WORLD_HEIGHT * 0.65, 0, WORLD_HEIGHT);
  soilGrad.addColorStop(0, '#DFBE9B');
  soilGrad.addColorStop(1, '#C79F78');
  ctx.fillStyle = soilGrad;
  ctx.fill();

  // Lush meadow grass crust
  ctx.beginPath();
  ctx.moveTo(0, heights[0] + 24);
  for (let i = 0; i < heights.length; i++) {
    ctx.lineTo(i * step, heights[i]);
  }
  for (let i = heights.length - 1; i >= 0; i--) {
    const wave = Math.sin(i * 0.45) * 3.5;
    ctx.lineTo(i * step, heights[i] + 24 + wave);
  }
  ctx.closePath();
  const grassGrad = ctx.createLinearGradient(0, WORLD_HEIGHT * 0.55, 0, WORLD_HEIGHT * 0.9);
  grassGrad.addColorStop(0, '#78CA8D');
  grassGrad.addColorStop(1, '#58AF74');
  ctx.fillStyle = grassGrad;
  ctx.fill();

  // Crisp top highlight ribbon
  ctx.beginPath();
  for (let i = 0; i < heights.length; i++) {
    const x = i * step;
    const y = heights[i];
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = '#99E0A7';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Subtle cocoa ink top outline for storybook polish
  ctx.beginPath();
  for (let i = 0; i < heights.length; i++) {
    const x = i * step;
    const y = heights[i] - 1;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = 'rgba(74, 56, 50, 0.32)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Cute swaying meadow wildflowers & mushrooms
  const swayBase = wind * 0.65;
  for (const f of terrain.flowers) {
    const sway = Math.sin(time * 2.8 + f.x * 0.05) * (1.8 + Math.abs(wind) * 0.35) + swayBase * 0.35;
    ctx.save();
    ctx.translate(f.x, f.y);
    if (f.kind === 'daisy') {
      ctx.strokeStyle = '#4B9663';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, 2);
      ctx.quadraticCurveTo(sway * 0.5, -5, sway, -11);
      ctx.stroke();

      ctx.translate(sway, -12);
      ctx.fillStyle = f.color;
      for (let p = 0; p < 5; p++) {
        const a = (p * Math.PI * 2) / 5;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * (f.size * 0.65), Math.sin(a) * (f.size * 0.65), f.size * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#FFD25A';
      ctx.beginPath();
      ctx.arc(0, 0, f.size * 0.38, 0, Math.PI * 2);
      ctx.fill();
    } else if (f.kind === 'clover') {
      ctx.fillStyle = '#4A9C66';
      ctx.beginPath();
      ctx.arc(-3 + sway * 0.2, -4, 3.2, 0, Math.PI * 2);
      ctx.arc(3 + sway * 0.2, -4, 3.2, 0, Math.PI * 2);
      ctx.arc(sway * 0.2, -7.5, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Cute tiny fairy mushroom
      ctx.fillStyle = '#FFF5E6';
      ctx.fillRect(-2.6, -7, 5.2, 8);
      ctx.fillStyle = '#EC7A8C';
      ctx.beginPath();
      ctx.arc(0, -7, 7, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFF9F0';
      ctx.beginPath();
      ctx.arc(-2.5, -10, 1.3, 0, Math.PI * 2);
      ctx.arc(2.2, -9.5, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

/**
 * Cozy storybook garden stone & ivy wall in the center that blocks direct shots
 * and changes height every round.
 */
function drawCenterWall(ctx: CanvasRenderingContext2D, terrain: TerrainData, wallHeight: number, time: number) {
  if (wallHeight <= 0) return;
  const wx = terrain.wallX;
  const groundY = getTerrainHeight(terrain, wx);
  const topY = groundY - wallHeight;
  const halfW = WALL_WIDTH * 0.5;
  const bodyHeight = wallHeight + 18; // tucks cleanly under foreground grass

  ctx.save();

  // Main sandstone garden pillar clipped for brick seams & moss details
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(wx - halfW, topY + 6, WALL_WIDTH, bodyHeight - 6, 4);
  const wallGrad = ctx.createLinearGradient(wx - halfW, topY, wx + halfW, topY);
  wallGrad.addColorStop(0, '#F6EAD7');
  wallGrad.addColorStop(0.55, '#E9D6BB');
  wallGrad.addColorStop(1, '#D5BC9B');
  ctx.fillStyle = wallGrad;
  ctx.fill();
  ctx.clip();

  // Horizontal & staggered stone brick courses
  ctx.strokeStyle = 'rgba(74, 56, 50, 0.22)';
  ctx.lineWidth = 1.6;
  const rowH = 22;
  let rowIdx = 0;
  for (let by = topY + 18; by < groundY + 12; by += rowH) {
    ctx.beginPath();
    ctx.moveTo(wx - halfW, by);
    ctx.lineTo(wx + halfW, by);
    ctx.stroke();

    const seamX = rowIdx % 2 === 0 ? wx - 4 : wx + 6;
    ctx.beginPath();
    ctx.moveTo(seamX, by - rowH);
    ctx.lineTo(seamX, by);
    ctx.stroke();
    rowIdx += 1;
  }

  // Cute creeping sage-green ivy leaves along the pillar
  ctx.fillStyle = '#73C286';
  for (let ly = topY + 26; ly < groundY - 12; ly += 36) {
    const side = ((Math.round(ly / 36) % 2) === 0 ? -1 : 1);
    const sway = Math.sin(time * 2.2 + ly * 0.1) * 1.2;
    ctx.beginPath();
    ctx.ellipse(wx + side * (halfW - 3) + sway, ly, 7, 4.2, side * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Crisp storybook outline around main wall shaft
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(wx - halfW, topY + 6, WALL_WIDTH, bodyHeight - 6, 4);
  ctx.stroke();

  // Cozy overhanging stone parapet cap on top
  const capW = WALL_WIDTH + 10;
  const capH = 13;
  const capGrad = ctx.createLinearGradient(0, topY, 0, topY + capH);
  capGrad.addColorStop(0, '#FFF5E4');
  capGrad.addColorStop(1, '#E0C7A5');
  ctx.fillStyle = capGrad;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(wx - capW / 2, topY, capW, capH, 5);
  ctx.fill();
  ctx.stroke();

  // Tiny moss tuft & flower accent on wall cap
  ctx.fillStyle = '#78CA8D';
  ctx.beginPath();
  ctx.arc(wx - halfW + 2, topY + 1, 4.5, Math.PI, 0);
  ctx.arc(wx - halfW + 8, topY + 1, 3.4, Math.PI, 0);
  ctx.fill();

  ctx.restore();
}

/**
 * Center Meadow Wind Pennant & Pinwheel — perched atop the center wall so players
 * can read both wall height and wind strength in a single glance!
 */
function drawWindPennant(
  ctx: CanvasRenderingContext2D,
  terrain: TerrainData,
  wallHeight: number,
  time: number,
  wind: number
) {
  const px = terrain.poleX;
  const py = getTerrainHeight(terrain, px) - wallHeight;
  const poleH = 54;

  ctx.save();
  ctx.translate(px, py);

  // Wooden pole
  ctx.fillStyle = '#B88962';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-3.5, -poleH, 7, poleH + 4, 3);
  ctx.fill();
  ctx.stroke();

  // Fluttering wind ribbon streamer
  const dir = wind === 0 ? 1 : Math.sign(wind);
  const mag = Math.min(1, Math.abs(wind) / 9);
  const ribbonLen = 16 + mag * 46;
  const droop = (1 - mag) * 24;
  const flutterFreq = 4 + mag * 10;

  ctx.save();
  ctx.translate(0, -poleH + 12);
  ctx.beginPath();
  ctx.moveTo(0, -4);
  const segs = 10;
  for (let i = 1; i <= segs; i++) {
    const f = i / segs;
    const rx = dir * ribbonLen * f;
    const wave = Math.sin(time * flutterFreq - f * 4.5) * (1.5 + mag * 5.5) * f;
    const ry = -4 + droop * f * f + wave;
    ctx.lineTo(rx, ry);
  }
  for (let i = segs; i >= 1; i--) {
    const f = i / segs;
    const rx = dir * ribbonLen * f;
    const wave = Math.sin(time * flutterFreq - f * 4.5) * (1.5 + mag * 5.5) * f;
    const ry = 4 - f * 2.5 + droop * f * f + wave;
    ctx.lineTo(rx, ry);
  }
  ctx.closePath();
  ctx.fillStyle = Math.abs(wind) >= 5.5 ? '#E86A82' : '#F6B65A';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Spinning wooden pinwheel on top of the pole
  ctx.save();
  ctx.translate(0, -poleH);
  ctx.rotate(time * (wind === 0 ? 0.25 : wind * 1.15));
  const bladeColors = ['#F79BB1', '#FFE082', '#95D5B2', '#90CAF9'];
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = bladeColors[i];
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(9, -5, 13, -12);
    ctx.quadraticCurveTo(3, -13, 0, -2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = '#FFF8F0';
  ctx.beginPath();
  ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

function drawFloatingBalloon(ctx: CanvasRenderingContext2D, balloon: FloatingBalloon, time: number, wind: number) {
  if (!balloon.active) return;

  ctx.save();
  ctx.translate(balloon.x, balloon.y);
  const tilt = Math.sin(time * 2.4 + balloon.phase) * 0.1 + wind * 0.015;
  ctx.rotate(tilt);

  // Curly ribbon string
  ctx.strokeStyle = 'rgba(104, 83, 74, 0.55)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(0, balloon.radius * 0.85);
  ctx.bezierCurveTo(-6, balloon.radius + 12, 8, balloon.radius + 22, -2 + wind * 0.9, balloon.radius + 34);
  ctx.stroke();

  // Glossy heart balloon
  const r = balloon.radius;
  ctx.save();
  ctx.translate(0, -r * 0.72);
  drawHeartShape(ctx, 0, 0, r * 0.92);
  ctx.fillStyle = balloon.kind === 'heart' ? '#FF87A2' : '#FFD166';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.fill();
  ctx.stroke();

  // Cute shine highlight
  ctx.fillStyle = 'rgba(255,255,255,0.62)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.36, r * 0.35, r * 0.22, r * 0.12, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Tiny "+1" subtle label
  ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText('+1', 0, 4);

  ctx.restore();
}

function drawCuteArrow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  featherColor: string,
  wobble = 0
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle + wobble);

  // Birch wood shaft
  ctx.strokeStyle = '#9C6F49';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-24, 0);
  ctx.lineTo(14, 0);
  ctx.stroke();

  // Pastel twin fletching feathers at tail
  ctx.fillStyle = featherColor;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.3;
  // Upper feather
  ctx.beginPath();
  ctx.moveTo(-23, -1);
  ctx.lineTo(-14, -7.5);
  ctx.lineTo(-9, -1);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Lower feather
  ctx.beginPath();
  ctx.moveTo(-23, 1);
  ctx.lineTo(-14, 7.5);
  ctx.lineTo(-9, 1);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cute glossy pink heart-suction tip (ZERO sharp blood!)
  ctx.save();
  ctx.translate(15, 0);
  ctx.rotate(Math.PI / 2);
  ctx.translate(0, -6.5);
  drawHeartShape(ctx, 0, 0, 5.2);
  ctx.fillStyle = '#F26B8A';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

function drawCritter(
  ctx: CanvasRenderingContext2D,
  archer: ArcherState,
  time: number,
  wind: number,
  isActiveTurn: boolean,
  isWinner: boolean
) {
  const profile = getCritterById(archer.critter);
  const facing = archer.slot === 1 ? 1 : -1;
  const breath = Math.sin(time * 3.2 + archer.slot * 1.4) * 0.032;
  const hop = isWinner ? Math.abs(Math.sin(time * 7)) * 16 : archer.bounceOffset;

  ctx.save();
  ctx.translate(archer.x, archer.y - hop);

  // Active turn meadow glow under feet
  if (isActiveTurn) {
    const pulse = 0.85 + Math.sin(time * 4) * 0.15;
    ctx.save();
    ctx.fillStyle = 'rgba(255, 224, 130, 0.42)';
    ctx.beginPath();
    ctx.ellipse(0, 2, 34 * pulse, 10 * pulse, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Soft grass shadow
  ctx.fillStyle = 'rgba(58, 46, 42, 0.16)';
  ctx.beginPath();
  ctx.ellipse(0, 2 + hop * 0.2, Math.max(16, 26 - hop * 0.35), 7, 0, 0, Math.PI * 2);
  ctx.fill();

  // Squash & stretch body transform
  ctx.save();
  ctx.scale(facing * (1 - breath * 0.6), 1 + breath);

  // Cute curled tail for Yuzu (Shiba) or puff tail for Mochi (Bunny)
  if (archer.critter === 'mochi') {
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(-19, -15, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (archer.critter === 'yuzu') {
    ctx.fillStyle = profile.bodyColor;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(-21, -20, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Tiny stubby paws / feet (Bubu has cute dark panda paws!)
  ctx.fillStyle = archer.critter === 'bubu' ? '#4A3128' : profile.bodyColor;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(-9, -3, 7, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(9, -3, 7, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Chubby round plushie torso
  ctx.fillStyle = profile.bodyColor;
  ctx.beginPath();
  ctx.ellipse(0, -21, 20, 18, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cozy tummy patch (skip for Dudu & Bubu to match their clean solid plush look)
  if (archer.critter !== 'dudu' && archer.critter !== 'bubu') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.ellipse(3, -19, 10, 10.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Neckwear: Bubu's iconic dark bow-tie, Dudu's tiny cozy heart, or fluttering scarf for others
  if (archer.critter === 'bubu') {
    ctx.fillStyle = '#4A3128';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    // Left & right rounded bow-tie loops
    ctx.beginPath();
    ctx.ellipse(-2.5, -33.5, 5.2, 3.6, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(9.5, -33.5, 5.2, 3.6, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(3.5, -33.5, 2.8, 0, Math.PI * 2);
    ctx.fill();
  } else if (archer.critter === 'dudu') {
    // Tiny fluttering red ribbon & heart charm
    const scarfFlutter = Math.sin(time * 6 + archer.slot) * 2.2 + wind * facing * 0.8;
    ctx.strokeStyle = '#E85A5A';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-10, -33);
    ctx.quadraticCurveTo(-18 + scarfFlutter * 0.4, -30, -21 + scarfFlutter, -23);
    ctx.stroke();
    ctx.save();
    ctx.translate(4, -36);
    drawHeartShape(ctx, 0, 0, 4.4);
    ctx.fillStyle = '#E85A5A';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.4;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else {
    // Fluttering cozy scarf tail (reacts to wind!)
    const scarfFlutter = Math.sin(time * 6 + archer.slot) * 3 + wind * facing * 1.1;
    ctx.fillStyle = profile.scarfColor;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-12, -33);
    ctx.quadraticCurveTo(-24 + scarfFlutter * 0.4, -30, -28 + scarfFlutter, -20);
    ctx.lineTo(-20 + scarfFlutter * 0.8, -17);
    ctx.quadraticCurveTo(-17 + scarfFlutter * 0.3, -24, -8, -30);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Scarf collar band
    ctx.beginPath();
    ctx.roundRect(-16, -37, 32, 8.5, 4.5);
    ctx.fill();
    ctx.stroke();
  }

  // Ears behind head
  const earBob = Math.sin(time * 3.8 + archer.slot) * 0.08 + wind * facing * 0.015;
  if (archer.critter === 'mochi') {
    // Lop Bunny Ears
    ctx.save();
    ctx.translate(-12, -59);
    ctx.rotate(-0.35 + earBob);
    ctx.fillStyle = profile.bodyColor;
    ctx.beginPath();
    ctx.ellipse(0, 12, 6.5, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = profile.earInner;
    ctx.beginPath();
    ctx.ellipse(0, 12, 3.2, 10.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(10, -61);
    ctx.rotate(0.28 + earBob * 0.8);
    ctx.fillStyle = profile.bodyColor;
    ctx.beginPath();
    ctx.ellipse(0, -10, 6.5, 14.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = profile.earInner;
    ctx.beginPath();
    ctx.ellipse(0, -10, 3.2, 9.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (archer.critter === 'boba' || archer.critter === 'dudu') {
    // Round Bear Ears (Dudu has dark cocoa inner ears & slightly wider placement)
    const earOffset = archer.critter === 'dudu' ? 16 : 14;
    const earRadius = archer.critter === 'dudu' ? 7.6 : 8;
    for (const ex of [-earOffset, earOffset]) {
      ctx.fillStyle = profile.bodyColor;
      ctx.beginPath();
      ctx.arc(ex, -64, earRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = profile.earInner;
      ctx.beginPath();
      ctx.arc(ex, -64, 4.1, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (archer.critter === 'bubu') {
    // Bubu's iconic solid dark-brown round panda ears
    for (const ex of [-16, 16]) {
      ctx.fillStyle = '#4A3128';
      ctx.beginPath();
      ctx.arc(ex, -64, 7.6, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (archer.critter === 'yuzu') {
    // Perky Shiba Ears
    for (const [ex, tilt] of [
      [-13, -0.25],
      [12, 0.22],
    ]) {
      ctx.save();
      ctx.translate(ex, -62);
      ctx.rotate(tilt);
      ctx.fillStyle = profile.bodyColor;
      ctx.beginPath();
      ctx.moveTo(-7, 4);
      ctx.lineTo(0, -13);
      ctx.lineTo(7, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = profile.earInner;
      ctx.beginPath();
      ctx.moveTo(-3.5, 2);
      ctx.lineTo(0, -7);
      ctx.lineTo(3.5, 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  } else if (archer.critter === 'matcha') {
    // Cute Frog Eye Bumps
    for (const ex of [-9, 9]) {
      ctx.fillStyle = profile.bodyColor;
      ctx.beginPath();
      ctx.arc(ex, -64, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Adorable oversized head (extra-chubby mochi oval for Dudu & Bubu)
  const isMochiBear = archer.critter === 'dudu' || archer.critter === 'bubu';
  ctx.fillStyle = profile.bodyColor;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.3;
  ctx.beginPath();
  ctx.ellipse(0, -51, isMochiBear ? 22.8 : 21, isMochiBear ? 19 : 18.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Daisy hat for Matcha
  if (archer.critter === 'matcha') {
    ctx.save();
    ctx.translate(0, -71);
    ctx.fillStyle = '#FFFFFF';
    for (let p = 0; p < 5; p++) {
      const a = (p * Math.PI * 2) / 5 + time * 0.4;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 5, Math.sin(a) * 5, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#FFD25A';
    ctx.beginPath();
    ctx.arc(0, 0, 3.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Cute muzzle cream oval for Boba & Yuzu
  if (archer.critter === 'boba' || archer.critter === 'yuzu') {
    ctx.fillStyle = '#FFF5E8';
    ctx.beginPath();
    ctx.ellipse(5, -47, 8, 5.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Blush cheeks (round warm apricot for Dudu, soft pink circles for Bubu)
  ctx.fillStyle = profile.cheekColor;
  ctx.globalAlpha = isMochiBear ? 0.85 : 0.65;
  ctx.beginPath();
  if (isMochiBear) {
    ctx.ellipse(-8.5, -46.5, 5.2, 4.2, 0, 0, Math.PI * 2);
    ctx.ellipse(15.5, -46.5, 5.2, 4.2, 0, 0, Math.PI * 2);
  } else {
    ctx.ellipse(-7, -46, 4.5, 2.7, 0, 0, Math.PI * 2);
    ctx.ellipse(13, -46, 4.5, 2.7, 0, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.globalAlpha = 1;

  // Facial expressions
  const isBlinking = archer.expression === 'idle' && Math.sin(time * 1.1 + archer.slot * 2.7) > 0.975;
  ctx.strokeStyle = OUTLINE;
  ctx.fillStyle = OUTLINE;
  ctx.lineWidth = 2.1;
  ctx.lineCap = 'round';

  if (archer.expression === 'booped') {
    // Cute > < startled eyes (ZERO blood!)
    ctx.beginPath();
    ctx.moveTo(-4, -55);
    ctx.lineTo(0, -52);
    ctx.lineTo(-4, -49);
    ctx.moveTo(13, -55);
    ctx.lineTo(9, -52);
    ctx.lineTo(13, -49);
    ctx.stroke();

    // Wobbly tiny 'o' mouth
    ctx.beginPath();
    ctx.arc(4.5, -45.5, 2.5, 0, Math.PI * 2);
    ctx.stroke();
  } else if (archer.expression === 'happy' || isWinner) {
    // Cheerful ^ ^ eyes
    ctx.beginPath();
    ctx.arc(-1, -51, 3.4, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(10, -51, 3.4, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
    // Big cute smile
    ctx.beginPath();
    ctx.arc(4.5, -47, 4, 0.15, Math.PI - 0.15);
    ctx.stroke();
  } else if (isBlinking) {
    ctx.beginPath();
    ctx.moveTo(-4, -52);
    ctx.lineTo(1, -52);
    ctx.moveTo(8, -52);
    ctx.lineTo(13, -52);
    ctx.stroke();
    // Tiny smile
    ctx.beginPath();
    ctx.arc(4.5, -47.5, 2.4, 0.1, Math.PI - 0.1);
    ctx.stroke();
  } else {
    // Sparkling dark eyes
    const eyeR = archer.expression === 'watch' ? 3.2 : 2.8;
    for (const ex of [-1, 10]) {
      ctx.beginPath();
      ctx.arc(ex, -52.5, eyeR, 0, Math.PI * 2);
      ctx.fill();
      // Cute white highlight glint
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(ex + 0.9, -53.6, 1.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = OUTLINE;
    }

    if (archer.expression === 'aim') {
      // Focused tiny brows
      ctx.beginPath();
      ctx.moveTo(-4, -57.5);
      ctx.lineTo(1.5, -56);
      ctx.moveTo(13, -57.5);
      ctx.lineTo(7.5, -56);
      ctx.stroke();
    }

    if (archer.expression === 'sweat') {
      ctx.beginPath();
      ctx.arc(4.5, -46, 2, 0, Math.PI * 2);
      ctx.stroke();
      // Cute cartoon blue sweat drop
      ctx.fillStyle = '#7CC6FE';
      ctx.beginPath();
      ctx.moveTo(-13, -59);
      ctx.quadraticCurveTo(-16.5, -53, -13, -52);
      ctx.quadraticCurveTo(-9.5, -53, -13, -59);
      ctx.fill();
    } else {
      // Cute ω cat/plush smile
      ctx.beginPath();
      ctx.arc(2.5, -47, 2.2, 0.1, Math.PI - 0.1);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(6.8, -47, 2.2, 0.1, Math.PI - 0.1);
      ctx.stroke();
    }
  }

  ctx.restore(); // end body facing/breath transform

  // Dizzy little orbiting stars when booped!
  if (archer.expression === 'booped') {
    for (let s = 0; s < 3; s++) {
      const ang = time * 5.2 + (s * Math.PI * 2) / 3;
      const sx = Math.cos(ang) * 20;
      const sy = -78 + Math.sin(ang) * 5;
      ctx.fillStyle = s % 2 === 0 ? '#FFD166' : '#FF9BB3';
      drawStarShape(ctx, sx, sy, 5.2);
      ctx.fill();
    }
  }

  // Victory flower crown!
  if (isWinner) {
    ctx.save();
    ctx.translate(0, -73);
    ctx.strokeStyle = '#5CB270';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, 14, 4.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    const crownColors = ['#FFD166', '#FF8FA3', '#FFFFFF', '#A0C4FF'];
    for (let i = 0; i < 4; i++) {
      const fx = -10 + i * 6.8;
      ctx.fillStyle = crownColors[i];
      ctx.beginPath();
      ctx.arc(fx, -1 + (i % 2 === 0 ? -1 : 1.5), 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Wooden bow & drawn suction-cup arrow
  const bowOrigin = getBowOrigin({ ...archer, x: 0, y: 0 });
  const drawPull = archer.isAiming ? archer.aimPower * 14 : 0;
  ctx.save();
  ctx.translate(bowOrigin.x, bowOrigin.y);
  ctx.rotate(archer.aimAngle);

  // Bowstring
  ctx.strokeStyle = '#FFFDF9';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(4, -21);
  ctx.lineTo(4 - drawPull, 0);
  ctx.lineTo(4, 21);
  ctx.stroke();

  // Curved maple wood bow limbs
  ctx.strokeStyle = '#9F6941';
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(4, -21);
  ctx.quadraticCurveTo(21, 0, 4, 21);
  ctx.stroke();

  // Cute ribbon grip in the middle of the bow
  ctx.strokeStyle = profile.scarfColor;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(12, -3);
  ctx.lineTo(12, 3);
  ctx.stroke();

  // Nocked arrow when aiming or active turn
  if (archer.isAiming || isActiveTurn) {
    drawCuteArrow(ctx, 13 - drawPull, 0, 0, profile.arrowFeather);
  }
  ctx.restore();

  // Floating active-turn bouncing pointer above active critter
  if (isActiveTurn && !archer.isAiming && !isWinner) {
    const bob = Math.sin(time * 5.2) * 4;
    ctx.save();
    ctx.translate(0, -96 + bob);
    ctx.fillStyle = profile.accentColor;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, 9);
    ctx.lineTo(-8, -3);
    ctx.lineTo(8, -3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Cute speech bubble emote
  if (archer.emoteText && archer.emoteTimer > 0) {
    const fade = Math.min(1, archer.emoteTimer * 2);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(0, -108);
    ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
    const textW = ctx.measureText(archer.emoteText).width;
    const padX = 12;
    const bw = textW + padX * 2;
    const bh = 28;
    ctx.fillStyle = '#FFFDFA';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(-bw / 2, -bh, bw, bh, 12);
    ctx.fill();
    ctx.stroke();
    // Tiny bubble tail
    ctx.beginPath();
    ctx.moveTo(-5, 0);
    ctx.lineTo(0, 6);
    ctx.lineTo(5, 0);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = OUTLINE;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(archer.emoteText, 0, -bh / 2);
    ctx.restore();
  }

  ctx.restore();
}

function drawAimGuide(ctx: CanvasRenderingContext2D, archer: ArcherState, wind: number) {
  if (!archer.isAiming || archer.aimPower < 0.06) return;
  const origin = getBowOrigin(archer);
  const profile = getCritterById(archer.critter);
  const dots = computeAimPreviewPoints(origin.x, origin.y, archer.aimAngle, archer.aimPower, wind, 9);

  for (const d of dots) {
    ctx.save();
    ctx.globalAlpha = d.alpha;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = profile.accentColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(d.x, d.y, 4.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Clean Angle & Power readout beside the archer
  const degRaw = ((-archer.aimAngle * 180) / Math.PI + 360) % 360;
  const elevationDeg = archer.slot === 1 ? Math.round(degRaw > 180 ? degRaw - 360 : degRaw) : Math.round(180 - degRaw);
  const powerPct = Math.round(archer.aimPower * 100);
  const label = `${elevationDeg}°  ·  ${powerPct}%`;

  const lx = archer.x + (archer.slot === 1 ? 0 : 0);
  const ly = archer.y - 98;
  ctx.save();
  ctx.font = '600 13px "JetBrains Mono", monospace';
  const tw = ctx.measureText(label).width;
  ctx.fillStyle = 'rgba(255, 253, 250, 0.94)';
  ctx.strokeStyle = 'rgba(74, 56, 50, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(lx - tw / 2 - 10, ly - 13, tw + 20, 26, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = OUTLINE;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, lx, ly);
  ctx.restore();
}

function drawParticles(ctx: CanvasRenderingContext2D, particles: Particle[]) {
  for (const p of particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.alpha);
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rotation);

    if (p.shape === 'heart') {
      ctx.translate(0, -p.size * 0.7);
      drawHeartShape(ctx, 0, 0, p.size);
      ctx.fillStyle = p.color;
      ctx.fill();
    } else if (p.shape === 'star') {
      drawStarShape(ctx, 0, 0, p.size);
      ctx.fillStyle = p.color;
      ctx.fill();
    } else if (p.shape === 'petal') {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.size, p.size * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.shape === 'ring') {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}

function drawWindPetalsAndStreaks(ctx: CanvasRenderingContext2D, petals: WindPetal[], wind: number, time: number) {
  // Subtle airy wind wisps when breeze is noticeable
  if (Math.abs(wind) >= 3.2) {
    const alpha = Math.min(0.28, (Math.abs(wind) - 2.5) * 0.045);
    const dir = Math.sign(wind);
    ctx.save();
    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const speed = 130 + Math.abs(wind) * 28;
      const rawX = (time * speed * dir + i * 340) % (WORLD_WIDTH + 220);
      const sx = rawX < -110 ? rawX + WORLD_WIDTH + 220 : rawX;
      const sy = 140 + i * 95 + Math.sin(time * 2 + i) * 14;
      const len = 48 + Math.abs(wind) * 7;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx + dir * len * 0.5, sy - 6, sx + dir * len, sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Drifting dandelion seeds & cherry blossom petals
  for (const p of petals) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.sin(time * 2.2 + p.phase) * 0.5 + wind * 0.06);
    if (p.kind === 'petal') {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.size, p.size * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Fluffy dandelion puff seed
      ctx.fillStyle = 'rgba(255, 253, 248, 0.9)';
      ctx.beginPath();
      ctx.arc(0, 0, p.size * 0.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 253, 248, 0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-wind * 0.4, 5);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawBanners(ctx: CanvasRenderingContext2D, banners: FloatingBanner[]) {
  for (const b of banners) {
    const progress = 1 - b.life / b.maxLife;
    const alpha = b.life < 0.35 ? b.life / 0.35 : 1;
    const yOffset = -progress * 42;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(b.x, b.y + yOffset);
    ctx.textAlign = 'center';

    ctx.font = '700 22px "Bricolage Grotesque", sans-serif';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#FFFFFF';
    ctx.strokeText(b.text, 0, 0);
    ctx.fillStyle = b.color;
    ctx.fillText(b.text, 0, 0);

    if (b.subtext) {
      ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#FFFFFF';
      ctx.strokeText(b.subtext, 0, 19);
      ctx.fillStyle = OUTLINE;
      ctx.fillText(b.subtext, 0, 19);
    }

    ctx.restore();
  }
}

export function renderMeadowScene(ctx: CanvasRenderingContext2D, scene: RenderSceneState): void {
  const {
    time,
    terrain,
    wallHeight,
    wind,
    archers,
    arrow,
    stuckArrows,
    balloon,
    particles,
    banners,
    petals,
    activeTurn,
    winner,
  } = scene;

  // 1. Cozy morning storybook sky
  const skyGrad = ctx.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
  skyGrad.addColorStop(0, '#D7EEFF');
  skyGrad.addColorStop(0.55, '#F2F9FF');
  skyGrad.addColorStop(1, '#FFF8EE');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  drawSun(ctx, time);

  // 2. Drifting clouds synced to wind direction
  const cloudBaseSpeed = wind === 0 ? 5 : wind * 5.5;
  const clouds = [
    { x0: 150, y: 98, s: 0.95 },
    { x0: 520, y: 74, s: 1.15 },
    { x0: 870, y: 124, s: 0.85 },
    { x0: 1180, y: 175, s: 0.72 },
  ];
  for (const c of clouds) {
    let cx = (c.x0 + time * cloudBaseSpeed * c.s) % (WORLD_WIDTH + 220);
    if (cx < -110) cx += WORLD_WIDTH + 220;
    drawCloud(ctx, cx, c.y, c.s);
  }

  // 3. Layered storybook hills
  drawBackgroundHills(ctx);

  // 4. Wind petals & breezy air wisps
  drawWindPetalsAndStreaks(ctx, petals, wind, time);

  // 5. Center meadow breeze pennant perched atop the center garden wall
  drawWindPennant(ctx, terrain, wallHeight, time, wind);

  // 6. Center height-changing stone & ivy wall (blocks direct flat shots)
  drawCenterWall(ctx, terrain, wallHeight, time);

  // 7. Floating bonus balloon
  drawFloatingBalloon(ctx, balloon, time, wind);

  // 8. Foreground grassy meadow hills & wildflowers (covers wall base cleanly)
  drawTerrain(ctx, terrain, time, wind);

  // 8. Stuck arrows wobbling gently in the grass
  for (const sa of stuckArrows) {
    const wob = sa.wobble > 0 ? Math.sin(sa.wobble * 24) * sa.wobble * 0.14 : 0;
    drawCuteArrow(ctx, sa.x, sa.y, sa.angle, sa.featherColor, wob);
  }

  // 9. Cute Critter Archers
  drawCritter(ctx, archers[0], time, wind, winner === null && activeTurn === 1 && !arrow, winner === 1);
  drawCritter(ctx, archers[1], time, wind, winner === null && activeTurn === 2 && !arrow, winner === 2);

  // 10. Aim trajectory dots (for active aiming player)
  if (!arrow && winner === null) {
    drawAimGuide(ctx, archers[0], wind);
    drawAimGuide(ctx, archers[1], wind);
  }

  // 11. Active flying arrow & pastel trail
  if (arrow && arrow.active) {
    if (arrow.trail.length > 1) {
      for (let i = 1; i < arrow.trail.length; i++) {
        const frac = i / arrow.trail.length;
        ctx.strokeStyle = arrow.featherColor;
        ctx.globalAlpha = frac * 0.55;
        ctx.lineWidth = 1.5 + frac * 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(arrow.trail[i - 1].x, arrow.trail[i - 1].y);
        ctx.lineTo(arrow.trail[i].x, arrow.trail[i].y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    drawCuteArrow(ctx, arrow.x, arrow.y, arrow.angle, arrow.featherColor);
  }

  // 12. Confetti, heart & sparkle bursts (ZERO blood!)
  drawParticles(ctx, particles);

  // 13. Floating impact callouts ("Boop!", "Critical Boop!", "+1 Heart!")
  drawBanners(ctx, banners);
}
