// Everything you finish breaks into letters and lands in a heap you can throw around.

import Matter from "matter-js";

const { Engine, Bodies, Body, Composite, Sleeping, Query } = Matter;
const FONT = "Anybody, 'Arial Black', sans-serif";
const MOST = 320;

export interface Glyph { ch: string; x: number; y: number }
interface Letter {
  id: string; ch: string; body: Matter.Body; color: number; size: number;
  born: number; big: number;
  home?: { x: number; y: number; size: number; from: { x: number; y: number; a: number; size: number }; at: number };
}

export class Pile {
  private engine = Engine.create({ enableSleeping: true, gravity: { x: 0, y: 1.5, scale: 0.001 } });
  private ctx: CanvasRenderingContext2D;
  private letters: Letter[] = [];
  private walls: Matter.Body[] = [];
  private raf = 0;
  private w = 0; private h = 0; private size = 40;
  private held: { l: Letter; x: number; y: number } | null = null;
  colors: string[] = ["#000"];

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
    this.resize();
  }

  resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.w = innerWidth;
    this.canvas.width = this.w * dpr; this.canvas.height = innerHeight * dpr;
    // The heap stands on the footer
    this.h = document.querySelector("footer")?.getBoundingClientRect().top ?? innerHeight;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    Composite.remove(this.engine.world, this.walls);
    const o = { isStatic: true, friction: 0.8 };
    this.walls = [
      Bodies.rectangle(this.w / 2, this.h + 100, this.w * 3, 200, o),
      Bodies.rectangle(-100, this.h / 2 - 3000, 200, this.h + 6400, o),
      Bodies.rectangle(this.w + 100, this.h / 2 - 3000, 200, this.h + 6400, o),
    ];
    Composite.add(this.engine.world, this.walls);
    for (const l of this.letters) {
      const { x, y } = l.body.position;
      if (x < 0 || x > this.w || y > this.h) Body.setPosition(l.body, { x: Math.min(Math.max(x, 20), this.w - 20), y: Math.min(y, this.h - 20) });
      Sleeping.set(l.body, false);
    }
    this.fit();
    this.run();
  };

  private zone() { return Math.min(this.h * 0.24, 260); }

  // The heap never grows past its corner of the page: the letters get smaller instead
  private fit() {
    const n = Math.max(1, this.letters.length);
    const next = Math.round(Math.min(this.w < 600 ? 44 : 64, Math.max(11, Math.sqrt((this.w * this.zone() * 0.62) / n))));
    if (next === this.size) return;
    for (const l of this.letters) {
      const k = next / l.size;
      Body.scale(l.body, k, k); l.size = next; Sleeping.set(l.body, false);
    }
    this.size = next;
  }

  private make(id: string, g: Glyph, color: number, big: number, delay: number) {
    this.ctx.font = `800 ${this.size}px ${FONT}`;
    const w = Math.max(this.size * 0.22, this.ctx.measureText(g.ch).width * 0.94);
    const body = Bodies.rectangle(g.x, g.y, w, this.size * 0.7, { restitution: 0.28, friction: 0.55, frictionAir: 0.012, density: 0.002, chamfer: { radius: Math.min(w, this.size * 0.7) * 0.18 } });
    this.letters.push({ id, ch: g.ch, body, color, size: this.size, born: performance.now() + delay, big });
    return body;
  }

  has(id: string) { return this.letters.some((l) => l.id === id); }

  /** Breaks a line that is on the page: glyphs are where its letters are right now. */
  drop(id: string, glyphs: Glyph[], big: number, color: number, hit: number) {
    if (this.has(id)) return;
    glyphs.forEach((g, i) => {
      const body = this.make(id, g, color, big, 0);
      const away = (g.x - hit) / Math.max(200, this.w);
      Body.setVelocity(body, { x: away * 9 + (Math.random() - 0.5) * 3, y: -3 - Math.random() * 5 - (i % 2) });
      Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.35);
      Composite.add(this.engine.world, body);
    });
    this.fit(); this.run();
  }

  /** The footer can wrap onto two lines when its buttons appear. */
  settle() { const top = document.querySelector("footer")?.getBoundingClientRect().top; if (top && Math.abs(top - this.h) > 1) this.resize(); }

  /** Makes the heap match what is done, raining in anything it does not have yet. */
  match(done: { id: string; text: string; color: number }[]) {
    const keep = new Set(done.map((d) => d.id));
    for (const l of this.letters) if (!keep.has(l.id) && !l.home) Composite.remove(this.engine.world, l.body);
    this.letters = this.letters.filter((l) => keep.has(l.id) || l.home);
    let room = MOST - this.letters.length, n = 0;
    for (const d of done) {
      if (this.has(d.id)) continue;
      const chars = [...d.text].filter((c) => c.trim());
      if (chars.length > room) continue;
      room -= chars.length;
      const x0 = this.w * (0.12 + Math.random() * 0.5);
      chars.forEach((ch, i) => {
        const body = this.make(d.id, { ch, x: 30 + ((x0 + i * this.size * 0.8) % Math.max(60, this.w - 60)), y: -60 - n * 9 - Math.random() * 60 }, d.color, this.size, 0);
        Body.setAngle(body, (Math.random() - 0.5) * 2);
        Composite.add(this.engine.world, body); n++;
      });
    }
    this.fit(); this.wakeAll(); this.run();
  }

  /** Flies a task's letters back to where they were on the page. */
  recall(id: string, glyphs: Glyph[], big: number) {
    const mine = this.letters.filter((l) => l.id === id && !l.home);
    if (!mine.length || mine.length !== glyphs.length) {
      this.letters = this.letters.filter((l) => { if (l.id === id) Composite.remove(this.engine.world, l.body); return l.id !== id; });
      this.run();
      return Promise.resolve();
    }
    const at = performance.now();
    mine.forEach((l, i) => {
      Composite.remove(this.engine.world, l.body);
      const a = Math.atan2(Math.sin(l.body.angle), Math.cos(l.body.angle));
      l.home = { x: glyphs[i].x, y: glyphs[i].y, size: big, at: at + i * 14, from: { x: l.body.position.x, y: l.body.position.y, a, size: l.size } };
    });
    this.wakeAll(); this.run();
    return new Promise<void>((done) => setTimeout(() => {
      this.letters = this.letters.filter((l) => !mine.includes(l));
      this.fit(); this.run(); done();
    }, 560 + mine.length * 14));
  }

  party() {
    for (const l of this.letters) {
      if (l.home) continue;
      Sleeping.set(l.body, false);
      Body.setVelocity(l.body, { x: (Math.random() - 0.5) * 16, y: -14 - Math.random() * 16 });
      Body.setAngularVelocity(l.body, (Math.random() - 0.5) * 0.5);
    }
    this.run();
  }

  private wakeAll() { for (const l of this.letters) Sleeping.set(l.body, false); }

  grab(x: number, y: number) {
    const hit = Query.point(this.letters.filter((l) => !l.home).map((l) => l.body), { x, y })[0];
    const l = this.letters.find((q) => q.body === hit);
    if (!l) return null;
    this.held = { l, x, y }; this.wakeAll(); this.run();
    return l.id;
  }
  drag(x: number, y: number) { if (this.held) { this.held.x = x; this.held.y = y; this.run(); } }
  letGo() { this.held = null; }

  private run() { if (!this.raf) this.raf = requestAnimationFrame(this.frame); }

  private frame = () => {
    this.raf = 0;
    if (this.held) {
      const { l, x, y } = this.held, p = l.body.position;
      Sleeping.set(l.body, false);
      Body.setVelocity(l.body, { x: Math.max(-45, Math.min(45, (x - p.x) * 0.3)), y: Math.max(-45, Math.min(45, (y - p.y) * 0.3)) });
    }
    Engine.update(this.engine, 1000 / 120); Engine.update(this.engine, 1000 / 120);
    const now = performance.now(), c = this.ctx;
    c.clearRect(0, 0, this.w, innerHeight);
    c.textAlign = "center"; c.textBaseline = "alphabetic";
    let busy = !!this.held;
    for (const l of this.letters) {
      let { x, y } = l.body.position, a = l.body.angle, s = l.size;
      if (l.home) {
        const k = Math.min(1, Math.max(0, (now - l.home.at) / 520)), e = 1 - (1 - k) ** 4, f = l.home.from;
        x = f.x + (l.home.x - f.x) * e; y = f.y + (l.home.y - f.y) * e - Math.sin(k * Math.PI) * 60; a = f.a * (1 - e); s = f.size + (l.home.size - f.size) * e;
        busy = true;
      } else {
        const k = Math.min(1, (now - l.born) / 650);
        if (k < 1) { s = l.big + (l.size - l.big) * k * k; busy = true; }
        if (!l.body.isSleeping) busy = true;
      }
      c.setTransform(1, 0, 0, 1, 0, 0);
      const dpr = this.canvas.width / this.w;
      c.setTransform(dpr * Math.cos(a), dpr * Math.sin(a), -dpr * Math.sin(a), dpr * Math.cos(a), dpr * x, dpr * y);
      c.font = `800 ${s}px ${FONT}`;
      c.fillStyle = this.colors[l.color % this.colors.length];
      c.fillText(l.ch, 0, s * 0.35);
    }
    const dpr = this.canvas.width / this.w;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (busy) this.run();
  };

  stop() { cancelAnimationFrame(this.raf); this.raf = 0; Engine.clear(this.engine); }
}

/** Where each visible letter of an element's text sits on screen. */
export const glyphsOf = (el: HTMLElement): Glyph[] => {
  const node = el.firstChild;
  if (!node || node.nodeType !== 3) return [];
  const out: Glyph[] = [], range = document.createRange();
  let i = 0;
  for (const ch of node.textContent ?? "") {
    range.setStart(node, i); range.setEnd(node, i + ch.length); i += ch.length;
    if (!ch.trim()) continue;
    const r = range.getBoundingClientRect();
    out.push({ ch, x: r.x + r.width / 2, y: r.y + r.height / 2 });
  }
  return out;
};
