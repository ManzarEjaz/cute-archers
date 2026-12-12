import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  Flame,
  LogOut,
  Maximize2,
  Minimize2,
  RotateCcw,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  computeBotMazeDirection,
  computeHedgeJumpTarget,
  dirToDelta,
  generateGardenMaze,
  getTerrainSpeedMultiplier,
  isWalkable,
  pickOpenGardenTile,
  tileCenterX,
  tileCenterY,
  worldToTile,
} from '../game/chaseMaze';
import { renderGardenChaseScene } from '../game/chaseRenderer';
import {
  CHASE_WORLD_H,
  CHASE_WORLD_W,
  ChaseBanner,
  ChaseDurationMinutes,
  ChaseLegPhase,
  ChaseMatchConfig,
  ChaseParticle,
  ChasePlayerSnapshot,
  ChasePlayerState,
  ChasePowerUpKind,
  ChaseRoundsCount,
  ChaseSnapshot,
  Direction,
  GardenMazeData,
  MapPowerUp,
  PowerUpOwnerRole,
  SpankScene,
  TILE_SIZE,
  ThrownCan,
} from '../game/chaseTypes';
import { cozyAudio } from '../game/sound';
import { FIXED_DT, NetMessage, PlayerSlot } from '../game/types';
import { CritterAvatar } from './CritterAvatar';

interface ChaseGameViewProps {
  config: ChaseMatchConfig;
  peerConnected: boolean;
  connectionNotice: string | null;
  onSendNetMessage: (msg: NetMessage) => void;
  incomingMessage: NetMessage | null;
  onLeaveMatch: () => void;
}

interface ChaseHudState {
  timeLeft: number;
  runnerSlot: PlayerSlot;
  p1Wins: number;
  p2Wins: number;
  currentRound: number;
  currentLegInRound: 1 | 2;
  totalRounds: ChaseRoundsCount;
  isTiebreaker: boolean;
  legPhase: ChaseLegPhase;
  speedMultiplier: number;
  p1PowerUp: ChasePowerUpKind | null;
  p2PowerUp: ChasePowerUpKind | null;
  winner: PlayerSlot | null;
}

const RUNNER_BASE_SPEED = 148; // px/s
const CATCHER_BASE_SPEED = 156; // subtle natural chase speed edge

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function powerUpLabel(kind: ChasePowerUpKind | null): { title: string; hint: string } {
  if (kind === 'speed') return { title: 'Speed Boost', hint: 'Zoom past grass & puddles' };
  if (kind === 'jump') return { title: 'Hedge Jump', hint: 'Common! Leap over a hedge' };
  if (kind === 'can_bonk') return { title: 'Can Bonk', hint: 'Bonk runner to sit dizzy' };
  if (kind === 'fake_fall') return { title: 'Fake Fall', hint: 'Flop 1s; runner looks back!' };
  return { title: 'No Power-Up', hint: 'Grab bright tokens in the garden' };
}

function createLegPlayers(
  config: ChaseMatchConfig,
  maze: GardenMazeData,
  p1Wins = 0,
  p2Wins = 0
): [ChasePlayerState, ChasePlayerState] {
  return [
    {
      slot: 1,
      name: config.p1Name || 'Player 1',
      critter: config.p1Critter,
      x: tileCenterX(maze.p1Spawn.col),
      y: tileCenterY(maze.p1Spawn.row),
      dir: 'none',
      queuedDir: 'none',
      facing: 'right',
      isMoving: false,
      wins: p1Wins,
      heldPowerUp: null,
      speedBoostTimer: 0,
      bonkSitTimer: 0,
      slowTimer: 0,
      worryTimer: 0,
      lookAtX: tileCenterX(maze.p2Spawn.col),
      lookAtY: tileCenterY(maze.p2Spawn.row),
      fakeFallTimer: 0,
      jumpTimer: 0,
      jumpFromX: 0,
      jumpFromY: 0,
      jumpToX: 0,
      jumpToY: 0,
      invulnTimer: 0.85,
      bubbleText: null,
      bubbleTimer: 0,
      stepPhase: 0,
    },
    {
      slot: 2,
      name: config.p2Name || (config.mode === 'bot' ? 'Garden Bot' : 'Player 2'),
      critter: config.p2Critter,
      x: tileCenterX(maze.p2Spawn.col),
      y: tileCenterY(maze.p2Spawn.row),
      dir: 'none',
      queuedDir: 'none',
      facing: 'left',
      isMoving: false,
      wins: p2Wins,
      heldPowerUp: null,
      speedBoostTimer: 0,
      bonkSitTimer: 0,
      slowTimer: 0,
      worryTimer: 0,
      lookAtX: tileCenterX(maze.p1Spawn.col),
      lookAtY: tileCenterY(maze.p1Spawn.row),
      fakeFallTimer: 0,
      jumpTimer: 0,
      jumpFromX: 0,
      jumpFromY: 0,
      jumpToX: 0,
      jumpToY: 0,
      invulnTimer: 0.85,
      bubbleText: null,
      bubbleTimer: 0,
      stepPhase: 0,
    },
  ];
}

function seedMixedPowerUps(maze: GardenMazeData): MapPowerUp[] {
  const list: MapPowerUp[] = [];
  const avoid = [maze.p1Spawn, maze.p2Spawn];

  // Mixed pool: Runner Speed, Common Hedge Jump (x2!), Catcher Can Bonk, Catcher Fake Fall
  const defs: Array<{ kind: ChasePowerUpKind; ownerRole: PowerUpOwnerRole }> = [
    { kind: 'speed', ownerRole: 'runner' },
    { kind: 'jump', ownerRole: 'common' },
    { kind: 'jump', ownerRole: 'common' },
    { kind: 'can_bonk', ownerRole: 'catcher' },
    { kind: 'fake_fall', ownerRole: 'catcher' },
  ];

  // Shuffle spawn order so types are genuinely mixed across the whole garden!
  for (let i = defs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [defs[i], defs[j]] = [defs[j], defs[i]];
  }

  defs.forEach((def, idx) => {
    const spot = pickOpenGardenTile(maze, avoid, 2.3);
    if (spot) {
      avoid.push(spot);
      list.push({
        id: `pu-init-${idx}-${Date.now()}`,
        col: spot.col,
        row: spot.row,
        kind: def.kind,
        ownerRole: def.ownerRole,
      });
    }
  });
  return list;
}

export function ChaseGameView({
  config,
  peerConnected,
  connectionNotice,
  onSendNetMessage,
  incomingMessage,
  onLeaveMatch,
}: ChaseGameViewProps) {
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

  const isGuestOnline = config.mode === 'online' && config.localSlot === 2;
  const isHostAuthoritative = !isGuestOnline;

  const simRef = useRef<{
    time: number;
    baseSeed: number;
    legIndex: number;
    currentRound: number;
    currentLegInRound: 1 | 2;
    totalRounds: ChaseRoundsCount;
    isTiebreaker: boolean;
    legPhase: ChaseLegPhase;
    legEndTimer: number;
    spankScene: SpankScene | null;
    spankPatTick: number;
    speedMultiplier: number;
    maze: GardenMazeData;
    timeLeft: number;
    runnerSlot: PlayerSlot;
    players: [ChasePlayerState, ChasePlayerState];
    powerUps: MapPowerUp[];
    cans: ThrownCan[];
    particles: ChaseParticle[];
    banners: ChaseBanner[];
    winner: PlayerSlot | null;
    powerUpSpawnTimer: number;
    botDecisionTimer: number;
    nextId: number;
    netSeq: number;
    lastBroadcastAt: number;
    lastEventId: number;
    pendingEvent: ChaseSnapshot['event'] | undefined;
    guestTargets: { p1x: number; p1y: number; p2x: number; p2y: number } | null;
    lastSentDir: Direction;
    swipeStart: { x: number; y: number } | null;
  } | null>(null);

  if (!simRef.current) {
    const maze = generateGardenMaze(config.mazeSeed);
    const catcherName = config.initialRunner === 1 ? config.p2Name : config.p1Name;
    simRef.current = {
      time: 0,
      baseSeed: config.mazeSeed,
      legIndex: 0,
      currentRound: 1,
      currentLegInRound: 1,
      totalRounds: config.totalRounds,
      isTiebreaker: false,
      legPhase: 'playing',
      legEndTimer: 0,
      spankScene: null,
      spankPatTick: 0,
      speedMultiplier: 1,
      maze,
      timeLeft: config.durationMinutes * 60,
      runnerSlot: config.initialRunner,
      players: createLegPlayers(config, maze, 0, 0),
      powerUps: isHostAuthoritative ? seedMixedPowerUps(maze) : [],
      cans: [],
      particles: [],
      banners: [
        {
          id: 1,
          x: CHASE_WORLD_W * 0.5,
          y: 112,
          text: `Round 1/${config.totalRounds} · Game 1/2`,
          subtext: `${catcherName} is Catcher!`,
          color: '#E86A82',
          life: 2.5,
          maxLife: 2.5,
        },
      ],
      winner: null,
      powerUpSpawnTimer: 4.5,
      botDecisionTimer: 0,
      nextId: 2,
      netSeq: 0,
      lastBroadcastAt: 0,
      lastEventId: 0,
      pendingEvent: undefined,
      guestTargets: null,
      lastSentDir: 'none',
      swipeStart: null,
    };
  }

  const [hud, setHud] = useState<ChaseHudState>({
    timeLeft: config.durationMinutes * 60,
    runnerSlot: config.initialRunner,
    p1Wins: 0,
    p2Wins: 0,
    currentRound: 1,
    currentLegInRound: 1,
    totalRounds: config.totalRounds,
    isTiebreaker: false,
    legPhase: 'playing',
    speedMultiplier: 1,
    p1PowerUp: null,
    p2PowerUp: null,
    winner: null,
  });

  const syncHud = useCallback(() => {
    const s = simRef.current;
    if (!s) return;
    setHud({
      timeLeft: s.timeLeft,
      runnerSlot: s.runnerSlot,
      p1Wins: s.players[0].wins,
      p2Wins: s.players[1].wins,
      currentRound: s.currentRound,
      currentLegInRound: s.currentLegInRound,
      totalRounds: s.totalRounds,
      isTiebreaker: s.isTiebreaker,
      legPhase: s.legPhase,
      speedMultiplier: s.speedMultiplier,
      p1PowerUp: s.players[0].heldPowerUp,
      p2PowerUp: s.players[1].heldPowerUp,
      winner: s.winner,
    });
  }, []);

  const spawnBurst = useCallback(
    (x: number, y: number, kind: 'tag' | 'bonk' | 'jump' | 'speed' | 'ripple') => {
      const s = simRef.current;
      if (!s) return;
      if (kind === 'ripple') {
        s.particles.push({
          x,
          y: y + 10,
          vx: 0,
          vy: 0,
          size: 5,
          color: '#73C2F5',
          life: 0.42,
          maxLife: 0.42,
          shape: 'ripple',
        });
        return;
      }

      const palette =
        kind === 'tag'
          ? ['#FF87A2', '#FFD166', '#95D5B2', '#FFFFFF']
          : kind === 'speed'
            ? ['#FFD166', '#FFF3B0', '#79D296']
            : kind === 'jump'
              ? ['#53B4E8', '#C7F0FF', '#FFFFFF']
              : ['#FF8FA3', '#FFD166', '#FFFFFF'];

      const count = kind === 'tag' ? 22 : 14;
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 48 + Math.random() * 125;
        s.particles.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          size: 3.5 + Math.random() * 4.2,
          color: palette[i % palette.length],
          life: 0.55 + Math.random() * 0.45,
          maxLife: 1.0,
          shape: i % 2 === 0 ? (kind === 'tag' ? 'heart' : 'star') : 'circle',
        });
      }
    },
    []
  );

  const pushBanner = useCallback(
    (x: number, y: number, text: string, color: string, subtext?: string) => {
      const s = simRef.current;
      if (!s) return;
      s.banners.push({
        id: s.nextId++,
        x: Math.max(135, Math.min(CHASE_WORLD_W - 135, x)),
        y: Math.max(64, Math.min(CHASE_WORLD_H - 60, y)),
        text,
        subtext,
        color,
        life: 2.0,
        maxLife: 2.0,
      });
    },
    []
  );

  const resetChaseMatch = useCallback(
    (
      newSeed: number,
      durationMinutes: ChaseDurationMinutes,
      totalRounds: ChaseRoundsCount,
      initialRunner: PlayerSlot
    ) => {
      const s = simRef.current;
      if (!s) return;
      const maze = generateGardenMaze(newSeed);
      const catcherName = initialRunner === 1 ? config.p2Name : config.p1Name;
      s.baseSeed = newSeed;
      s.legIndex = 0;
      s.currentRound = 1;
      s.currentLegInRound = 1;
      s.totalRounds = totalRounds;
      s.isTiebreaker = false;
      s.legPhase = 'playing';
      s.legEndTimer = 0;
      s.spankScene = null;
      s.spankPatTick = 0;
      s.speedMultiplier = 1;
      s.maze = maze;
      s.timeLeft = durationMinutes * 60;
      s.runnerSlot = initialRunner;
      s.players = createLegPlayers(config, maze, 0, 0);
      s.powerUps = isHostAuthoritative ? seedMixedPowerUps(maze) : [];
      s.cans = [];
      s.particles = [];
      s.banners = [
        {
          id: s.nextId++,
          x: CHASE_WORLD_W * 0.5,
          y: 112,
          text: `Round 1/${totalRounds} · Game 1/2`,
          subtext: `${catcherName} is Catcher!`,
          color: '#E86A82',
          life: 2.5,
          maxLife: 2.5,
        },
      ];
      s.winner = null;
      s.powerUpSpawnTimer = 4.5;
      s.botDecisionTimer = 0;
      s.guestTargets = null;
      s.pendingEvent = undefined;
      setRematchWaiting(false);
      syncHud();
    },
    [config, isHostAuthoritative, syncHud]
  );

  const triggerPowerUpForSlot = useCallback(
    (slot: PlayerSlot) => {
      const s = simRef.current;
      if (!s || s.legPhase !== 'playing' || s.winner !== null) return;

      // Guest sends action request immediately to Host
      if (isGuestOnline) {
        onSendNetMessage({ type: 'chase_input', slot: 2, dir: s.lastSentDir, usePowerUp: true });
        return;
      }

      const player = s.players[slot - 1];
      const other = s.players[slot === 1 ? 1 : 0];
      const power = player.heldPowerUp;
      if (!power) return;

      // Don't allow activating while stunned/fallen/mid-air
      if (player.bonkSitTimer > 0 || player.fakeFallTimer > 0 || player.jumpTimer > 0) return;

      if (power === 'speed') {
        player.heldPowerUp = null;
        player.speedBoostTimer = 3.2;
        player.bubbleText = 'Zoom!!';
        player.bubbleTimer = 1.5;
        cozyAudio.playSpeedSparkle();
        spawnBurst(player.x, player.y, 'speed');
        s.pendingEvent = {
          id: s.nextId++,
          kind: 'speed',
          x: player.x,
          y: player.y,
          text: 'Speed Boost!',
          color: '#E59A3C',
        };
        pushBanner(player.x, player.y - 26, 'Speed Boost!', '#E59A3C');
      } else if (power === 'jump') {
        // Common Hedge Jump: check queued direction first so tapping toward a wall + Space ALWAYS works for P1 & P2!
        const tryDirs: Direction[] = [];
        if (player.queuedDir !== 'none') tryDirs.push(player.queuedDir);
        if (player.facing !== 'none' && !tryDirs.includes(player.facing)) tryDirs.push(player.facing);
        if (player.dir !== 'none' && !tryDirs.includes(player.dir)) tryDirs.push(player.dir);

        let target: { toX: number; toY: number } | null = null;
        let usedDir: Direction = player.facing;
        for (const d of tryDirs) {
          const cand = computeHedgeJumpTarget(s.maze, player.x, player.y, d);
          if (cand) {
            target = cand;
            usedDir = d;
            break;
          }
        }
        if (!target) {
          player.bubbleText = 'Face a hedge!';
          player.bubbleTimer = 1.2;
          return;
        }
        player.heldPowerUp = null;
        player.facing = usedDir;
        player.jumpFromX = player.x;
        player.jumpFromY = player.y;
        player.jumpToX = target.toX;
        player.jumpToY = target.toY;
        player.jumpTimer = 0.34;
        player.bubbleText = 'Boing!';
        player.bubbleTimer = 1.2;
        cozyAudio.playJumpBoing();
        spawnBurst(player.x, player.y, 'jump');
        s.pendingEvent = {
          id: s.nextId++,
          kind: 'jump',
          x: player.x,
          y: player.y,
          text: 'Hedge Jump!',
          color: '#3D95C8',
        };
        pushBanner(player.x, player.y - 26, 'Hedge Jump!', '#3D95C8');
      } else if (power === 'can_bonk') {
        player.heldPowerUp = null;
        const aimDir: Direction =
          player.queuedDir !== 'none'
            ? player.queuedDir
            : player.facing !== 'none'
              ? player.facing
              : 'right';
        player.facing = aimDir;
        const { dc, dr } = dirToDelta(aimDir);
        const speed = 385;
        s.cans.push({
          id: `can-${s.nextId++}`,
          x: player.x + dc * 10,
          y: player.y + dr * 10,
          vx: dc * speed,
          vy: dr * speed,
          rotation: 0,
          life: 1.25,
          bouncing: false,
        });
        player.bubbleText = 'Heads up!';
        player.bubbleTimer = 1.2;
        cozyAudio.playCanToss();
        s.pendingEvent = {
          id: s.nextId++,
          kind: 'can_throw',
          x: player.x,
          y: player.y,
          text: 'Can Toss!',
          color: '#E86A82',
        };
      } else if (power === 'fake_fall') {
        const tileDist = Math.hypot(player.x - other.x, player.y - other.y) / TILE_SIZE;
        if (tileDist > 7.5) {
          player.bubbleText = 'Too far to see!';
          player.bubbleTimer = 1.3;
          return;
        }
        player.heldPowerUp = null;
        // Catcher flops dramatically for a full 1.0 second!
        player.fakeFallTimer = 1.0;
        player.isMoving = false;
        player.bubbleText = 'Ow! T_T';
        player.bubbleTimer = 1.5;

        // Runner stops & turns to look back in sweet worry for a greater time (2.15s)!
        other.worryTimer = 2.15;
        other.isMoving = false;
        other.lookAtX = player.x;
        other.lookAtY = player.y;
        other.bubbleText = 'Are u ok?!';
        other.bubbleTimer = 2.15;

        cozyAudio.playFakeFall();
        spawnBurst(player.x, player.y, 'bonk');
        s.pendingEvent = {
          id: s.nextId++,
          kind: 'fake_fall',
          x: player.x,
          y: player.y,
          text: 'Fake Fall!',
          subtext: `${other.name} looked back in worry!`,
          color: '#E86A82',
        };
        // Show clear visual banner over BOTH Catcher and Runner so BOTH see their own & rival animation!
        pushBanner(player.x, player.y - 26, 'Fake Fall!', '#E86A82', 'Flopped 1s!');
        pushBanner(other.x, other.y - 30, 'Looking Back!', '#D97B38', `${other.name} is worried!`);
      }
      syncHud();
    },
    [isGuestOnline, onSendNetMessage, pushBanner, spawnBurst, syncHud]
  );

  const setLocalDirection = useCallback(
    (slot: PlayerSlot, dir: Direction) => {
      const s = simRef.current;
      if (!s || s.legPhase !== 'playing' || s.winner !== null) return;
      if (isGuestOnline && slot === 2) {
        s.lastSentDir = dir;
        s.players[1].queuedDir = dir;
        if (dir !== 'none') s.players[1].facing = dir;
        onSendNetMessage({ type: 'chase_input', slot: 2, dir });
        return;
      }
      const p = s.players[slot - 1];
      p.queuedDir = dir;
      if (dir !== 'none') {
        const { col, row } = worldToTile(p.x, p.y);
        const { dc, dr } = dirToDelta(dir);
        // Update facing immediately when stopped OR pressing toward a hedge wall (fixes P1 Hedge Jump & Can Bonk aim!)
        if (p.dir === 'none' || !isWalkable(s.maze, col + dc, row + dr)) {
          p.facing = dir;
        }
      }
    },
    [isGuestOnline, onSendNetMessage]
  );

  // Process incoming online messages
  useEffect(() => {
    if (!incomingMessage || !simRef.current) return;
    const s = simRef.current;

    if (incomingMessage.type === 'chase_input' && isHostAuthoritative) {
      const p2 = s.players[1];
      if (incomingMessage.dir !== undefined) {
        p2.queuedDir = incomingMessage.dir;
        if (incomingMessage.dir !== 'none') {
          const { col, row } = worldToTile(p2.x, p2.y);
          const { dc, dr } = dirToDelta(incomingMessage.dir);
          if (p2.dir === 'none' || !isWalkable(s.maze, col + dc, row + dr)) {
            p2.facing = incomingMessage.dir;
          }
        }
      }
      if (incomingMessage.usePowerUp) {
        triggerPowerUpForSlot(2);
      }
    } else if (incomingMessage.type === 'chase_state' && isGuestOnline) {
      const snap = incomingMessage.state;

      // New leg started? Regenerate deterministic maze immediately!
      if (snap.legIndex !== s.legIndex) {
        s.legIndex = snap.legIndex;
        s.maze = generateGardenMaze(s.baseSeed + snap.legIndex * 7919);
        s.particles = [];
        s.guestTargets = null;
      }

      s.currentRound = snap.currentRound;
      s.currentLegInRound = snap.currentLegInRound;
      s.totalRounds = snap.totalRounds;
      s.isTiebreaker = snap.isTiebreaker;
      s.legPhase = snap.legPhase;
      s.spankScene = snap.spankScene ? { ...snap.spankScene } : null;
      s.speedMultiplier = snap.speedMultiplier;
      s.timeLeft = snap.timeLeft;
      s.runnerSlot = snap.runnerSlot;
      s.winner = snap.winner;
      s.powerUps = snap.powerUps;
      s.cans = snap.cans.map((c) => ({ ...c }));

      const applySnapPlayer = (target: ChasePlayerState, src: ChasePlayerSnapshot) => {
        target.facing = src.facing;
        target.isMoving = src.isMoving;
        target.wins = src.wins;
        target.heldPowerUp = src.heldPowerUp;
        target.speedBoostTimer = src.speedBoostTimer;
        target.bonkSitTimer = src.bonkSitTimer;
        target.slowTimer = src.slowTimer;
        target.worryTimer = src.worryTimer;
        target.lookAtX = src.lookAtX;
        target.lookAtY = src.lookAtY;
        target.fakeFallTimer = src.fakeFallTimer;
        target.jumpTimer = src.jumpTimer;
        target.jumpFromX = src.jumpFromX;
        target.jumpFromY = src.jumpFromY;
        target.jumpToX = src.jumpToX;
        target.jumpToY = src.jumpToY;
        target.invulnTimer = src.invulnTimer;
        target.bubbleText = src.bubbleText;
        target.bubbleTimer = src.bubbleTimer;
      };

      applySnapPlayer(s.players[0], snap.p1);
      applySnapPlayer(s.players[1], snap.p2);

      // Snap instantly on large teleport (4-way infinite gate wrap or new leg), smooth blend otherwise
      if (
        !s.guestTargets ||
        Math.hypot(snap.p1.x - s.players[0].x, snap.p1.y - s.players[0].y) > 120
      ) {
        s.players[0].x = snap.p1.x;
        s.players[0].y = snap.p1.y;
      }
      if (
        !s.guestTargets ||
        Math.hypot(snap.p2.x - s.players[1].x, snap.p2.y - s.players[1].y) > 120
      ) {
        s.players[1].x = snap.p2.x;
        s.players[1].y = snap.p2.y;
      }
      s.guestTargets = {
        p1x: snap.p1.x,
        p1y: snap.p1.y,
        p2x: snap.p2.x,
        p2y: snap.p2.y,
      };

      if (snap.event && snap.event.id !== s.lastEventId) {
        s.lastEventId = snap.event.id;
        if (snap.event.kind !== 'can_throw') {
          pushBanner(
            snap.event.x,
            snap.event.y - 26,
            snap.event.text,
            snap.event.color,
            snap.event.subtext
          );
        }
        if (snap.event.kind === 'catch_spank') {
          cozyAudio.playSpankPat();
          spawnBurst(snap.event.x, snap.event.y, 'tag');
        } else if (snap.event.kind === 'evade_win') {
          cozyAudio.playVictory();
          spawnBurst(snap.event.x, snap.event.y, 'tag');
        } else if (snap.event.kind === 'can_throw') {
          cozyAudio.playCanToss();
        } else if (snap.event.kind === 'bonk') {
          cozyAudio.playCanBonk();
          spawnBurst(snap.event.x, snap.event.y, 'bonk');
        } else if (snap.event.kind === 'fake_fall') {
          cozyAudio.playFakeFall();
          spawnBurst(snap.event.x, snap.event.y, 'bonk');
        } else if (snap.event.kind === 'jump') {
          cozyAudio.playJumpBoing();
          spawnBurst(snap.event.x, snap.event.y, 'jump');
        } else if (snap.event.kind === 'speed') {
          cozyAudio.playSpeedSparkle();
          spawnBurst(snap.event.x, snap.event.y, 'speed');
        } else if (snap.event.kind === 'pickup') {
          cozyAudio.playEmotePop();
        }
      }

      syncHud();
    } else if (incomingMessage.type === 'chase_rematch_request' && config.localSlot === 1) {
      const nextSeed = Math.floor(Math.random() * 1_000_000);
      const nextRunner: PlayerSlot = Math.random() < 0.5 ? 1 : 2;
      onSendNetMessage({
        type: 'chase_rematch_start',
        mazeSeed: nextSeed,
        durationMinutes: config.durationMinutes,
        totalRounds: config.totalRounds,
        initialRunner: nextRunner,
      });
      resetChaseMatch(nextSeed, config.durationMinutes, config.totalRounds, nextRunner);
    } else if (incomingMessage.type === 'chase_rematch_start') {
      resetChaseMatch(
        incomingMessage.mazeSeed,
        incomingMessage.durationMinutes,
        incomingMessage.totalRounds,
        incomingMessage.initialRunner
      );
    }
  }, [
    incomingMessage,
    config.durationMinutes,
    config.totalRounds,
    config.localSlot,
    isGuestOnline,
    isHostAuthoritative,
    onSendNetMessage,
    pushBanner,
    resetChaseMatch,
    spawnBurst,
    syncHud,
    triggerPowerUpForSlot,
  ]);

  // Keyboard controls (Desktop: WASD + Arrows + Space/E/Enter)
  useEffect(() => {
    const mySlot: PlayerSlot = config.mode === 'online' ? config.localSlot ?? 1 : 1;

    const onKeyDown = (e: KeyboardEvent) => {
      if (config.mode === 'local') {
        if (e.key === 'w' || e.key === 'W') {
          e.preventDefault();
          setLocalDirection(1, 'up');
        } else if (e.key === 's' || e.key === 'S') {
          e.preventDefault();
          setLocalDirection(1, 'down');
        } else if (e.key === 'a' || e.key === 'A') {
          e.preventDefault();
          setLocalDirection(1, 'left');
        } else if (e.key === 'd' || e.key === 'D') {
          e.preventDefault();
          setLocalDirection(1, 'right');
        } else if (e.key === ' ' || e.key === 'e' || e.key === 'E') {
          e.preventDefault();
          triggerPowerUpForSlot(1);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setLocalDirection(2, 'up');
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          setLocalDirection(2, 'down');
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setLocalDirection(2, 'left');
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          setLocalDirection(2, 'right');
        } else if (e.key === 'Enter' || e.key === '/') {
          e.preventDefault();
          triggerPowerUpForSlot(2);
        }
        return;
      }

      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        setLocalDirection(mySlot, 'up');
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        setLocalDirection(mySlot, 'down');
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        setLocalDirection(mySlot, 'left');
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        setLocalDirection(mySlot, 'right');
      } else if (e.key === ' ' || e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        triggerPowerUpForSlot(mySlot);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [config.localSlot, config.mode, setLocalDirection, triggerPowerUpForSlot]);

  // Main 60fps simulation & render loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let accumulator = 0;

    const movePlayerPacManStyle = (
      p: ChasePlayerState,
      dt: number,
      isRunner: boolean,
      maze: GardenMazeData,
      speedRamp: number
    ) => {
      // Tick all status timers cleanly
      if (p.speedBoostTimer > 0) p.speedBoostTimer = Math.max(0, p.speedBoostTimer - dt);
      if (p.bonkSitTimer > 0) p.bonkSitTimer = Math.max(0, p.bonkSitTimer - dt);
      if (p.slowTimer > 0) p.slowTimer = Math.max(0, p.slowTimer - dt);
      if (p.worryTimer > 0) p.worryTimer = Math.max(0, p.worryTimer - dt);
      if (p.fakeFallTimer > 0) p.fakeFallTimer = Math.max(0, p.fakeFallTimer - dt);
      if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
      if (p.bubbleTimer > 0) {
        p.bubbleTimer = Math.max(0, p.bubbleTimer - dt);
        if (p.bubbleTimer === 0) p.bubbleText = null;
      }

      // Mid-air hedge jump arc
      if (p.jumpTimer > 0) {
        p.isMoving = true;
        p.jumpTimer = Math.max(0, p.jumpTimer - dt);
        if (p.jumpTimer === 0) {
          p.x = p.jumpToX;
          p.y = p.jumpToY;
        }
        return;
      }

      // Stopped while sitting dizzy from Can Bonk, looking back in worry, or dramatically fake-falling!
      if (p.bonkSitTimer > 0 || p.worryTimer > 0 || p.fakeFallTimer > 0) {
        p.isMoving = false;
        return;
      }

      const { col, row } = worldToTile(p.x, p.y);
      const cx = tileCenterX(col);
      const cy = tileCenterY(row);

      // Pac-Man corner-buffering
      if (p.queuedDir !== 'none' && p.queuedDir !== p.dir) {
        const { dc, dr } = dirToDelta(p.queuedDir);
        const opposite =
          (p.dir === 'left' && p.queuedDir === 'right') ||
          (p.dir === 'right' && p.queuedDir === 'left') ||
          (p.dir === 'up' && p.queuedDir === 'down') ||
          (p.dir === 'down' && p.queuedDir === 'up');

        if (opposite) {
          p.dir = p.queuedDir;
          p.facing = p.queuedDir;
        } else if (isWalkable(maze, col + dc, row + dr)) {
          const distToCenter = Math.hypot(p.x - cx, p.y - cy);
          if (distToCenter <= 14) {
            p.x = cx;
            p.y = cy;
            p.dir = p.queuedDir;
            p.facing = p.queuedDir;
          }
        }
      }

      if (p.dir === 'none') {
        p.isMoving = false;
        return;
      }

      // Speed escalates smoothly with passing time for BOTH players!
      let speed = (isRunner ? RUNNER_BASE_SPEED : CATCHER_BASE_SPEED) * speedRamp;
      const terrainMul = getTerrainSpeedMultiplier(maze, p.x, p.y);
      if (p.speedBoostTimer > 0) {
        speed *= 1.46;
      } else {
        speed *= terrainMul;
      }
      if (p.slowTimer > 0) {
        speed *= 0.52;
      }

      const { dc, dr } = dirToDelta(p.dir);
      const stepDist = speed * dt;
      let nextX = p.x + dc * stepDist;
      let nextY = p.y + dr * stepDist;

      // Keep aligned on perpendicular lane center
      if (dc !== 0) {
        nextY += (cy - nextY) * Math.min(1, dt * 16);
      } else if (dr !== 0) {
        nextX += (cx - nextX) * Math.min(1, dt * 16);
      }

      // Check wall collision ahead of tile center
      const nextCol = col + dc;
      const nextRow = row + dr;
      const movingPastCenter =
        (dc > 0 && nextX > cx) ||
        (dc < 0 && nextX < cx) ||
        (dr > 0 && nextY > cy) ||
        (dr < 0 && nextY < cy);

      if (movingPastCenter && !isWalkable(maze, nextCol, nextRow)) {
        p.x = cx;
        p.y = cy;
        p.dir = 'none';
        p.isMoving = false;
        return;
      }

      p.x = nextX;
      p.y = nextY;
      p.isMoving = true;
      p.stepPhase += dt * (speed / 130);

      // Left/Right infinite garden gate wrap
      if (row === maze.tunnelRow) {
        if (p.x < 6) p.x = CHASE_WORLD_W - 8;
        else if (p.x > CHASE_WORLD_W - 6) p.x = 8;
      }
      // Top/Bottom infinite garden gate wrap!
      if (col === maze.tunnelCol) {
        if (p.y < 6) p.y = CHASE_WORLD_H - 8;
        else if (p.y > CHASE_WORLD_H - 6) p.y = 8;
      }

      // Cute puddle splash ripples
      if (terrainMul < 0.65 && Math.random() < dt * 5.5) {
        spawnBurst(p.x, p.y, 'ripple');
      }
    };

    const advanceToNextLegOrFinish = () => {
      const s = simRef.current;
      if (!s) return;

      const majorityWins = s.totalRounds + 1;
      const p1Wins = s.players[0].wins;
      const p2Wins = s.players[1].wins;

      if (p1Wins >= majorityWins || (s.isTiebreaker && p1Wins > p2Wins)) {
        s.winner = 1;
        s.legPhase = 'match_over';
        s.spankScene = null;
        cozyAudio.playVictory();
        syncHud();
        return;
      }
      if (p2Wins >= majorityWins || (s.isTiebreaker && p2Wins > p1Wins)) {
        s.winner = 2;
        s.legPhase = 'match_over';
        s.spankScene = null;
        cozyAudio.playVictory();
        syncHud();
        return;
      }

      // Move to next leg!
      if (s.currentLegInRound === 1) {
        s.currentLegInRound = 2;
        s.runnerSlot = s.runnerSlot === 1 ? 2 : 1; // Swap roles so both players play Catcher in this round!
      } else {
        if (s.currentRound >= s.totalRounds) {
          // Finished all N rounds tied (e.g. 1-1 in Bo1 or 3-3 in Bo3) -> Sudden Death Tiebreaker!
          s.isTiebreaker = true;
          s.currentRound += 1;
          s.currentLegInRound = 1;
          s.runnerSlot = Math.random() < 0.5 ? 1 : 2;
        } else {
          s.currentRound += 1;
          s.currentLegInRound = 1;
          s.runnerSlot = s.runnerSlot === 1 ? 2 : 1;
        }
      }

      s.legIndex += 1;
      const nextMaze = generateGardenMaze(s.baseSeed + s.legIndex * 7919);
      s.maze = nextMaze;
      s.players = createLegPlayers(config, nextMaze, p1Wins, p2Wins);
      s.powerUps = seedMixedPowerUps(nextMaze);
      s.cans = [];
      s.spankScene = null;
      s.legPhase = 'playing';
      s.timeLeft = config.durationMinutes * 60;
      s.speedMultiplier = 1;
      s.powerUpSpawnTimer = 4.5;

      const nextCatcherName = s.runnerSlot === 1 ? config.p2Name : config.p1Name;
      const bannerTitle = s.isTiebreaker
        ? 'Sudden Death Tiebreaker!'
        : `Round ${s.currentRound}/${s.totalRounds} · Game ${s.currentLegInRound}/2`;
      const bannerSub = `${nextCatcherName} is Catcher!`;

      pushBanner(CHASE_WORLD_W * 0.5, 112, bannerTitle, '#4A9E6F', bannerSub);
      s.pendingEvent = {
        id: s.nextId++,
        kind: 'leg_start',
        x: CHASE_WORLD_W * 0.5,
        y: 138,
        text: bannerTitle,
        subtext: bannerSub,
        color: '#4A9E6F',
      };
      syncHud();
    };

    const stepAuthoritative = (dt: number) => {
      const s = simRef.current;
      if (!s) return;
      s.time += dt;

      // Update particles & banners always
      for (let i = s.particles.length - 1; i >= 0; i--) {
        const pt = s.particles[i];
        pt.life -= dt;
        if (pt.life <= 0) {
          s.particles.splice(i, 1);
          continue;
        }
        if (pt.shape === 'ripple') {
          pt.size += dt * 28;
        } else {
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
          pt.vx *= 0.94;
          pt.vy *= 0.94;
        }
      }
      for (let i = s.banners.length - 1; i >= 0; i--) {
        s.banners[i].life -= dt;
        if (s.banners[i].life <= 0) s.banners.splice(i, 1);
      }

      if (s.legPhase === 'match_over' || s.winner !== null) return;

      // Celebration ending phases (Spank Ending or Evade Win!)
      if (s.legPhase === 'spank_ending' || s.legPhase === 'evade_ending') {
        s.legEndTimer -= dt;
        if (s.spankScene) {
          s.spankScene.timer = Math.max(0, s.legEndTimer);
          s.spankPatTick += dt;
          if (s.spankPatTick >= 0.28) {
            s.spankPatTick -= 0.28;
            cozyAudio.playSpankPat();
            spawnBurst(s.spankScene.x - 4, s.spankScene.y - 6, 'bonk');
          }
        }
        if (s.legEndTimer <= 0) {
          advanceToNextLegOrFinish();
        }
        return;
      }

      // Countdown clock & smooth progressive speed escalation!
      const totalLegSec = config.durationMinutes * 60;
      const prevSec = Math.ceil(s.timeLeft);
      s.timeLeft = Math.max(0, s.timeLeft - dt);
      const elapsed = totalLegSec - s.timeLeft;
      const progress = totalLegSec > 0 ? Math.min(1, elapsed / totalLegSec) : 0;
      s.speedMultiplier = Math.round((1 + Math.min(0.62, progress * 0.48 + (elapsed / 90) * 0.14)) * 100) / 100;

      if (Math.ceil(s.timeLeft) !== prevSec) {
        syncHud();
      }

      const runner = s.players[s.runnerSlot - 1];
      const catcher = s.players[s.runnerSlot === 1 ? 1 : 0];

      // Runner wins the leg if they evade for the full time limit!
      if (s.timeLeft <= 0) {
        runner.wins += 1;
        s.legPhase = 'evade_ending';
        s.legEndTimer = 2.6;
        runner.isMoving = false;
        catcher.isMoving = false;
        runner.bubbleText = 'Escaped! :D';
        runner.bubbleTimer = 2.5;
        catcher.bubbleText = 'Too fast! >_<';
        catcher.bubbleTimer = 2.5;
        cozyAudio.playVictory();
        spawnBurst(runner.x, runner.y, 'tag');
        s.pendingEvent = {
          id: s.nextId++,
          kind: 'evade_win',
          x: runner.x,
          y: runner.y,
          text: `${runner.name} Escaped!`,
          subtext: 'Survived the timer! +1 Win',
          color: '#4A9E6F',
        };
        pushBanner(runner.x, runner.y - 32, `${runner.name} Escaped!`, '#4A9E6F', 'Survived the timer! +1 Win');
        syncHud();
        return;
      }

      // Smart BFS Bot AI in vs Bot mode (controls Player 2)
      if (config.mode === 'bot') {
        s.botDecisionTimer -= dt;
        if (s.botDecisionTimer <= 0) {
          s.botDecisionTimer = 0.16;
          const bot = s.players[1];
          const human = s.players[0];
          const botIsRunner = s.runnerSlot === 2;
          const botTile = worldToTile(bot.x, bot.y);
          const humanTile = worldToTile(human.x, human.y);
          const distTiles = Math.hypot(bot.x - human.x, bot.y - human.y) / TILE_SIZE;

          if (bot.heldPowerUp === 'speed' && distTiles < 4.5) {
            triggerPowerUpForSlot(2);
          } else if (bot.heldPowerUp === 'jump' && distTiles < 4.2) {
            if (computeHedgeJumpTarget(s.maze, bot.x, bot.y, bot.facing)) {
              triggerPowerUpForSlot(2);
            }
          } else if (bot.heldPowerUp === 'fake_fall' && distTiles > 1.8 && distTiles < 6.4) {
            triggerPowerUpForSlot(2);
          } else if (
            bot.heldPowerUp === 'can_bonk' &&
            distTiles < 6.0 &&
            (botTile.col === humanTile.col || botTile.row === humanTile.row)
          ) {
            if (humanTile.col < botTile.col) bot.facing = 'left';
            else if (humanTile.col > botTile.col) bot.facing = 'right';
            else if (humanTile.row < botTile.row) bot.facing = 'up';
            else bot.facing = 'down';
            triggerPowerUpForSlot(2);
          }

          const myRole = botIsRunner ? 'runner' : 'catcher';
          let goalTile = humanTile;
          let navMode: 'chase' | 'flee' = botIsRunner ? 'flee' : 'chase';
          if (!bot.heldPowerUp) {
            const nearbyPu = s.powerUps.find(
              (pu) =>
                (pu.ownerRole === myRole || pu.ownerRole === 'common') &&
                Math.hypot(pu.col - botTile.col, pu.row - botTile.row) <= 4.5 &&
                (!botIsRunner || distTiles > 3.2)
            );
            if (nearbyPu) {
              goalTile = { col: nearbyPu.col, row: nearbyPu.row };
              navMode = 'chase';
            }
          }

          const nextDir = computeBotMazeDirection(
            s.maze,
            botTile.col,
            botTile.row,
            goalTile.col,
            goalTile.row,
            navMode
          );
          if (nextDir !== 'none') {
            bot.queuedDir = nextDir;
          }
        }
      }

      // Move both critters with shared escalating speed!
      movePlayerPacManStyle(s.players[0], dt, s.runnerSlot === 1, s.maze, s.speedMultiplier);
      movePlayerPacManStyle(s.players[1], dt, s.runnerSlot === 2, s.maze, s.speedMultiplier);

      // Power-up pickups (role-matched + Common Hedge Jump can be taken by EITHER player!)
      for (let i = s.powerUps.length - 1; i >= 0; i--) {
        const pu = s.powerUps[i];
        const px = tileCenterX(pu.col);
        const py = tileCenterY(pu.row);
        for (const p of s.players) {
          const role = p.slot === s.runnerSlot ? 'runner' : 'catcher';
          if (pu.ownerRole !== 'common' && pu.ownerRole !== role) continue;
          if (Math.hypot(p.x - px, p.y - py) < 25) {
            p.heldPowerUp = pu.kind;
            s.powerUps.splice(i, 1);
            cozyAudio.playEmotePop();
            spawnBurst(px, py, pu.kind === 'jump' ? 'jump' : 'speed');
            s.pendingEvent = {
              id: s.nextId++,
              kind: 'pickup',
              x: px,
              y: py,
              text: powerUpLabel(pu.kind).title,
              color: pu.ownerRole === 'common' ? '#3D95C8' : role === 'runner' ? '#4A9E6F' : '#E86A82',
            };
            syncHud();
            break;
          }
        }
      }

      // Keep garden populated with mixed power-ups (Runner Speed, Common Hedge Jump, Catcher Bonk & Fake Fall)
      s.powerUpSpawnTimer -= dt;
      if (s.powerUpSpawnTimer <= 0) {
        s.powerUpSpawnTimer = 4.6;
        const runnerCount = s.powerUps.filter((pu) => pu.ownerRole === 'runner').length;
        const commonCount = s.powerUps.filter((pu) => pu.ownerRole === 'common').length;
        const catcherCount = s.powerUps.filter((pu) => pu.ownerRole === 'catcher').length;

        const needed: Array<{ kind: ChasePowerUpKind; ownerRole: PowerUpOwnerRole }> = [];
        if (runnerCount < 1) needed.push({ kind: 'speed', ownerRole: 'runner' });
        if (commonCount < 2) needed.push({ kind: 'jump', ownerRole: 'common' });
        if (catcherCount < 2) {
          needed.push({
            kind: Math.random() < 0.5 ? 'can_bonk' : 'fake_fall',
            ownerRole: 'catcher',
          });
        }

        if (needed.length > 0 && s.powerUps.length < 6) {
          // Pick a random missing type so spawns feel genuinely mixed!
          const pickDef = needed[Math.floor(Math.random() * needed.length)];
          const avoid = [
            worldToTile(s.players[0].x, s.players[0].y),
            worldToTile(s.players[1].x, s.players[1].y),
            ...s.powerUps.map((pu) => ({ col: pu.col, row: pu.row })),
          ];
          const spot = pickOpenGardenTile(s.maze, avoid, 2.3);
          if (spot) {
            s.powerUps.push({
              id: `pu-${s.nextId++}`,
              col: spot.col,
              row: spot.row,
              kind: pickDef.kind,
              ownerRole: pickDef.ownerRole,
            });
          }
        }
      }

      // Update thrown & bouncing soda cans (Catcher's Can Bonk)
      for (let i = s.cans.length - 1; i >= 0; i--) {
        const can = s.cans[i];
        can.life -= dt;
        can.x += can.vx * dt;
        can.y += can.vy * dt;
        can.rotation += dt * 18;

        if (can.bouncing) {
          can.vy += 420 * dt; // Gravity arc as the can bounces off the Runner's head!
          if (can.life <= 0) s.cans.splice(i, 1);
          continue;
        }

        // Wrap flying cans through all 4 infinite gates too!
        const tile = worldToTile(can.x, can.y);
        if (tile.row === s.maze.tunnelRow) {
          if (can.x < 4) can.x = CHASE_WORLD_W - 6;
          else if (can.x > CHASE_WORLD_W - 4) can.x = 6;
        }
        if (tile.col === s.maze.tunnelCol) {
          if (can.y < 4) can.y = CHASE_WORLD_H - 6;
          else if (can.y > CHASE_WORLD_H - 4) can.y = 6;
        }

        // Hit Runner -> bouncy cartoon impact, Runner sits down dizzy with spinning stars!
        if (runner.jumpTimer <= 0 && Math.hypot(can.x - runner.x, can.y - runner.y) < 27) {
          runner.bonkSitTimer = 1.25; // Sits down on the grass for 1.25s with orbiting stars!
          runner.slowTimer = 2.4; // Still groggy for ~1.15s after standing up
          runner.isMoving = false;
          runner.bubbleText = 'Bonked! >_<';
          runner.bubbleTimer = 1.8;

          // Make the can bounce off Runner's head visibly for 0.55s!
          can.bouncing = true;
          can.vx = -can.vx * 0.24 + (Math.random() - 0.5) * 70;
          can.vy = -175;
          can.life = 0.55;

          cozyAudio.playCanBonk();
          spawnBurst(runner.x, runner.y - 12, 'bonk');
          s.pendingEvent = {
            id: s.nextId++,
            kind: 'bonk',
            x: runner.x,
            y: runner.y,
            text: 'CAN BONK!',
            subtext: 'Sitting dizzy!',
            color: '#E86A82',
          };
          pushBanner(runner.x, runner.y - 30, 'CAN BONK!', '#E86A82', 'Sitting dizzy!');
          continue;
        }

        const { col, row } = worldToTile(can.x, can.y);
        if (can.life <= 0 || !isWalkable(s.maze, col, row)) {
          // Bounce briefly off hedge wall instead of invisibly vanishing!
          can.bouncing = true;
          can.vx = -can.vx * 0.2;
          can.vy = -110;
          can.life = 0.28;
          spawnBurst(can.x, can.y, 'bonk');
        }
      }

      // Check Catcher catching Runner -> Playful Spanking Ending!
      if (
        runner.jumpTimer <= 0 &&
        runner.invulnTimer <= 0 &&
        catcher.invulnTimer <= 0 &&
        Math.hypot(runner.x - catcher.x, runner.y - catcher.y) < 28
      ) {
        catcher.wins += 1;
        const sx = (runner.x + catcher.x) * 0.5;
        const sy = (runner.y + catcher.y) * 0.5;
        s.legPhase = 'spank_ending';
        s.legEndTimer = 3.0;
        s.spankPatTick = 0;
        s.spankScene = {
          catcherSlot: catcher.slot,
          runnerSlot: runner.slot,
          x: sx,
          y: sy,
          timer: 3.0,
          duration: 3.0,
        };
        s.cans = [];
        runner.isMoving = false;
        catcher.isMoving = false;

        cozyAudio.playSpankPat();
        spawnBurst(sx, sy, 'tag');
        const catchTitle = `${catcher.name} Caught ${runner.name}!`;
        s.pendingEvent = {
          id: s.nextId++,
          kind: 'catch_spank',
          x: sx,
          y: sy - 24,
          text: catchTitle,
          subtext: 'Playful spankings! +1 Win',
          color: '#E86A82',
        };
        pushBanner(sx, sy - 54, catchTitle, '#E86A82', 'Playful spankings! +1 Win');
        syncHud();
      }
    };

    // Smooth 60fps local animation ticking on Guest so BOTH own & opponent animations look silky smooth!
    const stepGuestInterpolation = (dt: number) => {
      const s = simRef.current;
      if (!s) return;
      s.time += dt;

      // Locally decrement animation timers on BOTH players between 12Hz snapshots
      for (const p of s.players) {
        if (p.speedBoostTimer > 0) p.speedBoostTimer = Math.max(0, p.speedBoostTimer - dt);
        if (p.bonkSitTimer > 0) p.bonkSitTimer = Math.max(0, p.bonkSitTimer - dt);
        if (p.slowTimer > 0) p.slowTimer = Math.max(0, p.slowTimer - dt);
        if (p.worryTimer > 0) p.worryTimer = Math.max(0, p.worryTimer - dt);
        if (p.fakeFallTimer > 0) p.fakeFallTimer = Math.max(0, p.fakeFallTimer - dt);
        if (p.jumpTimer > 0) p.jumpTimer = Math.max(0, p.jumpTimer - dt);
        if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
        if (p.bubbleTimer > 0) {
          p.bubbleTimer = Math.max(0, p.bubbleTimer - dt);
          if (p.bubbleTimer === 0) p.bubbleText = null;
        }
      }

      // Advance flying & bouncing soda cans smoothly at 60fps on Guest!
      for (let i = s.cans.length - 1; i >= 0; i--) {
        const can = s.cans[i];
        can.life -= dt;
        can.x += can.vx * dt;
        can.y += can.vy * dt;
        can.rotation += dt * 18;
        if (can.bouncing) can.vy += 420 * dt;
        if (can.life <= 0) s.cans.splice(i, 1);
      }

      // Periodic playful spank pat sounds & sparkles on Guest during spank_ending!
      if (s.spankScene) {
        s.spankScene.timer = Math.max(0, s.spankScene.timer - dt);
        s.spankPatTick += dt;
        if (s.spankPatTick >= 0.28) {
          s.spankPatTick -= 0.28;
          cozyAudio.playSpankPat();
          spawnBurst(s.spankScene.x - 4, s.spankScene.y - 6, 'bonk');
        }
      }

      if (s.guestTargets) {
        const blend = Math.min(1, dt * 18);
        s.players[0].x += (s.guestTargets.p1x - s.players[0].x) * blend;
        s.players[0].y += (s.guestTargets.p1y - s.players[0].y) * blend;
        s.players[1].x += (s.guestTargets.p2x - s.players[1].x) * blend;
        s.players[1].y += (s.guestTargets.p2y - s.players[1].y) * blend;
        if (s.players[0].isMoving) s.players[0].stepPhase += dt * 1.2 * s.speedMultiplier;
        if (s.players[1].isMoving) s.players[1].stepPhase += dt * 1.2 * s.speedMultiplier;
      }

      for (let i = s.particles.length - 1; i >= 0; i--) {
        const pt = s.particles[i];
        pt.life -= dt;
        if (pt.life <= 0) {
          s.particles.splice(i, 1);
          continue;
        }
        if (pt.shape === 'ripple') pt.size += dt * 28;
        else {
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
        }
      }
      for (let i = s.banners.length - 1; i >= 0; i--) {
        s.banners[i].life -= dt;
        if (s.banners[i].life <= 0) s.banners.splice(i, 1);
      }
    };

    const broadcastHostSnapshot = (now: number) => {
      const s = simRef.current;
      if (!s || config.mode !== 'online' || !isHostAuthoritative || !peerConnected) return;
      const urgent = Boolean(s.pendingEvent) || s.winner !== null;
      if (!urgent && now - s.lastBroadcastAt < 78) return; // ~13Hz compact sync + instant urgent events
      s.lastBroadcastAt = now;
      s.netSeq += 1;

      const pickPlayer = (p: ChasePlayerState): ChasePlayerSnapshot => ({
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        facing: p.facing,
        isMoving: p.isMoving,
        wins: p.wins,
        heldPowerUp: p.heldPowerUp,
        speedBoostTimer: Math.round(p.speedBoostTimer * 100) / 100,
        bonkSitTimer: Math.round(p.bonkSitTimer * 100) / 100,
        slowTimer: Math.round(p.slowTimer * 100) / 100,
        worryTimer: Math.round(p.worryTimer * 100) / 100,
        lookAtX: Math.round(p.lookAtX),
        lookAtY: Math.round(p.lookAtY),
        fakeFallTimer: Math.round(p.fakeFallTimer * 100) / 100,
        jumpTimer: Math.round(p.jumpTimer * 100) / 100,
        jumpFromX: p.jumpFromX,
        jumpFromY: p.jumpFromY,
        jumpToX: p.jumpToX,
        jumpToY: p.jumpToY,
        invulnTimer: Math.round(p.invulnTimer * 100) / 100,
        bubbleText: p.bubbleText,
        bubbleTimer: Math.round(p.bubbleTimer * 100) / 100,
      });

      const snapshot: ChaseSnapshot = {
        seq: s.netSeq,
        legIndex: s.legIndex,
        currentRound: s.currentRound,
        currentLegInRound: s.currentLegInRound,
        totalRounds: s.totalRounds,
        isTiebreaker: s.isTiebreaker,
        legPhase: s.legPhase,
        spankScene: s.spankScene ? { ...s.spankScene } : null,
        speedMultiplier: s.speedMultiplier,
        timeLeft: Math.round(s.timeLeft * 10) / 10,
        runnerSlot: s.runnerSlot,
        p1: pickPlayer(s.players[0]),
        p2: pickPlayer(s.players[1]),
        powerUps: s.powerUps,
        cans: s.cans,
        winner: s.winner,
        event: s.pendingEvent,
      };
      s.pendingEvent = undefined;
      onSendNetMessage({ type: 'chase_state', state: snapshot });
    };

    const tick = (now: number) => {
      const frameDt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      accumulator += frameDt;
      while (accumulator >= FIXED_DT) {
        if (isHostAuthoritative) stepAuthoritative(FIXED_DT);
        else stepGuestInterpolation(FIXED_DT);
        accumulator -= FIXED_DT;
      }

      broadcastHostSnapshot(now);

      const canvas = canvasRef.current;
      const s = simRef.current;
      if (canvas && s) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.round(CHASE_WORLD_W * dpr);
        const targetH = Math.round(CHASE_WORLD_H * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          let viewerRole: 'runner' | 'catcher' | 'both' = 'both';
          if (config.mode === 'online') {
            const mySlot = config.localSlot ?? 1;
            viewerRole = mySlot === s.runnerSlot ? 'runner' : 'catcher';
          } else if (config.mode === 'bot') {
            viewerRole = s.runnerSlot === 1 ? 'runner' : 'catcher';
          }

          renderGardenChaseScene(ctx, {
            time: s.time,
            maze: s.maze,
            runnerSlot: s.runnerSlot,
            players: s.players,
            powerUps: s.powerUps,
            cans: s.cans,
            particles: s.particles,
            banners: s.banners,
            spankScene: s.spankScene,
            viewerRole,
          });
          ctx.restore();
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    config,
    isHostAuthoritative,
    onSendNetMessage,
    peerConnected,
    pushBanner,
    spawnBurst,
    syncHud,
    triggerPowerUpForSlot,
  ]);

  const mySlot: PlayerSlot = config.mode === 'online' ? config.localSlot ?? 1 : 1;

  const handleTouchStart = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!simRef.current) return;
    simRef.current.swipeStart = { x: e.clientX, y: e.clientY };
  };

  const handleTouchMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = simRef.current;
    if (!s || !s.swipeStart) return;
    const dx = e.clientX - s.swipeStart.x;
    const dy = e.clientY - s.swipeStart.y;
    if (Math.hypot(dx, dy) < 20) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      setLocalDirection(mySlot, dx > 0 ? 'right' : 'left');
    } else {
      setLocalDirection(mySlot, dy > 0 ? 'down' : 'up');
    }
    s.swipeStart = { x: e.clientX, y: e.clientY };
  };

  const handleTouchEnd = () => {
    if (simRef.current) simRef.current.swipeStart = null;
  };

  const handlePlayAgain = () => {
    const nextRunner: PlayerSlot = Math.random() < 0.5 ? 1 : 2;
    if (config.mode === 'online') {
      if (config.localSlot === 1) {
        const nextSeed = Math.floor(Math.random() * 1_000_000);
        onSendNetMessage({
          type: 'chase_rematch_start',
          mazeSeed: nextSeed,
          durationMinutes: config.durationMinutes,
          totalRounds: config.totalRounds,
          initialRunner: nextRunner,
        });
        resetChaseMatch(nextSeed, config.durationMinutes, config.totalRounds, nextRunner);
      } else {
        setRematchWaiting(true);
        onSendNetMessage({ type: 'chase_rematch_request', slot: 2 });
      }
      return;
    }
    resetChaseMatch(
      Math.floor(Math.random() * 1_000_000),
      config.durationMinutes,
      config.totalRounds,
      nextRunner
    );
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

  const myHeldPower = mySlot === 1 ? hud.p1PowerUp : hud.p2PowerUp;
  const myPowerInfo = powerUpLabel(myHeldPower);
  const myRoleLabel = mySlot === hud.runnerSlot ? 'Runner' : 'Catcher';
  const winsToClinch = hud.totalRounds + 1;

  return (
    <div className="h-[100dvh] w-full bg-[#EFF7F1] flex flex-col overflow-hidden select-none">
      {/* Unobtrusive Top HUD (razor-slim single row in phone landscape!) */}
      <header className="w-full max-w-[1100px] phone-land:max-w-none mx-auto px-3 sm:px-5 py-2 phone-land:py-1 phone-land:px-2 flex items-center justify-between gap-2 phone-land:gap-1.5 shrink-0">
        {/* Player 1 Wins & Role */}
        <div
          className={`flex items-center gap-2 phone-land:gap-1.5 px-2.5 py-1.5 phone-land:px-2 phone-land:py-0.5 rounded-xl phone-land:rounded-lg border min-w-0 ${
            hud.runnerSlot === 1
              ? 'bg-[#FFFDFA] border-[#4A9E6F] shadow-sm'
              : 'bg-[#FFFDFA] border-[#E86A82] shadow-sm'
          }`}
        >
          <CritterAvatar critter={config.p1Critter} size={34} className="shrink-0 phone-land:w-6 phone-land:h-6" />
          <div className="min-w-0 phone-land:flex phone-land:items-center phone-land:gap-1.5">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="font-bold text-[#3A2E2A] truncate max-w-[84px] phone-land:max-w-[64px]">
                {config.p1Name}
              </span>
              <span
                className={`font-semibold whitespace-nowrap ${
                  hud.runnerSlot === 1 ? 'text-[#368258]' : 'text-[#C84B63]'
                }`}
              >
                {hud.runnerSlot === 1 ? 'Run' : 'Catch'}
              </span>
            </div>
            <p className="font-mono text-sm phone-land:text-xs font-semibold text-[#3A2E2A] tabular-nums flex items-center gap-1">
              <Trophy className="w-3.5 h-3.5 phone-land:w-3 phone-land:h-3 text-[#E59A3C] shrink-0" />
              <span>
                {hud.p1Wins}/{winsToClinch}
              </span>
            </p>
          </div>
        </div>

        {/* Center Round/Leg Indicator, Countdown Clock & Speed */}
        <div className="flex flex-col phone-land:flex-row items-center phone-land:gap-2 px-3.5 py-1.5 phone-land:px-2.5 phone-land:py-0.5 rounded-xl phone-land:rounded-lg bg-[#FFFDFA] border border-[#E2DAD0] shrink-0">
          <div className="flex items-center gap-2 phone-land:gap-1.5">
            <div className="flex items-center gap-1">
              <Clock
                className={`w-4 h-4 phone-land:w-3.5 phone-land:h-3.5 ${
                  hud.timeLeft <= 15 ? 'text-[#C84B63]' : 'text-[#4A9E6F]'
                }`}
              />
              <span
                className={`font-mono text-base phone-land:text-sm font-bold tabular-nums ${
                  hud.timeLeft <= 15 ? 'text-[#C84B63]' : 'text-[#3A2E2A]'
                }`}
              >
                {formatClock(hud.timeLeft)}
              </span>
            </div>
            {hud.speedMultiplier >= 1.1 && (
              <span className="flex items-center gap-0.5 text-[11px] font-mono font-bold text-[#D97B38] tabular-nums">
                <Flame className="w-3.5 h-3.5 phone-land:w-3 phone-land:h-3" />
                {hud.speedMultiplier.toFixed(1)}x
              </span>
            )}
          </div>
          <span className="text-[11px] font-semibold text-[#5E4F48] whitespace-nowrap tabular-nums phone-land:border-l phone-land:border-[#E2DAD0] phone-land:pl-2">
            {hud.isTiebreaker
              ? 'Tiebreaker'
              : `Rd ${hud.currentRound}/${hud.totalRounds} · G${hud.currentLegInRound}/2`}
          </span>
        </div>

        {/* Player 2 Wins + Controls */}
        <div className="flex items-center gap-2 phone-land:gap-1 min-w-0">
          <div
            className={`flex items-center gap-2 phone-land:gap-1.5 px-2.5 py-1.5 phone-land:px-2 phone-land:py-0.5 rounded-xl phone-land:rounded-lg border min-w-0 ${
              hud.runnerSlot === 2
                ? 'bg-[#FFFDFA] border-[#4A9E6F] shadow-sm'
                : 'bg-[#FFFDFA] border-[#E86A82] shadow-sm'
            }`}
          >
            <div className="min-w-0 text-right phone-land:flex phone-land:items-center phone-land:gap-1.5">
              <div className="flex items-center justify-end gap-1.5 text-xs">
                <span
                  className={`font-semibold whitespace-nowrap ${
                    hud.runnerSlot === 2 ? 'text-[#368258]' : 'text-[#C84B63]'
                  }`}
                >
                  {hud.runnerSlot === 2 ? 'Run' : 'Catch'}
                </span>
                <span className="font-bold text-[#3A2E2A] truncate max-w-[84px] phone-land:max-w-[64px]">
                  {config.p2Name}
                </span>
              </div>
              <p className="font-mono text-sm phone-land:text-xs font-semibold text-[#3A2E2A] tabular-nums flex items-center justify-end gap-1">
                <span>
                  {hud.p2Wins}/{winsToClinch}
                </span>
                <Trophy className="w-3.5 h-3.5 phone-land:w-3 phone-land:h-3 text-[#E59A3C] shrink-0" />
              </p>
            </div>
            <CritterAvatar critter={config.p2Critter} size={34} className="-scale-x-100 shrink-0 phone-land:w-6 phone-land:h-6" />
          </div>

          {canFullscreen && (
            <button
              type="button"
              onClick={handleToggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              className="p-2 phone-land:p-1.5 rounded-xl phone-land:rounded-lg bg-[#FFFDFA] border border-[#E2DAD0] text-[#5E4F48] hover:text-[#3A2E2A] cursor-pointer shrink-0"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4 phone-land:w-3.5 phone-land:h-3.5" /> : <Maximize2 className="w-4 h-4 phone-land:w-3.5 phone-land:h-3.5" />}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const next = !muted;
              cozyAudio.setMuted(next);
              setMuted(next);
            }}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            className="p-2 phone-land:p-1.5 rounded-xl phone-land:rounded-lg bg-[#FFFDFA] border border-[#E2DAD0] text-[#5E4F48] hover:text-[#3A2E2A] cursor-pointer shrink-0"
          >
            {muted ? <VolumeX className="w-4 h-4 phone-land:w-3.5 phone-land:h-3.5" /> : <Volume2 className="w-4 h-4 phone-land:w-3.5 phone-land:h-3.5" />}
          </button>

          <button
            type="button"
            onClick={onLeaveMatch}
            aria-label="Leave match"
            className="p-2 phone-land:p-1.5 rounded-xl phone-land:rounded-lg bg-[#FFFDFA] border border-[#E2DAD0] text-[#5E4F48] hover:text-[#C84B63] cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4 phone-land:w-3.5 phone-land:h-3.5" />
          </button>
        </div>
      </header>

      {/* Main Responsive Maze Canvas (in Phone Landscape: Console Side Controls flanking a FULL-HEIGHT Maze!) */}
      <main className="flex-1 min-h-0 w-full max-w-[1100px] phone-land:max-w-none mx-auto px-3 sm:px-5 phone-land:px-2 phone-land:pb-1 flex items-center justify-center phone-land:gap-2 relative">
        {/* Phone Landscape LEFT Thumb Console D-Pad (+ cross layout) */}
        <div className="hidden phone-land:flex flex-col items-center justify-center shrink-0">
          <div className="grid grid-cols-3 grid-rows-3 gap-0.5 w-[116px] p-1 rounded-2xl bg-[#E3ECE5]/75 border border-[#CFE0D4]">
            <div />
            <button
              type="button"
              aria-label="Move up"
              onPointerDown={() => setLocalDirection(mySlot, 'up')}
              className="h-9 rounded-t-xl rounded-b-sm bg-[#FFFDFA] border border-[#DDD3C7] active:bg-[#DDF2E5] active:scale-95 flex items-center justify-center text-[#3A2E2A] shadow-sm cursor-pointer transition-transform"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
            <div />

            <button
              type="button"
              aria-label="Move left"
              onPointerDown={() => setLocalDirection(mySlot, 'left')}
              className="h-9 rounded-l-xl rounded-r-sm bg-[#FFFDFA] border border-[#DDD3C7] active:bg-[#DDF2E5] active:scale-95 flex items-center justify-center text-[#3A2E2A] shadow-sm cursor-pointer transition-transform"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="h-9 rounded-sm bg-[#F4EFE8] border border-[#E2DAD0] flex items-center justify-center">
              <div className="w-3 h-3 rounded-full bg-[#DDD3C7] shadow-inner" />
            </div>
            <button
              type="button"
              aria-label="Move right"
              onPointerDown={() => setLocalDirection(mySlot, 'right')}
              className="h-9 rounded-r-xl rounded-l-sm bg-[#FFFDFA] border border-[#DDD3C7] active:bg-[#DDF2E5] active:scale-95 flex items-center justify-center text-[#3A2E2A] shadow-sm cursor-pointer transition-transform"
            >
              <ChevronRight className="w-5 h-5" />
            </button>

            <div />
            <button
              type="button"
              aria-label="Move down"
              onPointerDown={() => setLocalDirection(mySlot, 'down')}
              className="h-9 rounded-b-xl rounded-t-sm bg-[#FFFDFA] border border-[#DDD3C7] active:bg-[#DDF2E5] active:scale-95 flex items-center justify-center text-[#3A2E2A] shadow-sm cursor-pointer transition-transform"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
            <div />
          </div>
        </div>

        {/* Center Full-Height Canvas Wrapper */}
        <div className="relative flex-1 min-w-0 h-full flex items-center justify-center">
          <canvas
            ref={canvasRef}
            onPointerDown={handleTouchStart}
            onPointerMove={handleTouchMove}
            onPointerUp={handleTouchEnd}
            onPointerCancel={handleTouchEnd}
            className="max-w-full max-h-full phone-land:h-full phone-land:w-auto aspect-[19/13] rounded-2xl phone-land:rounded-xl border border-[#CFE2D4] shadow-[0_10px_34px_rgba(58,46,42,0.08)] touch-none"
          />

          {/* Connection Interrupted Modal */}
          {config.mode === 'online' && !peerConnected && (
            <div className="absolute inset-0 bg-[#3A2E2A]/35 backdrop-blur-[2px] rounded-2xl flex items-center justify-center p-4">
              <div className="bg-[#FFFDFA] border border-[#E5DDD4] rounded-2xl p-6 phone-land:p-4 max-w-sm w-full text-center space-y-4 phone-land:space-y-2.5 shadow-xl">
                <h2 className="text-xl font-bold text-[#3A2E2A]" style={{ fontFamily: 'var(--font-display)' }}>
                  Connection Paused
                </h2>
                <p className="text-sm text-[#6B5B53]">
                  {connectionNotice || 'Your friend disconnected from the garden.'}
                </p>
                <button
                  type="button"
                  onClick={onLeaveMatch}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#E86A82] hover:bg-[#D95972] text-white font-semibold text-sm cursor-pointer"
                >
                  Back to Lobby
                </button>
              </div>
            </div>
          )}

          {/* Match Victory Overlay */}
          {hud.winner !== null && (
            <div className="absolute inset-0 bg-[#3A2E2A]/30 backdrop-blur-[2px] rounded-2xl flex items-center justify-center p-4 phone-land:p-2">
              <div className="bg-[#FFFDFA] border border-[#E5DDD4] rounded-2xl p-7 phone-land:p-4 max-w-md w-full text-center space-y-5 phone-land:space-y-3 shadow-xl">
                <div className="flex justify-center">
                  <CritterAvatar
                    critter={hud.winner === 1 ? config.p1Critter : config.p2Critter}
                    size={84}
                    className="phone-land:w-14 phone-land:h-14"
                  />
                </div>
                <div className="space-y-1">
                  <h2 className="text-3xl phone-land:text-2xl font-bold text-[#3A2E2A]" style={{ fontFamily: 'var(--font-display)' }}>
                    {hud.winner === 1 ? config.p1Name : config.p2Name} Wins the Series!
                  </h2>
                  <p className="text-sm text-[#6B5B53] font-mono tabular-nums">
                    Best of {hud.totalRounds} {hud.totalRounds === 1 ? 'Round' : 'Rounds'} · {config.p1Name}{' '}
                    {hud.p1Wins} – {hud.p2Wins} {config.p2Name}
                  </p>
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={rematchWaiting}
                    onClick={handlePlayAgain}
                    className="flex-1 py-3 phone-land:py-2 px-4 rounded-xl bg-[#4A9E6F] hover:bg-[#3E8A60] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{rematchWaiting ? 'Waiting for Host...' : 'Play Again'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onLeaveMatch}
                    className="py-3 phone-land:py-2 px-4 rounded-xl border border-[#DDD3C7] bg-white hover:bg-[#F7F2EC] text-[#3A2E2A] font-semibold text-sm cursor-pointer whitespace-nowrap"
                  >
                    Menu
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Phone Landscape RIGHT Thumb Power-Up Pad */}
        <div className="hidden phone-land:flex flex-col items-center justify-center gap-2 shrink-0 w-[98px]">
          {config.mode === 'local' ? (
            <>
              <button
                type="button"
                disabled={!hud.p1PowerUp}
                onClick={() => triggerPowerUpForSlot(1)}
                className="w-full py-2.5 px-2 rounded-xl bg-[#4A9E6F] disabled:bg-[#DDD5CC] disabled:text-[#7D7068] text-white text-[11px] font-bold flex flex-col items-center gap-1 shadow-sm cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span className="truncate max-w-full">P1 {hud.p1PowerUp ? powerUpLabel(hud.p1PowerUp).title : 'Empty'}</span>
              </button>
              <button
                type="button"
                disabled={!hud.p2PowerUp}
                onClick={() => triggerPowerUpForSlot(2)}
                className="w-full py-2.5 px-2 rounded-xl bg-[#E86A82] disabled:bg-[#DDD5CC] disabled:text-[#7D7068] text-white text-[11px] font-bold flex flex-col items-center gap-1 shadow-sm cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span className="truncate max-w-full">P2 {hud.p2PowerUp ? powerUpLabel(hud.p2PowerUp).title : 'Empty'}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={!myHeldPower}
              onClick={() => triggerPowerUpForSlot(mySlot)}
              className={`w-[92px] h-[92px] p-2 rounded-2xl text-white font-bold text-xs flex flex-col items-center justify-center text-center gap-1.5 transition-all cursor-pointer ${
                myHeldPower
                  ? myHeldPower === 'jump'
                    ? 'bg-[#3D95C8] active:scale-95 shadow-md'
                    : myRoleLabel === 'Runner'
                      ? 'bg-[#4A9E6F] active:scale-95 shadow-md'
                      : 'bg-[#E86A82] active:scale-95 shadow-md'
                  : 'bg-[#DDD5CC] text-[#7D7068]'
              }`}
            >
              <Sparkles className="w-5 h-5 shrink-0" />
              <span className="leading-tight">{myPowerInfo.title}</span>
            </button>
          )}
        </div>
      </main>

      {/* Bottom Responsive Controls: Portrait & Desktop (hidden in phone landscape where controls move to left/right sides!) */}
      <footer className="w-full max-w-[1100px] mx-auto px-3 sm:px-5 py-2.5 flex items-center justify-between gap-3 shrink-0 phone-land:hidden">
        <div className="flex items-center gap-1.5 sm:gap-2">
          <div className="grid grid-cols-3 grid-rows-3 gap-0.5 w-[124px] p-1 rounded-2xl bg-[#E3ECE5]/75 border border-[#CFE0D4]">
            <div />
            <button
              type="button"
              aria-label="Move up"
              onPointerDown={() => setLocalDirection(mySlot, 'up')}
              className="h-9 rounded-t-xl rounded-b-sm bg-[#FFFDFA] border border-[#DDD3C7] active:bg-[#DDF2E5] active:scale-95 flex items-center justify-center text-[#3A2E2A] shadow-sm cursor-pointer transition-transform"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
            <div />

            <button
              type="button"
              aria-label="Move left"
              onPointerDown={() => setLocalDirection(mySlot, 'left')}
              className="h-9 rounded-l-xl rounded-r-sm bg-[#FFFDFA] border border-[#DDD3C7] active:bg-[#DDF2E5] active:scale-95 flex items-center justify-center text-[#3A2E2A] shadow-sm cursor-pointer transition-transform"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="h-9 rounded-sm bg-[#F4EFE8] border border-[#E2DAD0] flex items-center justify-center">
              <div className="w-3 h-3 rounded-full bg-[#DDD3C7] shadow-inner" />
            </div>
            <button
              type="button"
              aria-label="Move right"
              onPointerDown={() => setLocalDirection(mySlot, 'right')}
              className="h-9 rounded-r-xl rounded-l-sm bg-[#FFFDFA] border border-[#DDD3C7] active:bg-[#DDF2E5] active:scale-95 flex items-center justify-center text-[#3A2E2A] shadow-sm cursor-pointer transition-transform"
            >
              <ChevronRight className="w-5 h-5" />
            </button>

            <div />
            <button
              type="button"
              aria-label="Move down"
              onPointerDown={() => setLocalDirection(mySlot, 'down')}
              className="h-9 rounded-b-xl rounded-t-sm bg-[#FFFDFA] border border-[#DDD3C7] active:bg-[#DDF2E5] active:scale-95 flex items-center justify-center text-[#3A2E2A] shadow-sm cursor-pointer transition-transform"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
            <div />
          </div>

          <div className="hidden md:block text-xs text-[#6B5B53] pl-2 leading-snug">
            {config.mode === 'local' ? (
              <>
                <p className="font-semibold text-[#3A2E2A]">P1: WASD + Space · P2: Arrows + Enter</p>
                <p>Hedge Jump (ALL) is shared · 4-way wrap gates · Speed ramps up over time!</p>
              </>
            ) : (
              <>
                <p className="font-semibold text-[#3A2E2A]">
                  You are {myRoleLabel} · WASD / Arrows or Swipe
                </p>
                <p>Bright tokens are yours + shared Hedge Jump (ALL) · Faded tokens are rival&apos;s</p>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {config.mode === 'local' ? (
            <>
              <button
                type="button"
                disabled={!hud.p1PowerUp}
                onClick={() => triggerPowerUpForSlot(1)}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#4A9E6F] hover:bg-[#3E8A60] disabled:bg-[#E2DBD2] disabled:text-[#8E8179] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>P1: {powerUpLabel(hud.p1PowerUp).title}</span>
              </button>
              <button
                type="button"
                disabled={!hud.p2PowerUp}
                onClick={() => triggerPowerUpForSlot(2)}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#E86A82] hover:bg-[#D95972] disabled:bg-[#E2DBD2] disabled:text-[#8E8179] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>P2: {powerUpLabel(hud.p2PowerUp).title}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={!myHeldPower}
              onClick={() => triggerPowerUpForSlot(mySlot)}
              className={`min-h-[48px] px-4 py-2 rounded-xl text-white font-semibold text-sm flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                myHeldPower
                  ? myHeldPower === 'jump'
                    ? 'bg-[#3D95C8] hover:bg-[#317FA9] shadow-sm'
                    : myRoleLabel === 'Runner'
                      ? 'bg-[#4A9E6F] hover:bg-[#3E8A60] shadow-sm'
                      : 'bg-[#E86A82] hover:bg-[#D95972] shadow-sm'
                  : 'bg-[#DDD5CC] text-[#7D7068]'
              }`}
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <div className="text-left leading-tight">
                <div>{myPowerInfo.title}</div>
                <div className="text-[11px] font-normal opacity-90 hidden sm:block">{myPowerInfo.hint}</div>
              </div>
            </button>
          )}

          {config.mode === 'online' && config.roomCode && (
            <button
              type="button"
              onClick={handleCopyInvite}
              className="hidden sm:flex min-h-[44px] px-3 py-2 rounded-xl bg-[#3A2E2A] text-white text-xs font-medium items-center gap-1.5 cursor-pointer whitespace-nowrap"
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
