import { useState } from 'react';
import { Check, Clock, Copy, Footprints, Link2, Play, Sparkles, Target, Trophy, Users, Wind } from 'lucide-react';
import { ChaseDurationMinutes, ChaseRoundsCount, SelectedGame } from '../game/chaseTypes';
import { CRITTERS, CritterId, GameMode } from '../game/types';
import { ConnectionStatus, normalizeRoomCode } from '../game/network';
import { CritterAvatar } from './CritterAvatar';

interface TitleScreenProps {
  initialRoomCode: string;
  selectedGame: SelectedGame;
  onSelectGame: (game: SelectedGame) => void;
  chaseDuration: ChaseDurationMinutes;
  onChaseDurationChange: (minutes: ChaseDurationMinutes) => void;
  chaseRounds: ChaseRoundsCount;
  onChaseRoundsChange: (rounds: ChaseRoundsCount) => void;
  mode: GameMode;
  onModeChange: (mode: GameMode) => void;
  p1Name: string;
  p2Name: string;
  p1Critter: CritterId;
  p2Critter: CritterId;
  onP1NameChange: (name: string) => void;
  onP2NameChange: (name: string) => void;
  onP1CritterChange: (c: CritterId) => void;
  onP2CritterChange: (c: CritterId) => void;
  // Online room state
  onlineRole: 'none' | 'host' | 'guest';
  roomCode: string;
  connectionStatus: ConnectionStatus;
  statusDetail: string;
  peerConnected: boolean;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onStartOnlineMatch: () => void;
  onStartOfflineMatch: (mode: 'local' | 'bot') => void;
}

const DURATION_OPTIONS: ChaseDurationMinutes[] = [1, 3, 5, 10];
const ROUND_OPTIONS: ChaseRoundsCount[] = [1, 3, 5, 7];

export function TitleScreen({
  initialRoomCode,
  selectedGame,
  onSelectGame,
  chaseDuration,
  onChaseDurationChange,
  chaseRounds,
  onChaseRoundsChange,
  mode,
  onModeChange,
  p1Name,
  p2Name,
  p1Critter,
  p2Critter,
  onP1NameChange,
  onP2NameChange,
  onP1CritterChange,
  onP2CritterChange,
  onlineRole,
  roomCode,
  connectionStatus,
  statusDetail,
  peerConnected,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onStartOnlineMatch,
  onStartOfflineMatch,
}: TitleScreenProps) {
  const [joinInput, setJoinInput] = useState(initialRoomCode);
  const [copied, setCopied] = useState(false);

  const isChase = selectedGame === 'chase';
  const isGuestLocked = mode === 'online' && onlineRole === 'guest';

  const shareUrl =
    typeof window !== 'undefined' && roomCode
      ? `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomCode)}`
      : '';

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      const el = document.createElement('input');
      el.value = shareUrl;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  };

  const activeCritter = mode === 'online' && onlineRole === 'guest' ? p2Critter : p1Critter;
  const setActiveCritter = mode === 'online' && onlineRole === 'guest' ? onP2CritterChange : onP1CritterChange;
  const activeName = mode === 'online' && onlineRole === 'guest' ? p2Name : p1Name;
  const setActiveName = mode === 'online' && onlineRole === 'guest' ? onP2NameChange : onP1NameChange;

  const roleNoun = isChase ? 'Critter' : 'Archer';

  return (
    <div
      className={`min-h-screen w-full flex flex-col transition-colors duration-300 ${
        isChase
          ? 'bg-gradient-to-b from-[#E5F6E7] via-[#F7FBF6] to-[#EFF7EE]'
          : 'bg-gradient-to-b from-[#E6F4FF] via-[#F7FBF8] to-[#EFF8F1]'
      }`}
    >
      {/* Clean header with tactile Game Switcher Slider */}
      <header className="w-full max-w-6xl mx-auto px-5 sm:px-6 py-4 sm:py-5 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 shrink-0">
          <svg width="28" height="28" viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <circle
              cx="16"
              cy="16"
              r="14"
              fill="#FFF8F0"
              stroke={isChase ? '#4A9E6F' : '#E86A82'}
              strokeWidth="2.4"
            />
            <path
              d="M16 23 C16 23 8.5 18 8.5 12.8 C8.5 10 10.7 8.2 13.1 9.1 C14.5 9.6 15.5 10.9 16 11.8 C16.5 10.9 17.5 9.6 18.9 9.1 C21.3 8.2 23.5 10 23.5 12.8 C23.5 18 16 23 16 23Z"
              fill={isChase ? '#4A9E6F' : '#E86A82'}
            />
          </svg>
          <span
            className="text-xl font-bold tracking-tight text-[#3A2E2A] whitespace-nowrap"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Puffbow Meadow
          </span>
        </div>

        {/* Tactile Game Switcher Slider */}
        <div className="flex flex-col items-center sm:items-end gap-1">
          <div
            role="group"
            aria-label="Switch game"
            className={`relative grid grid-cols-2 p-1 rounded-full border border-[#DFD5CA] bg-[#F2EBE2] w-[308px] sm:w-[324px] select-none shadow-inner ${
              isGuestLocked ? 'opacity-80' : ''
            }`}
          >
            {/* Sliding pill thumb */}
            <div
              aria-hidden="true"
              className={`absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-full shadow-sm transition-transform duration-300 ease-out ${
                isChase
                  ? 'translate-x-full bg-[#4A9E6F]'
                  : 'translate-x-0 bg-[#E86A82]'
              }`}
            />
            <button
              type="button"
              disabled={isGuestLocked}
              aria-pressed={!isChase}
              onClick={() => onSelectGame('archery')}
              className={`relative z-10 flex items-center justify-center gap-1.5 py-2 px-3 rounded-full text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                !isChase ? 'text-white' : 'text-[#5E4F48] hover:text-[#3A2E2A]'
              } ${isGuestLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
            >
              <Target className="w-3.5 h-3.5 shrink-0" />
              <span>Wind Archery</span>
            </button>
            <button
              type="button"
              disabled={isGuestLocked}
              aria-pressed={isChase}
              onClick={() => onSelectGame('chase')}
              className={`relative z-10 flex items-center justify-center gap-1.5 py-2 px-3 rounded-full text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                isChase ? 'text-white' : 'text-[#5E4F48] hover:text-[#3A2E2A]'
              } ${isGuestLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
            >
              <Footprints className="w-3.5 h-3.5 shrink-0" />
              <span>Garden Chase</span>
            </button>
          </div>
          {isGuestLocked && (
            <span className="text-[11px] font-medium text-[#6B5B53]">
              Host picks the game &amp; timer
            </span>
          )}
        </div>
      </header>

      {/* Main 2-column balanced lobby */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-5 sm:px-6 pb-10 pt-2 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left: Storybook hero & visual rules */}
        <section className="lg:col-span-6 space-y-6">
          {isChase ? (
            <>
              <div className="space-y-3">
                <h1
                  className="text-4xl sm:text-5xl font-bold leading-[1.08] tracking-tight text-[#3A2E2A] text-balance"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Cozy tag in a blooming garden maze.
                </h1>
                <p className="text-base text-[#5E4F48] max-w-lg leading-relaxed">
                  Sprint through a freshly generated hedge maze on phone or computer. Catch the
                  runner before time runs out for a playful spanking win, or evade until 0:00 across
                  a Best-of-{chaseRounds} series where both players take turns as Catcher.
                </p>
              </div>

              {/* Illustrated garden maze miniature banner */}
              <div className="relative overflow-hidden rounded-2xl bg-gradient-to-b from-[#E3F5E4] via-[#F2FBF2] to-[#FAF3E3] border border-[#CFE4D1] p-5">
                <div className="flex items-end justify-between px-3 pt-4 pb-2 relative z-10">
                  <div className="flex flex-col items-center gap-1.5">
                    <CritterAvatar critter={p1Critter} size={74} />
                    <span className="text-sm font-semibold text-[#3A2E2A] truncate max-w-[110px]">
                      {p1Name || 'Player 1'}
                    </span>
                  </div>

                  <div className="flex flex-col items-center pb-4 text-center">
                    <Sparkles className="w-6 h-6 text-[#4A9E6F] mb-1" />
                    <span className="text-xs font-mono font-semibold text-[#367E57] tabular-nums">
                      Best of {chaseRounds} · {chaseDuration}m / game
                    </span>
                    <span className="text-xs text-[#6B5B53] mt-0.5">
                      Swipe / D-pad on phone · WASD / Arrows on PC
                    </span>
                  </div>

                  <div className="flex flex-col items-center gap-1.5">
                    <CritterAvatar critter={p2Critter} size={74} className="-scale-x-100" />
                    <span className="text-sm font-semibold text-[#3A2E2A] truncate max-w-[110px]">
                      {mode === 'bot' ? 'Garden Bot' : p2Name || 'Player 2'}
                    </span>
                  </div>
                </div>
                {/* Decorative garden hedge + puddle strip */}
                <div className="h-5 -mx-5 -mb-5 mt-1 bg-[#5FB374] border-t-2 border-[#8AD69B] rounded-t-[35%] flex items-center justify-center gap-6">
                  <span className="w-10 h-2 rounded-full bg-[#7EC8E3]/80" />
                  <span className="w-12 h-2 rounded-full bg-[#92D883]/85" />
                  <span className="w-8 h-2 rounded-full bg-[#7EC8E3]/80" />
                </div>
              </div>

              {/* Crisp 3-point Garden Chase breakdown */}
              <div className="grid grid-cols-3 gap-4 pt-1 text-sm">
                <div>
                  <p className="font-semibold text-[#3A2E2A]">Mixed Power-Ups</p>
                  <p className="text-[#6B5B53] mt-0.5 leading-snug">
                    Hedge Jump is shared by both; rival tokens glow in a lighter shade.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-[#3A2E2A]">4 Gates &amp; Ramp-Up</p>
                  <p className="text-[#6B5B53] mt-0.5 leading-snug">
                    Warp top, bottom, or sides as both critters get faster over time.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-[#3A2E2A]">2 Games / Round</p>
                  <p className="text-[#6B5B53] mt-0.5 leading-snug">
                    Both take a turn as Catcher—catch to spank or evade till 0:00!
                  </p>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-3">
                <h1
                  className="text-4xl sm:text-5xl font-bold leading-[1.08] tracking-tight text-[#3A2E2A] text-balance"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Cozy archery on a breezy hillside.
                </h1>
                <p className="text-base text-[#5E4F48] max-w-lg leading-relaxed">
                  Pull back your wooden bow, read the drifting dandelion breeze, and boop your friend with soft
                  heart-tipped suction arrows. First archer to pop all 5 heart balloons wins the flower crown.
                </p>
              </div>

              {/* Illustrated meadow miniature banner */}
              <div className="relative overflow-hidden rounded-2xl bg-gradient-to-b from-[#D7EEFF] via-[#F2F9FF] to-[#FFF7EC] border border-[#DCE8DF] p-5">
                <div className="flex items-end justify-between px-3 pt-4 pb-2 relative z-10">
                  <div className="flex flex-col items-center gap-1.5">
                    <CritterAvatar critter={p1Critter} size={74} />
                    <span className="text-sm font-semibold text-[#3A2E2A] truncate max-w-[110px]">
                      {p1Name || 'Player 1'}
                    </span>
                  </div>

                  <div className="flex flex-col items-center pb-5 text-center">
                    <Wind className="w-6 h-6 text-[#4A9E6F] mb-1" />
                    <span className="text-xs font-mono font-semibold text-[#4A9E6F] tabular-nums">
                      Live Wind Physics
                    </span>
                    <span className="text-xs text-[#6B5B53] mt-0.5">Drag back &amp; release to shoot</span>
                  </div>

                  <div className="flex flex-col items-center gap-1.5">
                    <CritterAvatar critter={p2Critter} size={74} className="-scale-x-100" />
                    <span className="text-sm font-semibold text-[#3A2E2A] truncate max-w-[110px]">
                      {mode === 'bot' ? 'Meadow Bot' : p2Name || 'Player 2'}
                    </span>
                  </div>
                </div>
                {/* Decorative grass hill edge */}
                <div className="h-5 -mx-5 -mb-5 mt-1 bg-[#72C388] border-t-2 border-[#94DF9F] rounded-t-[40%]" />
              </div>

              {/* Crisp 3-point Archery breakdown */}
              <div className="grid grid-cols-3 gap-4 pt-1 text-sm">
                <div>
                  <p className="font-semibold text-[#3A2E2A]">Real Wind Drift</p>
                  <p className="text-[#6B5B53] mt-0.5 leading-snug">
                    Watch the pinwheel, clouds, and petals shift every round.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-[#3A2E2A]">Head Boop = 2x</p>
                  <p className="text-[#6B5B53] mt-0.5 leading-snug">
                    Bonk their plushie cap for double hearts &amp; dizzy stars.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-[#3A2E2A]">Bonus Balloons</p>
                  <p className="text-[#6B5B53] mt-0.5 leading-snug">
                    Pop drifting heart balloons mid-air to recover +1 heart.
                  </p>
                </div>
              </div>
            </>
          )}
        </section>

        {/* Right: Mode Selector, Timer (for Chase), Critter Picker & Room Controls */}
        <section className="lg:col-span-6 bg-[#FFFDFA] rounded-2xl border border-[#E5DDD4] p-6 sm:p-7 space-y-5 shadow-[0_8px_30px_rgba(74,56,50,0.06)]">
          {/* Segmented Mode Switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#F3ECE4] rounded-xl" role="tablist" aria-label="Game mode">
            {(
              [
                { id: 'online', label: 'Online Room' },
                { id: 'local', label: isChase ? 'Local 2P' : 'Pass & Play' },
                { id: 'bot', label: 'vs Cute Bot' },
              ] as const
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    if (onlineRole !== 'none' && tab.id !== 'online') {
                      onLeaveRoom();
                    }
                    onModeChange(tab.id);
                  }}
                  className={`py-2.5 px-3 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#FFFDFA] text-[#3A2E2A] shadow-sm'
                      : 'text-[#6B5B53] hover:text-[#3A2E2A]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Host-Adjustable Time Limit (1, 3, 5, 10m) & Best-of-1/3/5/7 Rounds */}
          {isChase && (
            <div className="space-y-2 py-3 px-3.5 rounded-xl bg-[#F4FAF4] border border-[#D8EBD9]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#2E5B40] whitespace-nowrap">
                  <Clock className="w-4 h-4 text-[#4A9E6F] shrink-0" />
                  <span>Time / Game</span>
                </div>
                <div className="grid grid-cols-4 gap-1 bg-[#E5F2E6] p-1 rounded-lg">
                  {DURATION_OPTIONS.map((mins) => {
                    const selected = chaseDuration === mins;
                    return (
                      <button
                        key={mins}
                        type="button"
                        disabled={isGuestLocked}
                        onClick={() => onChaseDurationChange(mins)}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-semibold tabular-nums transition-colors whitespace-nowrap ${
                          selected
                            ? 'bg-[#4A9E6F] text-white shadow-sm'
                            : 'text-[#3F6B50] hover:text-[#21422E]'
                        } ${isGuestLocked ? 'cursor-not-allowed opacity-85' : 'cursor-pointer'}`}
                      >
                        {mins}m
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#2E5B40] whitespace-nowrap">
                  <Trophy className="w-4 h-4 text-[#E59A3C] shrink-0" />
                  <span>Best of</span>
                  <span className="text-[11px] font-normal text-[#567D65] hidden sm:inline">
                    (2 games/rd)
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1 bg-[#E5F2E6] p-1 rounded-lg">
                  {ROUND_OPTIONS.map((rds) => {
                    const selected = chaseRounds === rds;
                    return (
                      <button
                        key={rds}
                        type="button"
                        disabled={isGuestLocked}
                        onClick={() => onChaseRoundsChange(rds)}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-semibold tabular-nums transition-colors whitespace-nowrap ${
                          selected
                            ? 'bg-[#4A9E6F] text-white shadow-sm'
                            : 'text-[#3F6B50] hover:text-[#21422E]'
                        } ${isGuestLocked ? 'cursor-not-allowed opacity-85' : 'cursor-pointer'}`}
                      >
                        {rds} {rds === 1 ? 'Rd' : 'Rds'}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Critter Picker & Name */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <label htmlFor="player-name" className="text-sm font-semibold text-[#3A2E2A]">
                {mode === 'local'
                  ? `Player 1 ${roleNoun}`
                  : mode === 'online' && onlineRole === 'guest'
                    ? `Your ${roleNoun} (Player 2)`
                    : `Choose Your ${roleNoun}`}
              </label>
              <input
                id="player-name"
                type="text"
                maxLength={14}
                value={activeName}
                onChange={(e) => setActiveName(e.target.value)}
                placeholder="Your name"
                className="w-36 px-3 py-1.5 text-sm rounded-lg border border-[#DDD3C7] bg-white text-[#3A2E2A] focus:outline-none focus:border-[#E86A82]"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {CRITTERS.map((c) => {
                const selected = activeCritter === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setActiveCritter(c.id)}
                    className={`flex flex-col items-center p-2.5 rounded-xl border transition-all cursor-pointer ${
                      selected
                        ? isChase
                          ? 'border-[#4A9E6F] bg-[#EEF9F1] ring-2 ring-[#4A9E6F]/25'
                          : 'border-[#E86A82] bg-[#FFF2F5] ring-2 ring-[#E86A82]/25'
                        : 'border-[#E8E0D7] bg-white hover:border-[#D3C6B8]'
                    }`}
                  >
                    <CritterAvatar critter={c.id} size={48} />
                    <span className="mt-1.5 text-xs font-semibold text-[#3A2E2A] whitespace-nowrap">
                      {c.name}
                    </span>
                    <span className="text-[11px] text-[#7A6A62] whitespace-nowrap">{c.species}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Local Mode: Player 2 selector */}
          {mode === 'local' && (
            <div className="space-y-3 pt-2 border-t border-[#EFE7DE]">
              <div className="flex items-center justify-between gap-4">
                <label htmlFor="p2-name" className="text-sm font-semibold text-[#3A2E2A]">
                  Player 2 {roleNoun}
                </label>
                <input
                  id="p2-name"
                  type="text"
                  maxLength={14}
                  value={p2Name}
                  onChange={(e) => onP2NameChange(e.target.value)}
                  placeholder="Friend's name"
                  className="w-36 px-3 py-1.5 text-sm rounded-lg border border-[#DDD3C7] bg-white text-[#3A2E2A] focus:outline-none focus:border-[#4A9E6F]"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                {CRITTERS.map((c) => {
                  const selected = p2Critter === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onP2CritterChange(c.id)}
                      className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                        selected
                          ? 'border-[#4A9E6F] bg-[#EEF8F2] text-[#2F6D4B]'
                          : 'border-[#E8E0D7] bg-white text-[#5E4F48] hover:border-[#D3C6B8]'
                      }`}
                    >
                      <CritterAvatar critter={c.id} size={24} />
                      <span>{c.name}</span>
                    </button>
                  );
                })}
              </div>
              {isChase && (
                <p className="text-xs text-[#6B5B53]">
                  Desktop keyboard: P1 uses WASD + Space · P2 uses Arrow Keys + Enter.
                </p>
              )}
            </div>
          )}

          {/* Mode Action Area */}
          <div className="pt-2 border-t border-[#EFE7DE]">
            {mode === 'online' ? (
              onlineRole === 'none' ? (
                <div className="space-y-4">
                  <button
                    type="button"
                    onClick={onCreateRoom}
                    className={`w-full py-3.5 px-5 rounded-xl active:scale-[0.99] text-white font-semibold text-base flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer whitespace-nowrap ${
                      isChase
                        ? 'bg-[#4A9E6F] hover:bg-[#3E8A60]'
                        : 'bg-[#E86A82] hover:bg-[#D95972]'
                    }`}
                  >
                    <Link2 className="w-4 h-4" />
                    <span>Create Shareable Room</span>
                  </button>

                  <div className="flex items-center gap-3 text-xs text-[#8C7B72]">
                    <div className="h-px flex-1 bg-[#EAE2D9]" />
                    <span>or join a friend&apos;s room</span>
                    <div className="h-px flex-1 bg-[#EAE2D9]" />
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = normalizeRoomCode(joinInput);
                      if (clean) onJoinRoom(clean);
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={joinInput}
                      onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                      placeholder="Enter room code (e.g. MOCHI-42)"
                      aria-label="Room code"
                      className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-[#DDD3C7] bg-white font-mono text-sm text-[#3A2E2A] placeholder:font-sans placeholder:text-[#9C8D85] focus:outline-none focus:border-[#4A9E6F]"
                    />
                    <button
                      type="submit"
                      disabled={!normalizeRoomCode(joinInput)}
                      className="px-5 py-2.5 rounded-xl bg-[#4A9E6F] hover:bg-[#3E8A60] disabled:opacity-45 text-white font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Join Room
                    </button>
                  </form>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Room code & link box */}
                  <div className="flex flex-wrap items-center justify-between gap-3 py-3 px-4 rounded-xl bg-[#F6F1EA]">
                    <div>
                      <p className="text-xs text-[#7A6A62]">Room Code</p>
                      <p className="font-mono text-lg font-semibold text-[#3A2E2A] tracking-wide">
                        {roomCode}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="px-4 py-2 rounded-lg bg-[#3A2E2A] hover:bg-[#2A211E] text-white text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copied ? <Check className="w-4 h-4 text-[#8CE0AC]" /> : <Copy className="w-4 h-4" />}
                      <span>{copied ? 'Link Copied' : 'Copy Invite Link'}</span>
                    </button>
                  </div>

                  {/* Connection state feedback */}
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span
                      className={`font-medium ${
                        connectionStatus === 'error' || connectionStatus === 'disconnected'
                          ? 'text-[#C84B63]'
                          : peerConnected
                            ? 'text-[#368258]'
                            : 'text-[#6B5B53]'
                      }`}
                    >
                      {statusDetail}
                    </span>
                    <div className="flex items-center gap-3 shrink-0">
                      {onlineRole === 'guest' &&
                        (connectionStatus === 'error' || connectionStatus === 'disconnected') && (
                          <button
                            type="button"
                            onClick={() => onJoinRoom(roomCode)}
                            className="px-3 py-1 rounded-lg bg-[#4A9E6F] hover:bg-[#3E8A60] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Retry
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={onLeaveRoom}
                        className="text-xs font-semibold text-[#7A6A62] hover:text-[#3A2E2A] underline underline-offset-2 cursor-pointer whitespace-nowrap"
                      >
                        Leave Room
                      </button>
                    </div>
                  </div>

                  {/* Start button for host once friend joins */}
                  {onlineRole === 'host' ? (
                    <button
                      type="button"
                      disabled={!peerConnected}
                      onClick={onStartOnlineMatch}
                      className={`w-full py-3.5 px-5 rounded-xl disabled:bg-[#E7CFD4] disabled:text-[#9D858B] text-white font-semibold text-base flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                        isChase
                          ? 'bg-[#4A9E6F] hover:bg-[#3E8A60]'
                          : 'bg-[#E86A82] hover:bg-[#D95972]'
                      }`}
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>
                        {peerConnected
                          ? isChase
                            ? `Start Garden Chase (${chaseDuration}m)`
                            : 'Start Online Archery'
                          : 'Waiting for Player 2...'}
                      </span>
                    </button>
                  ) : (
                    <div className="py-3 px-4 rounded-xl bg-[#EEF8F2] text-sm font-medium text-[#2F6D4B] text-center">
                      {peerConnected
                        ? `Connected with ${p1Name}! Waiting for host to start ${
                            isChase ? `Garden Chase (${chaseDuration}m)` : 'Wind Archery'
                          }...`
                        : 'Connecting to your friend’s meadow...'}
                    </div>
                  )}
                </div>
              )
            ) : (
              <button
                type="button"
                onClick={() => onStartOfflineMatch(mode)}
                className={`w-full py-3.5 px-5 rounded-xl active:scale-[0.99] text-white font-semibold text-base flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer whitespace-nowrap ${
                  isChase
                    ? 'bg-[#4A9E6F] hover:bg-[#3E8A60]'
                    : 'bg-[#E86A82] hover:bg-[#D95972]'
                }`}
              >
                {mode === 'local' ? <Users className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                <span>
                  {mode === 'local'
                    ? isChase
                      ? `Start 2P Garden Chase (${chaseDuration}m)`
                      : 'Start 2-Player Local Match'
                    : isChase
                      ? `Practice Garden Chase (${chaseDuration}m)`
                      : 'Start Practice vs Bot'}
                </span>
              </button>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

