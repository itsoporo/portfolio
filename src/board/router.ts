/**
 * Maze router: A* over the grid where the search state is (cell, heading).
 *
 * Rules that make the result look like a board:
 *  - a step may keep its heading or turn by 45°, never more, so every corner
 *    is a chamfer and there are no acute angles;
 *  - after a turn the trace must run `minRun` cells before it may turn again;
 *  - a diagonal step may not squeeze between two blocked cells;
 *  - pad corridors (RESV cells) can only be travelled along their axis, which
 *    gives every trace a short straight run out of its pad.
 *
 * DOM-free.
 */

import { DX, DY, Grid, HALO, KEEPOUT, RESV, TRACE } from './grid';

export interface RouterOptions {
  /** Cost of a 45° turn, in cells. Higher means straighter traces. */
  turnCost: number;
  /**
   * Cost of one diagonal step. sqrt(2) is the true length; anything above 2
   * makes the router prefer straight runs with short chamfers over long
   * diagonals, which keeps bundles orderly (see chamfer.ts for the dressing).
   */
  diagCost: number;
  /** Cells a trace must run straight after a turn. */
  minRun: number;
  /** Extra cost per cell travelled inside the halo of the trace's own tree. */
  ownHaloCost: number;
  /**
   * Extra cost per cell that is not next to an existing trace. Makes traces
   * that travel the same way close up into a bundle instead of wandering apart.
   */
  loneCost: number;
  /**
   * A turn costs this much more per cell of distance still to go. Tiny, but
   * among otherwise equal routes it picks the one that holds its line and
   * turns late (seen from the pad the search starts at), i.e. the one that
   * hugs the inside of each corner on the way out of the source pad. The
   * first trace of a bus then leaves room on the outside for the rest.
   */
  lateTurn: number;
  /**
   * Heuristic weight. Above 1 the search commits to promising directions
   * instead of proving optimality, which is many times faster on long runs
   * and makes no visible difference.
   */
  greedy: number;
  /** Search budget per route. */
  maxExpansions: number;
}

export const DEFAULT_ROUTER_OPTIONS: RouterOptions = {
  turnCost: 3,
  diagCost: 2.3,
  minRun: 2,
  ownHaloCost: 4,
  loneCost: 0.02,
  lateTurn: 0.01,
  greedy: 1,
  maxExpansions: 600_000,
};

export interface RouteRequest {
  /** Cell and heading the search starts from (a pad and its direction). */
  start: number;
  startHeading: number;
  /** Pad goal: the cell to reach and the heading to arrive with. -1 for none. */
  goal: number;
  goalHeading: number;
  /** Tree id + 1. Any TRACE cell owned by this tree is also a goal. 0 for none. */
  tree: number;
  /** Bounding box [x0, y0, x1, y1] of the tree's cells, for the heuristic. */
  treeBox?: [number, number, number, number];
  /** Pad index + 1 of the pads whose corridors this route may use. */
  padA: number;
  padB: number;
  /** Indexed by pad index + 1: pads of the same tree, whose corridor mouths may be crossed. */
  siblings?: Uint8Array;
  /** Ignore trace clearance (HALO); traces may then run on adjacent tracks. */
  ignoreHalo?: boolean;
  minRun?: number;
  /** Let the trace turn inside its own pads' corridors (last resort on tight boards). */
  freeCorridor?: boolean;
  maxExpansions?: number;
}

class MinHeap {
  private keys: Float64Array;
  private vals: Int32Array;
  size = 0;
  constructor(capacity = 4096) {
    this.keys = new Float64Array(capacity);
    this.vals = new Int32Array(capacity);
  }
  clear(): void {
    this.size = 0;
  }
  push(key: number, val: number): void {
    if (this.size === this.keys.length) {
      const k = new Float64Array(this.size * 2);
      k.set(this.keys);
      this.keys = k;
      const v = new Int32Array(this.size * 2);
      v.set(this.vals);
      this.vals = v;
    }
    const keys = this.keys;
    const vals = this.vals;
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      keys[i] = keys[p];
      vals[i] = vals[p];
      i = p;
    }
    keys[i] = key;
    vals[i] = val;
  }
  pop(): number {
    const keys = this.keys;
    const vals = this.vals;
    const top = vals[0];
    const n = --this.size;
    if (n > 0) {
      const key = keys[n];
      const val = vals[n];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= key) break;
        keys[i] = keys[c];
        vals[i] = vals[c];
        i = c;
      }
      keys[i] = key;
      vals[i] = val;
    }
    return top;
  }
}

export class Router {
  readonly grid: Grid;
  readonly opts: RouterOptions;
  /** Total states expanded over the router's lifetime. */
  expansions = 0;
  lastExpansions = 0;

  private g: Float32Array;
  private parent: Int32Array;
  /** Search generation per state: 2 * gen when open, 2 * gen + 1 when closed. */
  private mark: Uint32Array;
  private gen = 0;
  private heap = new MinHeap();

  constructor(grid: Grid, opts: Partial<RouterOptions> = {}) {
    this.grid = grid;
    this.opts = { ...DEFAULT_ROUTER_OPTIONS, ...opts };
    const states = grid.size * 8;
    this.g = new Float32Array(states);
    this.parent = new Int32Array(states);
    this.mark = new Uint32Array(states);
  }

  /**
   * Find a path. Returns every cell on it, from `start` to the goal, or null.
   * Never throws.
   */
  route(req: RouteRequest): number[] | null {
    const grid = this.grid;
    const { cols, rows, flags, traceOwner, haloOwner, resvOwner, resvAxis, resvMouth } = grid;
    const siblings = req.siblings;
    const { turnCost, diagCost, ownHaloCost, loneCost, lateTurn, maxExpansions } = this.opts;
    const extra = grid.cost;
    const near = grid.near;
    const minRun = Math.max(1, req.minRun ?? this.opts.minRun);
    const { goal, goalHeading, tree, padA, padB } = req;
    const ignoreHalo = !!req.ignoreHalo;
    const freeCorridor = !!req.freeCorridor;
    if (req.start < 0 || req.start >= grid.size) return null;
    if (goal < 0 && !tree) return null;

    const g = this.g;
    const parent = this.parent;
    const mark = this.mark;
    const heap = this.heap;
    heap.clear();
    const gen = ++this.gen;
    const OPEN = gen * 2;
    const CLOSED = OPEN + 1;

    // Heuristic: octile distance to the goal cell, or to the tree's bounding box.
    const hStep = Math.min(diagCost, 2);
    const weight = Math.max(1, this.opts.greedy);
    const gx = goal >= 0 ? goal % cols : 0;
    const gy = goal >= 0 ? (goal - gx) / cols : 0;
    const box = tree ? req.treeBox : undefined;
    const heuristic = (x: number, y: number): number => {
      let best = Infinity;
      if (goal >= 0) {
        const dx = Math.abs(x - gx);
        const dy = Math.abs(y - gy);
        best = dx > dy ? dx - dy + dy * hStep : dy - dx + dx * hStep;
      }
      if (tree) {
        if (!box) return 0;
        const dx = x < box[0] ? box[0] - x : x > box[2] ? x - box[2] : 0;
        const dy = y < box[1] ? box[1] - y : y > box[3] ? y - box[3] : 0;
        const h = dx > dy ? dx - dy + dy * hStep : dy - dx + dx * hStep;
        if (h < best) best = h;
      }
      return best * weight;
    };

    const startState = req.start * 8 + req.startHeading;
    g[startState] = 0;
    parent[startState] = -1;
    mark[startState] = OPEN;
    heap.push(heuristic(req.start % cols, Math.floor(req.start / cols)), startState);

    let found = -1;
    let budget = req.maxExpansions ?? maxExpansions;

    while (heap.size > 0) {
      const s = heap.pop();
      if (mark[s] === CLOSED) continue;
      mark[s] = CLOSED;
      const c = s >> 3;
      const h = s & 7;

      if (s !== startState) {
        if (c === goal && h === goalHeading) {
          found = s;
          break;
        }
        if (tree && flags[c] & TRACE && traceOwner[c] === tree) {
          found = s;
          break;
        }
      }
      if (--budget < 0) break;
      this.expansions++;

      const x = c % cols;
      const y = (c - x) / cols;
      const gHere = g[s];
      const inCorridor = (flags[c] & RESV) !== 0;
      const turnHere = turnCost + (lateTurn > 0 ? (lateTurn * heuristic(x, y)) / weight : 0);

      for (let t = 0; t < 3; t++) {
        // t = 0 straight, 1 turn right, 2 turn left
        const nh = t === 0 ? h : t === 1 ? (h + 1) & 7 : (h + 7) & 7;
        // corridors are straight; the trace may start to turn at the mouth
        if (t !== 0 && inCorridor && !freeCorridor && !resvMouth[c]) break;
        const dx = DX[nh];
        const dy = DY[nh];
        const diagonal = dx !== 0 && dy !== 0;
        const steps = t === 0 ? 1 : minRun;
        let nx = x;
        let ny = y;
        let cost = t === 0 ? 0 : turnHere;
        let ok = true;
        let nc = c;
        for (let k = 0; k < steps; k++) {
          const px = nx;
          const py = ny;
          nx += dx;
          ny += dy;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) {
            ok = false;
            break;
          }
          nc = ny * cols + nx;
          const f = flags[nc];
          let isGoal = nc === goal && nh === goalHeading;
          if (f !== 0) {
            if (f & KEEPOUT) {
              ok = false;
              break;
            }
            if (f & RESV) {
              const o = resvOwner[nc];
              const ax = resvAxis[nc];
              if (o !== padA && o !== padB) {
                // someone else's corridor. A pad of the same tree lets the trunk
                // run across its mouth: the pad's own stub then joins there.
                if (!(siblings && siblings[o] && resvMouth[nc])) {
                  ok = false;
                  break;
                }
              } else if (!freeCorridor && nh !== ax && nh !== ((ax + 4) & 7)) {
                // own corridor: along the axis, or into the mouth at 45° on the way in
                const inward = (ax + 4) & 7;
                if (!(resvMouth[nc] && (nh === ((inward + 1) & 7) || nh === ((inward + 7) & 7)))) {
                  ok = false;
                  break;
                }
              }
            }
            if (f & TRACE) {
              if (tree && traceOwner[nc] === tree) isGoal = true;
              else {
                ok = false;
                break;
              }
            } else if (f & HALO) {
              const o = haloOwner[nc];
              if (tree && o === tree) cost += ownHaloCost;
              else if (!ignoreHalo) {
                ok = false;
                break;
              }
            }
          }
          if (diagonal) {
            // do not squeeze between two obstacles that touch at a corner
            const fa = flags[py * cols + nx];
            const fb = flags[ny * cols + px];
            if (fa & (KEEPOUT | TRACE) && fb & (KEEPOUT | TRACE)) {
              ok = false;
              break;
            }
          }
          cost += (diagonal ? diagCost : 1) + extra[nc];
          if (isGoal) break; // joining the tree ends the run early
          if (!near[nc]) cost += loneCost;
        }
        if (!ok) continue;
        const ns = nc * 8 + nh;
        if (mark[ns] === CLOSED) continue;
        const ng = gHere + cost;
        if (mark[ns] === OPEN && g[ns] <= ng) continue;
        g[ns] = ng;
        parent[ns] = s;
        mark[ns] = OPEN;
        heap.push(ng + heuristic(nx, ny), ns);
      }
    }

    this.lastExpansions = (req.maxExpansions ?? maxExpansions) - budget;
    if (found < 0) return null;

    // Walk back through the parents, filling in the cells of multi-cell runs.
    const path: number[] = [];
    let s = found;
    while (s >= 0) {
      const c = s >> 3;
      const p = parent[s];
      path.push(c);
      if (p >= 0) {
        const pc = p >> 3;
        const h = s & 7;
        let x = (c % cols) - DX[h];
        let y = Math.floor(c / cols) - DY[h];
        let guard = minRun + 1;
        while (y * cols + x !== pc && guard-- > 0) {
          path.push(y * cols + x);
          x -= DX[h];
          y -= DY[h];
        }
      }
      s = p;
    }
    path.reverse();
    return selfCrossing(path, cols) ? null : path;
  }
}

/** True when a path visits a cell twice or crosses its own diagonal. */
export function selfCrossing(path: number[], cols: number): boolean {
  const seen = new Set<number>();
  for (const c of path) {
    if (seen.has(c)) return true;
    seen.add(c);
  }
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const ax = a % cols;
    const bx = b % cols;
    const ay = (a - ax) / cols;
    const by = (b - bx) / cols;
    if (ax !== bx && ay !== by) {
      if (seen.has(ay * cols + bx) && seen.has(by * cols + ax)) return true;
    }
  }
  return false;
}
