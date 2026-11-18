/**
 * The routing grid. The board is divided into square cells of `pitch` px and a
 * trace runs through cell centres. DOM-free.
 */

import type { Dir } from './types';

/** Headings, clockwise from north. Screen coordinates: y grows downwards. */
export const DX = [0, 1, 1, 1, 0, -1, -1, -1] as const;
export const DY = [-1, -1, 0, 1, 1, 1, 0, -1] as const;

export const HEADING: Record<Dir, number> = { n: 0, e: 2, s: 4, w: 6 };

/** Cell flags. */
export const KEEPOUT = 1; // under a keepout (plus its clearance), or off limits
export const TRACE = 2; // a routed trace runs through this cell
export const HALO = 4; // within clearance of a routed trace
export const RESV = 8; // escape corridor reserved for one pad

/** How far a pad's escape corridor may tunnel through a keepout, in cells. */
const MAX_CARVE = 96;

export class Grid {
  readonly cols: number;
  readonly rows: number;
  readonly size: number;
  readonly pitch: number;
  flags: Uint8Array;
  /** For TRACE cells: tree id + 1 of the trace that owns the cell. */
  traceOwner: Int32Array;
  /** For HALO cells: tree id + 1, or -1 when several trees are close. */
  haloOwner: Int32Array;
  /** For RESV cells: pad index + 1. */
  resvOwner: Int32Array;
  /** For RESV cells: heading of the corridor (the pad's direction). */
  resvAxis: Uint8Array;
  /** 1 on the outermost cell of a pad's corridor, where its trace may start to turn. */
  resvMouth: Uint8Array;
  /** Extra cost for entering a cell (see addRay). */
  cost: Float32Array;
  /** Number of keep-clear rays (see addRay) covering a cell. */
  rayCount: Uint8Array;
  /** 1 next to a routed trace: where the next trace of a bundle wants to run. */
  near: Uint8Array;
  private rays = new Map<number, { cells: number[]; costs: number[] }>();

  constructor(width: number, height: number, pitch: number) {
    this.pitch = pitch;
    this.cols = Math.max(1, Math.floor(width / pitch));
    this.rows = Math.max(1, Math.floor(height / pitch));
    this.size = this.cols * this.rows;
    this.flags = new Uint8Array(this.size);
    this.traceOwner = new Int32Array(this.size);
    this.haloOwner = new Int32Array(this.size);
    this.resvOwner = new Int32Array(this.size);
    this.resvAxis = new Uint8Array(this.size);
    this.resvMouth = new Uint8Array(this.size);
    this.cost = new Float32Array(this.size);
    this.near = new Uint8Array(this.size);
    this.rayCount = new Uint8Array(this.size);
  }

  clone(): Grid {
    const g = Object.create(Grid.prototype) as { -readonly [K in keyof Grid]: Grid[K] };
    g.pitch = this.pitch;
    g.cols = this.cols;
    g.rows = this.rows;
    g.size = this.size;
    g.flags = this.flags.slice();
    g.traceOwner = this.traceOwner.slice();
    g.haloOwner = this.haloOwner.slice();
    g.resvOwner = this.resvOwner.slice();
    g.resvAxis = this.resvAxis.slice();
    g.resvMouth = this.resvMouth.slice();
    g.cost = this.cost.slice();
    g.near = this.near.slice();
    g.rayCount = this.rayCount.slice();
    (g as unknown as { rays: Grid['rays'] }).rays = new Map(this.rays);
    return g as Grid;
  }

  idx(x: number, y: number): number {
    return y * this.cols + x;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.cols && y < this.rows;
  }

  /** Cell that contains a px position, clamped to the grid. */
  cellAt(px: number, py: number): number {
    const x = Math.min(this.cols - 1, Math.max(0, Math.floor(px / this.pitch)));
    const y = Math.min(this.rows - 1, Math.max(0, Math.floor(py / this.pitch)));
    return y * this.cols + x;
  }

  /** Centre of a cell in px. */
  cx(cell: number): number {
    return ((cell % this.cols) + 0.5) * this.pitch;
  }
  cy(cell: number): number {
    return (Math.floor(cell / this.cols) + 0.5) * this.pitch;
  }

  /**
   * Block every cell whose centre lies strictly within `clearance` px of the
   * rectangle. A trace on a free cell therefore keeps at least that distance
   * (minus half its width) from the rectangle.
   */
  blockRect(x: number, y: number, w: number, h: number, clearance = 0): void {
    if (!(w > 0) || !(h > 0)) return;
    const p = this.pitch;
    const eps = 1e-6;
    // centre (i + 0.5) * p must satisfy  x - c < centre < x + w + c
    const x0 = Math.max(0, Math.floor((x - clearance) / p - 0.5 + eps) + 1);
    const x1 = Math.min(this.cols - 1, Math.ceil((x + w + clearance) / p - 0.5 - eps) - 1);
    const y0 = Math.max(0, Math.floor((y - clearance) / p - 0.5 + eps) + 1);
    const y1 = Math.min(this.rows - 1, Math.ceil((y + h + clearance) / p - 0.5 - eps) - 1);
    for (let cy = y0; cy <= y1; cy++) {
      const row = cy * this.cols;
      for (let cx = x0; cx <= x1; cx++) this.flags[row + cx] |= KEEPOUT;
    }
  }

  /** Keep the outermost cells of the board empty. */
  blockEdges(side: number, top: number): void {
    for (let y = 0; y < this.rows; y++) {
      for (let k = 0; k < side; k++) {
        if (k < this.cols) this.flags[y * this.cols + k] |= KEEPOUT;
        if (this.cols - 1 - k >= 0) this.flags[y * this.cols + this.cols - 1 - k] |= KEEPOUT;
      }
    }
    for (let x = 0; x < this.cols; x++) {
      for (let k = 0; k < top; k++) {
        if (k < this.rows) this.flags[k * this.cols + x] |= KEEPOUT;
        if (this.rows - 1 - k >= 0) this.flags[(this.rows - 1 - k) * this.cols + x] |= KEEPOUT;
      }
    }
  }

  /**
   * Open a path out of a pad: starting at the pad's cell, tunnel in `heading`
   * through whatever keepout the pad sits in until free space, then reserve
   * `run` more cells so the trace leaves the pad in a straight line. Returns the
   * corridor cells (pad cell first) or null when the pad is walled in.
   */
  carveCorridor(padIndex: number, cell: number, heading: number, run: number): number[] | null {
    const dx = DX[heading];
    const dy = DY[heading];
    let x = cell % this.cols;
    let y = Math.floor(cell / this.cols);
    const cells: number[] = [];
    let free = 0;
    for (let step = 0; step < MAX_CARVE; step++) {
      if (!this.inBounds(x, y)) break;
      const c = this.idx(x, y);
      const f = this.flags[c];
      // another pad's corridor: stop here, the two would short
      if (f & RESV && this.resvOwner[c] !== padIndex + 1) break;
      if (f & KEEPOUT) {
        if (free > 0) break; // ran into the next obstacle; corridor ends before it
      } else if (step > 0) {
        free++;
      }
      cells.push(c);
      if (free >= run) break;
      x += dx;
      y += dy;
    }
    if (free === 0) return null;
    for (const c of cells) {
      this.flags[c] = (this.flags[c] & ~KEEPOUT) | RESV;
      this.resvOwner[c] = padIndex + 1;
      this.resvAxis[c] = heading;
    }
    this.resvMouth[cells[cells.length - 1]] = 1;
    return cells;
  }

  /**
   * Discourage other traces from cutting across the mouth of a pad that still
   * has to be routed. The cost is highest right outside the corridor and drops
   * by `step` per cell until it is gone after `length` cells. `step` is larger
   * than what a one-cell detour costs, so a trace that has to pass in front of
   * the pad does it as far out as it can: beyond the ray, or pressed against
   * the trace that got there before it. That is what makes a bus nest track by
   * track around the pads it drops off at, without walling any of them in.
   */
  addRay(padIndex: number, corridor: number[], heading: number, length: number, step: number): void {
    if (this.rays.has(padIndex) || !corridor.length) return;
    const dx = DX[heading];
    const dy = DY[heading];
    const mouth = corridor[corridor.length - 1];
    let x = mouth % this.cols;
    let y = Math.floor(mouth / this.cols);
    const cells: number[] = [];
    const costs: number[] = [];
    for (let k = 0; k < length; k++) {
      x += dx;
      y += dy;
      if (!this.inBounds(x, y)) break;
      const c = this.idx(x, y);
      if (this.flags[c] & (KEEPOUT | RESV)) break;
      const v = step * (length - k);
      this.cost[c] += v;
      this.rayCount[c]++;
      cells.push(c);
      costs.push(v);
    }
    this.rays.set(padIndex, { cells, costs });
  }

  hasRay(padIndex: number): boolean {
    return this.rays.has(padIndex);
  }

  removeRay(padIndex: number): void {
    const ray = this.rays.get(padIndex);
    if (!ray) return;
    this.rays.delete(padIndex);
    for (let i = 0; i < ray.cells.length; i++) {
      const c = ray.cells[i];
      this.cost[c] = Math.max(0, this.cost[c] - ray.costs[i]);
      this.rayCount[c]--;
    }
  }

  /** Record a routed trace: its cells, and a halo of `clearance` cells around them. */
  markTrace(cells: ArrayLike<number>, tree: number, clearance: number): void {
    const owner = tree + 1;
    const { cols, rows, flags } = this;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (!(flags[c] & TRACE)) {
        flags[c] |= TRACE;
        this.traceOwner[c] = owner;
      }
      const x = c % cols;
      const y = (c - x) / cols;
      const reach = clearance + 1;
      for (let oy = -reach; oy <= reach; oy++) {
        const yy = y + oy;
        if (yy < 0 || yy >= rows) continue;
        for (let ox = -reach; ox <= reach; ox++) {
          const xx = x + ox;
          if (xx >= 0 && xx < cols) this.near[yy * cols + xx] = 1;
        }
      }
      if (clearance <= 0) continue;
      for (let oy = -clearance; oy <= clearance; oy++) {
        const yy = y + oy;
        if (yy < 0 || yy >= rows) continue;
        for (let ox = -clearance; ox <= clearance; ox++) {
          const xx = x + ox;
          if (xx < 0 || xx >= cols) continue;
          const n = yy * cols + xx;
          if (flags[n] & HALO) {
            if (this.haloOwner[n] !== owner) this.haloOwner[n] = -1;
          } else {
            flags[n] |= HALO;
            this.haloOwner[n] = owner;
          }
        }
      }
    }
  }
}
