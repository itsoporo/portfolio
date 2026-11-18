/**
 * The portrait display: a picture made by a grid of rotating panes, the way a
 * mechanical mirror works.
 *
 * Every pane is a gold tile on a vertical axle with a small servo behind it.
 * Face-on, the tile fills its cell and reads bright. Turned edge-on, it shows
 * almost nothing of itself and you look past it into the dark cavity, at the
 * axle and the motor. So brightness is not a colour that changes: it is how
 * far the tile has physically turned. 10,000 of them at the right angles make
 * a face.
 *
 * It is meant to look like hardware, so nothing moves in unison:
 *
 *  - The driver addresses the panes in an order (a column scan, interlaced
 *    rows, or a random dissolve), and every pane answers with its own lag.
 *  - Every pane has its own spring and friction, so each one swings round and
 *    rattles to rest a little differently.
 *  - A few chatter (swing back and forth before they latch), and a few are
 *    slow to respond at all.
 *  - On power-up it runs a self-test, flashing test patterns before the
 *    picture is loaded.
 *
 * It starts coarse (10 x 10), where each pane and its motor are plain to see,
 * and re-divides into finer grids as the visitor scrolls it up the screen,
 * ending at the full 100 x 100.
 *
 * The pointer is a nozzle. While it moves it lets out a stream, and the stream
 * leaves in the direction the pointer was travelling, faster than the pointer
 * itself, so it shoots on ahead and keeps going when the hand stops. Under it
 * is a small real fluid simulation: the stream is carried along by its own
 * momentum, rolls up at its edges, spreads, and runs off the panel. A pane is
 * not moved by the pointer being near it. It is moved by the stream washing
 * over it, which flips it towards its opposite, and it shakes back on its own
 * spring once the stream has passed. A click or a tap is a splash.
 *
 * Nothing here is needed to see the picture: with reduced motion the finished
 * grid is drawn once, and without JavaScript the page shows the photo itself.
 */

/** Panes along one side at full resolution. */
const FULL = 100;
/** The grids it steps through on the way there. */
const LEVELS = [10, 20, 50, 100];
/** How far through the scroll range each level starts (see `progress`). */
const THRESHOLDS = [0.1, 0.42, 0.68, 0.9];
/** Shortest time each level is shown before the next may start, in ms. The first covers the self-test. */
const LEVEL_HOLD = [1900, 700, 650, 0];

/**
 * A pane's state is one number, `a`, from -1 to 1. It maps straight onto the
 * angle the tile has turned through: 1 is face-on, -1 is edge-on.
 */
const turn = (a: number): number => (1 - a) * (Math.PI / 4);
/** Furthest a pane turns for the darkest tone: just short of edge-on. */
const MAX_TURN = (86 * Math.PI) / 180;

/** Shades the tile faces are drawn in. */
const SHADES = 40;
/** Parked before power-up: turned well open, so the first thing you see is the motors. */
const PARKED = -0.72;
/** The two ends of travel, used by the test patterns and by chatter. */
const ON = 0.9;
const OFF = -0.88;

/**
 * The fluid over the panel is simulated on a coarse grid, far coarser than the
 * panes, which is what makes neighbouring panes move together. Speeds are in
 * panel widths per second.
 */
const AIR = 40;
/** Width of the nozzle, as a fraction of the panel (a standard deviation). */
const NOZZLE = 0.04;
/** A pointer slower than this lets nothing out. */
const MOVING = 0.3;
/** The stream leaves at this multiple of the pointer's speed, within these limits. */
const JET = 1.9;
const JET_MIN = 1.4;
const JET_MAX = 9;
/** How much the nozzle lets out per second at full flow. */
const FLOW = 50;
/** The most fluid a cell holds. */
const FULL_CELL = 1.5;
/** How quickly the stream loses its speed, and how quickly it thins out, per second. */
const SLOW = 0.55;
const THIN = 0.6;
/** Passes of the pressure solve. This is what makes the stream roll and curl instead of smearing. */
const PRESSURE = 16;
/**
 * How quickly a pane that has been hit gets over it, per second. The stream is
 * quicker than a pane can turn, so each cell remembers the most that has just
 * passed over it, and the panes answer to that: the stream leaves a wake.
 */
const RECOVER = 2.6;
/** Less fluid than this over a pane and it is dry. */
const WET = 0.03;
/** How far a soaked pane is turned towards its opposite, and how hard the stream makes it flutter. */
const FLIP = 1.85;
const FLUTTER = 0.22;
/** A pane is at rest below these. */
const REST_ANGLE = 0.006;
const REST_SPEED = 0.03;

/** Cells at least this big (CSS px) are drawn with their full mechanism. */
const DETAIL = 14;
/** Below DETAIL, cells at least this big still get an axle and a motor. */
const MEDIUM = 7;
const CAVITY = '#050606';
const AXLE = '#8b9199';
const BRASS = '#b08a3c';
/** The small hobby servo everyone recognises. */
const SERVO = '#1f5fa8';
const SERVO_DARK = '#123c6e';
const BACK = '#3d4147'; // the unfinished back of a tile

type RGB = [number, number, number];
/** Where a pane should end up, given its column and row. */
type Goal = (i: number, j: number) => number;
/** When the driver gets round to a pane, in ms, given its position as fractions of the panel. */
type Order = (u: number, v: number, i: number, j: number) => number;

function parseColor(ctx: CanvasRenderingContext2D, value: string, fallback: string): RGB {
  ctx.fillStyle = fallback;
  ctx.fillStyle = value.trim() || fallback;
  const hex = String(ctx.fillStyle);
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (m) return [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
  const rgb = /rgba?\(([^)]+)\)/.exec(hex)?.[1]?.split(',').map((n) => parseFloat(n));
  return rgb && rgb.length >= 3 ? [rgb[0]!, rgb[1]!, rgb[2]!] : [0, 0, 0];
}

const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const css = (c: RGB): string => `rgb(${c[0] | 0} ${c[1] | 0} ${c[2] | 0})`;

/**
 * The state a pane needs for a tone from 0 (black) to 1 (full gold).
 * A tile turned through an angle shows cos(angle) of its width, and its face
 * also catches less light, about 0.3 + 0.7 cos(angle). The tone is the product,
 * so the cosine comes from solving 0.7c² + 0.3c = tone.
 */
function stateFor(tone: number): number {
  const c = (-0.3 + Math.sqrt(0.09 + 2.8 * Math.min(1, Math.max(0, tone)))) / 1.4;
  const angle = Math.min(MAX_TURN, Math.acos(Math.min(1, c)));
  return 1 - angle / (Math.PI / 4);
}

/** Average the full-resolution picture down to an n x n grid of pane states. */
function targetsFor(lum: Float32Array, n: number): Float32Array {
  const out = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    const y0 = Math.floor((j * FULL) / n);
    const y1 = Math.max(y0 + 1, Math.floor(((j + 1) * FULL) / n));
    for (let i = 0; i < n; i++) {
      const x0 = Math.floor((i * FULL) / n);
      const x1 = Math.max(x0 + 1, Math.floor(((i + 1) * FULL) / n));
      let sum = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += lum[y * FULL + x]!;
      out[j * n + i] = stateFor(sum / ((y1 - y0) * (x1 - x0)));
    }
  }
  return out;
}

/** The ways the driver walks the panel. Each returns a time in ms for a pane. */
const ORDERS: Record<'columns' | 'interlaced' | 'dissolve' | 'corner', Order> = {
  /** one column after another, left to right */
  columns: (u) => u * 620,
  /** every other row first, then the rows between */
  interlaced: (_u, v, _i, j) => (j % 2 === 0 ? 0 : 430) + v * 380,
  /** no order at all */
  dissolve: () => Math.random() * 760,
  /** diagonally, from the top-left corner */
  corner: (u, v) => ((u + v) / 2) * 560,
};

export function initPanes(canvas: HTMLCanvasElement, readout: HTMLElement | null): void {
  const encoded = canvas.dataset.panes;
  const ctx = canvas.getContext('2d');
  if (!encoded || !ctx) return;

  // ---- the picture ----
  const bytes = atob(encoded);
  if (bytes.length !== FULL * FULL) return;
  const lum = new Float32Array(FULL * FULL);
  for (let i = 0; i < lum.length; i++) lum[i] = bytes.charCodeAt(i) / 255;
  const pictures = LEVELS.map((n) => targetsFor(lum, n));

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ---- state: one entry per pane ----
  let level = -1; // -1: powered off, parked
  let n = LEVELS[0]!;
  let angle: Float32Array = new Float32Array(n * n).fill(PARKED);
  let speed: Float32Array = new Float32Array(n * n);
  /** where the servo is driving the pane right now */
  let target: Float32Array = new Float32Array(n * n).fill(PARKED);
  /** where the driver wants it once it has been addressed */
  let goal: Float32Array = new Float32Array(n * n).fill(PARKED);
  /** ms until the pane acts on its next command; 0 when it has none */
  let delay: Float32Array = new Float32Array(n * n);
  /** swings still to make before the pane latches on its goal */
  let chatter: Uint8Array = new Uint8Array(n * n);
  /** each pane's own spring and friction */
  let stiff: Float32Array = new Float32Array(n * n).fill(300);
  let damp: Float32Array = new Float32Array(n * n).fill(14);
  /** how much wind each pane catches, and where it is in its own flutter */
  let sail: Float32Array = new Float32Array(n * n).fill(1);
  let phase: Float32Array = new Float32Array(n * n);

  // ---- the fluid ----
  let velX: Float32Array = new Float32Array(AIR * AIR);
  let velY: Float32Array = new Float32Array(AIR * AIR);
  /** how much of the stream is over each cell */
  let fluid: Float32Array = new Float32Array(AIR * AIR);
  /** the most that has lately passed over each cell, fading: what the panes feel */
  const soaked = new Float32Array(AIR * AIR);
  let spareA: Float32Array = new Float32Array(AIR * AIR);
  let spareB: Float32Array = new Float32Array(AIR * AIR);
  let pressure: Float32Array = new Float32Array(AIR * AIR);
  let pressureNext: Float32Array = new Float32Array(AIR * AIR);
  const squeeze = new Float32Array(AIR * AIR);
  /** the most fluid over any cell after the last step; 0 when the panel is dry */
  let blowing = 0;

  let size = 0; // CSS px, square
  let dpr = 1;
  /** face colour of a tile by how squarely it faces the light, dark to bright */
  let ramp: RGB[] = [];
  let rampCss: string[] = [];
  let edgeCss = '#6b5118';
  let frame = 0;
  let last = 0;
  let levelAt = 0;
  let visible = false;
  let twitchTimer = 0;
  let pointerX = -1;
  let pointerY = -1;
  let pointerOn = false;
  /** where the pointer was at the last step, and how fast it is going (panel widths per second) */
  let lastX = -1;
  let lastY = -1;
  let pointerVX = 0;
  let pointerVY = 0;
  const timers = new Set<number>();

  const buckets: number[][] = Array.from({ length: SHADES + 1 }, () => []);

  // ---- colour: a gold tile, from turned away to square on ----
  const readColours = (): void => {
    const cs = getComputedStyle(canvas);
    const goldLo = parseColor(ctx, cs.getPropertyValue('--gold-lo'), '#9c7a2a');
    const gold = parseColor(ctx, cs.getPropertyValue('--gold'), '#d9b65c');
    const goldHi = parseColor(ctx, cs.getPropertyValue('--gold-hi'), '#f6e3a1');
    const stops: [number, RGB][] = [
      [0, mix(goldLo, [0, 0, 0], 0.62)],
      [0.45, goldLo],
      [0.8, gold],
      [1, mix(goldHi, [255, 255, 255], 0.2)],
    ];
    ramp = [];
    for (let s = 0; s < SHADES; s++) {
      const t = s / (SHADES - 1);
      let k = 1;
      while (k < stops.length - 1 && t > stops[k]![0]) k++;
      const [t0, c0] = stops[k - 1]!;
      const [t1, c1] = stops[k]!;
      ramp.push(mix(c0, c1, (t - t0) / (t1 - t0)));
    }
    rampCss = ramp.map(css);
    edgeCss = css(mix(goldLo, [0, 0, 0], 0.35));
  };

  const shadeOf = (c: number): number => (c <= 0 ? 0 : c >= 1 ? SHADES - 1 : (c * (SHADES - 1) + 0.5) | 0);

  // ---- drawing ----

  /**
   * One pane with its whole mechanism, in a cell of side `s` at (x, y):
   * the cavity, the servo and its axle, and the tile turned through `th`.
   */
  const drawPane = (x: number, y: number, s: number, th: number): void => {
    const cx = x + s / 2;
    const inset = Math.max(0.5, s * 0.04);
    const rich = s >= 24;

    // the cavity the mechanism sits in
    ctx.fillStyle = '#0c0d0e';
    ctx.fillRect(x + inset, y + inset, s - inset * 2, s - inset * 2);
    ctx.fillStyle = 'rgb(0 0 0 / 0.55)';
    ctx.fillRect(x + inset, y + inset, s - inset * 2, s * 0.1);

    // the servo, at the bottom, and its leads
    const bodyW = s * 0.44;
    const bodyH = s * 0.2;
    const bodyY = y + s * 0.7;
    if (rich) {
      ctx.lineWidth = Math.max(0.75, s * 0.022);
      const lead = ['#b3322a', '#3a2a22', '#d68a1f'];
      for (let k = 0; k < 3; k++) {
        const ly = bodyY + bodyH * (0.3 + k * 0.22);
        ctx.strokeStyle = lead[k]!;
        ctx.beginPath();
        ctx.moveTo(cx + bodyW / 2, ly);
        ctx.lineTo(x + s - inset, ly + s * 0.05);
        ctx.stroke();
      }
    }
    ctx.fillStyle = SERVO;
    ctx.fillRect(cx - bodyW / 2, bodyY, bodyW, bodyH);
    ctx.fillStyle = SERVO_DARK;
    ctx.fillRect(cx - bodyW / 2, bodyY + bodyH * 0.62, bodyW, bodyH * 0.38);
    // its mounting ears
    ctx.fillStyle = SERVO_DARK;
    ctx.fillRect(cx - bodyW * 0.68, bodyY + bodyH * 0.18, bodyW * 1.36, bodyH * 0.2);
    if (rich) {
      ctx.fillStyle = '#c9cdd3';
      ctx.beginPath();
      ctx.arc(cx - bodyW * 0.6, bodyY + bodyH * 0.28, s * 0.018, 0, Math.PI * 2);
      ctx.arc(cx + bodyW * 0.6, bodyY + bodyH * 0.28, s * 0.018, 0, Math.PI * 2);
      ctx.fill();
    }

    // the axle the tile turns on, with a bushing at the top
    const axleW = Math.max(1, s * 0.05);
    ctx.fillStyle = AXLE;
    ctx.fillRect(cx - axleW / 2, y + s * 0.09, axleW, s * 0.63);
    ctx.fillStyle = BRASS;
    ctx.beginPath();
    ctx.arc(cx, y + s * 0.1, Math.max(1, s * 0.055), 0, Math.PI * 2);
    ctx.arc(cx, bodyY, Math.max(1, s * 0.075), 0, Math.PI * 2);
    ctx.fill();

    // the tile, turned through `th` about the axle
    const c = Math.cos(th);
    const sn = Math.sin(th);
    const hw = (s / 2 - inset * 1.5) * c; // signed: negative once it has swung past edge-on
    const hh = s * 0.435;
    const cy = y + s * 0.5;
    const depth = 0.13 * sn; // the edge coming towards you looks taller
    const xl = cx - hw;
    const xr = cx + hw;
    const hl = hh * (1 - depth);
    const hr = hh * (1 + depth);

    // its shadow on the back of the cavity
    ctx.fillStyle = 'rgb(0 0 0 / 0.4)';
    ctx.beginPath();
    ctx.moveTo(xl + s * 0.05, cy - hl + s * 0.05);
    ctx.lineTo(xr + s * 0.05, cy - hr + s * 0.05);
    ctx.lineTo(xr + s * 0.05, cy + hr + s * 0.05);
    ctx.lineTo(xl + s * 0.05, cy + hl + s * 0.05);
    ctx.closePath();
    ctx.fill();

    // the thickness of the tile, seen on the edge that has come forward
    const thick = s * 0.075 * sn;
    if (c > 0 && Math.abs(thick) > 0.3) {
      ctx.fillStyle = edgeCss;
      ctx.fillRect(xr, cy - hr, thick, hr * 2);
    }

    if (c <= 0) {
      ctx.fillStyle = BACK;
    } else {
      // lit from the front: brighter on the near edge, falling away across the face
      const far = ramp[shadeOf(c * 0.82)]!;
      const near = ramp[shadeOf(Math.min(1, c * 1.05))]!;
      const face = ctx.createLinearGradient(xl, 0, xr, 0);
      face.addColorStop(0, css(far));
      face.addColorStop(1, css(near));
      ctx.fillStyle = face;
    }
    ctx.beginPath();
    ctx.moveTo(xl, cy - hl);
    ctx.lineTo(xr, cy - hr);
    ctx.lineTo(xr, cy + hr);
    ctx.lineTo(xl, cy + hl);
    ctx.closePath();
    ctx.fill();

    // a glint along the top when it is nearly square on, and the clamp on the axle
    if (c > 0.86) {
      ctx.fillStyle = `rgb(255 255 255 / ${0.3 * (c - 0.86) * 7})`;
      ctx.fillRect(xl, cy - hl, xr - xl, Math.max(0.75, s * 0.03));
    }
    if (rich && c > 0.15) {
      ctx.fillStyle = 'rgb(40 26 4 / 0.55)';
      ctx.beginPath();
      ctx.arc(cx, cy - hh * 0.78, s * 0.022, 0, Math.PI * 2);
      ctx.arc(cx, cy + hh * 0.78, s * 0.022, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  /** Small panes: no room for detail, so every tile is one rectangle as wide as its turn leaves it. */
  const drawFine = (cell: number): void => {
    const gap = cell >= MEDIUM ? Math.max(1, cell * 0.1) : Math.max(0.5, cell * 0.14);
    const plate = cell - gap;
    const count = angle.length;

    if (cell >= MEDIUM) {
      // what is behind the tiles: a motor and an axle in every cell
      ctx.fillStyle = SERVO_DARK;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        ctx.rect((i % n) * cell + cell * 0.28, ((i / n) | 0) * cell + cell * 0.66, cell * 0.44, cell * 0.22);
      }
      ctx.fill();
      ctx.fillStyle = AXLE;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        ctx.rect((i % n) * cell + cell / 2 - 0.5, ((i / n) | 0) * cell + gap / 2, 1, plate * 0.7);
      }
      ctx.fill();
    }

    for (const bucket of buckets) bucket.length = 0;
    for (let i = 0; i < count; i++) {
      const c = Math.cos(turn(angle[i]!));
      buckets[c <= 0 ? SHADES : shadeOf(c)]!.push(i);
    }
    const sliver = Math.max(0.3, cell * 0.07); // edge-on, a tile still shows its thickness
    for (let s = 0; s <= SHADES; s++) {
      const bucket = buckets[s]!;
      if (bucket.length === 0) continue;
      ctx.fillStyle = s === SHADES ? BACK : rampCss[s]!;
      ctx.beginPath();
      for (const i of bucket) {
        const c = Math.abs(Math.cos(turn(angle[i]!)));
        const w = Math.max(sliver, plate * c);
        ctx.rect((i % n) * cell + (cell - w) / 2, ((i / n) | 0) * cell + gap / 2, w, plate);
      }
      ctx.fill();
    }
  };

  const draw = (): void => {
    if (size === 0) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = CAVITY;
    ctx.fillRect(0, 0, size, size);
    const cell = size / n;
    if (cell >= DETAIL) {
      for (let i = 0; i < angle.length; i++) {
        drawPane((i % n) * cell, ((i / n) | 0) * cell, cell, turn(angle[i]!));
      }
    } else {
      drawFine(cell);
    }
  };

  // ---- the stream ----

  /** Let fluid out at a point, already moving at (vx, vy). */
  const emit = (px: number, py: number, vx: number, vy: number, amount: number, spread = NOZZLE): void => {
    const gx = (px / size) * AIR - 0.5;
    const gy = (py / size) * AIR - 0.5;
    const sigma = spread * AIR;
    const r = Math.ceil(sigma * 2.8);
    for (let j = Math.max(0, Math.floor(gy) - r); j <= Math.min(AIR - 1, Math.ceil(gy) + r); j++) {
      for (let i = Math.max(0, Math.floor(gx) - r); i <= Math.min(AIR - 1, Math.ceil(gx) + r); i++) {
        const d2 = (i - gx) * (i - gx) + (j - gy) * (j - gy);
        const w = Math.exp(-d2 / (2 * sigma * sigma));
        const k = j * AIR + i;
        // what is already there is swept along with what comes out
        const take = Math.min(1, w * 0.9);
        velX[k]! += (vx - velX[k]!) * take;
        velY[k]! += (vy - velY[k]!) * take;
        fluid[k] = Math.min(FULL_CELL, fluid[k]! + w * amount);
      }
    }
    if (blowing < WET) blowing = WET;
  };

  /** A splash: fluid thrown outwards from a point in a ring. */
  const puff = (px: number, py: number): void => {
    const gx = (px / size) * AIR - 0.5;
    const gy = (py / size) * AIR - 0.5;
    const ring = 0.07 * AIR;
    for (let j = 0; j < AIR; j++) {
      for (let i = 0; i < AIR; i++) {
        const dx = i - gx;
        const dy = j - gy;
        const d = Math.hypot(dx, dy);
        if (d > ring * 3) continue;
        const k = j * AIR + i;
        fluid[k] = Math.min(FULL_CELL, fluid[k]! + 1.2 * Math.exp(-(d * d) / (2 * ring * ring)));
        if (d < 0.01) continue;
        // fastest a little way out from the middle
        const speed = (d / ring) * Math.exp(1 - d / ring) * 3.4;
        velX[k]! += (dx / d) * speed;
        velY[k]! += (dy / d) * speed;
      }
    }
    if (blowing < WET) blowing = WET;
  };

  /** A cell of the grid; beyond the edge of the panel there is nothing. */
  const cellAt = (field: Float32Array, i: number, j: number): number =>
    i < 0 || j < 0 || i >= AIR || j >= AIR ? 0 : field[j * AIR + i]!;
  /** The same, but the edge value carries on past the edge, so the stream can run off the panel. */
  const edgeAt = (field: Float32Array, i: number, j: number): number =>
    field[(j < 0 ? 0 : j >= AIR ? AIR - 1 : j) * AIR + (i < 0 ? 0 : i >= AIR ? AIR - 1 : i)]!;

  /** A field at any point of the grid, between its cells. */
  const sample = (field: Float32Array, x: number, y: number): number => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const top = cellAt(field, i, j) * (1 - fx) + cellAt(field, i + 1, j) * fx;
    const bottom = cellAt(field, i, j + 1) * (1 - fx) + cellAt(field, i + 1, j + 1) * fx;
    return top * (1 - fy) + bottom * fy;
  };

  /** Carry a field along with the flow for `drift` (seconds times cells per panel), losing `keep` of it. */
  const carry = (field: Float32Array, into: Float32Array, drift: number, keep: number): void => {
    for (let j = 0; j < AIR; j++) {
      for (let i = 0; i < AIR; i++) {
        const k = j * AIR + i;
        into[k] = sample(field, i - velX[k]! * drift, j - velY[k]! * drift) * keep;
      }
    }
  };

  /**
   * Move the fluid on by `dt` seconds. The pointer lets a stream out along the
   * way it is going; then the stream is carried by its own speed, squeezed so
   * that it cannot pile up (which is what makes it roll and curl), and thinned.
   */
  const stepAir = (dt: number): void => {
    if (pointerOn && size > 0 && dt > 0) {
      const rawX = (pointerX - lastX) / size / dt;
      const rawY = (pointerY - lastY) / size / dt;
      pointerVX += (rawX - pointerVX) * 0.5;
      pointerVY += (rawY - pointerVY) * 0.5;
      const v = Math.hypot(pointerVX, pointerVY);
      if (v > MOVING) {
        const jet = Math.min(JET_MAX, Math.max(JET_MIN, v * JET));
        const jx = (pointerVX / v) * jet;
        const jy = (pointerVY / v) * jet;
        // more comes out the faster the hand goes, and all along the stroke
        const flow = Math.min(1, (v - MOVING) / 0.9) * FLOW * dt;
        const strokes = Math.min(6, 1 + Math.floor(Math.hypot(pointerX - lastX, pointerY - lastY) / (NOZZLE * size)));
        for (let s = 1; s <= strokes; s++) {
          const t = s / strokes;
          emit(lastX + (pointerX - lastX) * t, lastY + (pointerY - lastY) * t, jx, jy, flow / strokes);
        }
      } else if (v < 0.02) {
        pointerVX = 0;
        pointerVY = 0;
      }
      lastX = pointerX;
      lastY = pointerY;
    } else {
      pointerVX = 0;
      pointerVY = 0;
    }

    if (blowing === 0) return;

    // 1. the flow carries itself along
    const drift = dt * AIR;
    const keepSpeed = Math.exp(-dt * SLOW);
    carry(velX, spareA, drift, keepSpeed);
    carry(velY, spareB, drift, keepSpeed);
    [velX, spareA] = [spareA, velX];
    [velY, spareB] = [spareB, velY];

    // 2. squeeze: find the pressure that stops fluid piling up anywhere, and let it push back
    for (let j = 0; j < AIR; j++) {
      for (let i = 0; i < AIR; i++) {
        squeeze[j * AIR + i] =
          0.5 * (edgeAt(velX, i + 1, j) - edgeAt(velX, i - 1, j) + edgeAt(velY, i, j + 1) - edgeAt(velY, i, j - 1));
      }
    }
    for (let pass = 0; pass < PRESSURE; pass++) {
      for (let j = 0; j < AIR; j++) {
        for (let i = 0; i < AIR; i++) {
          const k = j * AIR + i;
          pressureNext[k] =
            (cellAt(pressure, i - 1, j) + cellAt(pressure, i + 1, j) + cellAt(pressure, i, j - 1) + cellAt(pressure, i, j + 1) - squeeze[k]!) /
            4;
        }
      }
      [pressure, pressureNext] = [pressureNext, pressure];
    }
    for (let j = 0; j < AIR; j++) {
      for (let i = 0; i < AIR; i++) {
        const k = j * AIR + i;
        velX[k]! -= 0.5 * (cellAt(pressure, i + 1, j) - cellAt(pressure, i - 1, j));
        velY[k]! -= 0.5 * (cellAt(pressure, i, j + 1) - cellAt(pressure, i, j - 1));
      }
    }

    // 3. the flow carries the fluid, which thins as it goes
    carry(fluid, spareA, drift, Math.exp(-dt * THIN));
    [fluid, spareA] = [spareA, fluid];

    // 4. the wake: what has just passed stays on the panes a moment longer
    const fade = Math.exp(-dt * RECOVER);
    let peak = 0;
    for (let k = 0; k < fluid.length; k++) {
      const was = soaked[k]! * fade;
      const now = fluid[k]! > was ? fluid[k]! : was;
      soaked[k] = now;
      if (now > peak) peak = now;
    }
    if (peak < WET) {
      // dry again: stop everything, so nothing drifts on unseen
      fluid.fill(0);
      soaked.fill(0);
      velX.fill(0);
      velY.fill(0);
      pressure.fill(0);
      peak = 0;
    }
    blowing = peak;
  };

  // ---- simulation ----
  const step = (now: number): void => {
    frame = 0;
    const dtMs = Math.min(now - last, 34);
    last = now;
    stepAir(dtMs / 1000);
    // two half steps: the stiffest panes are too quick for one step per frame
    const dt = dtMs / 2000;
    const windy = blowing > 0;
    const seconds = now / 1000;
    const toAir = AIR / n;
    let moving = false;

    for (let i = 0; i < angle.length; i++) {
      // act on a pending command when its time comes
      if (delay[i]! > 0) {
        moving = true;
        delay[i]! -= dtMs;
        if (delay[i]! <= 0) {
          if (chatter[i]! > 0) {
            // a bouncing contact: swing the pane to the far end and try again shortly
            chatter[i]!--;
            target[i] = target[i]! > 0 ? OFF : ON;
            delay[i] = 60 + Math.random() * 120;
          } else {
            target[i] = goal[i]!;
            delay[i] = 0;
          }
        }
      }

      let aim = target[i]!;
      if (windy) {
        const wet = sample(soaked, ((i % n) + 0.5) * toAir - 0.5, (((i / n) | 0) + 0.5) * toAir - 0.5);
        if (wet > WET) {
          // The stream turns a pane towards its opposite: bright ones go dark
          // and dark ones bright, so the stream shows wherever it runs. The
          // more of it there is, the further the pane goes, and the harder it
          // flutters at its own rate.
          const soak = wet > 1 ? 1 : wet;
          const ph = phase[i]!;
          aim += (-aim * FLIP * soak + soak * FLUTTER * Math.sin(ph + seconds * (11 + ph * 2.2))) * sail[i]!;
          if (aim < -1.3) aim = -1.3;
          else if (aim > 1.3) aim = 1.3;
        }
      }

      let a = angle[i]!;
      let v = speed[i]!;
      const k = stiff[i]!;
      const c = damp[i]!;
      v += ((aim - a) * k - v * c) * dt;
      a += v * dt;
      v += ((aim - a) * k - v * c) * dt;
      a += v * dt;
      // the end stops: a pane cannot swing past its travel, it bounces off
      if (a > 1.14) {
        a = 1.14;
        v *= -0.35;
      } else if (a < -1.14) {
        a = -1.14;
        v *= -0.35;
      }
      speed[i] = v;
      angle[i] = a;
      if (!moving && (Math.abs(aim - a) > REST_ANGLE || Math.abs(v) > REST_SPEED)) moving = true;
    }

    draw();
    if (moving || windy || pointerVX !== 0 || pointerVY !== 0) frame = requestAnimationFrame(step);
  };

  const wake = (): void => {
    if (frame || reduced.matches) return;
    last = performance.now();
    frame = requestAnimationFrame(step);
  };

  /**
   * Send a command to every pane. `order` is when the driver reaches each one;
   * on top of that every pane adds its own lag, a few are slow, and a few
   * chatter before they latch.
   */
  const address = (to: Goal, order: Order, opts: { lag?: number; chatter?: number; slow?: number } = {}): void => {
    const lag = opts.lag ?? 150;
    const chatterShare = opts.chatter ?? 0.05;
    const slowShare = opts.slow ?? 0.012;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        goal[k] = to(i, j);
        let wait = 1 + order((i + 0.5) / n, (j + 0.5) / n, i, j) + Math.random() * lag;
        const roll = Math.random();
        if (roll < slowShare) wait += 350 + Math.random() * 900;
        chatter[k] = roll > 1 - chatterShare ? 1 + ((Math.random() * 3) | 0) : 0;
        delay[k] = wait;
      }
    }
    wake();
  };

  const later = (ms: number, run: () => void): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      run();
    }, ms);
    timers.add(id);
  };

  /** Power-up: the servos kick, then the driver flashes its test patterns, then loads the picture. */
  const selfTest = (): void => {
    const picture = pictures[0]!;
    const quick = { lag: 110, chatter: 0.09, slow: 0 };
    // inrush: everything twitches as the supply comes up
    for (let k = 0; k < speed.length; k++) speed[k]! += (Math.random() - 0.4) * 8;
    wake();
    const checker: Goal = (i, j) => ((i + j) % 2 === 0 ? ON : OFF);
    const inverse: Goal = (i, j) => ((i + j) % 2 === 0 ? OFF : ON);
    const stripes: Goal = (i) => (i % 2 === 0 ? ON : OFF);
    later(260, () => address(checker, () => 0, quick));
    later(600, () => address(inverse, () => 0, quick));
    later(930, () => address(stripes, ORDERS.columns, { ...quick, lag: 70 }));
    later(1380, () => address((i, j) => picture[j * n + i]!, ORDERS.interlaced, { lag: 180, chatter: 0.07 }));
  };

  /**
   * Give every pane of a new grid its own spring. Big panes are heavy: they
   * swing round slowly enough to watch. Small ones snap.
   */
  const temper = (count: number, heavy: boolean): void => {
    stiff = new Float32Array(count);
    damp = new Float32Array(count);
    sail = new Float32Array(count);
    phase = new Float32Array(count);
    for (let k = 0; k < count; k++) {
      sail[k] = 0.7 + Math.random() * 0.6;
      phase[k] = Math.random() * Math.PI * 2;
      const s = heavy ? 110 + Math.random() * 150 : 240 + Math.random() * 420;
      stiff[k] = s;
      // damping ratio between about 0.2 (rattles) and 0.5 (one bounce)
      damp[k] = 2 * Math.sqrt(s) * (0.2 + Math.random() * 0.3);
    }
  };

  /** Move to a level: re-divide the grid and have the driver load the finer picture. */
  const setLevel = (next: number, now: number): void => {
    const from = n;
    const fromAngle = angle;
    const powerOn = level < 0;
    level = next;
    n = LEVELS[next]!;
    levelAt = now;

    const count = n * n;
    const nextAngle = new Float32Array(count);
    for (let j = 0; j < n; j++) {
      const pj = Math.min(from - 1, Math.floor((j * from) / n));
      for (let i = 0; i < n; i++) {
        const pi = Math.min(from - 1, Math.floor((i * from) / n));
        // each new pane starts where the larger pane it came from was pointing
        nextAngle[j * n + i] = fromAngle[pj * from + pi]!;
      }
    }
    angle = nextAngle;
    target = Float32Array.from(nextAngle);
    goal = Float32Array.from(nextAngle);
    speed = new Float32Array(count);
    delay = new Float32Array(count);
    chatter = new Uint8Array(count);
    temper(count, n <= 20);
    if (readout) readout.textContent = `${n} × ${n}`;

    if (powerOn) {
      selfTest();
      return;
    }
    const picture = pictures[next]!;
    // a different walk each time, and less chatter as the panes get small
    const order = [ORDERS.interlaced, ORDERS.columns, ORDERS.dissolve, ORDERS.corner][next] ?? ORDERS.dissolve;
    address((i, j) => picture[j * n + i]!, order, {
      lag: next === LEVELS.length - 1 ? 260 : 190,
      chatter: next === LEVELS.length - 1 ? 0.03 : 0.05,
      slow: 0.015,
    });
  };

  /** Draw the finished picture with no motion at all. */
  const showFinal = (): void => {
    for (const id of timers) window.clearTimeout(id);
    timers.clear();
    level = LEVELS.length - 1;
    n = FULL;
    const count = n * n;
    angle = Float32Array.from(pictures[level]!);
    target = Float32Array.from(angle);
    goal = Float32Array.from(angle);
    speed = new Float32Array(count);
    delay = new Float32Array(count);
    chatter = new Uint8Array(count);
    temper(count, false);
    if (readout) readout.textContent = `${n} × ${n}`;
    draw();
  };

  /**
   * How far the panel has come up the screen: 0 as its top edge enters at the
   * bottom, 1 once its centre reaches the middle of the viewport.
   */
  const progress = (): number => {
    const r = canvas.getBoundingClientRect();
    const vh = window.innerHeight || 1;
    return (vh - r.top) / (vh * 0.5 + r.height / 2);
  };

  let scrollQueued = false;
  let holdTimer = 0;
  const onScroll = (): void => {
    scrollQueued = false;
    if (reduced.matches || level >= LEVELS.length - 1) return;
    const p = progress();
    let want = -1;
    for (let k = 0; k < THRESHOLDS.length; k++) if (p >= THRESHOLDS[k]!) want = k;
    if (want <= level) return;
    // one level at a time, each held long enough to be seen
    const now = performance.now();
    const wait = level < 0 ? 0 : LEVEL_HOLD[level]! - (now - levelAt);
    window.clearTimeout(holdTimer);
    if (wait > 0) {
      holdTimer = window.setTimeout(onScroll, wait);
      return;
    }
    setLevel(level + 1, now);
    if (want > level) holdTimer = window.setTimeout(onScroll, LEVEL_HOLD[level]!);
  };
  const queueScroll = (): void => {
    if (scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(onScroll);
  };

  // ---- idle: now and then a pane misfires and has to find its place again ----
  const twitch = (): void => {
    twitchTimer = 0;
    if (!visible || reduced.matches || document.hidden) return;
    if (level >= 0 && !frame) {
      const count = Math.max(1, Math.round((n * n) / 650));
      for (let c = 0; c < count; c++) {
        const k = (Math.random() * n * n) | 0;
        if (Math.random() < 0.35) {
          // a full misfire: swings to the far end, then is corrected
          target[k] = target[k]! > 0 ? OFF : ON;
          chatter[k] = Math.random() < 0.3 ? 1 : 0;
          delay[k] = 110 + Math.random() * 180;
        } else {
          speed[k]! += (Math.random() - 0.5) * 9;
        }
      }
      wake();
    }
    twitchTimer = window.setTimeout(twitch, 900 + Math.random() * 1900);
  };

  // ---- size ----
  const resize = (): void => {
    const rect = canvas.getBoundingClientRect();
    const nextSize = Math.round(rect.width);
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    if (nextSize === 0 || (nextSize === size && nextDpr === dpr)) return;
    size = nextSize;
    dpr = nextDpr;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    draw();
  };

  // ---- wiring ----
  readColours();
  resize();
  if (reduced.matches) showFinal();
  else {
    draw();
    queueScroll();
  }

  new ResizeObserver(resize).observe(canvas);
  window.addEventListener('scroll', queueScroll, { passive: true });
  window.addEventListener('resize', queueScroll, { passive: true });

  new IntersectionObserver(([entry]) => {
    visible = !!entry?.isIntersecting;
    if (visible && !twitchTimer) twitchTimer = window.setTimeout(twitch, 1600);
  }).observe(canvas);

  // ---- the pointer: it is the wind ----
  const point = (event: PointerEvent): void => {
    if (level < 0 || reduced.matches || size === 0) return;
    const r = canvas.getBoundingClientRect();
    pointerX = event.clientX - r.left;
    pointerY = event.clientY - r.top;
    if (!pointerOn) {
      // it has only just arrived: no speed yet
      pointerOn = true;
      lastX = pointerX;
      lastY = pointerY;
    }
    wake();
  };
  const release = (): void => {
    pointerOn = false;
  };
  canvas.addEventListener('pointermove', point);
  canvas.addEventListener('pointerdown', (event) => {
    point(event);
    if (!pointerOn) return;
    puff(pointerX, pointerY);
    wake();
  });
  canvas.addEventListener('pointerleave', release);
  // a finger that starts scrolling the page is no longer on the panel
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointerup', (event) => {
    if (event.pointerType === 'touch') release();
  });

  // gold is the same on every soldermask, but re-read it in case the tokens change
  new MutationObserver(() => {
    readColours();
    draw();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-mask'] });

  reduced.addEventListener('change', () => {
    if (reduced.matches) {
      cancelAnimationFrame(frame);
      frame = 0;
      showFinal();
    }
  });
}
