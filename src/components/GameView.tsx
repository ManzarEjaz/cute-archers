import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Heart,
  LogOut,
  Maximize2,
  Minimize2,
  RotateCcw,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import {
  checkArrowCollision,
  checkBalloonHit,
  computeBotShot,
  generateTerrain,
  getBowOrigin,
  getTerrainHeight,
  powerToSpeed,
  rollNextArcherPositions,
  rollNextWallHeight,
  rollNextWind,
} from '../game/physics';
import { renderMeadowScene } from '../game/renderer';
import { cozyAudio } from '../game/sound';
import {
  ArcherState,
  ArrowState,
  FIXED_DT,
  FloatingBalloon,
  FloatingBanner,
  getCritterById,
  GRAVITY,
  MatchConfig,
  MAX_HEARTS,
  NetMessage,
  Particle,
  PlayerSlot,
  QUICK_EMOTES,
  ShotPayload,
  StuckArrow,
  TerrainData,
  WIND_ACCEL_SCALE,
  WindPetal,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../game/types';
import { CritterAvatar } from './CritterAvatar';

interface GameViewProps {
  config: MatchConfig;
  peerConnected: boolean;
  connectionNotice: string | null;
  onSendNetMessage: (msg: NetMessage) => void;
  incomingMessage: NetMessage | null;
  onLeaveMatch: () => void;
}

interface HudSnapshot {
  p1Hearts: number;
  p2Hearts: number;
  wind: number;
  activeTurn: PlayerSlot;
  round: number;
  winner: PlayerSlot | null;
  isArrowFlying: boolean;
  p1Hits: number;
  p2Hits: number;
}

function createInitialPetals(): WindPetal[] {
  const colors = ['#FFD1DC', '#FFFDF8', '#FFE8A3', '#FCE1E4'];
  const petals: WindPetal[] = [];
  for (let i = 0; i < 24; i++) {
    petals.push({
      x: Math.random() * WORLD_WIDTH,
      y: 40 + Math.random() * (WORLD_HEIGHT * 0.65),
      size: 2.8 + Math.random() * 2.4,
      speedMul: 0.7 + Math.random() * 0.65,
      phase: Math.random() * Math.PI * 2,
      color: colors[i % colors.length],
      kind: i % 3 === 0 ? 'petal' : 'seed',
    });
  }
  return petals;
}

function createArchersForTerrain(config: MatchConfig, terrain: TerrainData): [ArcherState, ArcherState] {
  return [
    {
      slot: 1,
      name: config.p1Name || 'Player 1',
      critter: config.p1Critter,
      x: terrain.p1X,
      y: getTerrainHeight(terrain, terrain.p1X),
      hearts: MAX_HEARTS,
      expression: 'idle',
      expressionTimer: 0,
      bounceOffset: 0,
      aimAngle: -Math.PI * 0.22,
      aimPower: 0,
      isAiming: false,
      emoteText: null,
      emoteTimer: 0,
      moveFromX: terrain.p1X,
      moveToX: terrain.p1X,
      moveProgress: 1,
    },
    {
      slot: 2,
      name: config.p2Name || (config.mode === 'bot' ? 'Meadow Bot' : 'Player 2'),
      critter: config.p2Critter,
      x: terrain.p2X,
      y: getTerrainHeight(terrain, terrain.p2X),
      hearts: MAX_HEARTS,
      expression: 'idle',
      expressionTimer: 0,
      bounceOffset: 0,
      aimAngle: -Math.PI * 0.78,
      aimPower: 0,
      isAiming: false,
      emoteText: null,
      emoteTimer: 0,
      moveFromX: terrain.p2X,
      moveToX: terrain.p2X,
      moveProgress: 1,
    },
  ];
}

export function GameView({
  config,
  peerConnected,
  connectionNotice,
  onSendNetMessage,
  incomingMessage,
  onLeaveMatch,
}: GameViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [muted, setMuted] = useState(cozyAudio.isMuted());
  const [copied, setCopied] = useState(false);
  const [rematchWaiting, setRematchWaiting] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const canFullscreen =
    typeof document !== 'undefined' && typeof document.documentElement.requestFullscreen === 'function';

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = () => {
    if (!canFullscreen) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  };

  // Mutable simulation ref for 60fps canvas loop without React re-renders
  const simRef = useRef<{
    time: number;
    terrain: TerrainData;
    wallHeight: number;
    targetWallHeight: number;
    wind: number;
    pendingNextWind: number | null;
    pendingNextP1X: number | null;
    pendingNextP2X: number | null;
    pendingNextWallHeight: number | null;
    pendingBalloon: { x: number; y: number; kind: 'heart' | 'star' } | null;
    startingTurn: PlayerSlot;
    activeTurn: PlayerSlot;
    round: number;
    archers: [ArcherState, ArcherState];
    arrow: ArrowState | null;
    flightFrames: number;
    stuckArrows: StuckArrow[];
    balloon: FloatingBalloon;
    particles: Particle[];
    banners: FloatingBanner[];
    petals: WindPetal[];
    winner: PlayerSlot | null;
    p1Hits: number;
    p2Hits: number;
    nextBannerId: number;
    processedShotIds: Set<string>;
    turnDelayTimer: number;
    botThinkTimer: number;
    dragState: {
      active: boolean;
      pointerId: number;
      startX: number;
      startY: number;
      lastAimBroadcast: number;
    };
    keyCharge: {
      charging: boolean;
      angleOffset: number;
    };
  } | null>(null);

  // Initialize simulation state once on mount
  if (!simRef.current) {
    const terrain = generateTerrain(config.terrainSeed);
    const firstTurn = config.startingTurn;
    const firstName = firstTurn === 1 ? config.p1Name : config.p2Name;
    simRef.current = {
      time: 0,
      terrain,
      wallHeight: terrain.initialWallHeight,
      targetWallHeight: terrain.initialWallHeight,
      wind: config.initialWind,
      pendingNextWind: null,
      pendingNextP1X: null,
      pendingNextP2X: null,
      pendingNextWallHeight: null,
      pendingBalloon: null,
      startingTurn: firstTurn,
      activeTurn: firstTurn,
      round: 1,
      archers: createArchersForTerrain(config, terrain),
      arrow: null,
      flightFrames: 0,
      stuckArrows: [],
      balloon: {
        active: false,
        x: WORLD_WIDTH * 0.5,
        y: 230,
        baseY: 230,
        phase: 0,
        radius: 21,
        kind: 'heart',
      },
      particles: [],
      banners: [
        {
          id: 1,
          x: WORLD_WIDTH * 0.5,
          y: 165,
          text: `${firstName} goes first!`,
          subtext: 'Random first turn',
          color: firstTurn === 1 ? '#E86A82' : '#4A9E6F',
          life: 2.1,
          maxLife: 2.1,
        },
      ],
      petals: createInitialPetals(),
      winner: null,
      p1Hits: 0,
      p2Hits: 0,
      nextBannerId: 2,
      processedShotIds: new Set<string>(),
      turnDelayTimer: 0,
      botThinkTimer: config.mode === 'bot' && firstTurn === 2 ? 1.0 : 0,
      dragState: {
        active: false,
        pointerId: -1,
        startX: 0,
        startY: 0,
        lastAimBroadcast: 0,
      },
      keyCharge: {
        charging: false,
        angleOffset: 0,
      },
    };
  }

  const [hud, setHud] = useState<HudSnapshot>({
    p1Hearts: MAX_HEARTS,
    p2Hearts: MAX_HEARTS,
    wind: config.initialWind,
    activeTurn: config.startingTurn,
    round: 1,
    winner: null,
    isArrowFlying: false,
    p1Hits: 0,
    p2Hits: 0,
  });

  const syncHud = useCallback(() => {
    const s = simRef.current;
    if (!s) return;
    setHud({
      p1Hearts: s.archers[0].hearts,
      p2Hearts: s.archers[1].hearts,
      wind: s.wind,
      activeTurn: s.activeTurn,
      round: s.round,
      winner: s.winner,
      isArrowFlying: s.arrow !== null,
      p1Hits: s.p1Hits,
      p2Hits: s.p2Hits,
    });
  }, []);

  const canControlSlot = useCallback(
    (slot: PlayerSlot): boolean => {
      if (config.mode === 'online') {
        return config.localSlot === slot && peerConnected;
      }
      if (config.mode === 'bot') {
        return slot === 1;
      }
      return true;
    },
    [config.localSlot, config.mode, peerConnected]
  );

  const spawnCuteBurst = useCallback(
    (x: number, y: number, kind: 'hit' | 'crit' | 'grass' | 'wall' | 'balloon' | 'victory') => {
      const s = simRef.current;
      if (!s) return;
      if (kind === 'grass' || kind === 'wall') {
        const colors =
          kind === 'wall'
            ? ['#F6EAD7', '#D5BC9B', '#78CA8D', '#FFF9EE']
            : ['#78CA8D', '#A6E3B4', '#FFF9EE', '#E4C29F'];
        for (let i = 0; i < 10; i++) {
          const ang = -Math.PI * (0.15 + Math.random() * 0.7);
          const spd = 65 + Math.random() * 110;
          s.particles.push({
            x,
            y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            size: 3 + Math.random() * 3.5,
            color: colors[i % colors.length],
            alpha: 1,
            life: 0.45 + Math.random() * 0.3,
            maxLife: 0.75,
            shape: 'circle',
            rotation: Math.random() * Math.PI,
            vRot: (Math.random() - 0.5) * 6,
          });
        }
        return;
      }

      const palette =
        kind === 'balloon'
          ? ['#FF87A2', '#FFD166', '#FFFFFF', '#A0E7E5']
          : kind === 'crit'
            ? ['#FF7597', '#FFD166', '#95D5B2', '#90CAF9', '#FFFFFF']
            : ['#FF9BB3', '#FFE082', '#FFFFFF', '#B8E0D2'];

      // Expanding pastel ring
      s.particles.push({
        x,
        y,
        vx: 0,
        vy: 0,
        size: 10,
        color: kind === 'crit' ? '#FFD166' : '#FF87A2',
        alpha: 0.9,
        life: 0.38,
        maxLife: 0.38,
        shape: 'ring',
        rotation: 0,
        vRot: 0,
      });

      const count = kind === 'victory' ? 42 : kind === 'crit' ? 28 : 18;
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (kind === 'victory' ? 120 : 85) + Math.random() * 190;
        const shapes: Particle['shape'][] = ['heart', 'star', 'petal', 'circle'];
        s.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 60,
          size: 4.5 + Math.random() * 5,
          color: palette[i % palette.length],
          alpha: 1,
          life: 0.75 + Math.random() * 0.6,
          maxLife: 1.35,
          shape: shapes[i % shapes.length],
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 8,
        });
      }
    },
    []
  );

  const pushBanner = useCallback((x: number, y: number, text: string, color: string, subtext?: string) => {
    const s = simRef.current;
    if (!s) return;
    s.banners.push({
      id: s.nextBannerId++,
      x: Math.max(110, Math.min(WORLD_WIDTH - 110, x)),
      y: Math.max(95, y),
      text,
      subtext,
      color,
      life: 1.45,
      maxLife: 1.45,
    });
  }, []);

  const resetMatch = useCallback(
    (newSeed: number, newWind: number, newStartingTurn: PlayerSlot) => {
      const s = simRef.current;
      if (!s) return;
      const terrain = generateTerrain(newSeed);
      const firstName = newStartingTurn === 1 ? config.p1Name : config.p2Name;
      s.terrain = terrain;
      s.wallHeight = terrain.initialWallHeight;
      s.targetWallHeight = terrain.initialWallHeight;
      s.wind = newWind;
      s.pendingNextWind = null;
      s.pendingNextP1X = null;
      s.pendingNextP2X = null;
      s.pendingNextWallHeight = null;
      s.pendingBalloon = null;
      s.startingTurn = newStartingTurn;
      s.activeTurn = newStartingTurn;
      s.round = 1;
      s.archers = createArchersForTerrain(config, terrain);
      s.arrow = null;
      s.flightFrames = 0;
      s.stuckArrows = [];
      s.balloon = {
        active: false,
        x: WORLD_WIDTH * 0.5,
        y: 230,
        baseY: 230,
        phase: 0,
        radius: 21,
        kind: 'heart',
      };
      s.particles = [];
      s.banners = [
        {
          id: s.nextBannerId++,
          x: WORLD_WIDTH * 0.5,
          y: 165,
          text: `${firstName} goes first!`,
          subtext: 'Random first turn',
          color: newStartingTurn === 1 ? '#E86A82' : '#4A9E6F',
          life: 2.1,
          maxLife: 2.1,
        },
      ];
      s.winner = null;
      s.p1Hits = 0;
      s.p2Hits = 0;
      s.turnDelayTimer = 0;
      s.botThinkTimer = config.mode === 'bot' && newStartingTurn === 2 ? 1.0 : 0;
      s.processedShotIds.clear();
      setRematchWaiting(false);
      syncHud();
    },
    [config, syncHud]
  );

  const executeShot = useCallback(
    (payload: ShotPayload, broadcastIfOnline: boolean) => {
      const s = simRef.current;
      if (!s || s.winner !== null) return;
      if (s.processedShotIds.has(payload.shotId)) return; // Idempotent guard
      s.processedShotIds.add(payload.shotId);

      const shooter = s.archers[payload.shooter - 1];
      const opponent = s.archers[payload.shooter === 1 ? 1 : 0];
      const profile = getCritterById(shooter.critter);
      const origin = getBowOrigin(shooter);
      const speed = powerToSpeed(payload.power);

      s.wind = payload.windAtShot;
      s.pendingNextWind = payload.nextWind;
      s.pendingNextP1X = payload.nextP1X ?? null;
      s.pendingNextP2X = payload.nextP2X ?? null;
      s.pendingNextWallHeight = payload.nextWallHeight ?? null;
      s.pendingBalloon = payload.spawnBalloon ?? null;

      shooter.aimAngle = payload.angle;
      shooter.aimPower = 0;
      shooter.isAiming = false;
      shooter.expression = 'watch';
      shooter.expressionTimer = 2.5;
      opponent.expression = 'watch';
      opponent.expressionTimer = 2.5;

      s.arrow = {
        id: payload.shotId,
        shooter: payload.shooter,
        x: origin.x,
        y: origin.y,
        vx: Math.cos(payload.angle) * speed,
        vy: Math.sin(payload.angle) * speed,
        angle: payload.angle,
        active: true,
        stuck: false,
        wobble: 0,
        featherColor: profile.arrowFeather,
        trail: [{ x: origin.x, y: origin.y }],
      };
      s.flightFrames = 0;

      cozyAudio.playBowTwang(payload.power);
      syncHud();

      if (broadcastIfOnline && config.mode === 'online') {
        onSendNetMessage({ type: 'fire_shot', shot: payload });
      }
    },
    [config.mode, onSendNetMessage, syncHud]
  );

  // Handle incoming P2P network messages cleanly
  useEffect(() => {
    if (!incomingMessage || !simRef.current) return;
    const s = simRef.current;

    if (incomingMessage.type === 'aim_preview') {
      const archer = s.archers[incomingMessage.slot - 1];
      if (!s.arrow && s.activeTurn === incomingMessage.slot) {
        archer.aimAngle = incomingMessage.angle;
        archer.aimPower = incomingMessage.power;
        archer.isAiming = incomingMessage.isAiming;
        archer.expression = incomingMessage.isAiming ? 'aim' : 'idle';
      }
    } else if (incomingMessage.type === 'fire_shot') {
      executeShot(incomingMessage.shot, false);
    } else if (incomingMessage.type === 'emote') {
      const archer = s.archers[incomingMessage.slot - 1];
      archer.emoteText = incomingMessage.text;
      archer.emoteTimer = 2.6;
      cozyAudio.playEmotePop();
    } else if (incomingMessage.type === 'rematch_request') {
      if (config.localSlot === 1) {
        // Host immediately starts a fresh synced rematch with a fresh random starting turn
        const nextSeed = Math.floor(Math.random() * 1_000_000);
        const nextWind = rollNextWind();
        const nextStartingTurn: PlayerSlot = Math.random() < 0.5 ? 1 : 2;
        onSendNetMessage({
          type: 'rematch_start',
          terrainSeed: nextSeed,
          initialWind: nextWind,
          startingTurn: nextStartingTurn,
        });
        resetMatch(nextSeed, nextWind, nextStartingTurn);
      }
    } else if (incomingMessage.type === 'rematch_start') {
      resetMatch(incomingMessage.terrainSeed, incomingMessage.initialWind, incomingMessage.startingTurn ?? 1);
    }
  }, [incomingMessage, config.localSlot, executeShot, onSendNetMessage, resetMatch]);

  // Main 60fps simulation & render loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let accumulator = 0;

    const finishTurn = () => {
      const s = simRef.current;
      if (!s || s.winner !== null) return;
      s.activeTurn = s.activeTurn === 1 ? 2 : 1;
      const isNewRound = s.activeTurn === s.startingTurn;
      if (isNewRound) {
        s.round += 1;
      }

      // Shift both archers' positions a little after every shot to keep aim fresh!
      const fallbackPos = rollNextArcherPositions(
        s.archers[0].moveToX,
        s.archers[1].moveToX,
        s.terrain.wallX
      );
      const nextP1X = s.pendingNextP1X ?? fallbackPos.nextP1X;
      const nextP2X = s.pendingNextP2X ?? fallbackPos.nextP2X;
      s.pendingNextP1X = null;
      s.pendingNextP2X = null;

      const targets: [number, number] = [nextP1X, nextP2X];
      s.archers.forEach((archer, idx) => {
        const destX = targets[idx];
        spawnCuteBurst(archer.x, archer.y, 'grass');
        archer.moveFromX = archer.x;
        archer.moveToX = destX;
        archer.moveProgress = 0;
      });
      cozyAudio.playHopStep();

      // Change center wall height every round
      if (isNewRound) {
        const oldHeight = s.targetWallHeight;
        const nextHeight =
          s.pendingNextWallHeight ??
          rollNextWallHeight(s.terrain, nextP1X, nextP2X, oldHeight);
        s.pendingNextWallHeight = null;
        s.targetWallHeight = nextHeight;

        // Clear arrows embedded in the wall so none float if wall shrinks
        for (const sa of s.stuckArrows) {
          if (sa.onWall) {
            spawnCuteBurst(sa.x, sa.y, 'wall');
          }
        }
        s.stuckArrows = s.stuckArrows.filter((sa) => !sa.onWall);

        const wallTopY = getTerrainHeight(s.terrain, s.terrain.wallX) - Math.max(oldHeight, nextHeight);
        pushBanner(
          s.terrain.wallX,
          wallTopY - 26,
          `Round ${s.round}!`,
          '#D48628',
          nextHeight > oldHeight ? 'Wall grew taller!' : 'Wall dropped lower!'
        );
      } else {
        s.pendingNextWallHeight = null;
      }

      s.wind = s.pendingNextWind ?? rollNextWind(s.wind);
      s.pendingNextWind = null;

      if (s.pendingBalloon) {
        s.balloon = {
          active: true,
          x: s.pendingBalloon.x,
          y: s.pendingBalloon.y,
          baseY: s.pendingBalloon.y,
          phase: 0,
          radius: 21,
          kind: s.pendingBalloon.kind,
        };
        s.pendingBalloon = null;
      }

      if (config.mode === 'bot' && s.activeTurn === 2) {
        s.botThinkTimer = 0.85;
      }
      syncHud();
    };

    const stepPhysics = (dt: number) => {
      const s = simRef.current;
      if (!s) return;

      s.time += dt;

      // Smoothly animate center wall height transitions between rounds
      if (s.wallHeight !== s.targetWallHeight) {
        const diff = s.targetWallHeight - s.wallHeight;
        const maxDelta = 380 * dt;
        if (Math.abs(diff) <= maxDelta) {
          s.wallHeight = s.targetWallHeight;
        } else {
          s.wallHeight += Math.sign(diff) * maxDelta;
        }
      }

      // Update drifting wind petals
      for (const p of s.petals) {
        const vx = (s.wind === 0 ? 10 : s.wind * 18) * p.speedMul;
        const vy = (14 + Math.sin(s.time * 2 + p.phase) * 9) * p.speedMul;
        p.x += vx * dt;
        p.y += vy * dt;
        if (p.x > WORLD_WIDTH + 20) p.x = -20;
        if (p.x < -20) p.x = WORLD_WIDTH + 20;
        if (p.y > WORLD_HEIGHT * 0.84) {
          p.y = -12;
          p.x = Math.random() * WORLD_WIDTH;
        }
      }

      // Floating bonus balloon bob
      if (s.balloon.active) {
        s.balloon.phase += dt;
        s.balloon.y = s.balloon.baseY + Math.sin(s.time * 2.2) * 14;
      }

      // Archer expression timers, relocation hop, & bounce decay
      for (const a of s.archers) {
        if (a.moveProgress < 1) {
          a.moveProgress = Math.min(1, a.moveProgress + dt / 0.34);
          const eased = 1 - Math.pow(1 - a.moveProgress, 2);
          a.x = a.moveFromX + (a.moveToX - a.moveFromX) * eased;
          a.y = getTerrainHeight(s.terrain, a.x);
          a.bounceOffset = Math.sin(a.moveProgress * Math.PI) * 24;
          if (a.moveProgress >= 1) {
            a.x = a.moveToX;
            a.y = getTerrainHeight(s.terrain, a.x);
            a.bounceOffset = 0;
          }
        } else if (a.bounceOffset > 0) {
          a.bounceOffset = Math.max(0, a.bounceOffset - dt * 42);
        }

        if (a.expressionTimer > 0) {
          a.expressionTimer -= dt;
          if (a.expressionTimer <= 0 && !a.isAiming) {
            a.expression = 'idle';
          }
        }
        if (a.emoteTimer > 0) {
          a.emoteTimer = Math.max(0, a.emoteTimer - dt);
          if (a.emoteTimer === 0) a.emoteText = null;
        }
      }

      // Keyboard spacebar charging
      if (s.keyCharge.charging && !s.arrow && s.winner === null && canControlSlot(s.activeTurn)) {
        const activeArcher = s.archers[s.activeTurn - 1];
        activeArcher.isAiming = true;
        activeArcher.expression = 'aim';
        activeArcher.aimPower = Math.min(1, activeArcher.aimPower + dt * 0.72);
      }

      // Stuck arrow wobble decay
      for (const sa of s.stuckArrows) {
        if (sa.wobble > 0) {
          sa.wobble = Math.max(0, sa.wobble - dt * 1.4);
        }
      }

      // Active flying arrow step
      if (s.arrow && s.arrow.active) {
        const a = s.arrow;
        s.flightFrames += 1;

        a.vx += s.wind * WIND_ACCEL_SCALE * dt;
        a.vy += GRAVITY * dt;
        a.vx *= 0.9992;
        a.vy *= 0.9992;
        a.x += a.vx * dt;
        a.y += a.vy * dt;
        a.angle = Math.atan2(a.vy, a.vx);

        if (s.flightFrames % 2 === 0) {
          a.trail.push({ x: a.x, y: a.y });
          if (a.trail.length > 22) a.trail.shift();
        }

        // Check bonus balloon pop! (arrow continues flying through!)
        if (checkBalloonHit(a.x, a.y, s.balloon)) {
          s.balloon.active = false;
          const shooter = s.archers[a.shooter - 1];
          const healed = shooter.hearts < MAX_HEARTS;
          if (healed) shooter.hearts = Math.min(MAX_HEARTS, shooter.hearts + 1);
          cozyAudio.playBalloonPop();
          spawnCuteBurst(a.x, a.y, 'balloon');
          pushBanner(
            a.x,
            a.y - 18,
            healed ? '+1 Heart!' : 'Sparkle Pop!',
            '#E86A82',
            healed ? 'Balloon healed!' : 'Full hearts!'
          );
          syncHud();
        }

        const hit = checkArrowCollision(
          a.x,
          a.y,
          a.shooter,
          s.flightFrames,
          s.archers,
          s.terrain,
          s.targetWallHeight
        );
        if (hit.kind === 'archer') {
          const targetArcher = s.archers[hit.target - 1];
          const shooterArcher = s.archers[a.shooter - 1];
          const dmg = hit.headshot ? 2 : 1;
          targetArcher.hearts = Math.max(0, targetArcher.hearts - dmg);
          targetArcher.expression = 'booped';
          targetArcher.expressionTimer = 1.9;
          targetArcher.bounceOffset = 14;

          if (hit.target !== a.shooter) {
            shooterArcher.expression = 'happy';
            shooterArcher.expressionTimer = 1.8;
            if (a.shooter === 1) s.p1Hits += 1;
            else s.p2Hits += 1;
          }

          cozyAudio.playBoopHit(hit.headshot);
          spawnCuteBurst(hit.x, hit.y, hit.headshot ? 'crit' : 'hit');
          const hitLabel =
            hit.zone === 'head' ? 'Headshot Boop!' : hit.zone === 'feet' ? 'Feet Boop!' : 'Body Boop!';
          pushBanner(
            targetArcher.x,
            targetArcher.y - 96,
            hitLabel,
            hit.headshot ? '#E86A82' : '#4A9E6F',
            hit.headshot ? '-2 Hearts' : '-1 Heart'
          );

          s.arrow = null;
          if (targetArcher.hearts <= 0) {
            s.winner = hit.target === 1 ? 2 : 1;
            const winArcher = s.archers[s.winner - 1];
            winArcher.expression = 'happy';
            cozyAudio.playVictory();
            spawnCuteBurst(winArcher.x, winArcher.y - 54, 'victory');
          } else {
            s.turnDelayTimer = 0.72;
          }
          syncHud();
        } else if (hit.kind === 'wall') {
          cozyAudio.playWallBonk();
          spawnCuteBurst(hit.x, hit.y, 'wall');
          s.stuckArrows.push({
            x: hit.x,
            y: hit.y,
            angle: a.angle,
            featherColor: a.featherColor,
            wobble: 1,
            onWall: true,
          });
          if (s.stuckArrows.length > 10) s.stuckArrows.shift();

          const wallTopY = getTerrainHeight(s.terrain, s.terrain.wallX) - s.targetWallHeight;
          pushBanner(s.terrain.wallX, Math.min(hit.y - 14, wallTopY - 14), 'Bonk!', '#C48F56', 'Wall blocked!');
          s.arrow = null;
          s.turnDelayTimer = 0.58;
          syncHud();
        } else if (hit.kind === 'ground') {
          cozyAudio.playGrassThump();
          spawnCuteBurst(hit.x, hit.y, 'grass');
          s.stuckArrows.push({
            x: hit.x,
            y: hit.y,
            angle: a.angle,
            featherColor: a.featherColor,
            wobble: 1,
          });
          if (s.stuckArrows.length > 10) s.stuckArrows.shift();

          if (hit.nearMissTarget) {
            const nearArcher = s.archers[hit.nearMissTarget - 1];
            nearArcher.expression = 'sweat';
            nearArcher.expressionTimer = 1.5;
            pushBanner(nearArcher.x, nearArcher.y - 92, 'Whew!', '#5B9BD5', 'Close call');
          }

          s.arrow = null;
          s.turnDelayTimer = 0.58;
          syncHud();
        } else if (hit.kind === 'out') {
          s.arrow = null;
          s.turnDelayTimer = 0.45;
          syncHud();
        }
      }

      // Brief calm pause between arrow landing and next turn
      if (s.turnDelayTimer > 0 && s.winner === null) {
        s.turnDelayTimer -= dt;
        if (s.turnDelayTimer <= 0) {
          finishTurn();
        }
      }

      // Practice Bot turn
      if (
        config.mode === 'bot' &&
        s.activeTurn === 2 &&
        !s.arrow &&
        s.winner === null &&
        s.turnDelayTimer <= 0
      ) {
        if (s.botThinkTimer > 0) {
          s.botThinkTimer -= dt;
          const bot = s.archers[1];
          bot.isAiming = true;
          bot.expression = 'aim';
          bot.aimPower = Math.min(0.68, (0.85 - s.botThinkTimer) * 0.9);
          if (s.botThinkTimer <= 0) {
            const shot = computeBotShot(bot, s.archers[0], s.wind, s.terrain, s.targetWallHeight);
            const shouldSpawnBalloon = !s.balloon.active && Math.random() < 0.34;
            const { nextP1X, nextP2X } = rollNextArcherPositions(
              s.archers[0].moveToX,
              s.archers[1].moveToX,
              s.terrain.wallX
            );
            const willAdvanceRound = s.startingTurn === 1;
            const nextWallHeight = willAdvanceRound
              ? rollNextWallHeight(s.terrain, nextP1X, nextP2X, s.targetWallHeight)
              : undefined;
            executeShot(
              {
                shotId: `bot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                shooter: 2,
                angle: shot.angle,
                power: shot.power,
                windAtShot: s.wind,
                nextWind: rollNextWind(s.wind),
                nextP1X,
                nextP2X,
                nextWallHeight,
                spawnBalloon: shouldSpawnBalloon
                  ? {
                      x: WORLD_WIDTH * 0.5 + (Math.random() - 0.5) * 180,
                      y: 108 + Math.random() * 92,
                      kind: 'heart',
                    }
                  : null,
              },
              false
            );
          }
        }
      }

      // Update particles
      for (let i = s.particles.length - 1; i >= 0; i--) {
        const p = s.particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          s.particles.splice(i, 1);
          continue;
        }
        if (p.shape === 'ring') {
          p.size += dt * 135;
          p.alpha = p.life / p.maxLife;
        } else {
          p.vy += 260 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.rotation += p.vRot * dt;
          p.alpha = Math.min(1, (p.life / p.maxLife) * 1.4);
        }
      }

      // Update impact callout banners
      for (let i = s.banners.length - 1; i >= 0; i--) {
        s.banners[i].life -= dt;
        if (s.banners[i].life <= 0) {
          s.banners.splice(i, 1);
        }
      }
    };

    const tick = (now: number) => {
      const frameDt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      accumulator += frameDt;
      while (accumulator >= FIXED_DT) {
        stepPhysics(FIXED_DT);
        accumulator -= FIXED_DT;
      }

      const canvas = canvasRef.current;
      const s = simRef.current;
      if (canvas && s) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.round(WORLD_WIDTH * dpr);
        const targetH = Math.round(WORLD_HEIGHT * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          renderMeadowScene(ctx, {
            time: s.time,
            terrain: s.terrain,
            wallHeight: s.wallHeight,
            wind: s.wind,
            activeTurn: s.activeTurn,
            canLocalControlTurn: canControlSlot(s.activeTurn),
            archers: s.archers,
            arrow: s.arrow,
            stuckArrows: s.stuckArrows,
            balloon: s.balloon,
            particles: s.particles,
            banners: s.banners,
            petals: s.petals,
            winner: s.winner,
          });
          ctx.restore();
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [canControlSlot, config.mode, executeShot, pushBanner, spawnCuteBurst, syncHud]);

  // Helper to fire local shot from current archer aim state
  const fireActiveArcher = useCallback(() => {
    const s = simRef.current;
    if (!s || s.arrow || s.winner !== null) return;
    if (!canControlSlot(s.activeTurn)) return;

    const archer = s.archers[s.activeTurn - 1];
    if (archer.aimPower < 0.08) {
      archer.isAiming = false;
      archer.aimPower = 0;
      archer.expression = 'idle';
      if (config.mode === 'online') {
        onSendNetMessage({
          type: 'aim_preview',
          slot: archer.slot,
          angle: archer.aimAngle,
          power: 0,
          isAiming: false,
        });
      }
      return;
    }

    const shouldSpawnBalloon = !s.balloon.active && s.round >= 2 && Math.random() < 0.36;
    const { nextP1X, nextP2X } = rollNextArcherPositions(
      s.archers[0].moveToX,
      s.archers[1].moveToX,
      s.terrain.wallX
    );
    const nextTurn: PlayerSlot = archer.slot === 1 ? 2 : 1;
    const willAdvanceRound = nextTurn === s.startingTurn;
    const nextWallHeight = willAdvanceRound
      ? rollNextWallHeight(s.terrain, nextP1X, nextP2X, s.targetWallHeight)
      : undefined;

    const payload: ShotPayload = {
      shotId: `p${archer.slot}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      shooter: archer.slot,
      angle: archer.aimAngle,
      power: archer.aimPower,
      windAtShot: s.wind,
      nextWind: rollNextWind(s.wind),
      nextP1X,
      nextP2X,
      nextWallHeight,
      spawnBalloon: shouldSpawnBalloon
        ? {
            x: WORLD_WIDTH * 0.5 + (Math.random() - 0.5) * 180,
            y: 108 + Math.random() * 92,
            kind: 'heart',
          }
        : null,
    };

    executeShot(payload, true);
  }, [canControlSlot, config.mode, executeShot, onSendNetMessage]);

  // Keyboard accessibility controls (Up/Down aim, Space hold & release to shoot)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const s = simRef.current;
      if (!s || s.arrow || s.winner !== null || !canControlSlot(s.activeTurn)) return;
      const archer = s.archers[s.activeTurn - 1];
      const step = (2.5 * Math.PI) / 180;

      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        archer.aimAngle += archer.slot === 1 ? -step : step;
        archer.isAiming = true;
        archer.aimPower = Math.max(0.25, archer.aimPower);
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        archer.aimAngle += archer.slot === 1 ? step : -step;
        archer.isAiming = true;
        archer.aimPower = Math.max(0.25, archer.aimPower);
      } else if (e.key === ' ' && !s.keyCharge.charging) {
        e.preventDefault();
        s.keyCharge.charging = true;
        archer.aimPower = 0.14;
        archer.isAiming = true;
        cozyAudio.playBowPull();
      } else if (e.key === 'Escape') {
        s.keyCharge.charging = false;
        archer.isAiming = false;
        archer.aimPower = 0;
        archer.expression = 'idle';
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const s = simRef.current;
      if (!s) return;
      if (e.key === ' ' && s.keyCharge.charging) {
        e.preventDefault();
        s.keyCharge.charging = false;
        fireActiveArcher();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [canControlSlot, fireActiveArcher]);

  // Pointer slingshot / bow-pull controls
  const clientToWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * WORLD_WIDTH,
      y: ((clientY - rect.top) / rect.height) * WORLD_HEIGHT,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const s = simRef.current;
    if (!s || s.arrow || s.winner !== null || s.turnDelayTimer > 0) return;
    if (!canControlSlot(s.activeTurn)) return;

    const pt = clientToWorld(e.clientX, e.clientY);
    e.currentTarget.setPointerCapture(e.pointerId);
    s.dragState = {
      active: true,
      pointerId: e.pointerId,
      startX: pt.x,
      startY: pt.y,
      lastAimBroadcast: 0,
    };
    const archer = s.archers[s.activeTurn - 1];
    archer.isAiming = true;
    archer.expression = 'aim';
    archer.aimPower = 0;
    cozyAudio.playBowPull();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = simRef.current;
    if (!s || !s.dragState.active || s.dragState.pointerId !== e.pointerId) return;

    const pt = clientToWorld(e.clientX, e.clientY);
    const dx = s.dragState.startX - pt.x; // pull back -> shoot opposite
    const dy = s.dragState.startY - pt.y;
    const dist = Math.hypot(dx, dy);

    const archer = s.archers[s.activeTurn - 1];
    if (dist > 8) {
      archer.aimAngle = Math.atan2(dy, dx);
      archer.aimPower = Math.min(1, dist / 195);
    } else {
      archer.aimPower = 0;
    }

    // Throttle live aim preview over WebRTC so opponent sees bow drawing smoothly
    const now = performance.now();
    if (config.mode === 'online' && now - s.dragState.lastAimBroadcast > 85) {
      s.dragState.lastAimBroadcast = now;
      onSendNetMessage({
        type: 'aim_preview',
        slot: archer.slot,
        angle: archer.aimAngle,
        power: archer.aimPower,
        isAiming: archer.aimPower > 0.05,
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = simRef.current;
    if (!s || !s.dragState.active || s.dragState.pointerId !== e.pointerId) return;
    s.dragState.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    fireActiveArcher();
  };

  const handleToggleMute = () => {
    const next = !muted;
    cozyAudio.setMuted(next);
    setMuted(next);
  };

  const handleSendEmote = (text: string) => {
    const s = simRef.current;
    if (!s) return;
    const slot: PlayerSlot = config.mode === 'online' ? config.localSlot ?? 1 : s.activeTurn;
    const archer = s.archers[slot - 1];
    archer.emoteText = text;
    archer.emoteTimer = 2.6;
    cozyAudio.playEmotePop();
    if (config.mode === 'online') {
      onSendNetMessage({ type: 'emote', slot, text });
    }
  };

  const handlePlayAgain = () => {
    const nextStartingTurn: PlayerSlot = Math.random() < 0.5 ? 1 : 2;
    if (config.mode === 'online') {
      if (config.localSlot === 1) {
        const nextSeed = Math.floor(Math.random() * 1_000_000);
        const nextWind = rollNextWind();
        onSendNetMessage({
          type: 'rematch_start',
          terrainSeed: nextSeed,
          initialWind: nextWind,
          startingTurn: nextStartingTurn,
        });
        resetMatch(nextSeed, nextWind, nextStartingTurn);
      } else {
        setRematchWaiting(true);
        onSendNetMessage({ type: 'rematch_request', slot: 2 });
      }
      return;
    }
    resetMatch(Math.floor(Math.random() * 1_000_000), rollNextWind(), nextStartingTurn);
  };

  const handleCopyInvite = async () => {
    if (!config.roomCode) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(config.roomCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const isMyTurn = canControlSlot(hud.activeTurn) && !hud.isArrowFlying && hud.winner === null;
  const activePlayerName = hud.activeTurn === 1 ? config.p1Name : config.p2Name;
  const windAbs = Math.abs(hud.wind);
  const windLabel =
    windAbs < 0.2 ? 'Calm 0.0' : `${windAbs.toFixed(1)} ${windAbs >= 5.5 ? 'Gust' : 'Breeze'}`;

  return (
    <div className="h-[100dvh] w-full bg-[#EFF7F1] flex flex-col overflow-hidden select-none">
      {/* Compact Unobtrusive Top HUD (ultra-slim in phone landscape!) */}
      <header className="w-full max-w-[1320px] mx-auto px-3 sm:px-5 py-2.5 phone-land:py-1 phone-land:px-2 flex items-center justify-between gap-3 phone-land:gap-1.5 shrink-0">
        {/* Player 1 Meter */}
        <div
          className={`flex items-center gap-2.5 phone-land:gap-1.5 px-3 py-1.5 phone-land:px-2 phone-land:py-0.5 rounded-xl phone-land:rounded-lg border transition-colors min-w-0 ${
            hud.activeTurn === 1 && hud.winner === null
              ? 'bg-[#FFFDFA] border-[#E86A82] shadow-sm'
              : 'bg-[#FFFDFA]/75 border-[#E2DAD0]'
          }`}
        >
          <CritterAvatar critter={config.p1Critter} size={36} className="shrink-0 phone-land:w-6 phone-land:h-6" />
          <div className="min-w-0 phone-land:flex phone-land:items-center phone-land:gap-1.5">
            <div className="flex items-center gap-1.5">
              <span className="text-sm phone-land:text-xs font-bold text-[#3A2E2A] truncate max-w-[110px] phone-land:max-w-[70px]">
                {config.p1Name}
              </span>
              {config.mode === 'online' && config.localSlot === 1 && (
                <span className="text-[11px] font-medium text-[#7A6A62] phone-land:hidden">(You)</span>
              )}
            </div>
            <div className="flex items-center gap-1 phone-land:gap-0.5 mt-0.5 phone-land:mt-0" aria-label={`${hud.p1Hearts} of ${MAX_HEARTS} hearts`}>
              {Array.from({ length: MAX_HEARTS }).map((_, idx) => (
                <Heart
                  key={idx}
                  className={`w-3.5 h-3.5 phone-land:w-3 phone-land:h-3 transition-transform ${
                    idx < hud.p1Hearts ? 'fill-[#E86A82] text-[#E86A82]' : 'fill-none text-[#D6CBC0]'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Center Wind Meter & Turn (compact single-row in phone landscape) */}
        <div className="flex flex-col phone-land:flex-row items-center phone-land:gap-2 px-4 py-1.5 phone-land:px-2.5 phone-land:py-0.5 rounded-xl phone-land:rounded-lg bg-[#FFFDFA] border border-[#E2DAD0] shrink-0">
          <div className="flex items-center gap-2 phone-land:gap-1">
            {hud.wind < -0.15 && <ArrowLeft className="w-4 h-4 phone-land:w-3.5 phone-land:h-3.5 text-[#4A9E6F]" />}
            {Math.abs(hud.wind) <= 0.15 && <Wind className="w-4 h-4 phone-land:w-3.5 phone-land:h-3.5 text-[#8B7D74]" />}
            <span className="font-mono text-sm phone-land:text-xs font-semibold text-[#3A2E2A] tabular-nums whitespace-nowrap">
              {windLabel}
            </span>
            {hud.wind > 0.15 && <ArrowRight className="w-4 h-4 phone-land:w-3.5 phone-land:h-3.5 text-[#4A9E6F]" />}
          </div>
          {/* Mini wind strength bar (hidden in phone landscape to save height) */}
          <div className="w-28 h-1.5 mt-1 rounded-full bg-[#EAE3DA] relative overflow-hidden phone-land:hidden">
            <div className="absolute left-1/2 top-0 bottom-0 w-px bg-[#BDB1A6]" />
            {hud.wind !== 0 && (
              <div
                className={`absolute top-0 bottom-0 rounded-full transition-all duration-300 ${
                  windAbs >= 5.5 ? 'bg-[#E86A82]' : 'bg-[#4A9E6F]'
                }`}
                style={{
                  left: hud.wind > 0 ? '50%' : `${50 - Math.min(50, (windAbs / 9.5) * 50)}%`,
                  width: `${Math.min(50, (windAbs / 9.5) * 50)}%`,
                }}
              />
            )}
          </div>
          {/* Turn label visible inline in phone landscape since bottom footer hides */}
          <span className="hidden phone-land:inline text-[11px] font-semibold text-[#5E4F48] whitespace-nowrap border-l border-[#E2DAD0] pl-2">
            {hud.winner !== null
              ? 'Done'
              : hud.isArrowFlying
                ? 'Flying...'
                : isMyTurn
                  ? `${activePlayerName}'s Turn`
                  : `${activePlayerName}...`}
          </span>
        </div>

        {/* Player 2 Meter & Utility Buttons */}
        <div className="flex items-center gap-2.5 phone-land:gap-1 min-w-0">
          <div
            className={`flex items-center gap-2.5 phone-land:gap-1.5 px-3 py-1.5 phone-land:px-2 phone-land:py-0.5 rounded-xl phone-land:rounded-lg border transition-colors min-w-0 ${
              hud.activeTurn === 2 && hud.winner === null
                ? 'bg-[#FFFDFA] border-[#4A9E6F] shadow-sm'
                : 'bg-[#FFFDFA]/75 border-[#E2DAD0]'
            }`}
          >
            <div className="min-w-0 text-right phone-land:flex phone-land:items-center phone-land:gap-1.5">
              <div className="flex items-center justify-end gap-1.5">
                {config.mode === 'online' && config.localSlot === 2 && (
                  <span className="text-[11px] font-medium text-[#7A6A62] phone-land:hidden">(You)</span>
                )}
                <span className="text-sm phone-land:text-xs font-bold text-[#3A2E2A] truncate max-w-[110px] phone-land:max-w-[70px]">
                  {config.p2Name}
                </span>
              </div>
              <div className="flex items-center justify-end gap-1 phone-land:gap-0.5 mt-0.5 phone-land:mt-0" aria-label={`${hud.p2Hearts} of ${MAX_HEARTS} hearts`}>
                {Array.from({ length: MAX_HEARTS }).map((_, idx) => (
                  <Heart
                    key={idx}
                    className={`w-3.5 h-3.5 phone-land:w-3 phone-land:h-3 transition-transform ${
                      idx < hud.p2Hearts ? 'fill-[#E86A82] text-[#E86A82]' : 'fill-none text-[#D6CBC0]'
                    }`}
                  />
                ))}
              </div>
            </div>
            <CritterAvatar critter={config.p2Critter} size={36} className="-scale-x-100 shrink-0 phone-land:w-6 phone-land:h-6" />
          </div>

          {canFullscreen && (
            <button
              type="button"
              onClick={handleToggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              className="p-2.5 phone-land:p-1.5 rounded-xl phone-land:rounded-lg bg-[#FFFDFA] border border-[#E2DAD0] text-[#5E4F48] hover:text-[#3A2E2A] transition-colors cursor-pointer shrink-0"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4 phone-land:w-3.5 phone-land:h-3.5" /> : <Maximize2 className="w-4 h-4 phone-land:w-3.5 phone-land:h-3.5" />}
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            className="p-2.5 phone-land:p-1.5 rounded-xl phone-land:rounded-lg bg-[#FFFDFA] border border-[#E2DAD0] text-[#5E4F48] hover:text-[#3A2E2A] hover:border-[#CFC3B6] transition-colors cursor-pointer shrink-0"
          >
            {muted ? <VolumeX className="w-4 h-4 phone-land:w-3.5 phone-land:h-3.5" /> : <Volume2 className="w-4 h-4 phone-land:w-3.5 phone-land:h-3.5" />}
          </button>

          <button
            type="button"
            onClick={onLeaveMatch}
            aria-label="Leave match"
            className="p-2.5 phone-land:p-1.5 rounded-xl phone-land:rounded-lg bg-[#FFFDFA] border border-[#E2DAD0] text-[#5E4F48] hover:text-[#C84B63] hover:border-[#E5B8C1] transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4 phone-land:w-3.5 phone-land:h-3.5" />
          </button>
        </div>
      </header>

      {/* Main Responsive Meadow Canvas Arena (fills full height in phone landscape!) */}
      <main className="flex-1 min-h-0 w-full max-w-[1320px] phone-land:max-w-none mx-auto px-3 sm:px-5 phone-land:px-1.5 phone-land:pb-1 flex items-center justify-center relative">
        <div className="relative w-full h-full max-h-[760px] phone-land:max-h-none flex items-center justify-center">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`max-w-full max-h-full phone-land:h-full phone-land:w-auto aspect-[16/9] rounded-2xl phone-land:rounded-xl border border-[#D4E3D8] shadow-[0_10px_34px_rgba(58,46,42,0.08)] touch-none ${
              isMyTurn ? 'cursor-crosshair' : 'cursor-default'
            }`}
          />

          {/* Connection Interrupted Banner (Online Mode) */}
          {config.mode === 'online' && !peerConnected && (
            <div className="absolute inset-0 bg-[#3A2E2A]/35 backdrop-blur-[2px] rounded-2xl flex items-center justify-center p-4">
              <div className="bg-[#FFFDFA] border border-[#E5DDD4] rounded-2xl p-6 phone-land:p-4 max-w-sm w-full text-center space-y-4 phone-land:space-y-2.5 shadow-xl">
                <h2
                  className="text-xl font-bold text-[#3A2E2A]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Connection Paused
                </h2>
                <p className="text-sm text-[#6B5B53]">
                  {connectionNotice || 'Your friend disconnected from the meadow room.'}
                </p>
                <button
                  type="button"
                  onClick={onLeaveMatch}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#E86A82] hover:bg-[#D95972] text-white font-semibold text-sm transition-colors cursor-pointer"
                >
                  Back to Lobby
                </button>
              </div>
            </div>
          )}

          {/* Victory / Rematch Overlay */}
          {hud.winner !== null && (
            <div className="absolute inset-0 bg-[#3A2E2A]/28 backdrop-blur-[2px] rounded-2xl flex items-center justify-center p-4 phone-land:p-2">
              <div className="bg-[#FFFDFA] border border-[#E5DDD4] rounded-2xl p-7 phone-land:p-4 max-w-md w-full text-center space-y-5 phone-land:space-y-3 shadow-xl">
                <div className="flex justify-center">
                  <CritterAvatar
                    critter={hud.winner === 1 ? config.p1Critter : config.p2Critter}
                    size={84}
                    className="phone-land:w-14 phone-land:h-14"
                  />
                </div>
                <div className="space-y-1">
                  <h2
                    className="text-3xl phone-land:text-2xl font-bold text-[#3A2E2A]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {hud.winner === 1 ? config.p1Name : config.p2Name} Wins!
                  </h2>
                  <p className="text-sm text-[#6B5B53]">
                    Round {hud.round} · {hud.p1Hits}–{hud.p2Hits} Boops Landed
                  </p>
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={rematchWaiting}
                    onClick={handlePlayAgain}
                    className="flex-1 py-3 phone-land:py-2 px-4 rounded-xl bg-[#E86A82] hover:bg-[#D95972] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{rematchWaiting ? 'Waiting for Host...' : 'Play Again'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onLeaveMatch}
                    className="py-3 phone-land:py-2 px-4 rounded-xl border border-[#DDD3C7] bg-white hover:bg-[#F7F2EC] text-[#3A2E2A] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Menu
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Bottom Compact Instruction & Cute Emote Strip (hidden in phone landscape to maximize game size!) */}
      <footer className="w-full max-w-[1320px] mx-auto px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm shrink-0 phone-land:hidden">
        <div className="flex items-center gap-2 text-[#5E4F48] min-w-0">
          <span className="font-semibold text-[#3A2E2A] whitespace-nowrap">
            {hud.winner !== null
              ? 'Match Complete'
              : hud.isArrowFlying
                ? 'Arrow in flight...'
                : isMyTurn
                  ? `${activePlayerName}'s Turn`
                  : `Waiting for ${activePlayerName}...`}
          </span>
          <span aria-hidden="true" className="hidden md:inline text-[#B9ACA2]">
            ·
          </span>
          <span className="hidden md:inline text-[#73645B] truncate">
            {isMyTurn
              ? 'Drag back anywhere on the meadow to pull your bow, or use ↑/↓ + Space'
              : 'Watch the breeze ribbon & clouds for the next gust'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {QUICK_EMOTES.map((emote) => (
            <button
              key={emote}
              type="button"
              onClick={() => handleSendEmote(emote)}
              className="px-2.5 py-1 rounded-lg bg-[#FFFDFA] border border-[#E2DAD0] hover:border-[#E86A82] text-xs font-medium text-[#5E4F48] hover:text-[#3A2E2A] transition-colors cursor-pointer whitespace-nowrap"
            >
              {emote}
            </button>
          ))}

          {config.mode === 'online' && config.roomCode && (
            <button
              type="button"
              onClick={handleCopyInvite}
              className="ml-1 px-2.5 py-1 rounded-lg bg-[#3A2E2A] text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#8CE0AC]" /> : <Copy className="w-3.5 h-3.5" />}
              <span className="font-mono">{copied ? 'Copied' : config.roomCode}</span>
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
