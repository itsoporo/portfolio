/**
 * Cuts the hero name into the board with a laser, once, on load.
 *
 * The name is SVG outlines (lib/lettering.ts). The beam follows the edge of
 * each letter in turn, the way a galvo laser cuts a vector: round every curve,
 * outer edge first, then the counters. It is drawn like a welding laser:
 *
 *  - a white-hot ball where the beam meets the board, with a wide yellow and
 *    orange bloom that flickers,
 *  - a bead of molten edge behind it that cools from white through yellow,
 *    orange and red to the dark scorched line that is left for good,
 *  - spatter thrown back from the cut, each spark cooling as it falls.
 *
 * When a letter's outline closes, the mask inside it burns off and the copper
 * shows, white-hot for a moment (CSS, see Hero.astro).
 *
 * The name does not depend on any of this: with reduced motion, or if this
 * never runs, the finished lettering is simply shown.
 */

/** Room around the name for the bloom and the spatter, in CSS px. */
const BLEED = 110;
/** How long the whole cut should take, in ms, and the limits on beam speed (px per ms). */
const TARGET_MS = 3100;
const MIN_SPEED = 0.85;
const MAX_SPEED = 2.6;
/** Beam-off time while the head jumps to the next contour or letter, in ms. */
const JUMP_MS = 34;
const LETTER_JUMP_MS = 70;
/** How long a point on the bead stays visibly hot, in ms. */
const BEAD_MS = 780;
/** Spacing of the points sampled along each outline, in CSS px. */
const SAMPLE = 2.2;

type RGB = readonly [number, number, number];

/** A cooling body: white-hot, yellow, orange, red, then dark. [age 0..1, colour, opacity] */
const HEAT: readonly (readonly [number, RGB, number])[] = [
  [0, [255, 255, 244], 1],
  [0.08, [255, 244, 170], 1],
  [0.22, [255, 198, 70], 1],
  [0.42, [255, 128, 24], 0.95],
  [0.62, [214, 58, 10], 0.85],
  [0.82, [110, 24, 6], 0.6],
  [1, [26, 9, 3], 0],
];

function heat(age: number): [number, number, number, number] {
  let k = 1;
  while (k < HEAT.length - 1 && age > HEAT[k]![0]) k++;
  const [t0, c0, a0] = HEAT[k - 1]!;
  const [t1, c1, a1] = HEAT[k]!;
  const t = Math.min(1, Math.max(0, (age - t0) / (t1 - t0)));
  return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t, a0 + (a1 - a0) * t];
}

interface Contour {
  el: SVGPathElement;
  glyph: number;
  /** Sampled points along the outline, x then y, in canvas px. */
  pts: Float32Array;
  /** Length in canvas px. */
  len: number;
  /** When the beam starts and finishes it, in ms from the start. */
  t0: number;
  t1: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  ttl: number;
  size: number;
}

/** A point on the bead: where the beam was, and when. `gap` marks the first point after a jump. */
interface BeadPoint {
  x: number;
  y: number;
  t: number;
  gap: boolean;
}

/** Run the cut on the hero heading that holds the lettering. */
export function etchName(name: HTMLElement): void {
  const svg = name.querySelector<SVGSVGElement>('svg.name');
  const cuts = svg ? [...svg.querySelectorAll<SVGPathElement>('.name__cut')] : [];
  const fills = svg ? [...svg.querySelectorAll<SVGPathElement>('.name__fill')] : [];

  const finish = (): void => {
    name.removeAttribute('data-etching');
    name.setAttribute('data-etched', '');
    for (const cut of cuts) cut.style.removeProperty('stroke-dashoffset');
    for (const fill of fills) fill.removeAttribute('data-cut');
  };

  if (!svg || cuts.length === 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    finish();
    return;
  }

  const canvas = document.createElement('canvas');
  canvas.className = 'laser';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  const box = svg.getBoundingClientRect();
  const view = svg.viewBox.baseVal;
  if (!ctx || box.width === 0 || view.width === 0) {
    finish();
    return;
  }

  // ---- measure: the outlines in canvas px ----
  const scale = box.width / view.width;
  const cw = box.width + BLEED * 2;
  const ch = box.height + BLEED * 2;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${ch}px`;
  const host = name.getBoundingClientRect();
  canvas.style.left = `${box.left - host.left - BLEED}px`;
  canvas.style.top = `${box.top - host.top - BLEED}px`;
  ctx.scale(dpr, dpr);

  const contours: Contour[] = cuts.map((el) => {
    const units = el.getTotalLength();
    const len = units * scale;
    const count = Math.max(2, Math.ceil(len / SAMPLE) + 1);
    const pts = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const p = el.getPointAtLength((i / (count - 1)) * units);
      pts[i * 2] = (p.x - view.x) * scale + BLEED;
      pts[i * 2 + 1] = (p.y - view.y) * scale + BLEED;
    }
    return { el, glyph: Number(el.dataset.glyph ?? 0), pts, len, t0: 0, t1: 0 };
  });

  // ---- schedule: one beam, every contour in turn, at a constant speed ----
  const totalLen = contours.reduce((sum, c) => sum + c.len, 0);
  const speed = Math.min(MAX_SPEED, Math.max(MIN_SPEED, totalLen / TARGET_MS));
  let clock = 0;
  contours.forEach((c, i) => {
    if (i > 0) clock += contours[i - 1]!.glyph === c.glyph ? JUMP_MS : LETTER_JUMP_MS;
    c.t0 = clock;
    clock += c.len / speed;
    c.t1 = clock;
  });
  const cutMs = clock;
  /** For each letter, the time its last contour closes. */
  const closes = new Map<number, number>();
  for (const c of contours) closes.set(c.glyph, Math.max(closes.get(c.glyph) ?? 0, c.t1));

  name.append(canvas);
  name.setAttribute('data-etching', '');

  // ---- run ----
  const sparks: Spark[] = [];
  const bead: BeadPoint[] = [];
  let start = 0;
  let last = 0;
  let active = 0;
  let frame = 0;
  let drawnTo = 0; // sample index already laid into the bead on the active contour
  let fresh = true; // the next bead point starts a new stroke

  /** Position along a contour at a fraction of its length, and the direction of travel there. */
  const at = (c: Contour, f: number): [number, number, number, number] => {
    const n = c.pts.length / 2;
    const s = Math.min(n - 1.0001, Math.max(0, f * (n - 1)));
    const i = s | 0;
    const k = s - i;
    const x0 = c.pts[i * 2]!;
    const y0 = c.pts[i * 2 + 1]!;
    const x1 = c.pts[i * 2 + 2]!;
    const y1 = c.pts[i * 2 + 3]!;
    return [x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, x1 - x0, y1 - y0];
  };

  const spatter = (x: number, y: number, dx: number, dy: number, dtMs: number): void => {
    const norm = Math.hypot(dx, dy) || 1;
    const bx = -dx / norm; // back along the cut
    const by = -dy / norm;
    const count = Math.round((0.42 + Math.random() * 0.34) * dtMs);
    for (let i = 0; i < count; i++) {
      // most spatter sprays back from the cut in a wide fan; some goes anywhere
      const wild = Math.random() < 0.28;
      const spread = wild ? Math.random() * Math.PI * 2 : (Math.random() - 0.5) * 2.1;
      const cos = Math.cos(spread);
      const sin = Math.sin(spread);
      const ux = wild ? cos : bx * cos - by * sin;
      const uy = wild ? sin : bx * sin + by * cos;
      const v = 0.1 + Math.random() ** 2 * 0.95;
      sparks.push({
        x,
        y,
        vx: ux * v,
        vy: uy * v - 0.12 * Math.random(),
        life: 0,
        ttl: 240 + Math.random() ** 1.6 * 900,
        size: 0.7 + Math.random() * 1.5,
      });
    }
  };

  const drawBead = (now: number): void => {
    // Stroke the bead in short runs of similar age, oldest first so the hot end sits on top.
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const BAND = 6;
    for (let i = 0; i < bead.length - 1; ) {
      let j = i;
      ctx.beginPath();
      ctx.moveTo(bead[i]!.x, bead[i]!.y);
      while (j < bead.length - 1 && j - i < BAND && !bead[j + 1]!.gap) {
        j++;
        ctx.lineTo(bead[j]!.x, bead[j]!.y);
      }
      if (j === i) {
        i++;
        continue;
      }
      const age = (now - bead[(i + j) >> 1]!.t) / BEAD_MS;
      const [r, g, b, a] = heat(age);
      const hot = 1 - Math.min(1, age * 1.6);
      // the glow around the molten part
      if (hot > 0.02) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = `rgba(${r | 0}, ${(g * 0.82) | 0}, ${(b * 0.5) | 0}, ${0.2 * hot})`;
        ctx.lineWidth = 7 + 15 * hot;
        ctx.stroke();
      }
      // the bead itself
      ctx.globalCompositeOperation = age < 0.5 ? 'lighter' : 'source-over';
      ctx.strokeStyle = `rgba(${r | 0}, ${g | 0}, ${b | 0}, ${a})`;
      ctx.lineWidth = 2.2 + 3.4 * hot;
      ctx.stroke();
      i = j;
    }
    ctx.globalCompositeOperation = 'source-over';
  };

  const drawBall = (x: number, y: number, now: number): void => {
    const flicker = 0.82 + Math.random() * 0.36;
    ctx.globalCompositeOperation = 'lighter';

    // the bloom: light thrown across the board
    const wide = 96 * flicker;
    let g = ctx.createRadialGradient(x, y, 0, x, y, wide);
    g.addColorStop(0, 'rgba(255, 214, 120, 0.5)');
    g.addColorStop(0.3, 'rgba(255, 150, 40, 0.2)');
    g.addColorStop(1, 'rgba(255, 90, 10, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - wide, y - wide, wide * 2, wide * 2);

    // the ball: white core, yellow body, orange rim
    const ball = 25 * flicker;
    g = ctx.createRadialGradient(x, y, 0, x, y, ball);
    g.addColorStop(0, 'rgba(255, 255, 255, 1)');
    g.addColorStop(0.26, 'rgba(255, 252, 214, 1)');
    g.addColorStop(0.5, 'rgba(255, 224, 110, 0.85)');
    g.addColorStop(0.78, 'rgba(255, 150, 36, 0.35)');
    g.addColorStop(1, 'rgba(255, 96, 10, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, ball, 0, Math.PI * 2);
    ctx.fill();

    // the flare: thin rays that change every frame
    ctx.lineCap = 'round';
    const rays = 7;
    const spin = now * 0.004;
    for (let i = 0; i < rays; i++) {
      const angle = spin + (i / rays) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
      const reach = (18 + Math.random() * 40) * flicker;
      const ray = ctx.createLinearGradient(x, y, x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
      ray.addColorStop(0, 'rgba(255, 255, 240, 0.9)');
      ray.addColorStop(1, 'rgba(255, 190, 70, 0)');
      ctx.strokeStyle = ray;
      ctx.lineWidth = 0.8 + Math.random() * 1.3;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  };

  const drawSparks = (dtMs: number): void => {
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    const drag = Math.pow(0.9972, dtMs);
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]!;
      s.life += dtMs;
      if (s.life >= s.ttl) {
        sparks[i] = sparks[sparks.length - 1]!;
        sparks.pop();
        continue;
      }
      s.vy += 0.00115 * dtMs;
      s.vx *= drag;
      s.vy *= drag;
      const px = s.x;
      const py = s.y;
      s.x += s.vx * dtMs;
      s.y += s.vy * dtMs;
      const age = s.life / s.ttl;
      // sparks are small, so they cool faster than the bead: skip straight through white
      const [r, g, b] = heat(0.06 + age * 0.72);
      const fade = age < 0.7 ? 1 : 1 - (age - 0.7) / 0.3;
      ctx.strokeStyle = `rgba(${r | 0}, ${g | 0}, ${b | 0}, ${fade})`;
      ctx.lineWidth = s.size * (1 - age * 0.55);
      // a streak from where it was, stretched a little so fast sparks read as lines
      ctx.beginPath();
      ctx.moveTo(px - s.vx * 9, py - s.vy * 9);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  };

  const step = (now: number): void => {
    if (!start) {
      start = now;
      last = now;
    }
    const t = now - start;
    const dtMs = Math.min(now - last, 40);
    last = now;
    ctx.clearRect(0, 0, cw, ch);

    // finish every contour the beam has left behind
    while (active < contours.length && t >= contours[active]!.t1) {
      const done = contours[active]!;
      for (let i = drawnTo; i < done.pts.length / 2; i++) {
        bead.push({ x: done.pts[i * 2]!, y: done.pts[i * 2 + 1]!, t: start + done.t1, gap: fresh });
        fresh = false;
      }
      done.el.style.strokeDashoffset = '0';
      active++;
      drawnTo = 0;
      fresh = true;
    }
    // light the copper of each letter whose outline has closed
    for (const fill of fills) {
      if (fill.hasAttribute('data-cut')) continue;
      const closed = closes.get(Number(fill.dataset.glyph ?? -1));
      if (closed !== undefined && t >= closed) fill.setAttribute('data-cut', '');
    }

    let ballX = 0;
    let ballY = 0;
    let cutting = false;
    const c = contours[active];
    if (c && t >= c.t0) {
      const f = (t - c.t0) / (c.t1 - c.t0);
      c.el.style.strokeDashoffset = String(1 - f);
      const [x, y, dx, dy] = at(c, f);
      // lay down the bead up to the beam, each point stamped with when the beam passed it
      const upTo = Math.floor(f * (c.pts.length / 2 - 1));
      for (let i = drawnTo; i <= upTo; i++) {
        const when = start + c.t0 + (i / (c.pts.length / 2 - 1)) * (c.t1 - c.t0);
        bead.push({ x: c.pts[i * 2]!, y: c.pts[i * 2 + 1]!, t: when, gap: fresh });
        fresh = false;
      }
      drawnTo = upTo + 1;
      bead.push({ x, y, t: now, gap: false });
      spatter(x, y, dx, dy, dtMs);
      ballX = x;
      ballY = y;
      cutting = true;
    }

    // drop the part of the bead that has gone cold
    let cold = 0;
    while (cold < bead.length && now - bead[cold]!.t > BEAD_MS) cold++;
    if (cold > 0) {
      bead.splice(0, cold);
      if (bead[0]) bead[0].gap = true;
    }

    drawBead(now);
    // the live head of the bead is re-added each frame, so take it back off
    if (cutting) bead.pop();
    drawSparks(dtMs);
    if (cutting) drawBall(ballX, ballY, now);

    if (t < cutMs || bead.length > 0 || sparks.length > 0) {
      frame = requestAnimationFrame(step);
    } else {
      canvas.remove();
      // leave the last letters time to cool before the etching state is dropped
      window.setTimeout(finish, 900);
    }
  };

  frame = requestAnimationFrame(step);

  // If the tab is hidden mid-cut the frames stop; do not leave the name half cut.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && canvas.isConnected) {
      cancelAnimationFrame(frame);
      canvas.remove();
      finish();
    }
  });
}
