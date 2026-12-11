import { MqttWssClient } from './mqttWss';
import type { NetMessage } from './types';

export type ConnectionStatus = 'idle' | 'hosting' | 'connecting' | 'connected' | 'disconnected' | 'error';

const ROOM_WORDS = [
  'MOCHI',
  'DAISY',
  'PEACH',
  'CLOVER',
  'HONEY',
  'BERRY',
  'MAPLE',
  'YUZU',
  'BOBA',
  'SUNNY',
  'TULIP',
  'CLOUD',
];

/**
 * Multiple independent public WSS MQTT relays for zero-server Vercel deployment.
 * Includes standard HTTPS port 443 (firewall-friendly) plus EMQX & HiveMQ backups.
 * Messages are deduplicated by msgId so whichever relay delivers first wins.
 */
const RELAY_ENDPOINTS = [
  'wss://mqtt.eclipseprojects.io:443/mqtt',
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

export function generateRoomCode(): string {
  const word = ROOM_WORDS[Math.floor(Math.random() * ROOM_WORDS.length)];
  const num = Math.floor(10 + Math.random() * 89);
  return `${word}-${num}`;
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 14);
}

interface WireEnvelope {
  _pb: 2;
  msgId: string;
  senderId: string;
  role: 'host' | 'guest';
  kind: 'host_ready' | 'join_request' | 'join_accept' | 'heartbeat' | 'leave' | 'app';
  payload?: NetMessage;
}

interface RoomTransportCallbacks {
  onStatus: (status: ConnectionStatus, detail?: string) => void;
  onMessage: (msg: NetMessage) => void;
}

function makeShortId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = (Date.now() % 100000).toString(36);
  return `${prefix}_${rand}${ts}`.slice(0, 21);
}

/**
 * Ultra-lightweight zero-server cross-device room transport for Vercel static hosting.
 * Combines:
 *  1) Multi-broker WSS MQTT relays (works across 4G/5G, home Wi-Fi, strict NATs, Port 443)
 *  2) BroadcastChannel bridge (instant <1ms sync between two tabs on the same browser)
 */
export class RoomTransport {
  private relays: MqttWssClient[] = [];
  private bc: BroadcastChannel | null = null;
  private role: 'host' | 'guest' = 'host';
  private roomCode = '';
  private clientId = '';
  private peerClientId: string | null = null;
  private callbacks: RoomTransportCallbacks;
  private destroyed = false;
  private connected = false;
  private readyRelayCount = 0;

  private seenMsgIds: Set<string> = new Set();
  private seenOrder: string[] = [];
  private msgSeq = 0;

  private loopTimer: number | null = null;
  private connectTimeout: number | null = null;
  private lastPeerSeenAt = 0;

  private visibilityHandler: (() => void) | null = null;
  private unloadHandler: (() => void) | null = null;

  constructor(callbacks: RoomTransportCallbacks) {
    this.callbacks = callbacks;
  }

  public host(roomCode: string): void {
    this.cleanup();
    this.destroyed = false;
    this.role = 'host';
    this.roomCode = normalizeRoomCode(roomCode);
    this.clientId = makeShortId('pbh');
    this.callbacks.onStatus('hosting', 'Opening meadow room...');

    this.attachBrowserLifecycle();
    this.setupBroadcastChannel();
    this.setupRelays();

    // Host announces availability every 2s while waiting, and heartbeats every 4s once connected
    let tick = 0;
    this.loopTimer = window.setInterval(() => {
      if (this.destroyed) return;
      tick += 1;
      if (!this.connected) {
        this.broadcastEnvelope('host_ready');
      } else {
        if (tick % 2 === 0) {
          this.broadcastEnvelope('heartbeat');
        }
        this.checkPeerLiveness();
      }
    }, 2000);
  }

  public join(roomCode: string): void {
    this.cleanup();
    this.destroyed = false;
    this.role = 'guest';
    this.roomCode = normalizeRoomCode(roomCode);
    this.clientId = makeShortId('pbg');
    this.callbacks.onStatus('connecting', `Looking for room ${this.roomCode}...`);

    this.attachBrowserLifecycle();
    this.setupBroadcastChannel();
    this.setupRelays();

    // Send immediate join request on BroadcastChannel (if same browser)
    this.broadcastEnvelope('join_request');

    // Keep retrying join_request every 1.2s until host accepts (resilient if host switched apps)
    let tick = 0;
    this.loopTimer = window.setInterval(() => {
      if (this.destroyed) return;
      tick += 1;
      if (!this.connected) {
        this.broadcastEnvelope('join_request');
      } else {
        if (tick % 3 === 0) {
          this.broadcastEnvelope('heartbeat');
        }
        this.checkPeerLiveness();
      }
    }, 1200);

    // Generous 24s timeout before showing Retry prompt
    this.connectTimeout = window.setTimeout(() => {
      if (!this.destroyed && !this.connected) {
        if (this.readyRelayCount === 0) {
          this.callbacks.onStatus(
            'error',
            'Could not reach the online relay. Check your internet connection and tap Retry.'
          );
        } else {
          this.callbacks.onStatus(
            'error',
            `Room ${this.roomCode} wasn't found yet. Make sure the host has the room screen open, then tap Retry.`
          );
        }
      }
    }, 24000);
  }

  private setupRelays(): void {
    const topic = `puffbow-meadow/v2/rooms/${this.roomCode}`;
    this.readyRelayCount = 0;

    RELAY_ENDPOINTS.forEach((url, idx) => {
      const relayClientId = `${this.clientId}_${idx}`;
      const client = new MqttWssClient(url, topic, relayClientId, {
        onReady: () => {
          if (this.destroyed) return;
          this.readyRelayCount += 1;
          if (!this.connected) {
            if (this.role === 'host') {
              this.callbacks.onStatus('hosting', 'Room is live! Share the link with Player 2.');
              this.broadcastEnvelope('host_ready');
            } else {
              this.callbacks.onStatus('connecting', `Connecting to room ${this.roomCode}...`);
              this.broadcastEnvelope('join_request');
            }
          }
        },
        onMessage: (_topic, raw) => {
          if (this.destroyed) return;
          try {
            const parsed = JSON.parse(raw) as WireEnvelope;
            this.handleEnvelope(parsed);
          } catch {
            // ignore non-JSON traffic
          }
        },
        onClose: () => {
          if (this.destroyed) return;
          this.readyRelayCount = Math.max(0, this.readyRelayCount - 1);
        },
      });
      this.relays.push(client);
      client.connect();
    });
  }

  private setupBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    const bc = new BroadcastChannel(`puffbow-v2-bc-${this.roomCode}`);
    this.bc = bc;
    bc.onmessage = (ev) => {
      if (this.destroyed) return;
      const envelope = ev.data as WireEnvelope | null;
      if (envelope && envelope._pb === 2) {
        this.handleEnvelope(envelope);
      }
    };
  }

  private handleEnvelope(env: WireEnvelope): void {
    if (!env || env._pb !== 2) return;
    if (env.senderId === this.clientId) return; // Ignore own echo
    if (env.role === this.role) return; // Ignore same-role chatter

    // Deduplicate messages delivered across multiple relays + BroadcastChannel
    if (this.seenMsgIds.has(env.msgId)) return;
    this.seenMsgIds.add(env.msgId);
    this.seenOrder.push(env.msgId);
    if (this.seenOrder.length > 300) {
      const oldest = this.seenOrder.shift();
      if (oldest) this.seenMsgIds.delete(oldest);
    }

    // If we already locked onto a peer, ignore stray third-party senders unless reconnecting
    if (this.connected && this.peerClientId && env.senderId !== this.peerClientId) {
      return;
    }

    if (env.kind === 'leave') {
      if (this.connected && env.senderId === this.peerClientId) {
        this.connected = false;
        this.peerClientId = null;
        this.callbacks.onStatus('disconnected', 'The other player left the room.');
      }
      return;
    }

    if (this.role === 'host') {
      if (env.kind === 'join_request') {
        this.peerClientId = env.senderId;
        this.lastPeerSeenAt = Date.now();
        this.broadcastEnvelope('join_accept');
        if (!this.connected) {
          this.connected = true;
          this.clearConnectTimeout();
          this.callbacks.onStatus('connected', 'Friend connected!');
        }
        return;
      }
    } else {
      // Guest
      if (env.kind === 'host_ready' && !this.connected) {
        this.broadcastEnvelope('join_request');
        return;
      }
      if (env.kind === 'join_accept') {
        this.peerClientId = env.senderId;
        this.lastPeerSeenAt = Date.now();
        if (!this.connected) {
          this.connected = true;
          this.clearConnectTimeout();
          this.callbacks.onStatus('connected', 'Connected to host!');
        }
        return;
      }
    }

    if (env.kind === 'heartbeat') {
      if (this.connected) {
        this.lastPeerSeenAt = Date.now();
      }
      return;
    }

    if (env.kind === 'app' && env.payload) {
      this.lastPeerSeenAt = Date.now();
      if (!this.connected) {
        this.peerClientId = env.senderId;
        this.connected = true;
        this.clearConnectTimeout();
        this.callbacks.onStatus('connected', 'Connected!');
      }
      this.callbacks.onMessage(env.payload);
    }
  }

  private broadcastEnvelope(kind: WireEnvelope['kind'], payload?: NetMessage): void {
    if (this.destroyed) return;
    this.msgSeq += 1;
    const envelope: WireEnvelope = {
      _pb: 2,
      msgId: `${this.clientId}-${this.msgSeq}`,
      senderId: this.clientId,
      role: this.role,
      kind,
      payload,
    };

    if (this.bc) {
      try {
        this.bc.postMessage(envelope);
      } catch {
        // ignore
      }
    }

    const serialized = JSON.stringify(envelope);
    for (const relay of this.relays) {
      if (relay.isReady()) {
        relay.publish(serialized);
      }
    }
  }

  private checkPeerLiveness(): void {
    if (!this.connected || this.lastPeerSeenAt === 0) return;
    // Allow 20 seconds of tolerance for mobile app-switching before marking disconnected
    if (Date.now() - this.lastPeerSeenAt > 20000) {
      this.connected = false;
      this.peerClientId = null;
      this.callbacks.onStatus('disconnected', 'Connection timed out. Your friend may have left.');
    }
  }

  private attachBrowserLifecycle(): void {
    this.visibilityHandler = () => {
      if (this.destroyed) return;
      if (document.visibilityState === 'visible') {
        for (const relay of this.relays) {
          relay.ensureConnected();
        }
        if (this.connected) {
          this.broadcastEnvelope('heartbeat');
        } else if (this.role === 'host') {
          this.broadcastEnvelope('host_ready');
        } else {
          this.broadcastEnvelope('join_request');
        }
      }
    };

    this.unloadHandler = () => {
      if (this.connected) {
        this.broadcastEnvelope('leave');
      }
    };

    document.addEventListener('visibilitychange', this.visibilityHandler);
    window.addEventListener('online', this.visibilityHandler);
    window.addEventListener('beforeunload', this.unloadHandler);
  }

  public send(msg: NetMessage): void {
    if (this.destroyed) return;
    this.broadcastEnvelope('app', msg);
  }

  public isConnected(): boolean {
    return this.connected;
  }

  private clearConnectTimeout(): void {
    if (this.connectTimeout !== null) {
      window.clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }
  }

  public cleanup(): void {
    if (!this.destroyed && this.connected) {
      this.broadcastEnvelope('leave');
    }
    this.destroyed = true;
    this.connected = false;
    this.peerClientId = null;
    this.readyRelayCount = 0;
    this.lastPeerSeenAt = 0;
    this.seenMsgIds.clear();
    this.seenOrder = [];

    this.clearConnectTimeout();
    if (this.loopTimer !== null) {
      window.clearInterval(this.loopTimer);
      this.loopTimer = null;
    }

    if (this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      window.removeEventListener('online', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.unloadHandler) {
      window.removeEventListener('beforeunload', this.unloadHandler);
      this.unloadHandler = null;
    }

    for (const relay of this.relays) {
      relay.close();
    }
    this.relays = [];

    if (this.bc) {
      try {
        this.bc.close();
      } catch {
        // ignore
      }
      this.bc = null;
    }
  }
}
