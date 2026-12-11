/**
 * Tiny zero-dependency MQTT v3.1.1 over WebSocket Secure (WSS) client.
 * Designed for ultra-lightweight Vercel static builds with zero Node polyfills.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function encodeRemainingLength(length: number): number[] {
  const out: number[] = [];
  let x = length;
  do {
    let digit = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) digit |= 0x80;
    out.push(digit);
  } while (x > 0);
  return out;
}

function encodeUtf8String(value: string): Uint8Array<ArrayBuffer> {
  const bytes = textEncoder.encode(value);
  const out = new Uint8Array(new ArrayBuffer(2 + bytes.length));
  out[0] = (bytes.length >> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function buildConnectPacket(clientId: string, keepAliveSec = 45): Uint8Array<ArrayBuffer> {
  const protocolName = encodeUtf8String('MQTT');
  const variableHeader = concatBytes([
    protocolName,
    new Uint8Array([
      0x04, // MQTT 3.1.1
      0x02, // Clean session
      (keepAliveSec >> 8) & 0xff,
      keepAliveSec & 0xff,
    ]),
  ]);
  const payload = encodeUtf8String(clientId);
  const remLen = encodeRemainingLength(variableHeader.length + payload.length);
  return concatBytes([new Uint8Array([0x10, ...remLen]), variableHeader, payload]);
}

function buildSubscribePacket(packetId: number, topic: string): Uint8Array<ArrayBuffer> {
  const varHeader = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const topicBytes = encodeUtf8String(topic);
  const qos = new Uint8Array([0x00]); // QoS 0
  const remLen = encodeRemainingLength(varHeader.length + topicBytes.length + qos.length);
  return concatBytes([new Uint8Array([0x82, ...remLen]), varHeader, topicBytes, qos]);
}

function buildPublishPacket(topic: string, message: string): Uint8Array<ArrayBuffer> {
  const topicBytes = encodeUtf8String(topic);
  const payload = textEncoder.encode(message);
  const remLen = encodeRemainingLength(topicBytes.length + payload.length);
  return concatBytes([new Uint8Array([0x30, ...remLen]), topicBytes, payload]);
}

export interface MqttWssCallbacks {
  onReady: () => void;
  onMessage: (topic: string, payload: string) => void;
  onClose: () => void;
}

export class MqttWssClient {
  private url: string;
  private topic: string;
  private clientId: string;
  private callbacks: MqttWssCallbacks;
  private ws: WebSocket | null = null;
  private buffer: Uint8Array = new Uint8Array(0);
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private closedManually = false;
  private ready = false;
  private retryCount = 0;

  constructor(url: string, topic: string, clientId: string, callbacks: MqttWssCallbacks) {
    this.url = url;
    this.topic = topic;
    this.clientId = clientId;
    this.callbacks = callbacks;
  }

  public connect(): void {
    if (this.closedManually) return;
    this.cleanupSocket();

    try {
      const ws = new WebSocket(this.url, ['mqtt']);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      ws.onopen = () => {
        if (this.closedManually || this.ws !== ws) return;
        this.buffer = new Uint8Array(0);
        ws.send(buildConnectPacket(this.clientId, 45));
      };

      ws.onmessage = (event) => {
        if (this.closedManually || this.ws !== ws) return;
        if (!(event.data instanceof ArrayBuffer)) return;
        const incoming = new Uint8Array(event.data);
        this.buffer = this.buffer.length === 0 ? incoming : concatBytes([this.buffer, incoming]);
        this.processBuffer();
      };

      ws.onerror = () => {
        // Handled cleanly in onclose
      };

      ws.onclose = () => {
        const wasReady = this.ready;
        this.ready = false;
        this.clearPing();
        if (this.ws === ws) {
          this.ws = null;
        }
        if (wasReady) {
          this.callbacks.onClose();
        }
        if (!this.closedManually) {
          this.scheduleReconnect();
        }
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  public isReady(): boolean {
    return this.ready && this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public publish(message: string): boolean {
    if (!this.isReady() || !this.ws) return false;
    try {
      this.ws.send(buildPublishPacket(this.topic, message));
      return true;
    } catch {
      return false;
    }
  }

  public ensureConnected(): void {
    if (this.closedManually) return;
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
      if (this.reconnectTimer !== null) {
        window.clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      this.retryCount = 0;
      this.connect();
    }
  }

  public close(): void {
    this.closedManually = true;
    this.ready = false;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.clearPing();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(new Uint8Array([0xe0, 0x00])); // MQTT DISCONNECT
      } catch {
        // ignore
      }
    }
    this.cleanupSocket();
  }

  private processBuffer(): void {
    let offset = 0;
    while (offset < this.buffer.length) {
      if (offset + 2 > this.buffer.length) break;
      const headerByte = this.buffer[offset];
      const packetType = headerByte & 0xf0;

      // Decode MQTT variable-length remaining length
      let multiplier = 1;
      let remLength = 0;
      let lenBytes = 0;
      let completeLength = false;
      while (offset + 1 + lenBytes < this.buffer.length && lenBytes < 4) {
        const encoded = this.buffer[offset + 1 + lenBytes];
        remLength += (encoded & 0x7f) * multiplier;
        lenBytes++;
        if ((encoded & 0x80) === 0) {
          completeLength = true;
          break;
        }
        multiplier *= 128;
      }
      if (!completeLength) break;

      const bodyStart = offset + 1 + lenBytes;
      const packetEnd = bodyStart + remLength;
      if (packetEnd > this.buffer.length) break;

      if (packetType === 0x20) {
        // CONNACK
        const returnCode = remLength >= 2 ? this.buffer[bodyStart + 1] : 1;
        if (returnCode === 0 && this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.retryCount = 0;
          this.ws.send(buildSubscribePacket(1, this.topic));
          this.startPing();
        }
      } else if (packetType === 0x90) {
        // SUBACK
        if (!this.ready) {
          this.ready = true;
          this.callbacks.onReady();
        }
      } else if (packetType === 0x30) {
        // PUBLISH
        if (remLength >= 2) {
          const topicLen = (this.buffer[bodyStart] << 8) | this.buffer[bodyStart + 1];
          const topicStart = bodyStart + 2;
          const topicEnd = topicStart + topicLen;
          const qos = (headerByte >> 1) & 0x03;
          const payloadStart = topicEnd + (qos > 0 ? 2 : 0);
          if (payloadStart <= packetEnd) {
            const topic = textDecoder.decode(this.buffer.subarray(topicStart, topicEnd));
            const payload = textDecoder.decode(this.buffer.subarray(payloadStart, packetEnd));
            this.callbacks.onMessage(topic, payload);
          }
        }
      }

      offset = packetEnd;
    }

    if (offset > 0) {
      this.buffer = offset >= this.buffer.length ? new Uint8Array(0) : this.buffer.slice(offset);
    }
  }

  private startPing(): void {
    this.clearPing();
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(new Uint8Array([0xc0, 0x00])); // MQTT PINGREQ
        } catch {
          // ignore
        }
      }
    }, 22000);
  }

  private clearPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.closedManually || this.reconnectTimer !== null) return;
    const delay = Math.min(8000, 1200 * Math.pow(1.5, this.retryCount));
    this.retryCount = Math.min(this.retryCount + 1, 6);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private cleanupSocket(): void {
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
