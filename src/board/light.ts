/**
 * Light: everything that moves. Signal pulses travelling along routed traces
 * and the glow that follows the cursor like a probe. Drawn on one fixed,
 * viewport-sized canvas so nothing in the document reflows or repaints.
 *
 * The animation loop only runs while a pulse is in flight or the probe is
 * moving; when both are idle no frame is requested at all.
 */

import type { BoardPlan, Trace } from './types';
import { VIA_R } from './render';

const PROBE_RADIUS = 140;
const BUCKET = 128;
const MAX_DPR = 2;

interface Pulse {
  traces: Trace[];
  start: number;
  /** px per ms */
  speed: number;
  tail: number;
  /** distance at which everything has left the board */
  end: number;
  arrivals: { dist: number; sink: string; done: boolean }[];
  onArrive?: (sink: string) => void;
}

export class Light {
  private ctx: CanvasRenderingContext2D | null;
  private plan: BoardPlan | null = null;
  private raf = 0;
  private last = 0;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private rgb = '255, 241, 194';
  private lineWidth = 2.5;

  private pulses: Pulse[] = [];

  // probe
  private probeOn = false;
  private pointerIn = false;
  private scrolling = false;
  private scrollTimer = 0;
  private tx = 0;
  private ty = 0;
  private px = 0;
  private py = 0;
  private level = 0;
  private seg = new Float32Array(0);
  private segReal = new Uint8Array(0);
  private segSeen = new Uint32Array(0);
  private seenGen = 0;
  private buckets = new Map<number, number[]>();
  private viaBuckets = new Map<number, number[]>();

  constructor(
    private root: HTMLElement,
    private canvas: HTMLCanvasElement,
  ) {
    this.ctx = canvas.getContext('2d');
    this.resize();
    this.refreshStyle();
  }

  /** True while the animation loop is running. Exposed for tests and the lab. */
  get running(): boolean {
    return this.raf !== 0;
  }

  // ---- setup -------------------------------------------------------------

  resize(): void {
    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.request();
  }

  /** Re-read the signal colour and trace width (after a mask theme change). */
  refreshStyle(): void {
    const cs = getComputedStyle(this.canvas);
    const m = cs.color.match(/[\d.]+/g);
    if (m && m.length >= 3) {
      const srgb = cs.color.startsWith('color(');
      const [r, g, b] = m.slice(0, 3).map((v) => (srgb ? Math.round(parseFloat(v) * 255) : Math.round(parseFloat(v))));
      this.rgb = `${r}, ${g}, ${b}`;
    }
    const tw = parseFloat(getComputedStyle(this.root).getPropertyValue('--trace-w'));
    if (Number.isFinite(tw) && tw > 0) this.lineWidth = tw;
    if (this.level > 0 || this.pulses.length) this.request();
  }

  setPlan(plan: BoardPlan | null): void {
    // A pulse in flight on the old board would no longer follow a trace: land it now.
    for (const p of this.pulses) this.finish(p);
    this.pulses = [];
    this.plan = plan;
    this.buildIndex();
    this.request();
  }

  private buildIndex(): void {
    this.buckets.clear();
    this.viaBuckets.clear();
    const plan = this.plan;
    if (!plan) {
      this.seg = new Float32Array(0);
      return;
    }
    let count = 0;
    for (const t of plan.traces) count += t.points.length / 2 - 1;
    for (const p of plan.filler.paths) count += p.length / 2 - 1;
    const seg = new Float32Array(count * 4);
    const real = new Uint8Array(count);
    let n = 0;
    const add = (pts: ArrayLike<number>, isReal: number) => {
      for (let i = 2; i < pts.length; i += 2) {
        seg[n * 4] = pts[i - 2];
        seg[n * 4 + 1] = pts[i - 1];
        seg[n * 4 + 2] = pts[i];
        seg[n * 4 + 3] = pts[i + 1];
        real[n] = isReal;
        this.bucketSegment(n, pts[i - 2], pts[i - 1], pts[i], pts[i + 1]);
        n++;
      }
    };
    for (const t of plan.traces) add(t.points, 1);
    for (const p of plan.filler.paths) add(p, 0);
    this.seg = seg;
    this.segReal = real;
    this.segSeen = new Uint32Array(count);
    const v = plan.filler.vias;
    for (let i = 0; i < v.length; i += 2) {
      const key = Math.floor(v[i + 1] / BUCKET) * 8192 + Math.floor(v[i] / BUCKET);
      const list = this.viaBuckets.get(key);
      if (list) list.push(v[i], v[i + 1]);
      else this.viaBuckets.set(key, [v[i], v[i + 1]]);
    }
  }

  /** Register a segment in every bucket it passes through. */
  private bucketSegment(index: number, x1: number, y1: number, x2: number, y2: number): void {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const steps = Math.max(1, Math.ceil(len / (BUCKET / 2)));
    let lastKey = -1;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const bx = Math.floor((x1 + (x2 - x1) * t) / BUCKET);
      const by = Math.floor((y1 + (y2 - y1) * t) / BUCKET);
      const key = by * 8192 + bx;
      if (key === lastKey) continue;
      lastKey = key;
      const list = this.buckets.get(key);
      if (list) {
        if (list[list.length - 1] !== index) list.push(index);
      } else this.buckets.set(key, [index]);
    }
  }

  // ---- pulses ------------------------------------------------------------

  /**
   * Send a pulse through a set of traces that share a source (a tree). The head
   * leaves the source pad and reaches the farthest sink in 0.5 to 1.4 s.
   */
  pulse(traces: Trace[], onArrive?: (sink: string) => void): void {
    if (!traces.length) return;
    let total = 0;
    for (const t of traces) total = Math.max(total, t.startDist + t.length);
    if (total <= 0) return;
    const duration = Math.min(1400, Math.max(500, total / 1.7));
    const speed = total / duration;
    const tail = Math.min(460, Math.max(90, speed * 130));
    this.pulses.push({
      traces,
      start: performance.now(),
      speed,
      tail,
      end: total + tail,
      arrivals: traces.map((t) => ({ dist: t.startDist + t.length, sink: t.sink, done: false })),
      onArrive,
    });
    this.request();
  }

  /** Number of pulses currently in flight on traces of this net. */
  active(net: string): number {
    let n = 0;
    for (const p of this.pulses) if (p.traces[0]?.net === net) n++;
    return n;
  }

  private finish(p: Pulse): void {
    for (const a of p.arrivals) {
      if (!a.done) {
        a.done = true;
        p.onArrive?.(a.sink);
      }
    }
  }

  // ---- probe -------------------------------------------------------------

  setProbe(on: boolean): void {
    if (on === this.probeOn) return;
    this.probeOn = on;
    if (on) {
      window.addEventListener('pointermove', this.onPointerMove, { passive: true });
      window.addEventListener('scroll', this.onScroll, { passive: true });
      document.documentElement.addEventListener('pointerleave', this.onPointerLeave);
      window.addEventListener('blur', this.onPointerLeave);
    } else {
      window.removeEventListener('pointermove', this.onPointerMove);
      window.removeEventListener('scroll', this.onScroll);
      document.documentElement.removeEventListener('pointerleave', this.onPointerLeave);
      window.removeEventListener('blur', this.onPointerLeave);
      this.pointerIn = false;
      this.request();
    }
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    this.tx = e.clientX;
    this.ty = e.clientY;
    if (!this.pointerIn || this.level < 0.02) {
      // first sight of the pointer: appear under it instead of sliding in
      this.px = this.tx;
      this.py = this.ty;
    }
    this.pointerIn = true;
    this.request();
  };

  private onPointerLeave = (): void => {
    this.pointerIn = false;
    this.request();
  };

  private onScroll = (): void => {
    // The canvas is fixed, so lit copper would lag the scrolling page by a
    // frame. Hide the probe while the page moves and bring it back after.
    this.scrolling = true;
    clearTimeout(this.scrollTimer);
    this.scrollTimer = window.setTimeout(() => {
      this.scrolling = false;
      this.request();
    }, 140);
    this.request();
  };

  // ---- loop --------------------------------------------------------------

  private request(): void {
    if (!this.raf && this.ctx) this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number): void => {
    this.raf = 0;
    const ctx = this.ctx;
    if (!ctx) return;
    const dt = this.last ? Math.min(64, now - this.last) : 16;
    this.last = now;
    let again = false;

    // probe state
    const want = this.probeOn && this.pointerIn && !this.scrolling ? 1 : 0;
    const k = 1 - Math.exp(-dt / (want ? 90 : 60));
    const prevLevel = this.level;
    this.level += (want - this.level) * k;
    if (Math.abs(want - this.level) < 0.01) this.level = want;
    else again = true;
    const kp = 1 - Math.exp(-dt / 38);
    const ddx = this.tx - this.px;
    const ddy = this.ty - this.py;
    if (Math.abs(ddx) + Math.abs(ddy) > 0.4) {
      this.px += ddx * kp;
      this.py += ddy * kp;
      if (this.level > 0) again = true;
    } else {
      this.px = this.tx;
      this.py = this.ty;
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);

    if (this.plan && (this.level > 0 || this.pulses.length)) {
      const r = this.root.getBoundingClientRect();
      const ox = r.left + this.root.clientLeft;
      const oy = r.top + this.root.clientTop;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (this.level > 0) this.drawProbe(ctx, ox, oy);
      if (this.pulses.length) {
        this.drawPulses(ctx, ox, oy, now);
        again = true;
      }
    }
    if (prevLevel !== this.level) again = true;

    this.last = again ? now : 0;
    if (again) this.request();
  };

  private drawProbe(ctx: CanvasRenderingContext2D, ox: number, oy: number): void {
    const R = PROBE_RADIUS;
    const cx = this.px;
    const cy = this.py;
    // board coordinates of the probe
    const bx = cx - ox;
    const by = cy - oy;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    grad.addColorStop(0, `rgba(${this.rgb}, 1)`);
    grad.addColorStop(0.3, `rgba(${this.rgb}, 0.82)`);
    grad.addColorStop(0.65, `rgba(${this.rgb}, 0.34)`);
    grad.addColorStop(1, `rgba(${this.rgb}, 0)`);

    const gen = ++this.seenGen;
    const seen = this.segSeen;
    const seg = this.seg;
    const x0 = Math.floor((bx - R) / BUCKET);
    const x1 = Math.floor((bx + R) / BUCKET);
    const y0 = Math.floor((by - R) / BUCKET);
    const y1 = Math.floor((by + R) / BUCKET);

    const real = new Path2D();
    const filler = new Path2D();
    const vias = new Path2D();
    let any = false;
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        const key = gy * 8192 + gx;
        const list = this.buckets.get(key);
        if (list) {
          for (let i = 0; i < list.length; i++) {
            const s = list[i];
            if (seen[s] === gen) continue;
            seen[s] = gen;
            // clip the segment to the probe's box so long runs stay cheap
            const c = clipSegment(seg[s * 4], seg[s * 4 + 1], seg[s * 4 + 2], seg[s * 4 + 3], bx - R, by - R, bx + R, by + R);
            if (!c) continue;
            const path = this.segReal[s] ? real : filler;
            path.moveTo(c[0] + ox, c[1] + oy);
            path.lineTo(c[2] + ox, c[3] + oy);
            any = true;
          }
        }
        const vl = this.viaBuckets.get(key);
        if (vl) {
          for (let i = 0; i < vl.length; i += 2) {
            const vx = vl[i] + ox;
            const vy = vl[i + 1] + oy;
            vias.moveTo(vx + VIA_R, vy);
            vias.arc(vx, vy, VIA_R, 0, Math.PI * 2);
            any = true;
          }
        }
      }
    }
    if (!any) return;
    ctx.strokeStyle = grad;
    // a soft bloom under the copper, then the copper itself
    ctx.lineWidth = this.lineWidth * 3.2;
    ctx.globalAlpha = this.level * 0.1;
    ctx.stroke(filler);
    ctx.globalAlpha = this.level * 0.16;
    ctx.stroke(real);
    ctx.lineWidth = this.lineWidth;
    ctx.globalAlpha = this.level * 0.85;
    ctx.stroke(filler);
    ctx.lineWidth = 1.7;
    ctx.stroke(vias);
    ctx.lineWidth = this.lineWidth;
    ctx.globalAlpha = this.level;
    ctx.stroke(real);
    ctx.globalAlpha = 1;
  }

  private drawPulses(ctx: CanvasRenderingContext2D, ox: number, oy: number, now: number): void {
    const SLICES = 7;
    const lw = this.lineWidth;
    const alive: Pulse[] = [];
    for (const p of this.pulses) {
      const head = (now - p.start) * p.speed;
      for (const a of p.arrivals) {
        if (!a.done && head >= a.dist) {
          a.done = true;
          p.onArrive?.(a.sink);
        }
      }
      if (head >= p.end) continue;
      alive.push(p);

      for (const t of p.traces) {
        const local = head - t.startDist;
        if (local <= 0) continue;
        const to = Math.min(local, t.length);
        const from = Math.max(0, local - p.tail);
        if (from >= t.length) continue;
        const pts = slicePolyline(t.points, from, to);
        if (pts.length < 4) continue;
        // cull against the viewport
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (let i = 0; i < pts.length; i += 2) {
          pts[i] += ox;
          pts[i + 1] += oy;
          if (pts[i] < minX) minX = pts[i];
          if (pts[i] > maxX) maxX = pts[i];
          if (pts[i + 1] < minY) minY = pts[i + 1];
          if (pts[i + 1] > maxY) maxY = pts[i + 1];
        }
        if (maxX < -40 || maxY < -40 || minX > this.w + 40 || minY > this.h + 40) continue;

        // tail: slices that get brighter towards the head
        const span = to - from;
        ctx.lineCap = 'butt';
        for (let s = 0; s < SLICES; s++) {
          const a = (s / SLICES) * span;
          const b = ((s + 1) / SLICES) * span;
          const part = slicePolyline(pts, a, b + 0.5);
          if (part.length < 4) continue;
          // position of this slice within the full tail, so a clipped tail keeps its fade
          const f = (from + b - (local - p.tail)) / p.tail;
          ctx.globalAlpha = Math.min(1, f * f);
          ctx.strokeStyle = `rgb(${this.rgb})`;
          ctx.lineWidth = lw;
          strokePolyline(ctx, part);
        }
        // glow around the front third, and the head itself while it is on the trace
        const front = slicePolyline(pts, span * 0.62, span);
        if (front.length >= 4) {
          ctx.lineCap = 'round';
          ctx.globalAlpha = 0.2;
          ctx.lineWidth = lw * 3.4;
          strokePolyline(ctx, front);
        }
        if (local <= t.length) {
          const hx = pts[pts.length - 2];
          const hy = pts[pts.length - 1];
          ctx.globalAlpha = 1;
          ctx.shadowColor = `rgba(${this.rgb}, 0.9)`;
          ctx.shadowBlur = 12;
          ctx.fillStyle = `rgb(${this.rgb})`;
          ctx.beginPath();
          ctx.arc(hx, hy, lw * 0.95, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.shadowColor = 'transparent';
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    this.pulses = alive;
  }

  destroy(): void {
    this.setProbe(false);
    clearTimeout(this.scrollTimer);
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const p of this.pulses) this.finish(p);
    this.pulses = [];
    this.plan = null;
    this.ctx = null;
    this.buckets.clear();
    this.viaBuckets.clear();
  }
}

function strokePolyline(ctx: CanvasRenderingContext2D, pts: ArrayLike<number>): void {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.stroke();
}

/** The part of a polyline between two distances along it. */
export function slicePolyline(pts: ArrayLike<number>, from: number, to: number): number[] {
  const out: number[] = [];
  let acc = 0;
  for (let i = 2; i < pts.length; i += 2) {
    const ax = pts[i - 2];
    const ay = pts[i - 1];
    const bx = pts[i];
    const by = pts[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    const segEnd = acc + len;
    if (segEnd >= from && acc <= to && len > 0) {
      const t0 = Math.max(0, (from - acc) / len);
      const t1 = Math.min(1, (to - acc) / len);
      if (!out.length) out.push(ax + (bx - ax) * t0, ay + (by - ay) * t0);
      out.push(ax + (bx - ax) * t1, ay + (by - ay) * t1);
    }
    acc = segEnd;
    if (acc > to) break;
  }
  return out;
}

/** Liang-Barsky clip of a segment to a box. Returns null when outside. */
export function clipSegment(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): [number, number, number, number] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - minX, maxX - x1, y1 - minY, maxY - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
    } else {
      const r = q[i] / p[i];
      if (p[i] < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  return [x1 + dx * t0, y1 + dy * t0, x1 + dx * t1, y1 + dy * t1];
}
