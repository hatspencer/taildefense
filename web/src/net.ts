import type { Command, TextMsg, Welcome } from './protocol';

// Receives everything the host sends. Binary frames arrive as raw buffers so the decoder can
// reuse its arrays; the demo host feeds the same handler with frames it encoded itself.
export interface Handlers {
  onWelcome(w: Welcome): void;
  onTerrain(tiles: Uint8Array): void;
  onFrame(buf: ArrayBuffer): void;
  onText(msg: TextMsg): void;
  // The MVP's soundbite at a game's end: their player ID and the MP3 (binary, type 3).
  onSoundbite?(id: number, mp3: ArrayBuffer): void;
  onConn(state: ConnState, detail?: string): void;
}

export type ConnState = 'connecting' | 'open' | 'reconnecting' | 'ended';

export interface Transport {
  // Says whether the command went out: false when the socket was not open, and it was dropped.
  send(cmd: Command): boolean;
  close(): void;
}

// sendNumbered sends a command for the host under the number after seq and returns the number
// now last used. Only a command that went out is numbered and handed to sent (the prediction's
// record): one dropped on a closed socket would leave the prediction waiting for an ack that
// never comes, and its number would be a hole in the host's count.
export function sendNumbered(t: Transport, c: Command, seq: number, sent: (seq: number) => void): number {
  c.seq = seq + 1;
  if (!t.send(c)) { delete c.seq; return seq; }
  sent(c.seq);
  return c.seq;
}

// Dispatches one message from the host, text or binary.
// Returns true when the message was `end`, after which no reconnect should happen.
export function dispatch(h: Handlers, data: string | ArrayBuffer): boolean {
  if (typeof data === 'string') {
    let msg: TextMsg;
    try { msg = JSON.parse(data) as TextMsg; } catch { return false; }
    if (msg.t === 'welcome') h.onWelcome(msg);
    else h.onText(msg);
    if (msg.t === 'end') { h.onConn('ended', msg.reason); return true; }
    return false;
  }
  if (data.byteLength < 1) return false;
  const type = new Uint8Array(data, 0, 1)[0];
  if (type === 1) h.onFrame(data);
  else if (type === 2) h.onTerrain(new Uint8Array(data, 1));
  else if (type === 3 && data.byteLength > 2) h.onSoundbite?.(new Uint8Array(data, 1, 1)[0], data.slice(2));
  return false;
}

export class WsTransport implements Transport {
  private ws: WebSocket | null = null;
  private ended = false;
  private delay = 500;
  private timer = 0;
  private url: string;
  private h: Handlers;

  constructor(url: string, h: Handlers) {
    this.url = url; this.h = h;
    this.connect(false);
  }

  private connect(again: boolean): void {
    this.h.onConn(again ? 'reconnecting' : 'connecting');
    const ws = new WebSocket(this.url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    // Open once td has said something: a socket td refuses (a stale link) opens, then closes
    // with 1008 and nothing in between, and should not lift the cover for that moment.
    let open = false;
    ws.onopen = () => { this.delay = 500; };
    ws.onmessage = (ev: MessageEvent<string | ArrayBuffer>) => {
      if (!open) { open = true; this.h.onConn('open'); }
      if (dispatch(this.h, ev.data)) this.ended = true;
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.ended) return;
      // 1008 is td refusing the link (a wrong token: an old tab or another game's link), as a
      // close after the handshake since a refused handshake reads as 1006: retrying will not help.
      if (ev.code === 1008) { this.ended = true; this.h.onConn('ended', ev.reason || 'refused by td'); return; }
      this.timer = window.setTimeout(() => this.connect(true), this.delay);
      this.delay = Math.min(this.delay * 2, 8000);
    };
  }

  send(cmd: Command): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(cmd));
    return true;
  }

  close(): void {
    this.ended = true;
    clearTimeout(this.timer);
    this.ws?.close();
  }
}
