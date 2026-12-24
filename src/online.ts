// Keeps a list on several free public servers at once, with no account and no backend.
//
// The servers are Nostr relays: anyone can leave a signed note on them. Each list makes up
// its own secret, and everything else comes from it: the signing key (where the note lives)
// and the encryption key (who can read it). The servers only ever see scrambled bytes.
// The link holds the secret after a #, which browsers never send to a server.

import { finalizeEvent, getPublicKey } from "nostr-tools/pure";
import type { List } from "./store";

const RELAYS = [
  "wss://relay.damus.io", "wss://nos.lol", "wss://relay.primal.net",
  "wss://nostr.mom", "wss://relay.nostr.net", "wss://relay.snort.social",
];
const KIND = 30078; // app data where only the newest note is kept
const NAME = "checklist";

export type Payload = Pick<List, "title" | "titleT" | "items"> | { off: true };

const b64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const through = async (bytes: Uint8Array, pipe: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(pipe)).arrayBuffer());

export const newSecret = () => b64(crypto.getRandomValues(new Uint8Array(16)));
export const isSecret = (s: string) => /^[\w-]{22}$/.test(s);

const derive = async (secret: string, use: string) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`checklist/${use}/${secret}`)));

export class Online {
  private sockets = new Map<string, { ws: WebSocket; ready: boolean; has: string; tries: number }>();
  private keys: Promise<{ sign: Uint8Array; box: CryptoKey; pub: string }>;
  private last = 0;
  private closed = false;
  private event: { id: string; created_at: number } | null = null;

  constructor(
    secret: string,
    private heard: (p: Payload) => void,
    private status: (s: { places: number; asked: number; total: number }) => void,
  ) {
    this.keys = (async () => {
      const sign = await derive(secret, "sign");
      const box = await crypto.subtle.importKey("raw", (await derive(secret, "box")) as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
      return { sign, box, pub: getPublicKey(sign) };
    })();
    RELAYS.forEach((url) => this.open(url, 0));
    window.addEventListener("online", this.wake);
    document.addEventListener("visibilitychange", this.wake);
  }

  private tell() {
    const all = [...this.sockets.values()];
    this.status({
      places: this.event ? all.filter((s) => s.has === this.event!.id).length : 0,
      asked: all.filter((s) => s.ready).length,
      total: RELAYS.length,
    });
  }

  private open(url: string, tries: number) {
    if (this.closed) return;
    let ws: WebSocket;
    try { ws = new WebSocket(url); } catch { return; }
    const me = { ws, ready: false, has: "", tries };
    this.sockets.set(url, me);
    ws.onopen = async () => {
      const { pub } = await this.keys;
      if (ws.readyState === 1) ws.send(JSON.stringify(["REQ", NAME, { kinds: [KIND], authors: [pub], "#d": [NAME] }]));
    };
    ws.onmessage = async (msg) => {
      let m: unknown[];
      try { m = JSON.parse(msg.data); } catch { return; }
      if (!Array.isArray(m)) return;
      if (m[0] === "EVENT") {
        const e = m[2] as { id: string; created_at: number; content: string };
        this.last = Math.max(this.last, e.created_at);
        const payload = await this.unpack(e.content);
        if (!payload || this.closed) return;
        me.has = e.id;
        if (!this.event || e.created_at > this.event.created_at) this.event = e;
        this.heard(payload);
        this.tell();
      } else if (m[0] === "EOSE") {
        // Only write to a server once it has told us what it already holds
        me.tries = 0;
        me.ready = true;
        if (this.event && me.has !== this.event.id) ws.send(JSON.stringify(["EVENT", this.event]));
        this.tell();
      } else if (m[0] === "OK") {
        if (m[2]) me.has = String(m[1]);
        this.tell();
      }
    };
    ws.onclose = () => {
      if (this.sockets.get(url) !== me) return;
      me.ready = false; me.has = "";
      this.tell();
      if (!this.closed) setTimeout(() => { if (this.sockets.get(url) === me) this.open(url, me.tries + 1); }, Math.min(60000, 1500 * 2 ** me.tries));
    };
  }

  private wake = () => {
    if (document.hidden) return;
    for (const [url, s] of this.sockets) if (s.ws.readyState > 1) this.open(url, 0);
  };

  private async unpack(content: string): Promise<Payload | null> {
    try {
      const { box } = await this.keys, raw = unb64(content);
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(0, 12) }, box, raw.slice(12));
      return JSON.parse(new TextDecoder().decode(await through(new Uint8Array(plain), new DecompressionStream("gzip"))));
    } catch { return null; }
  }

  async publish(payload: Payload) {
    const { sign, box } = await this.keys;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const small = await through(new TextEncoder().encode(JSON.stringify(payload)), new CompressionStream("gzip"));
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, box, small as BufferSource));
    const all = new Uint8Array(12 + sealed.length);
    all.set(iv); all.set(sealed, 12);
    this.last = Math.max(Math.floor(Date.now() / 1000), this.last + 1);
    const event = finalizeEvent({ kind: KIND, created_at: this.last, tags: [["d", NAME]], content: b64(all) }, sign);
    this.event = event;
    for (const s of this.sockets.values()) if (s.ready && s.ws.readyState === 1) s.ws.send(JSON.stringify(["EVENT", event]));
    this.tell();
  }

  close() {
    this.closed = true;
    window.removeEventListener("online", this.wake);
    document.removeEventListener("visibilitychange", this.wake);
    for (const s of this.sockets.values()) s.ws.close();
  }
}
