import type {
  ChaseDurationMinutes,
  ChaseRoundsCount,
  ChaseSnapshot,
  Direction,
  SelectedGame,
} from './chaseTypes';

export type GameMode = 'online' | 'local' | 'bot';
export type PlayerSlot = 1 | 2;
export type CritterId = 'mochi' | 'boba' | 'yuzu' | 'matcha' | 'dudu' | 'bubu';

export interface CritterProfile {
  id: CritterId;
  name: string;
  species: string;
  bodyColor: string;
  earInner: string;
  cheekColor: string;
  scarfColor: string;
  accentColor: string;
  arrowFeather: string;
}

export const CRITTERS: CritterProfile[] = [
  {
    id: 'mochi',
    name: 'Mochi',
    species: 'Lop Bunny',
    bodyColor: '#FFF8F0',
    earInner: '#F9C6D3',
    cheekColor: '#F79BB1',
    scarfColor: '#E86A82',
    accentColor: '#E86A82',
    arrowFeather: '#F28AA0',
  },
  {
    id: 'boba',
    name: 'Boba',
    species: 'Honey Bear',
    bodyColor: '#E8C59E',
    earInner: '#C99B6B',
    cheekColor: '#F29A8B',
    scarfColor: '#4A9E6F',
    accentColor: '#4A9E6F',
    arrowFeather: '#6BC291',
  },
  {
    id: 'yuzu',
    name: 'Yuzu',
    species: 'Peach Pup',
    bodyColor: '#F7C99B',
    earInner: '#FFE4C7',
    cheekColor: '#F4938E',
    scarfColor: '#5B9BD5',
    accentColor: '#4A8BC7',
    arrowFeather: '#78B4E8',
  },
  {
    id: 'matcha',
    name: 'Matcha',
    species: 'Daisy Frog',
    bodyColor: '#A9D99C',
    earInner: '#D4F0C8',
    cheekColor: '#F59BB3',
    scarfColor: '#E59A3C',
    accentColor: '#D48628',
    arrowFeather: '#F3B85A',
  },
  {
    id: 'dudu',
    name: 'Dudu',
    species: 'Hubby Bear',
    bodyColor: '#C59A74',
    earInner: '#56392E',
    cheekColor: '#F6C978',
    scarfColor: '#E85A5A',
    accentColor: '#C46850',
    arrowFeather: '#ED6B6B',
  },
  {
    id: 'bubu',
    name: 'Bubu',
    species: 'Wifey Bear',
    bodyColor: '#FFFFFF',
    earInner: '#4A3128',
    cheekColor: '#F9B2C2',
    scarfColor: '#4A3128',
    accentColor: '#E86A82',
    arrowFeather: '#F79CB2',
  },
];

export const WORLD_WIDTH = 1280;
export const WORLD_HEIGHT = 720;
export const GRAVITY = 420; // px/s^2
export const WIND_ACCEL_SCALE = 26; // wind (-10..10) * 26 = px/s^2 horizontal force
export const MAX_SHOT_SPEED = 780;
export const MIN_SHOT_SPEED = 180;
export const MAX_HEARTS = 5;
export const FIXED_DT = 1 / 60;
export const WALL_WIDTH = 34;

export interface ArcherState {
  slot: PlayerSlot;
  name: string;
  critter: CritterId;
  x: number;
  y: number;
  hearts: number;
  expression: 'idle' | 'aim' | 'watch' | 'happy' | 'booped' | 'sweat';
  expressionTimer: number;
  bounceOffset: number;
  aimAngle: number; // radians in world space
  aimPower: number; // 0..1
  isAiming: boolean;
  emoteText: string | null;
  emoteTimer: number;
  moveFromX: number;
  moveToX: number;
  moveProgress: number;
}

export interface ArrowState {
  id: string;
  shooter: PlayerSlot;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  active: boolean;
  stuck: boolean;
  wobble: number;
  featherColor: string;
  trail: Array<{ x: number; y: number }>;
}

export interface StuckArrow {
  x: number;
  y: number;
  angle: number;
  featherColor: string;
  wobble: number;
  onWall?: boolean;
}

export interface FloatingBalloon {
  active: boolean;
  x: number;
  y: number;
  baseY: number;
  phase: number;
  radius: number;
  kind: 'heart' | 'star';
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  shape: 'circle' | 'heart' | 'star' | 'petal' | 'ring';
  rotation: number;
  vRot: number;
}

export interface FloatingBanner {
  id: number;
  x: number;
  y: number;
  text: string;
  subtext?: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface WindPetal {
  x: number;
  y: number;
  size: number;
  speedMul: number;
  phase: number;
  color: string;
  kind: 'seed' | 'petal';
}

export interface TerrainData {
  seed: number;
  heights: number[]; // sampled every 4px across WORLD_WIDTH
  step: number;
  p1X: number;
  p2X: number;
  poleX: number;
  wallX: number;
  initialWallHeight: number;
  flowers: Array<{ x: number; y: number; color: string; size: number; kind: 'daisy' | 'clover' | 'mushroom' }>;
}

export interface ShotPayload {
  shotId: string;
  shooter: PlayerSlot;
  angle: number; // radians
  power: number; // 0..1
  windAtShot: number;
  nextWind: number;
  nextP1X?: number;
  nextP2X?: number;
  nextWallHeight?: number;
  spawnBalloon?: { x: number; y: number; kind: 'heart' | 'star' } | null;
}

export interface MatchConfig {
  mode: GameMode;
  roomCode?: string;
  localSlot?: PlayerSlot; // 1 for Host, 2 for Guest in online mode
  p1Name: string;
  p2Name: string;
  p1Critter: CritterId;
  p2Critter: CritterId;
  terrainSeed: number;
  initialWind: number;
  startingTurn: PlayerSlot;
}

export type NetMessage =
  | { type: 'hello'; name: string; critter: CritterId }
  | {
      type: 'room_sync';
      p1Name: string;
      p1Critter: CritterId;
      p2Name: string;
      p2Critter: CritterId;
      terrainSeed: number;
      initialWind: number;
      selectedGame: SelectedGame;
      chaseDuration: ChaseDurationMinutes;
      chaseRounds: ChaseRoundsCount;
      started: boolean;
    }
  | {
      type: 'lobby_config';
      selectedGame: SelectedGame;
      chaseDuration: ChaseDurationMinutes;
      chaseRounds: ChaseRoundsCount;
    }
  | { type: 'critter_update'; slot: PlayerSlot; critter: CritterId; name: string }
  | {
      type: 'start_match';
      terrainSeed: number;
      initialWind: number;
      startingTurn: PlayerSlot;
      p1Critter: CritterId;
      p2Critter: CritterId;
      p1Name: string;
      p2Name: string;
    }
  | {
      type: 'start_chase';
      mazeSeed: number;
      durationMinutes: ChaseDurationMinutes;
      totalRounds: ChaseRoundsCount;
      initialRunner: PlayerSlot;
      p1Critter: CritterId;
      p2Critter: CritterId;
      p1Name: string;
      p2Name: string;
    }
  | { type: 'aim_preview'; slot: PlayerSlot; angle: number; power: number; isAiming: boolean }
  | { type: 'fire_shot'; shot: ShotPayload }
  | { type: 'chase_input'; slot: PlayerSlot; dir: Direction; usePowerUp?: boolean }
  | { type: 'chase_state'; state: ChaseSnapshot }
  | { type: 'chase_rematch_request'; slot: PlayerSlot }
  | {
      type: 'chase_rematch_start';
      mazeSeed: number;
      durationMinutes: ChaseDurationMinutes;
      totalRounds: ChaseRoundsCount;
      initialRunner: PlayerSlot;
    }
  | { type: 'emote'; slot: PlayerSlot; text: string }
  | { type: 'rematch_request'; slot: PlayerSlot }
  | { type: 'rematch_start'; terrainSeed: number; initialWind: number; startingTurn: PlayerSlot }
  | { type: 'return_to_lobby'; bySlot: PlayerSlot }
  | { type: 'ping' }
  | { type: 'pong' };

export const QUICK_EMOTES = [
  'Nice shot!',
  'So close!',
  'Whoa, wind!',
  'Good luck!',
] as const;

export function getCritterById(id: CritterId): CritterProfile {
  return CRITTERS.find((c) => c.id === id) ?? CRITTERS[0];
}
