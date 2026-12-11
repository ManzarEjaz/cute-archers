import { useCallback, useEffect, useRef, useState } from 'react';
import { GameView } from './components/GameView';
import { TitleScreen } from './components/TitleScreen';
import { ConnectionStatus, generateRoomCode, normalizeRoomCode, RoomTransport } from './game/network';
import { rollNextWind } from './game/physics';
import { CritterId, GameMode, MatchConfig, NetMessage } from './game/types';

function readRoomFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return normalizeRoomCode(params.get('room') || '');
}

function updateRoomUrlParam(code: string | null) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (code) {
    url.searchParams.set('room', code);
  } else {
    url.searchParams.delete('room');
  }
  window.history.replaceState({}, '', url.toString());
}

export default function App() {
  const initialUrlRoom = useRef(readRoomFromUrl()).current;

  const [screen, setScreen] = useState<'title' | 'game'>('title');
  const [mode, setMode] = useState<GameMode>('online');

  const [p1Name, setP1Name] = useState('Mochi');
  const [p2Name, setP2Name] = useState('Boba');
  const [p1Critter, setP1Critter] = useState<CritterId>('mochi');
  const [p2Critter, setP2Critter] = useState<CritterId>('boba');

  // Online room state
  const [onlineRole, setOnlineRole] = useState<'none' | 'host' | 'guest'>('none');
  const [roomCode, setRoomCode] = useState<string>(initialUrlRoom);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('idle');
  const [statusDetail, setStatusDetail] = useState<string>('');
  const [peerConnected, setPeerConnected] = useState(false);

  // Active match config & incoming online message stream
  const [matchConfig, setMatchConfig] = useState<MatchConfig | null>(null);
  const [incomingMessage, setIncomingMessage] = useState<NetMessage | null>(null);

  const transportRef = useRef<RoomTransport | null>(null);
  const latestStateRef = useRef({
    onlineRole,
    roomCode,
    p1Name,
    p2Name,
    p1Critter,
    p2Critter,
    screen,
    matchConfig,
  });
  latestStateRef.current = {
    onlineRole,
    roomCode,
    p1Name,
    p2Name,
    p1Critter,
    p2Critter,
    screen,
    matchConfig,
  };

  const ensureTransport = useCallback(() => {
    if (!transportRef.current) {
      transportRef.current = new RoomTransport({
        onStatus: (status, detail) => {
          setConnectionStatus(status);
          if (detail) setStatusDetail(detail);
          const isConn = status === 'connected';
          setPeerConnected(isConn);

          if (isConn) {
            const st = latestStateRef.current;
            if (st.onlineRole === 'guest') {
              transportRef.current?.send({
                type: 'hello',
                name: st.p2Name || 'Player 2',
                critter: st.p2Critter,
              });
            } else if (st.onlineRole === 'host') {
              transportRef.current?.send({
                type: 'room_sync',
                p1Name: st.p1Name || 'Player 1',
                p1Critter: st.p1Critter,
                p2Name: st.p2Name || 'Player 2',
                p2Critter: st.p2Critter,
                terrainSeed: st.matchConfig?.terrainSeed ?? Math.floor(Math.random() * 1_000_000),
                initialWind: st.matchConfig?.initialWind ?? rollNextWind(),
                started: st.screen === 'game',
              });
            }
          }
        },
        onMessage: (msg) => {
          const st = latestStateRef.current;

          if (msg.type === 'hello' && st.onlineRole === 'host') {
            setP2Name(msg.name);
            setP2Critter(msg.critter);
            transportRef.current?.send({
              type: 'room_sync',
              p1Name: st.p1Name || 'Player 1',
              p1Critter: st.p1Critter,
              p2Name: msg.name,
              p2Critter: msg.critter,
              terrainSeed: st.matchConfig?.terrainSeed ?? Math.floor(Math.random() * 1_000_000),
              initialWind: st.matchConfig?.initialWind ?? rollNextWind(),
              started: st.screen === 'game',
            });
            return;
          }

          if (msg.type === 'room_sync' && st.onlineRole === 'guest') {
            setP1Name(msg.p1Name);
            setP1Critter(msg.p1Critter);
            return;
          }

          if (msg.type === 'critter_update') {
            if (msg.slot === 1) {
              setP1Critter(msg.critter);
              setP1Name(msg.name);
            } else {
              setP2Critter(msg.critter);
              setP2Name(msg.name);
            }
            return;
          }

          if (msg.type === 'start_match') {
            setP1Name(msg.p1Name);
            setP2Name(msg.p2Name);
            setP1Critter(msg.p1Critter);
            setP2Critter(msg.p2Critter);
            setMatchConfig({
              mode: 'online',
              roomCode: st.roomCode || readRoomFromUrl(),
              localSlot: 2,
              p1Name: msg.p1Name,
              p2Name: msg.p2Name,
              p1Critter: msg.p1Critter,
              p2Critter: msg.p2Critter,
              terrainSeed: msg.terrainSeed,
              initialWind: msg.initialWind,
            });
            setScreen('game');
            return;
          }

          // Forward in-game events to GameView
          setIncomingMessage({ ...msg });
        },
      });
    }
    return transportRef.current;
  }, []);

  // Clean up transport on page unload
  useEffect(() => {
    return () => {
      transportRef.current?.cleanup();
      transportRef.current = null;
    };
  }, []);

  // Auto-join ONLY if the page initially loaded with a `?room=CODE` invite link
  const autoJoinedRef = useRef(false);
  useEffect(() => {
    if (initialUrlRoom && !autoJoinedRef.current && latestStateRef.current.onlineRole === 'none') {
      autoJoinedRef.current = true;
      setMode('online');
      setOnlineRole('guest');
      setRoomCode(initialUrlRoom);
      setP2Name('Boba');
      latestStateRef.current.onlineRole = 'guest';
      latestStateRef.current.roomCode = initialUrlRoom;
      const transport = ensureTransport();
      transport.join(initialUrlRoom);
    }
  }, [ensureTransport, initialUrlRoom]);

  const handleCreateRoom = () => {
    autoJoinedRef.current = true;
    const code = generateRoomCode();
    setRoomCode(code);
    setOnlineRole('host');
    setPeerConnected(false);
    latestStateRef.current.onlineRole = 'host';
    latestStateRef.current.roomCode = code;
    updateRoomUrlParam(null);
    const transport = ensureTransport();
    transport.host(code);
  };

  const handleJoinRoom = (code: string) => {
    autoJoinedRef.current = true;
    const clean = normalizeRoomCode(code);
    if (!clean) return;
    setRoomCode(clean);
    setOnlineRole('guest');
    setPeerConnected(false);
    latestStateRef.current.onlineRole = 'guest';
    latestStateRef.current.roomCode = clean;
    updateRoomUrlParam(clean);
    const transport = ensureTransport();
    transport.join(clean);
  };

  const handleLeaveRoom = () => {
    transportRef.current?.cleanup();
    transportRef.current = null;
    setOnlineRole('none');
    setRoomCode('');
    setPeerConnected(false);
    setConnectionStatus('idle');
    setStatusDetail('');
    updateRoomUrlParam(null);
  };

  const handleP1CritterChange = (c: CritterId) => {
    setP1Critter(c);
    if (onlineRole === 'host' && peerConnected) {
      transportRef.current?.send({ type: 'critter_update', slot: 1, critter: c, name: p1Name || 'Player 1' });
    }
  };

  const handleP2CritterChange = (c: CritterId) => {
    setP2Critter(c);
    if (onlineRole === 'guest' && peerConnected) {
      transportRef.current?.send({ type: 'critter_update', slot: 2, critter: c, name: p2Name || 'Player 2' });
    }
  };

  const handleP1NameChange = (name: string) => {
    setP1Name(name);
    if (onlineRole === 'host' && peerConnected) {
      transportRef.current?.send({ type: 'critter_update', slot: 1, critter: p1Critter, name: name || 'Player 1' });
    }
  };

  const handleP2NameChange = (name: string) => {
    setP2Name(name);
    if (onlineRole === 'guest' && peerConnected) {
      transportRef.current?.send({ type: 'critter_update', slot: 2, critter: p2Critter, name: name || 'Player 2' });
    }
  };

  const handleStartOnlineMatch = () => {
    if (onlineRole !== 'host' || !peerConnected) return;
    const terrainSeed = Math.floor(Math.random() * 1_000_000);
    const initialWind = rollNextWind();
    const safeP1 = p1Name.trim() || 'Player 1';
    const safeP2 = p2Name.trim() || 'Player 2';

    transportRef.current?.send({
      type: 'start_match',
      terrainSeed,
      initialWind,
      p1Critter,
      p2Critter,
      p1Name: safeP1,
      p2Name: safeP2,
    });

    setMatchConfig({
      mode: 'online',
      roomCode,
      localSlot: 1,
      p1Name: safeP1,
      p2Name: safeP2,
      p1Critter,
      p2Critter,
      terrainSeed,
      initialWind,
    });
    setScreen('game');
  };

  const handleStartOfflineMatch = (offlineMode: 'local' | 'bot') => {
    const botCritter: CritterId = p1Critter === 'boba' ? 'matcha' : 'boba';
    setMatchConfig({
      mode: offlineMode,
      p1Name: p1Name.trim() || 'Player 1',
      p2Name: offlineMode === 'bot' ? 'Meadow Bot' : p2Name.trim() || 'Player 2',
      p1Critter,
      p2Critter: offlineMode === 'bot' ? botCritter : p2Critter,
      terrainSeed: Math.floor(Math.random() * 1_000_000),
      initialWind: rollNextWind(),
    });
    setScreen('game');
  };

  const handleSendNetMessage = useCallback((msg: NetMessage) => {
    transportRef.current?.send(msg);
  }, []);

  const handleLeaveMatch = () => {
    setScreen('title');
    setMatchConfig(null);
    setIncomingMessage(null);
    if (mode === 'online') {
      handleLeaveRoom();
    }
  };

  if (screen === 'game' && matchConfig) {
    return (
      <GameView
        config={matchConfig}
        peerConnected={matchConfig.mode === 'online' ? peerConnected : true}
        connectionNotice={connectionStatus === 'disconnected' || connectionStatus === 'error' ? statusDetail : null}
        onSendNetMessage={handleSendNetMessage}
        incomingMessage={incomingMessage}
        onLeaveMatch={handleLeaveMatch}
      />
    );
  }

  return (
    <TitleScreen
      initialRoomCode={initialUrlRoom}
      mode={mode}
      onModeChange={setMode}
      p1Name={p1Name}
      p2Name={p2Name}
      p1Critter={p1Critter}
      p2Critter={p2Critter}
      onP1NameChange={handleP1NameChange}
      onP2NameChange={handleP2NameChange}
      onP1CritterChange={handleP1CritterChange}
      onP2CritterChange={handleP2CritterChange}
      onlineRole={onlineRole}
      roomCode={roomCode}
      connectionStatus={connectionStatus}
      statusDetail={statusDetail}
      peerConnected={peerConnected}
      onCreateRoom={handleCreateRoom}
      onJoinRoom={handleJoinRoom}
      onLeaveRoom={handleLeaveRoom}
      onStartOnlineMatch={handleStartOnlineMatch}
      onStartOfflineMatch={handleStartOfflineMatch}
    />
  );
}
