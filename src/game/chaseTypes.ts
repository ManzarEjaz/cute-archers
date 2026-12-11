import type { CritterId, GameMode, PlayerSlot } from './types';

export type SelectedGame = 'archery' | 'chase';
export type ChaseDurationMinutes = 1 | 3 | 5 | 10;
export type ChaseRoundsCount = 1 | 3 | 5 | 7;

export const MAZE_COLS = 19;
export const MAZE_ROWS = 13;
export const TILE_SIZE = 48;
export const CHASE_WORLD_W = MAZE_COLS * TILE_SIZE; // 912
export const CHASE_WORLD_H = MAZE_ROWS * TILE_SIZE; // 624

/**
 * 0 = Cream garden path (1.0x speed)
 * 1 = Blooming hedge wall (solid, jumpable with Common Hedge Jump!)
 * 2 = Soft clover grass (0.74x speed for both Runner and Catcher)
 * 3 = Sparkling garden puddle / water (0.58x speed for both Runner and Catcher)
 */
export type TileKind = 0 | 1 | 2 | 3;

export type Direction = 'up' | 'down' | 'left' | 'right' | 'none';

export type RunnerPowerUp = 'speed';
export type CommonPowerUp = 'jump';
export type CatcherPowerUp = 'can_bonk' | 'fake_fall';
export type ChasePowerUpKind = RunnerPowerUp | CommonPowerUp | CatcherPowerUp;
export type PowerUpOwnerRole = 'runner' | 'catcher' | 'common';

export interface MapPowerUp {
  id: string;
  col: number;
  row: number;
  kind: ChasePowerUpKind;
  ownerRole: PowerUpOwnerRole;
}

export interface ThrownCan {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotation: number;
  life: number;
  bouncing?: boolean;
}

export interface SpankScene {
  catcherSlot: PlayerSlot;
  runnerSlot: PlayerSlot;
  x: number;
  y: number;
  timer: number;
  duration: number;
}

export type ChaseLegPhase = 'playing' | 'spank_ending' | 'evade_ending' | 'match_over';

export interface ChasePlayerState {
  slot: PlayerSlot;
  name: string;
  critter: CritterId;
  x: number; // world px (center of player)
  y: number;
  dir: Direction;
  queuedDir: Direction;
  facing: Direction;
  isMoving: boolean;
  wins: number;
  heldPowerUp: ChasePowerUpKind | null;
  // Status effect timers (seconds)
  speedBoostTimer: number;
  bonkSitTimer: number; // Can Bonk full sitting-down stun with spinning head stars!
  slowTimer: number; // Lingering groggy slow after Can Bonk
  worryTimer: number; // Runner stops and looks back at fallen Catcher in worry!
  lookAtX: number; // World coordinate the worried Runner looks back toward
  lookAtY: number;
  fakeFallTimer: number; // Catcher's 1.0s dramatic tumble on the ground
  jumpTimer: number; // Common Hedge Jump leap arc
  jumpFromX: number;
  jumpFromY: number;
  jumpToX: number;
  jumpToY: number;
  invulnTimer: number; // Opening 0.8s whistle grace
  bubbleText: string | null;
  bubbleTimer: number;
  stepPhase: number;
}

export interface ChaseParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  shape: 'circle' | 'heart' | 'star' | 'ripple';
}

export interface ChaseBanner {
  id: number;
  x: number;
  y: number;
  text: string;
  subtext?: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface GardenMazeData {
  seed: number;
  cols: number;
  rows: number;
  tiles: TileKind[][]; // [row][col]
  tunnelRow: number; // Left/Right infinite wrap-around gate row
  tunnelCol: number; // Top/Bottom infinite wrap-around gate col
  flowerDecor: Array<{ col: number; row: number; color: string; offsetX: number; offsetY: number }>;
  p1Spawn: { col: number; row: number };
  p2Spawn: { col: number; row: number };
}

export interface ChaseMatchConfig {
  mode: GameMode;
  roomCode?: string;
  localSlot?: PlayerSlot;
  p1Name: string;
  p2Name: string;
  p1Critter: CritterId;
  p2Critter: CritterId;
  mazeSeed: number;
  durationMinutes: ChaseDurationMinutes;
  totalRounds: ChaseRoundsCount;
  initialRunner: PlayerSlot;
}

export interface ChasePlayerSnapshot {
  x: number;
  y: number;
  facing: Direction;
  isMoving: boolean;
  wins: number;
  heldPowerUp: ChasePowerUpKind | null;
  speedBoostTimer: number;
  bonkSitTimer: number;
  slowTimer: number;
  worryTimer: number;
  lookAtX: number;
  lookAtY: number;
  fakeFallTimer: number;
  jumpTimer: number;
  jumpFromX: number;
  jumpFromY: number;
  jumpToX: number;
  jumpToY: number;
  invulnTimer: number;
  bubbleText: string | null;
  bubbleTimer: number;
}

export interface ChaseSnapshot {
  seq: number;
  legIndex: number;
  currentRound: number;
  currentLegInRound: 1 | 2;
  totalRounds: ChaseRoundsCount;
  isTiebreaker: boolean;
  legPhase: ChaseLegPhase;
  spankScene: SpankScene | null;
  speedMultiplier: number;
  timeLeft: number;
  runnerSlot: PlayerSlot;
  p1: ChasePlayerSnapshot;
  p2: ChasePlayerSnapshot;
  powerUps: MapPowerUp[];
  cans: ThrownCan[];
  winner: PlayerSlot | null;
  event?: {
    id: number;
    kind:
      | 'bonk'
      | 'can_throw'
      | 'fake_fall'
      | 'jump'
      | 'speed'
      | 'pickup'
      | 'catch_spank'
      | 'evade_win'
      | 'leg_start';
    x: number;
    y: number;
    text: string;
    subtext?: string;
    color: string;
  };
}
