/**
 * Turns a measured scene (keepouts + pads) into a finished board: routed
 * traces and filler copper, all in board px. Pure and DOM-free: runs in the
 * worker in the browser and directly in Node for tests.
 *
 * How a board comes together:
 *
 *  1. Grid. Keepouts block the cells under them plus clearance. Every pad
 *     gets an escape corridor through whatever it sits in.
 *  2. Cost field. Nothing here forbids a route, it only says what is tidy:
 *     narrow gaps between components cost more than open channels, cells
 *     pressed against a component cost a little, and each pad that is still
 *     waiting for its trace has a costly "ray" in front of it so earlier
 *     traces pass at a distance instead of walling it in.
 *  3. Routing, one net after the other, each becoming an obstacle for the
 *     next. Point-to-point nets go first, longest first, so the bus claims the
 *     wide channels; then the multi-drop nets (cards under a heading), each as
 *     a trunk to its farthest pad with the others branching off it.
 *  4. Corner dressing: chamfers are lengthened where there is room.
 *  5. Geometry: cell paths become polylines whose ends are fitted onto the
 *     real pad centres.
 *  6. Filler copper in what is left.
 *
 * The single-layer board is planar, so a bus only routes cleanly if its pads
 * are in a workable order: the pad of the net that travels farthest must be on
 * the side of the row that the bundle's first bend turns towards (the outside
 * of the bundle once it has turned towards the channel). When some net cannot
 * be routed it is left out; nothing throws.
 */

import { DEFAULT_FILLER_OPTIONS, generateFiller, hashSeed, openness, type FillerOptions } from './filler';
import { fitPath, polylineLength, projectOnPolyline, roundPoints, simplify, toPx } from './geometry';
import { growChamfers } from './chamfer';
import type { Part } from './parts';
import { Grid, HALO, HEADING, KEEPOUT, RESV, TRACE } from './grid';
import { DEFAULT_ROUTER_OPTIONS, Router, type RouterOptions } from './router';
import type { BoardPlan, PadSpec, Scene, Trace } from './types';

export interface PlanOptions {
  router?: Partial<RouterOptions>;
  filler?: Partial<FillerOptions>;
  /** Cells a trace runs straight out of a pad before it may turn. */
  padRun?: number;
  /** Length (cells) and cost step per cell of the keep-clear ray in front of unrouted pads. */
  rayLength?: number;
  rayCost?: number;
  /** Extra cost per cell in a one-cell-wide channel, fading out at `narrowWidth` cells wide. */
  narrowCost?: number;
  narrowWidth?: number;
  /** Extra cost for the cells right against a keepout's clearance. */
  hugCost?: number;
  /** Total search effort after which unroutable nets are abandoned quickly. */
  searchBudget?: number;
  /** Chamfer length (cells) corners are dressed to where there is room. */
  chamfer?: number;
  /** Tooling: called with one line per routed connection. */
  debug?: (line: string) => void;
  /** Tooling: do not retry point-to-point nets in the opposite order when some fail. */
  noAlt?: boolean;
  /** Above this many cells the grid is coarsened (pitch doubled). */
  maxCells?: number;
}

interface Connection {
  sink: number;
  source: number;
  tree: number;
  dist: number;
}

interface Routed {
  conn: Connection;
  /** Cells from the source side to the sink pad. */
  cells: number[];
  /** True when the path starts on the tree instead of on the source pad. */
  branch: boolean;
}

/** Source pads further apart than this (px) are not part of the same bus. */
const BUS_PAD_GAP = 72;

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function planBoard(scene: Scene, options: PlanOptions = {}): BoardPlan {
  const t0 = now();
  const maxCells = options.maxCells ?? 700_000;
  let pitch = Math.max(2, scene.pitch || 8);
  while ((scene.width / pitch) * (scene.height / pitch) > maxCells) pitch *= 2;

  const clearance = Math.max(0, scene.clearance ?? 0);
  const routerOpts: RouterOptions = { ...DEFAULT_ROUTER_OPTIONS, ...options.router };
  const padRun = Math.max(1, options.padRun ?? 1);
  // a pad's own trace turns at the corridor mouth and needs minRun cells to do it
  const rayLength = options.rayLength ?? Math.max(1, routerOpts.minRun - 1);
  const rayCost = options.rayCost ?? 3;
  const chamfer = options.chamfer ?? 4;
  const searchBudget = options.searchBudget ?? 2_500_000;
  const narrowCost = options.narrowCost ?? 3;
  const narrowWidth = Math.max(2, options.narrowWidth ?? 10);
  const hugCost = options.hugCost ?? 0.5;

  // ---- grid and obstacles ----
  let grid = new Grid(scene.width, scene.height, pitch);
  const keepClear = scene.keepoutClearance ?? pitch;
  for (const k of scene.keepouts) grid.blockRect(k.x, k.y, k.w, k.h, keepClear + (k.extra ?? 0));
  // components only: the board edge is not something to keep a distance from
  const componentMask = new Uint8Array(grid.size);
  for (let i = 0; i < grid.size; i++) componentMask[i] = grid.flags[i] & KEEPOUT ? 1 : 0;
  grid.blockEdges(scene.edge ?? 1, 1);

  // Squeezing between two components costs more than running down an open
  // channel, so long runs take the wide channels (the spine, the bands between
  // sections) and leave the gaps between cards to the short traces that have
  // to be there. "Narrow" is the width of the free channel through a cell,
  // not the distance to one wall, so running alongside a component is fine.
  {
    const mask = componentMask;
    if (narrowCost > 0) {
      const width = channelWidth(mask, grid.cols, grid.rows, narrowWidth);
      for (let i = 0; i < grid.size; i++) {
        const w = width[i];
        if (w > 0 && w < narrowWidth && !(grid.flags[i] & KEEPOUT)) {
          const t = (narrowWidth - w) / (narrowWidth - 1);
          grid.cost[i] += narrowCost * t * t;
        }
      }
    }
    // Distance to the nearest keepout. The board edge itself does not count:
    // on a narrow screen the outermost track is needed.
    const open = openness(mask, grid.cols, grid.rows, false);
    // not pressed against a component if it can be helped
    for (let i = 0; i < grid.size; i++) if (open[i] === 1) grid.cost[i] += hugCost;
  }

  // ---- pads and connections ----
  const pads = scene.pads;
  const byId = new Map<string, number>();
  pads.forEach((p, i) => {
    if (!byId.has(p.id)) byId.set(p.id, i);
  });
  const conns: Connection[] = [];
  const treeOf = new Map<number, number>(); // source pad -> tree id
  const used = new Set<number>();
  pads.forEach((p, i) => {
    if (!p.link || byId.get(p.id) !== i) return;
    const target = byId.get(p.link);
    if (target === undefined || target === i) return;
    let tree = treeOf.get(target);
    if (tree === undefined) {
      tree = treeOf.size;
      treeOf.set(target, tree);
    }
    const q = pads[target];
    conns.push({ sink: i, source: target, tree, dist: Math.abs(p.x - q.x) + Math.abs(p.y - q.y) });
    used.add(i);
    used.add(target);
  });

  const padCell = new Int32Array(pads.length).fill(-1);
  const dead = new Set<number>();
  for (const i of used) {
    const p = pads[i];
    if (!(p.x >= 0 && p.y >= 0 && p.x < scene.width && p.y < scene.height)) {
      dead.add(i);
      continue;
    }
    padCell[i] = grid.cellAt(p.x, p.y);
  }
  const corridors = new Map<number, number[]>();
  for (const i of used) {
    if (dead.has(i)) continue;
    const corridor = grid.carveCorridor(i, padCell[i], HEADING[pads[i].dir] ?? 0, padRun);
    if (corridor) corridors.set(i, corridor);
    else dead.add(i);
  }

  const perTree = new Map<number, Connection[]>();
  for (const c of conns) {
    const list = perTree.get(c.tree);
    if (list) list.push(c);
    else perTree.set(c.tree, [c]);
  }
  const single: Connection[] = [];
  const multi: Connection[][] = [];
  for (const list of perTree.values()) {
    if (list.length === 1) single.push(list[0]);
    else multi.push(list);
  }

  // A bus is a set of point-to-point nets whose source pads sit in a row on
  // the same side of a component. Routed longest first, each one passes the
  // pads of the shorter ones, so the ray in front of a pad is made as long as
  // the number of bus-mates that still have to pass it: they then nest track
  // by track, with the pad's own trace on the inside.
  const rayOf = new Map<number, number>();
  const busOf = new Map<Connection, Connection[]>();
  {
    const rows = new Map<string, Connection[]>();
    for (const c of single) {
      const p = pads[c.source];
      const vertical = p.dir === 'n' || p.dir === 's';
      const key = `${p.dir}:${Math.round((vertical ? p.y : p.x) / 4)}`;
      const list = rows.get(key);
      if (list) list.push(c);
      else rows.set(key, [c]);
    }
    for (const list of rows.values()) {
      const along = (c: Connection): number => {
        const p = pads[c.source];
        return p.dir === 'n' || p.dir === 's' ? p.x : p.y;
      };
      list.sort((a, b) => along(a) - along(b));
      let bus: Connection[] = [];
      const flush = (): void => {
        if (bus.length > 1) {
          bus.sort((a, b) => b.dist - a.dist);
          bus.forEach((c, rank) => {
            rayOf.set(c.sink, rayLength + rank);
            // the same holds where the bus leaves its component, if it turns
            // across the pads of the mates that are routed later
            rayOf.set(c.source, rayLength + rank);
          });
          const members = bus;
          for (const c of members) busOf.set(c, members);
        }
        bus = [];
      };
      for (const c of list) {
        if (bus.length && along(c) - along(bus[bus.length - 1]) > BUS_PAD_GAP) flush();
        bus.push(c);
      }
      flush();
    }
  }
  for (const [i, corridor] of corridors) {
    grid.addRay(i, corridor, HEADING[pads[i].dir] ?? 0, rayOf.get(i) ?? rayLength, rayCost);
  }

  // per multi-drop tree: which pads belong to it (indexed by pad index + 1)
  const siblingsOf = new Map<number, Uint8Array>();
  for (const list of multi) {
    const mask = new Uint8Array(pads.length + 1);
    for (const c of list) mask[c.sink + 1] = 1;
    siblingsOf.set(list[0].tree, mask);
  }

  let expansions = 0;

  const routeAll = (g: Grid, order: Connection[]): { routed: Routed[]; failed: Connection[] } => {
    const router = new Router(g, routerOpts);
    const routed: Routed[] = [];
    const failed: Connection[] = [];
    const boxes = new Map<number, [number, number, number, number]>();
    const rays = new Map(rayOf);
    for (const conn of order) {
      if (dead.has(conn.sink) || dead.has(conn.source)) {
        failed.push(conn);
        continue;
      }
      const sink = pads[conn.sink];
      const source = pads[conn.source];
      g.removeRay(conn.sink);
      g.removeRay(conn.source);
      const box = boxes.get(conn.tree);
      const base = {
        start: padCell[conn.sink],
        startHeading: HEADING[sink.dir] ?? 0,
        goal: box ? -1 : padCell[conn.source],
        goalHeading: ((HEADING[source.dir] ?? 0) + 4) & 7,
        tree: box ? conn.tree + 1 : 0,
        treeBox: box,
        padA: conn.sink + 1,
        padB: conn.source + 1,
        siblings: siblingsOf.get(conn.tree),
      };
      // First try with full clearance and tidy corners; if the board is too
      // tight for that, allow adjacent tracks and single-cell chamfers.
      // Once a lot of searching has gone into nets that would not route, the
      // rest get a short leash: a hopeless board must not take seconds.
      const spent = expansions + router.expansions;
      const cap = spent > searchBudget ? Math.min(routerOpts.maxExpansions, 40_000) : routerOpts.maxExpansions;
      let cells = router.route({ ...base, maxExpansions: cap });
      if (!cells && (clearance > 0 || routerOpts.minRun > 1)) {
        cells = router.route({ ...base, maxExpansions: cap, ignoreHalo: true, minRun: 1 });
      }
      if (!cells) cells = router.route({ ...base, maxExpansions: cap, ignoreHalo: true, minRun: 1, freeCorridor: true });
      if (options.debug) options.debug(`${pads[conn.sink].id} ${cells ? 'ok' : 'FAILED'} ${router.lastExpansions}`);
      if (!cells) {
        failed.push(conn);
        continue;
      }
      cells.reverse(); // searched from the sink; store from the source outwards
      g.markTrace(cells, conn.tree, clearance);
      // one bus-mate fewer has to pass the remaining sink pads: pull their rays in
      const mates = busOf.get(conn);
      if (mates) {
        for (const m of mates) {
          if (m === conn) continue;
          for (const pad of [m.sink, m.source]) {
            const len = rays.get(pad);
            const corridor = corridors.get(pad);
            if (len === undefined || !corridor || !g.hasRay(pad)) continue;
            const shorter = Math.max(rayLength, len - 1);
            g.removeRay(pad);
            rays.set(pad, shorter);
            g.addRay(pad, corridor, HEADING[pads[pad].dir] ?? 0, shorter, rayCost);
          }
        }
      }
      const b = box ?? [Infinity, Infinity, -Infinity, -Infinity];
      for (const c of cells) {
        const x = c % g.cols;
        const y = (c - x) / g.cols;
        if (x < b[0]) b[0] = x;
        if (y < b[1]) b[1] = y;
        if (x > b[2]) b[2] = x;
        if (y > b[3]) b[3] = y;
      }
      boxes.set(conn.tree, b);
      routed.push({ conn, cells, branch: !!box });
    }
    expansions += router.expansions;
    return { routed, failed };
  };

  // ---- point-to-point nets ----
  // Longest first, so the long bus runs claim the channels. If that leaves
  // something unrouted, try shortest first and keep whichever connects more.
  const desc = single.slice().sort((a, b) => b.dist - a.dist);
  let work = grid.clone();
  let p2p = routeAll(work, desc);
  if (p2p.failed.length && !options.noAlt && expansions < searchBudget) {
    const alt = grid.clone();
    const second = routeAll(alt, desc.slice().reverse());
    if (second.failed.length < p2p.failed.length) {
      p2p = second;
      work = alt;
    }
  }
  grid = work;

  // ---- multi-drop nets: farthest pad first to lay the trunk, then branches ----
  multi.sort((a, b) => pads[a[0].source].y - pads[b[0].source].y || pads[a[0].source].x - pads[b[0].source].x);
  const drops: Connection[] = [];
  for (const list of multi) drops.push(...list.sort((a, b) => b.dist - a.dist));
  const tree = routeAll(grid, drops);

  const routed = [...p2p.routed, ...tree.routed];
  const failed = [...p2p.failed, ...tree.failed];

  // ---- dress the corners ----
  if (chamfer > routerOpts.minRun) {
    const { flags, traceOwner, haloOwner, cols } = grid;
    // cells where a branch meets its tree must stay where they are
    const junctions = new Set<number>();
    for (const r of routed) if (r.branch) junctions.add(r.cells[0]);
    for (let round = routerOpts.minRun; round < chamfer; round++) {
      let changed = false;
      for (const r of routed) {
        const owner = r.conn.tree + 1;
        for (const c of r.cells) flags[c] &= ~TRACE;
        const lockStart = r.branch ? 1 : (corridors.get(r.conn.source)?.length ?? 1);
        const lockEnd = corridors.get(r.conn.sink)?.length ?? 1;
        let next = growChamfers(
          r.cells,
          cols,
          chamfer,
          lockStart,
          lockEnd,
          (c) => {
            const f = flags[c];
            if (f & (KEEPOUT | TRACE | RESV)) return false;
            return !(f & HALO) || haloOwner[c] === owner;
          },
          1,
        );
        if (next !== r.cells && junctions.size) {
          const kept = new Set(next);
          for (const c of r.cells) {
            if (junctions.has(c) && !kept.has(c)) {
              next = r.cells;
              break;
            }
          }
        }
        if (next !== r.cells) changed = true;
        r.cells = next;
        for (const c of next) {
          flags[c] |= TRACE;
          traceOwner[c] = owner;
        }
      }
      if (!changed) break;
    }
    // restore marks cleared on cells shared at junctions
    for (const r of routed) {
      for (const c of r.cells) {
        flags[c] |= TRACE;
        traceOwner[c] = r.conn.tree + 1;
      }
    }
  }

  // ---- geometry ----
  const traces: Trace[] = [];
  const byTree = new Map<number, number[]>(); // tree -> indices into traces
  for (const r of routed) {
    const sink = pads[r.conn.sink];
    const source = pads[r.conn.source];
    const corners = toPx(simplify(r.cells, grid.cols), pitch);
    const siblings = byTree.get(r.conn.tree) ?? [];
    let points: number[];
    let parent = -1;
    let startDist = 0;
    if (r.branch && siblings.length) {
      points = fitPath(corners, {
        endPad: sink,
        joinTo: siblings.map((i) => traces[i].points),
        tolerance: pitch * 1.5,
      });
      let best = Infinity;
      for (const i of siblings) {
        const q = projectOnPolyline(traces[i].points, points[0], points[1]);
        if (q.dist < best) {
          best = q.dist;
          parent = i;
          startDist = traces[i].startDist + q.along;
        }
      }
    } else {
      points = fitPath(corners, { startPad: source, endPad: sink });
    }
    points = roundPoints(points);
    siblings.push(traces.length);
    byTree.set(r.conn.tree, siblings);
    traces.push({
      net: sink.net,
      source: source.id,
      sink: sink.id,
      tree: r.conn.tree,
      parent,
      startDist,
      points,
      length: polylineLength(points),
    });
  }

  // ---- filler ----
  const fillerOpts: FillerOptions = {
    ...DEFAULT_FILLER_OPTIONS,
    seed: hashSeed(grid.cols, 0x5eed),
    density: scene.filler ?? 1,
    ...options.filler,
  };
  const blocked = fillerMask(grid, 3);
  const fill = generateFiller(blocked, grid.cols, grid.rows, fillerOpts);

  return {
    width: scene.width,
    height: scene.height,
    pitch,
    traces,
    filler: {
      paths: fill.paths.map((p) => toPx(p, pitch)),
      vias: toPx(fill.vias, pitch),
      parts: fill.parts.map((part) => partToPx(part, pitch)),
    },
    stats: {
      ms: Math.round((now() - t0) * 10) / 10,
      cols: grid.cols,
      rows: grid.rows,
      routed: routed.length,
      failed: failed.length,
      unrouted: failed.map((c) => pads[c.sink].id),
      expansions,
    },
  };
}

/**
 * Width of the free channel through each cell: the shorter of the horizontal
 * and vertical runs of free cells it sits in, capped at `cap`. 0 for blocked cells.
 */
export function channelWidth(blocked: Uint8Array, cols: number, rows: number, cap: number): Uint8Array {
  const out = new Uint8Array(cols * rows);
  for (let y = 0; y < rows; y++) {
    let x = 0;
    while (x < cols) {
      if (blocked[y * cols + x]) {
        x++;
        continue;
      }
      let e = x;
      while (e < cols && !blocked[y * cols + e]) e++;
      const w = Math.min(cap, e - x);
      for (let i = x; i < e; i++) out[y * cols + i] = w;
      x = e;
    }
  }
  for (let x = 0; x < cols; x++) {
    let y = 0;
    while (y < rows) {
      if (blocked[y * cols + x]) {
        y++;
        continue;
      }
      let e = y;
      while (e < rows && !blocked[e * cols + x]) e++;
      const w = Math.min(cap, e - y);
      for (let i = y; i < e; i++) if (w < out[i * cols + x]) out[i * cols + x] = w;
      y = e;
    }
  }
  return out;
}

/** Cells filler copper may not use: keepouts, and anything near a real trace or pad. */
export function fillerMask(grid: Grid, gap: number): Uint8Array {
  const { cols, rows, flags } = grid;
  const out = new Uint8Array(grid.size);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const f = flags[y * cols + x];
      if (f & KEEPOUT) out[y * cols + x] = 1;
      if (!(f & (TRACE | RESV))) continue;
      const r = f & TRACE ? gap : 1;
      for (let oy = -r; oy <= r; oy++) {
        const yy = y + oy;
        if (yy < 0 || yy >= rows) continue;
        for (let ox = -r; ox <= r; ox++) {
          const xx = x + ox;
          if (xx >= 0 && xx < cols) out[yy * cols + xx] = 1;
        }
      }
    }
  }
  return out;
}

export type { PadSpec };

/** A part from cell units (corner to corner) to board px. */
function partToPx(part: Part, pitch: number): Part {
  const scale = (v: number[]) => v.map((n) => Math.round(n * pitch * 100) / 100);
  return {
    ref: part.ref,
    pads: scale(part.pads),
    discs: scale(part.discs),
    silk: part.silk.map(scale),
    rings: scale(part.rings),
    // stubs and vias are in cell indices, like the rest of the filler
    stubs: part.stubs.map((st) => toPx(st, pitch)),
    vias: toPx(part.vias, pitch),
    tag: [Math.round(part.tag[0] * pitch * 100) / 100, Math.round(part.tag[1] * pitch * 100) / 100, part.tag[2]],
  };
}
