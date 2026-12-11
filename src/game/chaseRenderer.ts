import {
  CHASE_WORLD_H,
  CHASE_WORLD_W,
  ChaseBanner,
  ChaseParticle,
  ChasePlayerState,
  GardenMazeData,
  MapPowerUp,
  SpankScene,
  TILE_SIZE,
  ThrownCan,
} from './chaseTypes';
import { getCritterById, PlayerSlot } from './types';

export interface ChaseRenderState {
  time: number;
  maze: GardenMazeData;
  runnerSlot: PlayerSlot;
  players: [ChasePlayerState, ChasePlayerState];
  powerUps: MapPowerUp[];
  cans: ThrownCan[];
  particles: ChaseParticle[];
  banners: ChaseBanner[];
  spankScene: SpankScene | null;
  /**
   * 'runner' -> Runner power-ups & Common vibrant; Catcher power-ups lighter faded shade
   * 'catcher' -> Catcher power-ups & Common vibrant; Runner power-ups lighter faded shade
   * 'both' -> Local same-screen 2P: all vibrant with crisp role tags
   */
  viewerRole: 'runner' | 'catcher' | 'both';
}

const OUTLINE = '#4A3128';

function drawHeart(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.beginPath();
  const top = size * 0.35;
  ctx.moveTo(x, y + top);
  ctx.bezierCurveTo(x, y, x - size, y, x - size, y + top);
  ctx.bezierCurveTo(x - size, y + size * 0.9, x, y + size * 1.25, x, y + size * 1.55);
  ctx.bezierCurveTo(x, y + size * 1.25, x + size, y + size * 0.9, x + size, y + top);
  ctx.bezierCurveTo(x + size, y, x, y, x, y + top);
  ctx.closePath();
}

function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const ang = (i * Math.PI) / 5 - Math.PI / 2;
    const px = x + Math.cos(ang) * rad;
    const py = y + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawGardenTiles(ctx: CanvasRenderingContext2D, maze: GardenMazeData, time: number) {
  // Warm cream sunlit garden path base
  ctx.fillStyle = '#FBF5EA';
  ctx.fillRect(0, 0, CHASE_WORLD_W, CHASE_WORLD_H);

  // Subtle cozy stepping stone dots on paths
  ctx.fillStyle = 'rgba(218, 200, 176, 0.34)';
  for (let r = 0; r < maze.rows; r++) {
    for (let c = 0; c < maze.cols; c++) {
      if (maze.tiles[r][c] === 0) {
        const cx = c * TILE_SIZE + TILE_SIZE * 0.5;
        const cy = r * TILE_SIZE + TILE_SIZE * 0.5;
        ctx.beginPath();
        ctx.ellipse(cx - 7, cy - 5, 5, 3.5, 0.2, 0, Math.PI * 2);
        ctx.ellipse(cx + 8, cy + 7, 4.2, 3, -0.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Draw Soft Clover Grass (2) and Sparkling Water Puddles (3)
  for (let r = 0; r < maze.rows; r++) {
    for (let c = 0; c < maze.cols; c++) {
      const tile = maze.tiles[r][c];
      const x = c * TILE_SIZE;
      const y = r * TILE_SIZE;

      if (tile === 2) {
        // Soft Clover Grass slow patch
        ctx.fillStyle = '#C4EBBF';
        ctx.beginPath();
        ctx.roundRect(x + 2, y + 2, TILE_SIZE - 4, TILE_SIZE - 4, 12);
        ctx.fill();

        const sway = Math.sin(time * 2.6 + c * 0.9 + r) * 1.8;
        ctx.strokeStyle = '#6CB477';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        for (const [ox, oy] of [
          [13, 18],
          [32, 24],
          [18, 36],
        ]) {
          ctx.beginPath();
          ctx.moveTo(x + ox, y + oy);
          ctx.lineTo(x + ox - 3 + sway, y + oy - 7);
          ctx.moveTo(x + ox, y + oy);
          ctx.lineTo(x + ox + 3 + sway, y + oy - 6);
          ctx.stroke();
        }
      } else if (tile === 3) {
        // Sparkling Water Puddle slow patch
        ctx.fillStyle = '#B7E5FB';
        ctx.strokeStyle = '#8AD1F5';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(x + 3, y + 3, TILE_SIZE - 6, TILE_SIZE - 6, 15);
        ctx.fill();
        ctx.stroke();

        const waveShift = Math.sin(time * 3 + c + r * 0.7) * 2.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.lineWidth = 1.8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x + 12 + waveShift, y + 17);
        ctx.quadraticCurveTo(x + 19 + waveShift, y + 14, x + 26 + waveShift, y + 17);
        ctx.moveTo(x + 20 - waveShift, y + 32);
        ctx.quadraticCurveTo(x + 27 - waveShift, y + 29, x + 34 - waveShift, y + 32);
        ctx.stroke();

        if ((c + r) % 2 === 0) {
          ctx.fillStyle = '#79C988';
          ctx.beginPath();
          ctx.arc(x + 34, y + 16, 5.5, 0.35, Math.PI * 1.9);
          ctx.lineTo(x + 34, y + 16);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
  }

  // Infinite wrap-around garden gateposts: Left & Right
  const gateY = maze.tunnelRow * TILE_SIZE + TILE_SIZE * 0.5;
  const portalPulse = 0.5 + 0.35 * Math.sin(time * 4);
  for (const [gx, dirSign] of [
    [10, -1],
    [CHASE_WORLD_W - 10, 1],
  ] as const) {
    ctx.save();
    // Soft glowing warp threshold
    ctx.fillStyle = `rgba(126, 200, 227, ${0.22 * portalPulse + 0.14})`;
    ctx.beginPath();
    ctx.roundRect(gx - 8, gateY - 17, 16, 34, 6);
    ctx.fill();

    // Wooden posts
    ctx.fillStyle = '#E8B87D';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(gx - 5, gateY - 22, 10, 8, 3);
    ctx.roundRect(gx - 5, gateY + 14, 10, 8, 3);
    ctx.fill();
    ctx.stroke();

    // Little chevron arrow showing wrap portal
    ctx.strokeStyle = '#3B89B5';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(gx - dirSign * 2, gateY - 4);
    ctx.lineTo(gx + dirSign * 3, gateY);
    ctx.lineTo(gx - dirSign * 2, gateY + 4);
    ctx.stroke();
    ctx.restore();
  }

  // Infinite wrap-around garden gateposts: Top & Bottom!
  const gateX = maze.tunnelCol * TILE_SIZE + TILE_SIZE * 0.5;
  for (const [gy, dirSign] of [
    [10, -1],
    [CHASE_WORLD_H - 10, 1],
  ] as const) {
    ctx.save();
    ctx.fillStyle = `rgba(126, 200, 227, ${0.22 * portalPulse + 0.14})`;
    ctx.beginPath();
    ctx.roundRect(gateX - 17, gy - 8, 34, 16, 6);
    ctx.fill();

    ctx.fillStyle = '#E8B87D';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(gateX - 22, gy - 5, 8, 10, 3);
    ctx.roundRect(gateX + 14, gy - 5, 8, 10, 3);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#3B89B5';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(gateX - 4, gy - dirSign * 2);
    ctx.lineTo(gateX, gy + dirSign * 3);
    ctx.lineTo(gateX + 4, gy - dirSign * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Draw Blooming Garden Hedge Walls (1)
  for (let r = 0; r < maze.rows; r++) {
    for (let c = 0; c < maze.cols; c++) {
      if (maze.tiles[r][c] !== 1) continue;
      const x = c * TILE_SIZE;
      const y = r * TILE_SIZE;

      ctx.fillStyle = 'rgba(58, 46, 42, 0.14)';
      ctx.beginPath();
      ctx.roundRect(x + 3, y + 6, TILE_SIZE - 4, TILE_SIZE - 4, 11);
      ctx.fill();

      ctx.fillStyle = '#4B9663';
      ctx.beginPath();
      ctx.roundRect(x + 2, y + 2, TILE_SIZE - 4, TILE_SIZE - 4, 11);
      ctx.fill();

      ctx.fillStyle = '#68BA7D';
      ctx.beginPath();
      ctx.roundRect(x + 3, y + 2, TILE_SIZE - 6, TILE_SIZE - 10, 10);
      ctx.fill();

      ctx.fillStyle = '#85D496';
      ctx.beginPath();
      ctx.arc(x + 15, y + 13, 6, 0, Math.PI * 2);
      ctx.arc(x + 30, y + 14, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Cute tiny blossoms dotted across hedges
  for (const f of maze.flowerDecor) {
    const cx = f.col * TILE_SIZE + TILE_SIZE * 0.5 + f.offsetX;
    const cy = f.row * TILE_SIZE + TILE_SIZE * 0.44 + f.offsetY;
    ctx.fillStyle = f.color;
    for (let p = 0; p < 4; p++) {
      const a = (p * Math.PI) / 2;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * 3.2, cy + Math.sin(a) * 3.2, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#FFD25A';
    ctx.beginPath();
    ctx.arc(cx, cy, 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPowerUp(
  ctx: CanvasRenderingContext2D,
  pu: MapPowerUp,
  time: number,
  isUsableByViewer: boolean,
  showRoleTag: boolean
) {
  const cx = pu.col * TILE_SIZE + TILE_SIZE * 0.5;
  const bobAmp = isUsableByViewer ? 3.5 : 1.5;
  const cy = pu.row * TILE_SIZE + TILE_SIZE * 0.5 + Math.sin(time * 4.2 + pu.col + pu.row) * bobAmp;

  ctx.save();
  ctx.translate(cx, cy);

  // Opponent-only power-ups are clearly visible in a lighter pastel shade!
  if (!isUsableByViewer) {
    ctx.globalAlpha = 0.38;
    ctx.scale(0.9, 0.9);
  }

  const auraColor =
    pu.ownerRole === 'common'
      ? 'rgba(72, 169, 214, 0.34)'
      : pu.ownerRole === 'runner'
        ? 'rgba(116, 206, 142, 0.34)'
        : 'rgba(232, 106, 130, 0.32)';

  if (isUsableByViewer) {
    ctx.fillStyle = auraColor;
    ctx.beginPath();
    ctx.arc(0, 0, 17.5 + Math.sin(time * 5) * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Token circle
  const ringColor =
    pu.ownerRole === 'common'
      ? '#3D95C8'
      : pu.ownerRole === 'runner'
        ? '#4A9E6F'
        : '#E86A82';
  ctx.fillStyle = isUsableByViewer ? '#FFFDFA' : '#F6F3EF';
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = isUsableByViewer ? 2.5 : 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, 13.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (pu.kind === 'speed') {
    // Golden Lightning Sprout (Runner Speed Boost)
    ctx.fillStyle = '#F5B82E';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(2, -8);
    ctx.lineTo(-5, 1);
    ctx.lineTo(0, 1);
    ctx.lineTo(-2, 8);
    ctx.lineTo(6, -1);
    ctx.lineTo(1, -1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (pu.kind === 'jump') {
    // Common Hedge Jump (Sky-Blue Bouncy Spring Arc — usable by BOTH!)
    ctx.strokeStyle = '#2E86B8';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-6, 5);
    ctx.quadraticCurveTo(0, -10, 6, 5);
    ctx.stroke();
    ctx.fillStyle = '#53B4E8';
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(-5, -2);
    ctx.lineTo(5, -2);
    ctx.closePath();
    ctx.fill();
  } else if (pu.kind === 'can_bonk') {
    // Cute Mini Strawberry Soda Can (Catcher Can Bonk)
    ctx.fillStyle = '#E86A82';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(-5.5, -7.5, 11, 15, 2.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFF7EE';
    ctx.fillRect(-4.5, -2, 9, 4.2);
    ctx.fillStyle = '#D9D9D9';
    ctx.fillRect(-4.5, -7.5, 9, 2.3);
  } else if (pu.kind === 'fake_fall') {
    // Playful Dizzy Heart Star (Catcher Fake Fall)
    ctx.fillStyle = '#FF9BB3';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.4;
    drawStar(ctx, 0, 0, 7.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Always show a crisp tiny 'ALL' badge on Common Hedge Jump, and RUN/TAG on shared screen
  if (pu.ownerRole === 'common' || showRoleTag) {
    ctx.font = '700 9px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle =
      pu.ownerRole === 'common'
        ? '#266E99'
        : pu.ownerRole === 'runner'
          ? '#2D6E49'
          : '#B9455D';
    const label = pu.ownerRole === 'common' ? 'ALL' : pu.ownerRole === 'runner' ? 'RUN' : 'TAG';
    ctx.fillText(label, 0, 22);
  }

  ctx.restore();
}

function drawThrownCan(ctx: CanvasRenderingContext2D, can: ThrownCan) {
  ctx.save();
  ctx.translate(can.x, can.y);
  if (can.bouncing) {
    // Comic impact flash behind bouncing can!
    ctx.fillStyle = 'rgba(255, 226, 128, 0.75)';
    drawStar(ctx, 0, 0, 14);
    ctx.fill();
  }
  ctx.rotate(can.rotation);

  // Cute tumbling strawberry soda can
  ctx.fillStyle = '#E86A82';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(-6.5, -9, 13, 18, 3);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FFF8F0';
  ctx.fillRect(-5.5, -2.5, 11, 5);
  ctx.fillStyle = '#DCE2E8';
  ctx.fillRect(-5.5, -9, 11, 2.6);

  ctx.restore();
}

function drawCritterBodyAndHead(
  ctx: CanvasRenderingContext2D,
  critter: ChasePlayerState['critter'],
  opts: {
    expression: 'happy' | 'dizzy' | 'worry' | 'smug' | 'spanked';
    sitting: boolean;
    footSwing: number;
    time: number;
  }
) {
  const profile = getCritterById(critter);
  const isMochiBear = critter === 'dudu' || critter === 'bubu';

  // Stubby paws (kicked forward in a cute plopped V-sit when sitting from Can Bonk!)
  ctx.fillStyle = critter === 'bubu' ? '#4A3128' : profile.bodyColor;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.9;
  if (opts.sitting) {
    ctx.beginPath();
    ctx.ellipse(-9, 10, 5.5, 3.6, -0.35, 0, Math.PI * 2);
    ctx.ellipse(9, 10, 5.5, 3.6, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.ellipse(-6 + opts.footSwing, 10, 4.5, 3.2, 0, 0, Math.PI * 2);
    ctx.ellipse(6 - opts.footSwing, 10, 4.5, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Chubby plush body (squishes wider when sitting!)
  ctx.fillStyle = profile.bodyColor;
  ctx.beginPath();
  ctx.ellipse(0, opts.sitting ? 5 : 3, opts.sitting ? 14 : 12.5, opts.sitting ? 8.5 : 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Neckwear (Bubu bow-tie, Dudu red heart, or scarf)
  const neckY = opts.sitting ? -2.5 : -4;
  if (critter === 'bubu') {
    ctx.fillStyle = '#4A3128';
    ctx.beginPath();
    ctx.ellipse(-3.5, neckY, 3.6, 2.3, -0.2, 0, Math.PI * 2);
    ctx.ellipse(3.5, neckY, 3.6, 2.3, 0.2, 0, Math.PI * 2);
    ctx.arc(0, neckY, 1.9, 0, Math.PI * 2);
    ctx.fill();
  } else if (critter === 'dudu') {
    ctx.save();
    ctx.translate(0, neckY - 2.5);
    drawHeart(ctx, 0, 0, 3.2);
    ctx.fillStyle = '#E85A5A';
    ctx.fill();
    ctx.restore();
  } else {
    ctx.fillStyle = profile.scarfColor;
    ctx.beginPath();
    ctx.roundRect(-10, neckY - 3, 20, 5, 2.5);
    ctx.fill();
    ctx.stroke();
  }

  const headY = opts.sitting ? -11 : -13;

  // Ears behind head
  if (critter === 'mochi') {
    for (const [ex, rot] of [
      [-10, -0.35],
      [10, 0.35],
    ]) {
      ctx.save();
      ctx.translate(ex, headY - 3);
      ctx.rotate(rot);
      ctx.fillStyle = profile.bodyColor;
      ctx.beginPath();
      ctx.ellipse(0, 4, 4.2, 9.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = profile.earInner;
      ctx.beginPath();
      ctx.ellipse(0, 4, 2, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (critter === 'boba' || critter === 'dudu') {
    const eo = critter === 'dudu' ? 11.5 : 10.5;
    for (const ex of [-eo, eo]) {
      ctx.fillStyle = profile.bodyColor;
      ctx.beginPath();
      ctx.arc(ex, headY - 8, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = profile.earInner;
      ctx.beginPath();
      ctx.arc(ex, headY - 8, 2.7, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (critter === 'bubu') {
    for (const ex of [-11.5, 11.5]) {
      ctx.fillStyle = '#4A3128';
      ctx.beginPath();
      ctx.arc(ex, headY - 8, 5.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (critter === 'yuzu') {
    for (const [ex, rot] of [
      [-9, -0.25],
      [9, 0.25],
    ]) {
      ctx.save();
      ctx.translate(ex, headY - 7);
      ctx.rotate(rot);
      ctx.fillStyle = profile.bodyColor;
      ctx.beginPath();
      ctx.moveTo(-5, 3);
      ctx.lineTo(0, -8);
      ctx.lineTo(5, 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  } else if (critter === 'matcha') {
    for (const ex of [-6.5, 6.5]) {
      ctx.fillStyle = profile.bodyColor;
      ctx.beginPath();
      ctx.arc(ex, headY - 8, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Chubby head
  ctx.fillStyle = profile.bodyColor;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, headY, isMochiBear ? 15 : 14, isMochiBear ? 12.2 : 11.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Matcha daisy on top
  if (critter === 'matcha') {
    ctx.save();
    ctx.translate(0, headY - 13);
    ctx.fillStyle = '#FFFFFF';
    for (let p = 0; p < 5; p++) {
      const a = (p * Math.PI * 2) / 5;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 3.2, Math.sin(a) * 3.2, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#FFD25A';
    ctx.beginPath();
    ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Cheeks (extra rosy when spanked or bonked!)
  ctx.fillStyle = opts.expression === 'spanked' ? '#FF758F' : profile.cheekColor;
  ctx.globalAlpha = opts.expression === 'spanked' ? 0.92 : isMochiBear ? 0.85 : 0.65;
  ctx.beginPath();
  ctx.ellipse(-6.5, headY + 2.5, opts.expression === 'spanked' ? 4.2 : 3.4, 2.6, 0, 0, Math.PI * 2);
  ctx.ellipse(8.5, headY + 2.5, opts.expression === 'spanked' ? 4.2 : 3.4, 2.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Facial expressions
  ctx.strokeStyle = OUTLINE;
  ctx.fillStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  if (opts.expression === 'dizzy' || opts.expression === 'spanked') {
    // > < dizzy / teary eyes
    ctx.beginPath();
    ctx.moveTo(-5, headY - 3);
    ctx.lineTo(-2, headY - 0.5);
    ctx.lineTo(-5, headY + 2);
    ctx.moveTo(8, headY - 3);
    ctx.lineTo(5, headY - 0.5);
    ctx.lineTo(8, headY + 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(1.5, headY + 4, 2.1, 0, Math.PI * 2);
    ctx.stroke();

    // Cute comic flying teardrop
    const tearOff = (opts.time * 18) % 8;
    ctx.fillStyle = '#6EC6FF';
    ctx.beginPath();
    ctx.arc(-8 - tearOff * 0.5, headY + tearOff * 0.3, 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (opts.expression === 'worry') {
    // Worried wide eyes + slanted concerned brows + 'o' mouth ("Are u ok?!")
    ctx.beginPath();
    ctx.arc(-3, headY - 1, 2.4, 0, Math.PI * 2);
    ctx.arc(6.5, headY - 1, 2.4, 0, Math.PI * 2);
    ctx.fill();
    // Little white shine in worried eyes
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-3.6, headY - 1.8, 0.9, 0, Math.PI * 2);
    ctx.arc(5.9, headY - 1.8, 0.9, 0, Math.PI * 2);
    ctx.fill();
    // Worried eyebrows
    ctx.beginPath();
    ctx.moveTo(-6, headY - 4.5);
    ctx.lineTo(-1, headY - 6);
    ctx.moveTo(9.5, headY - 4.5);
    ctx.lineTo(4.5, headY - 6);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(1.8, headY + 4.2, 2.2, 0, Math.PI * 2);
    ctx.stroke();
  } else if (opts.expression === 'smug') {
    // Happy playful ^ ^ eyes + cheeky grin!
    ctx.beginPath();
    ctx.arc(-2.5, headY - 0.5, 2.6, Math.PI + 0.3, -0.3);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(6.5, headY - 0.5, 2.6, Math.PI + 0.3, -0.3);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(2, headY + 3, 2.6, 0.15, Math.PI - 0.15);
    ctx.stroke();
  } else {
    // Sparkling happy eyes + ω smile
    ctx.beginPath();
    ctx.arc(-2.5, headY - 1, 2, 0, Math.PI * 2);
    ctx.arc(6.5, headY - 1, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0.5, headY + 2.8, 1.6, 0.1, Math.PI - 0.1);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(3.6, headY + 2.8, 1.6, 0.1, Math.PI - 0.1);
    ctx.stroke();
  }
}

function drawSpeechBubble(ctx: CanvasRenderingContext2D, text: string, y: number, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(0, y);
  ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
  const tw = ctx.measureText(text).width;
  const bw = tw + 16;
  const bh = 22;
  ctx.fillStyle = '#FFFDFA';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(-bw / 2, -bh, bw, bh, 9);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = OUTLINE;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, -bh / 2);
  ctx.restore();
}

function drawChaseCritter(
  ctx: CanvasRenderingContext2D,
  player: ChasePlayerState,
  isRunner: boolean,
  time: number
) {
  // If worried (Runner looking back at fallen Catcher!), turn toward lookAtX!
  let facingLeft = player.facing === 'left';
  if (player.worryTimer > 0) {
    facingLeft = player.lookAtX < player.x;
  }

  // Jump arc vertical lift when leaping over a hedge!
  let drawX = player.x;
  let drawY = player.y;
  let jumpLift = 0;
  let jumpScale = 1;
  if (player.jumpTimer > 0) {
    const progress = 1 - player.jumpTimer / 0.34;
    const t = Math.max(0, Math.min(1, progress));
    drawX = player.jumpFromX + (player.jumpToX - player.jumpFromX) * t;
    drawY = player.jumpFromY + (player.jumpToY - player.jumpFromY) * t;
    jumpLift = Math.sin(t * Math.PI) * 36;
    jumpScale = 1 + Math.sin(t * Math.PI) * 0.22;
  }

  const isSitting = player.bonkSitTimer > 0;
  const isFallen = player.fakeFallTimer > 0;
  const isWorried = player.worryTimer > 0;
  const isMoving = player.isMoving && !isSitting && !isFallen && !isWorried;
  const bob = isMoving
    ? Math.abs(Math.sin(player.stepPhase * 12)) * 4.5
    : isSitting || isFallen
      ? 0
      : Math.sin(time * 3.5 + player.slot) * 1.2;

  ctx.save();
  ctx.translate(drawX, drawY);

  // Brief opening whistle shimmer
  if (player.invulnTimer > 0 && Math.floor(time * 14) % 2 === 0) {
    ctx.globalAlpha = 0.72;
  }

  // Role ring under feet (Green for Runner, Rose for Catcher)
  ctx.fillStyle = isRunner ? 'rgba(74, 158, 111, 0.24)' : 'rgba(232, 106, 130, 0.26)';
  ctx.strokeStyle = isRunner ? '#4A9E6F' : '#E86A82';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, 12, 19, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Speed boost golden aura ring
  if (player.speedBoostTimer > 0) {
    ctx.strokeStyle = '#F5B82E';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(0, 12, 22 + Math.sin(time * 16) * 2.2, 11, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Shadow (shrinks during hedge jump, widens when fallen or sitting)
  ctx.fillStyle = 'rgba(58, 46, 42, 0.2)';
  ctx.beginPath();
  ctx.ellipse(
    0,
    13,
    isFallen ? 19 : isSitting ? 16 : Math.max(8, 14 - jumpLift * 0.2),
    Math.max(3.5, 6 - jumpLift * 0.08),
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  // Critter chibi sprite transform
  ctx.save();
  ctx.translate(0, -jumpLift - bob);
  ctx.scale(jumpScale * (facingLeft ? -1 : 1), jumpScale);

  if (isFallen) {
    // Dramatic 1-second Fake Fall flopped sideways on the garden path with a tiny wobble!
    const wobble = Math.sin(time * 22) * 0.06;
    ctx.translate(0, 10);
    ctx.rotate(-1.32 + wobble);
  } else if (isSitting) {
    // Plopped sitting down dizzy wobble from Can Bonk!
    const sway = Math.sin(time * 10) * 0.07;
    ctx.translate(0, 4);
    ctx.rotate(sway);
  } else if (isWorried) {
    // Leaning forward looking back in sweet worry!
    const concernTilt = 0.14 + Math.sin(time * 7) * 0.04;
    ctx.rotate(concernTilt);
  }

  const expression: 'happy' | 'dizzy' | 'worry' =
    isFallen || isSitting || player.slowTimer > 0 ? 'dizzy' : isWorried ? 'worry' : 'happy';

  drawCritterBodyAndHead(ctx, player.critter, {
    expression,
    sitting: isSitting,
    footSwing: isMoving ? Math.sin(player.stepPhase * 12) * 3 : 0,
    time,
  });

  ctx.restore(); // end critter transform

  // BIG spinning star halo around head when Can-Bonked (sitting or lingering slow) or Fake-Falling!
  if (isSitting || player.slowTimer > 0 || isFallen) {
    const orbitY = isFallen ? -10 : isSitting ? -27 : -31 - jumpLift;
    const starCount = isSitting ? 4 : 3;
    const orbitR = isSitting ? 17 : 14;
    // Soft orbit ring for Can Bonk sit
    if (isSitting) {
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.7)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.ellipse(0, orbitY, orbitR, 5.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (let s = 0; s < starCount; s++) {
      const a = time * (isSitting ? 7.5 : 6) + (s * Math.PI * 2) / starCount;
      ctx.fillStyle = s % 2 === 0 ? '#FFD166' : '#FF8FA3';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1;
      drawStar(ctx, Math.cos(a) * orbitR, orbitY + Math.sin(a) * 5, isSitting ? 5.2 : 4.2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Worried animated "? !" floating indicator when Runner looks back at fallen Catcher!
  if (isWorried) {
    const pulseY = -36 + Math.sin(time * 9) * 2.5;
    ctx.save();
    ctx.font = '800 15px "Bricolage Grotesque", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#FFFFFF';
    ctx.strokeText('?!', 16, pulseY);
    ctx.fillStyle = '#E86A82';
    ctx.fillText('?!', 16, pulseY);
    ctx.restore();
  }

  // Cute speech bubble
  if (player.bubbleText && player.bubbleTimer > 0) {
    const bubbleY = isFallen ? -28 : isSitting ? -38 : -41 - jumpLift;
    drawSpeechBubble(ctx, player.bubbleText, bubbleY, player.bubbleTimer * 2.5);
  }

  ctx.restore();
}

/**
 * Playful, cozy cartoon spanking ending animation when Catcher catches Runner!
 * Zero blood — pure kawaii slapstick pat-pat-pat with floating hearts & comic "PAT!" bursts!
 */
function drawSpankEndingScene(
  ctx: CanvasRenderingContext2D,
  scene: SpankScene,
  players: [ChasePlayerState, ChasePlayerState],
  time: number
) {
  const catcher = players[scene.catcherSlot - 1];
  const runner = players[scene.runnerSlot - 1];
  const catcherProfile = getCritterById(catcher.critter);

  // Clamp spotlight nicely inside canvas
  const sx = Math.max(95, Math.min(CHASE_WORLD_W - 95, scene.x));
  const sy = Math.max(95, Math.min(CHASE_WORLD_H - 95, scene.y));

  // Pat rhythm (~3.6 playful pats per second)
  const patPhase = (time * 3.6) % 1;
  const pawSwingAngle =
    patPhase < 0.45
      ? -0.95 * (patPhase / 0.45) // wind up paw high
      : patPhase < 0.62
        ? -0.95 + 1.55 * ((patPhase - 0.45) / 0.17) // swift cartoon pat down!
        : 0.6 * (1 - (patPhase - 0.62) / 0.38); // bounce back
  const isPatImpact = patPhase >= 0.56 && patPhase <= 0.72;
  const runnerSquish = isPatImpact ? 1.15 : 1;
  const runnerSquishY = isPatImpact ? 0.86 : 1;

  ctx.save();
  ctx.translate(sx, sy);

  // Soft warm celebration spotlight on garden ground
  ctx.fillStyle = 'rgba(255, 245, 224, 0.88)';
  ctx.strokeStyle = '#E86A82';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.ellipse(0, 12, 58, 28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 1) Caught Runner: bent playfully over/tummy-down kicking stubby feet & blushing!
  ctx.save();
  ctx.translate(-16, 4);
  ctx.scale(runnerSquish, runnerSquishY);
  ctx.rotate(-0.42);
  drawCritterBodyAndHead(ctx, runner.critter, {
    expression: 'spanked',
    sitting: true,
    footSwing: Math.sin(time * 22) * 4,
    time,
  });
  ctx.restore();

  // 2) Victorious Catcher standing next to Runner swinging soft plush paw!
  ctx.save();
  ctx.translate(22, 0);
  ctx.scale(-1, 1); // face left toward Runner
  drawCritterBodyAndHead(ctx, catcher.critter, {
    expression: 'smug',
    sitting: false,
    footSwing: 0,
    time,
  });

  // Animated playful spanking paw extending toward Runner
  ctx.save();
  ctx.translate(6, -1);
  ctx.rotate(pawSwingAngle);
  ctx.fillStyle = catcher.critter === 'bubu' ? '#4A3128' : catcherProfile.bodyColor;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(11, 0, 8.5, 5.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  // 3) Comic "PAT!" starburst & hearts on each pat beat!
  if (isPatImpact) {
    ctx.save();
    ctx.translate(-1, -4);
    ctx.fillStyle = '#FFE066';
    ctx.strokeStyle = '#E86A82';
    ctx.lineWidth = 1.8;
    drawStar(ctx, 0, 0, 13);
    ctx.fill();
    ctx.stroke();

    ctx.font = '800 12px "Bricolage Grotesque", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#FFFFFF';
    ctx.strokeText('PAT!', 0, -18);
    ctx.fillStyle = '#E86A82';
    ctx.fillText('PAT!', 0, -18);
    ctx.restore();
  }

  // Orbiting dizzy stars over Runner's head
  for (let s = 0; s < 3; s++) {
    const a = time * 7 + (s * Math.PI * 2) / 3;
    ctx.fillStyle = s % 2 === 0 ? '#FFD166' : '#FF8FA3';
    drawStar(ctx, -22 + Math.cos(a) * 12, -24 + Math.sin(a) * 4, 4);
    ctx.fill();
  }

  // Speech bubbles for comedy!
  ctx.save();
  ctx.translate(-22, -36);
  drawSpeechBubble(ctx, 'Hey!! >_<', 0, 1);
  ctx.restore();
  ctx.save();
  ctx.translate(28, -36);
  drawSpeechBubble(ctx, 'Gotcha!!', 0, 1);
  ctx.restore();

  ctx.restore();
}

export function renderGardenChaseScene(ctx: CanvasRenderingContext2D, state: ChaseRenderState): void {
  const {
    time,
    maze,
    runnerSlot,
    players,
    powerUps,
    cans,
    particles,
    banners,
    spankScene,
    viewerRole,
  } = state;

  // 1. Garden tiles, soft clover grass, water puddles, 4 infinite gates, hedges & flowers
  drawGardenTiles(ctx, maze, time);

  // 2. Mixed power-ups: BOTH visible to BOTH; opponent-only ones rendered in lighter shade!
  for (const pu of powerUps) {
    const isUsable =
      viewerRole === 'both' || pu.ownerRole === 'common' || pu.ownerRole === viewerRole;
    drawPowerUp(ctx, pu, time, isUsable, viewerRole === 'both');
  }

  // 3. Flying & bouncing soda cans
  for (const can of cans) {
    drawThrownCan(ctx, can);
  }

  // 4. Particles (water splash ripples, heart confetti, jump sparkles)
  for (const p of particles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (p.shape === 'ripple') {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.stroke();
    } else if (p.shape === 'heart') {
      ctx.fillStyle = p.color;
      drawHeart(ctx, p.x, p.y - p.size * 0.6, p.size);
      ctx.fill();
    } else if (p.shape === 'star') {
      ctx.fillStyle = p.color;
      drawStar(ctx, p.x, p.y, p.size);
      ctx.fill();
    } else {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 5. Either draw the cute catch spanking ending scene OR both moving critters!
  if (spankScene) {
    drawSpankEndingScene(ctx, spankScene, players, time);
  } else {
    const sorted = [...players].sort((a, b) => a.y - b.y);
    for (const p of sorted) {
      drawChaseCritter(ctx, p, p.slot === runnerSlot, time);
    }
  }

  // 6. Floating impact callout banners
  for (const b of banners) {
    const progress = 1 - b.life / b.maxLife;
    const alpha = b.life < 0.35 ? b.life / 0.35 : 1;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(b.x, b.y - progress * 28);
    ctx.textAlign = 'center';
    ctx.font = '700 20px "Bricolage Grotesque", sans-serif';
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = '#FFFFFF';
    ctx.strokeText(b.text, 0, 0);
    ctx.fillStyle = b.color;
    ctx.fillText(b.text, 0, 0);

    if (b.subtext) {
      ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#FFFFFF';
      ctx.strokeText(b.subtext, 0, 17);
      ctx.fillStyle = OUTLINE;
      ctx.fillText(b.subtext, 0, 17);
    }
    ctx.restore();
  }
}
