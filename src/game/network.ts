import Peer, { DataConnection } from 'peerjs';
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

function peerIdForRoom(code: string): string {
  return `puffbow-meadow-v1-${code.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
}

interface RoomTransportCallbacks {
  onStatus: (status: ConnectionStatus, detail?: string) => void;
  onMessage: (msg: NetMessage) => void;
}

/**
 * Lightweight zero-server P2P transport for Vercel static hosting.
 * Uses PeerJS (WebRTC DataChannels) for cross-device / internet multiplayer,
 * plus an automatic BroadcastChannel bridge for instant same-browser two-tab play.
 */
export class RoomTransport {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private bc: BroadcastChannel | null = null;
  private role: 'host' | 'guest' = 'host';
  private roomCode = '';
  private callbacks: RoomTransportCallbacks;
  private connectedVia: 'none' | 'webrtc' | 'broadcast' = 'none';
  private destroyed = false;
  private connectTimeout: number | null = null;

  constructor(callbacks: RoomTransportCallbacks) {
    this.callbacks = callbacks;
  }

  public host(roomCode: string): void {
    this.cleanup();
    this.destroyed = false;
    this.role = 'host';
    this.roomCode = normalizeRoomCode(roomCode);
    this.callbacks.onStatus('hosting', 'Waiting for a friend to join...');

    // 1) Same-browser tab bridge (instant local testing or 2-tab play)
    this.setupBroadcastChannel();

    // 2) Cross-device WebRTC signaling via PeerJS
    const hostPeerId = peerIdForRoom(this.roomCode);
    try {
      const peer = new Peer(hostPeerId, { debug: 0 });
      this.peer = peer;

      peer.on('open', () => {
        if (this.destroyed) return;
        if (this.connectedVia === 'none') {
          this.callbacks.onStatus('hosting', 'Room is open! Share the link with Player 2.');
        }
      });

      peer.on('connection', (incomingConn) => {
        if (this.destroyed) return;
        if (this.conn && this.conn.open) {
          incomingConn.close();
          return;
        }
        this.attachDataConnection(incomingConn);
      });

      peer.on('error', (err) => {
        if (this.destroyed) return;
        // If BroadcastChannel already connected, stay connected silently
        if (this.connectedVia === 'broadcast') return;
        if (err.type === 'unavailable-id') {
          this.callbacks.onStatus('error', 'That room code is already in use. Try creating a fresh room.');
        } else {
          // Keep hosting via BroadcastChannel even if signaling server hiccups
          this.callbacks.onStatus('hosting', 'Room open (local tab sync active; retrying cloud relay).');
        }
      });
    } catch {
      this.callbacks.onStatus('hosting', 'Room open on this browser.');
    }
  }

  public join(roomCode: string): void {
    this.cleanup();
    this.destroyed = false;
    this.role = 'guest';
    this.roomCode = normalizeRoomCode(roomCode);
    this.callbacks.onStatus('connecting', `Joining room ${this.roomCode}...`);

    // 1) Try same-browser BroadcastChannel first (instant <10ms if host is in another tab)
    this.setupBroadcastChannel();
    if (this.bc) {
      this.bc.postMessage({ sender: 'guest', system: 'bc_join' });
    }

    // 2) Also dial the host over PeerJS WebRTC DataChannel
    const hostPeerId = peerIdForRoom(this.roomCode);
    try {
      const peer = new Peer({ debug: 0 });
      this.peer = peer;

      this.connectTimeout = window.setTimeout(() => {
        if (!this.destroyed && this.connectedVia === 'none') {
          this.callbacks.onStatus(
            'error',
            `Could not find room ${this.roomCode}. Make sure the host still has the room open.`
          );
        }
      }, 12000);

      peer.on('open', () => {
        if (this.destroyed || this.connectedVia === 'broadcast') return;
        const conn = peer.connect(hostPeerId, { reliable: true });
        this.attachDataConnection(conn);
      });

      peer.on('error', (err) => {
        if (this.destroyed || this.connectedVia === 'broadcast') return;
        if (err.type === 'peer-unavailable') {
          this.clearTimer();
          this.callbacks.onStatus(
            'error',
            `Room ${this.roomCode} wasn't found. Ask the host for a fresh invite link.`
          );
        }
      });
    } catch {
      // Wait for BroadcastChannel or timeout
    }
  }

  private setupBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    const channelName = `puffbow-bc-${this.roomCode}`;
    const bc = new BroadcastChannel(channelName);
    this.bc = bc;

    bc.onmessage = (ev) => {
      if (this.destroyed) return;
      const packet = ev.data as { sender?: 'host' | 'guest'; system?: string; payload?: NetMessage } | null;
      if (!packet || packet.sender === this.role) return;

      if (packet.system === 'bc_join' && this.role === 'host') {
        this.connectedVia = 'broadcast';
        this.clearTimer();
        bc.postMessage({ sender: 'host', system: 'bc_accept' });
        this.callbacks.onStatus('connected', 'Friend connected!');
        return;
      }

      if (packet.system === 'bc_accept' && this.role === 'guest') {
        this.connectedVia = 'broadcast';
        this.clearTimer();
        this.callbacks.onStatus('connected', 'Connected to host!');
        return;
      }

      if (packet.system === 'bc_leave') {
        if (this.connectedVia === 'broadcast') {
          this.connectedVia = 'none';
          this.callbacks.onStatus('disconnected', 'The other player left the room.');
        }
        return;
      }

      if (packet.payload) {
        if (this.connectedVia === 'none') {
          this.connectedVia = 'broadcast';
          this.clearTimer();
          this.callbacks.onStatus('connected', 'Connected!');
        }
        this.callbacks.onMessage(packet.payload);
      }
    };
  }

  private attachDataConnection(conn: DataConnection): void {
    this.conn = conn;

    conn.on('open', () => {
      if (this.destroyed) return;
      if (this.connectedVia === 'broadcast') {
        conn.close();
        return;
      }
      this.connectedVia = 'webrtc';
      this.clearTimer();
      this.callbacks.onStatus('connected', 'Friend connected!');
    });

    conn.on('data', (raw) => {
      if (this.destroyed) return;
      if (raw && typeof raw === 'object' && 'type' in (raw as Record<string, unknown>)) {
        this.callbacks.onMessage(raw as NetMessage);
      }
    });

    conn.on('close', () => {
      if (this.destroyed) return;
      if (this.connectedVia === 'webrtc') {
        this.connectedVia = 'none';
        this.callbacks.onStatus('disconnected', 'Your friend disconnected from the meadow.');
      }
    });

    conn.on('error', () => {
      if (this.destroyed) return;
      if (this.connectedVia === 'webrtc') {
        this.connectedVia = 'none';
        this.callbacks.onStatus('disconnected', 'Connection was interrupted.');
      }
    });
  }

  public send(msg: NetMessage): void {
    if (this.destroyed) return;
    if (this.connectedVia === 'webrtc' && this.conn && this.conn.open) {
      this.conn.send(msg);
      return;
    }
    if (this.connectedVia === 'broadcast' && this.bc) {
      this.bc.postMessage({ sender: this.role, payload: msg });
    }
  }

  public isConnected(): boolean {
    return this.connectedVia !== 'none';
  }

  private clearTimer(): void {
    if (this.connectTimeout !== null) {
      window.clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }
  }

  public cleanup(): void {
    this.destroyed = true;
    this.clearTimer();
    if (this.bc) {
      try {
        if (this.connectedVia === 'broadcast') {
          this.bc.postMessage({ sender: this.role, system: 'bc_leave' });
        }
        this.bc.close();
      } catch {
        // ignore close errors
      }
      this.bc = null;
    }
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // ignore
      }
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.connectedVia = 'none';
  }
}
