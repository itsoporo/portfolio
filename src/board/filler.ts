/**
 * Filler copper: decorative, unconnected traces and vias in the space the real
 * nets left over. Seeded random walkers that obey the same 45° rules as the
 * router, often travelling as small parallel bundles, always ending in vias.
 *
 * The board is filled in horizontal tiles, each with its own seed, from the top
 * down. A tile only depends on the tiles above it, so content changing far down
 * the page does not reshuffle the copper at the top. DOM-free.
 */

import { DX, DY } from './grid';
import { simplify } from './geometry';
import { footprint, layout, pickKind, type Part } from './parts';

export interface FillerOptions {
  seed: number;
  /** 1 is a moderately busy board, 0 none. */
  density: number;
  /** Track spacing inside a bundle, in cells. */
  spacing: number;
  /** How far apart parallel diagonal runs sit, in cells along x. */
  diagShift: number;
  /** Free cells kept between unrelated filler features. */
  gap: number;
  /** Rows per seeded tile. */
  tile: number;
}

export const DEFAULT_FILLER_OPTIONS: FillerOptions = {
  seed: 1,
  density: 1,
  spacing: 2,
  diagShift: 3,
  gap: 2,
  tile: 48,
};

export interface FillerResult {
  /** Polylines as corner points in cell coordinates. */
  paths: number[][];
  /** Via positions in cell coordinates: [x0, y0, x1, y1, ...]. */
  vias: number[];
  /** Decorative components, in cell coordinates. */
  parts: Part[];
}

/** Small, fast, seedable PRNG. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(...parts: number[]): number {
  let h = 0x811c9dc5;
  for (const p of parts) {
    h ^= p | 0;
    h = Math.imul(h, 0x01000193);
    h ^= h >>> 13;
  }
  return h >>> 0;
}

/**
 * Chebyshev distance from every cell to the nearest blocked cell, capped at 255.
 * With `edgeBlocks` the area outside the grid counts as blocked too.
 */
export function openness(blocked: Uint8Array, cols: number, rows: number, edgeBlocks = true): Uint8Array {
  const d = new Uint8Array(cols * rows);
  const outside = edgeBlocks ? 0 : 254;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= cols || y >= rows ? outside : d[y * cols + x]);
  if (!edgeBlocks) d.fill(255);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      if (blocked[i]) {
        d[i] = 0;
        continue;
      }
      const m = Math.min(at(x - 1, y), at(x, y - 1), at(x - 1, y - 1), at(x + 1, y - 1));
      d[i] = Math.min(255, m + 1);
    }
  }
  for (let y = rows - 1; y >= 0; y--) {
    for (let x = cols - 1; x >= 0; x--) {
      const i = y * cols + x;
      if (blocked[i]) continue;
      const m = Math.min(at(x + 1, y), at(x, y + 1), at(x + 1, y + 1), at(x - 1, y + 1));
      if (m + 1 < d[i]) d[i] = m + 1;
    }
  }
  return d;
}

export function generateFiller(
  blocked: Uint8Array,
  cols: number,
  rows: number,
  options: Partial<FillerOptions> = {},
): FillerResult {
  const opts = { ...DEFAULT_FILLER_OPTIONS, ...options };
  const paths: number[][] = [];
  const vias: number[] = [];
  const parts: Part[] = [];
  const counts = new Map<string, number>();
  if (opts.density <= 0 || cols < 4 || rows < 4) return { paths, vias, parts };

  const occ = blocked.slice();
  const open = openness(blocked, cols, rows);
  const { spacing, diagShift, gap } = opts;

  const free = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < cols && y < rows && occ[y * cols + x] === 0;

  /** Block cells and a halo around them so later features keep their distance. */
  const claim = (cells: number[], radius: number) => {
    for (const c of cells) {
      const x = c % cols;
      const y = (c - x) / cols;
      for (let oy = -radius; oy <= radius; oy++) {
        const yy = y + oy;
        if (yy < 0 || yy >= rows) continue;
        for (let ox = -radius; ox <= radius; ox++) {
          const xx = x + ox;
          if (xx >= 0 && xx < cols) occ[yy * cols + xx] = 1;
        }
      }
    }
  };

  /** Walk up to `len` cells from the end of `cells` in heading `h`. Returns cells added. */
  const advance = (cells: number[], h: number, len: number): number => {
    const dx = DX[h];
    const dy = DY[h];
    let c = cells[cells.length - 1];
    let x = c % cols;
    let y = (c - x) / cols;
    let n = 0;
    while (n < len) {
      const nx = x + dx;
      const ny = y + dy;
      if (!free(nx, ny)) break;
      if (dx !== 0 && dy !== 0 && !free(nx, y) && !free(x, ny)) break;
      x = nx;
      y = ny;
      c = y * cols + x;
      cells.push(c);
      n++;
    }
    return n;
  };

  interface Walk {
    cells: number[];
    /** Corner points in cell coordinates, and the heading of each segment. */
    pts: number[];
    headings: number[];
  }

  const walk = (start: number, rnd: () => number, maxSegs: number, scale: number): Walk | null => {
    let h = rnd() < 0.78 ? (Math.floor(rnd() * 4) * 2) & 7 : (Math.floor(rnd() * 4) * 2 + 1) & 7;
    const cells = [start];
    const pts = [start % cols, Math.floor(start / cols)];
    const headings: number[] = [];
    let turn = rnd() < 0.5 ? 1 : 7;
    for (let s = 0; s < maxSegs; s++) {
      const diagonal = (h & 1) === 1;
      const want = diagonal
        ? rnd() < 0.7
          ? 2 + Math.floor(rnd() * 4)
          : 5 + Math.floor(rnd() * 10)
        : Math.round((4 + Math.floor(rnd() * 30)) * scale);
      let got = advance(cells, h, Math.max(2, want));
      if (got < 2 && s > 0) {
        // blocked right after the corner: undo and try turning the other way
        cells.length -= got;
        const alt = (headings[s - 1] + (turn === 1 ? 7 : 1)) & 7;
        got = advance(cells, alt, Math.max(2, want));
        if (got < 2) {
          cells.length -= got;
          break;
        }
        h = alt;
        turn = turn === 1 ? 7 : 1;
      } else if (got < 2) {
        return null;
      }
      const end = cells[cells.length - 1];
      pts.push(end % cols, Math.floor(end / cols));
      headings.push(h);
      // After a diagonal, usually keep rotating the same way (a chamfered 90°
      // bend); otherwise swing back (a lane change).
      if (diagonal && rnd() < 0.38) turn = turn === 1 ? 7 : 1;
      else if (!diagonal && rnd() < 0.5) turn = turn === 1 ? 7 : 1;
      h = (h + turn) & 7;
    }
    return headings.length ? { cells, pts, headings } : null;
  };

  /** Corner points of the walk shifted `j` tracks to its right (negative: left). */
  const offsetWalk = (w: Walk, j: number): number[] | null => {
    const n = w.headings.length;
    // each segment's line as (kind, c): 0 y=c, 1 x=c, 2 x-y=c, 3 x+y=c
    const kind = new Array<number>(n);
    const cst = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      const h = w.headings[i];
      const x = w.pts[i * 2];
      const y = w.pts[i * 2 + 1];
      switch (h) {
        case 2: kind[i] = 0; cst[i] = y + j * spacing; break;
        case 6: kind[i] = 0; cst[i] = y - j * spacing; break;
        case 0: kind[i] = 1; cst[i] = x + j * spacing; break;
        case 4: kind[i] = 1; cst[i] = x - j * spacing; break;
        case 3: kind[i] = 2; cst[i] = x - y - j * diagShift; break;
        case 7: kind[i] = 2; cst[i] = x - y + j * diagShift; break;
        case 1: kind[i] = 3; cst[i] = x + y + j * diagShift; break;
        default: kind[i] = 3; cst[i] = x + y - j * diagShift; break;
      }
    }
    const meet = (a: number, b: number): [number, number] | null => {
      const ka = kind[a];
      const kb = kind[b];
      const ca = cst[a];
      const cb = cst[b];
      if (ka === 0 && kb === 2) return [ca + cb, ca];
      if (ka === 2 && kb === 0) return [cb + ca, cb];
      if (ka === 0 && kb === 3) return [cb - ca, ca];
      if (ka === 3 && kb === 0) return [ca - cb, cb];
      if (ka === 1 && kb === 2) return [ca, ca - cb];
      if (ka === 2 && kb === 1) return [cb, cb - ca];
      if (ka === 1 && kb === 3) return [ca, cb - ca];
      if (ka === 3 && kb === 1) return [cb, ca - cb];
      return null;
    };
    /** Point on line i nearest to (x, y), on the grid. */
    const foot = (i: number, x: number, y: number): [number, number] => {
      const c = cst[i];
      switch (kind[i]) {
        case 0: return [x, c];
        case 1: return [c, y];
        case 2: {
          const s = x + y + (((x + y + c) & 1) !== 0 ? 1 : 0);
          return [(s + c) / 2, (s - c) / 2];
        }
        default: {
          const d = x - y + (((x - y + c) & 1) !== 0 ? 1 : 0);
          return [(c + d) / 2, (c - d) / 2];
        }
      }
    };
    const out: number[] = [];
    const a = foot(0, w.pts[0], w.pts[1]);
    out.push(a[0], a[1]);
    for (let i = 1; i < n; i++) {
      const p = meet(i - 1, i);
      if (!p) return null;
      out.push(p[0], p[1]);
    }
    const b = foot(n - 1, w.pts[n * 2], w.pts[n * 2 + 1]);
    out.push(b[0], b[1]);
    // every segment must still point the way the leader's does
    for (let i = 0; i < n; i++) {
      const dx = out[i * 2 + 2] - out[i * 2];
      const dy = out[i * 2 + 3] - out[i * 2 + 1];
      const h = w.headings[i];
      const len = Math.max(Math.abs(dx), Math.abs(dy));
      if (len < 1 || Math.sign(dx) !== DX[h] || Math.sign(dy) !== DY[h]) return null;
      if (DX[h] !== 0 && DY[h] !== 0 && Math.abs(dx) !== Math.abs(dy)) return null;
    }
    return out;
  };

  const rasterize = (pts: number[]): number[] => {
    const cells: number[] = [];
    let x = pts[0];
    let y = pts[1];
    cells.push(y * cols + x);
    for (let i = 2; i < pts.length; i += 2) {
      const dx = Math.sign(pts[i] - x);
      const dy = Math.sign(pts[i + 1] - y);
      while (x !== pts[i] || y !== pts[i + 1]) {
        x += dx;
        y += dy;
        cells.push(y * cols + x);
      }
    }
    return cells;
  };

  /** Longest run of free cells in a member; drops stub segments at both ends. */
  const usable = (cells: number[], trimStart: number, trimEnd: number): number[] | null => {
    let bestA = 0;
    let bestB = 0;
    let a = 0;
    for (let i = 0; i <= cells.length; i++) {
      const c = cells[i];
      const ok =
        i < cells.length && c >= 0 && free(c % cols, Math.floor(c / cols));
      if (!ok) {
        if (i - a > bestB - bestA) {
          bestA = a;
          bestB = i;
        }
        a = i + 1;
      }
    }
    let run = cells.slice(bestA + (bestA === 0 ? trimStart : 0), bestB - (bestB === cells.length ? trimEnd : 0));
    if (run.length < 4) return null;
    // remove one-cell hooks next to the ends
    for (let pass = 0; pass < 2; pass++) {
      if (run.length >= 3) {
        const d1 = run[1] - run[0];
        const d2 = run[2] - run[1];
        if (d1 !== d2) run = run.slice(1);
      }
      run.reverse();
    }
    return run.length >= 4 ? run : null;
  };

  const emit = (cells: number[]) => {
    paths.push(simplify(cells, cols));
    const a = cells[0];
    const b = cells[cells.length - 1];
    vias.push(a % cols, Math.floor(a / cols), b % cols, Math.floor(b / cols));
  };

  const tiles = Math.ceil(rows / opts.tile);
  for (let t = 0; t < tiles; t++) {
    const rnd = mulberry32(hashSeed(opts.seed, cols, t));
    const y0 = t * opts.tile;
    const y1 = Math.min(rows, y0 + opts.tile);
    const span = y1 - y0;

    let freeCells = 0;
    for (let i = y0 * cols; i < y1 * cols; i++) if (!occ[i]) freeCells++;
    if (freeCells < 12) continue;

    /** A free cell in this tile, biased towards open space. */
    const pick = (tries: number, minOpen: number): number => {
      let best = -1;
      let bestOpen = minOpen - 1;
      for (let k = 0; k < tries; k++) {
        const x = Math.floor(rnd() * cols);
        const y = y0 + Math.floor(rnd() * span);
        const c = y * cols + x;
        if (occ[c]) continue;
        if (open[c] > bestOpen) {
          bestOpen = open[c];
          best = c;
        }
      }
      return best;
    };

    // ---- components: footprints with a few fan-out stubs ----
    const wanted = Math.round((freeCells / 1600) * opts.density + rnd() * 0.9);
    for (let n = 0; n < wanted; n++) {
      const kind = pickKind(rnd());
      const fp = footprint(kind, rnd());
      const upright = rnd() < 0.4;
      const w = upright ? fp.h : fp.w;
      const h = upright ? fp.w : fp.h;
      let placed = false;
      for (let attempt = 0; attempt < 14 && !placed; attempt++) {
        const ox = 3 + Math.floor(rnd() * Math.max(1, cols - w - 6));
        const oy = y0 + Math.floor(rnd() * Math.max(1, span - 1));
        // the footprint, one cell of air all round and two where the reference is printed
        const left = upright ? 3 : 1;
        const top = upright ? 1 : 3;
        let clear = true;
        for (let y = oy - top; y < oy + h + 1 && clear; y++) {
          for (let x = ox - left; x < ox + w + 1; x++) {
            if (!free(x, y)) {
              clear = false;
              break;
            }
          }
        }
        if (!clear) continue;
        placed = true;
        // numbered from 21 so they never repeat a real part's reference (the hero chip has C1, C2, Y1)
        const count = (counts.get(fp.prefix) ?? 20) + 1;
        counts.set(fp.prefix, count);
        const at = layout(fp, ox, oy, upright, `${fp.prefix}${count}`);
        parts.push(at.part);

        const cells: number[] = [];
        for (let y = oy - top; y < oy + h + 1; y++) for (let x = ox - left; x < ox + w + 1; x++) cells.push(y * cols + x);
        // stubs: a short run of copper out of some pads, ending in a via
        for (const e of at.exits) {
          if (rnd() >= at.fan) continue;
          const len = 2 + Math.floor(rnd() * 4);
          // footprint coordinates run corner to corner, cell indices centre to centre
          const horizontal = e.dx !== 0;
          const lane = Math.floor(horizontal ? e.y : e.x);
          const first = horizontal
            ? e.dx > 0 ? Math.ceil(e.x) : Math.floor(e.x) - 1
            : e.dy > 0 ? Math.ceil(e.y) : Math.floor(e.y) - 1;
          const run: number[] = [];
          let tipX = 0;
          let tipY = 0;
          for (let k = 0; k < len; k++) {
            const x = horizontal ? first + e.dx * k : lane;
            const y = horizontal ? lane : first + e.dy * k;
            if (!free(x, y)) break;
            run.push(y * cols + x);
            tipX = x;
            tipY = y;
          }
          if (run.length < 2) continue;
          // the stub keeps the pad's own centre line, so it leaves it dead straight
          const ex = e.x - 0.5;
          const ey = e.y - 0.5;
          const tx = horizontal ? tipX : ex;
          const ty = horizontal ? ey : tipY;
          at.part.stubs.push([ex, ey, tx, ty]);
          at.part.vias.push(tx, ty);
          for (const c of run) cells.push(c);
        }
        claim(cells, gap);
      }
    }

    // ---- bundles and single traces ----
    const bundles = Math.round((freeCells / 300) * opts.density + rnd() * 0.8);
    for (let b = 0; b < bundles; b++) {
      const start = pick(4, 2);
      if (start < 0) continue;
      const room = open[start];
      const scale = room >= 6 ? 1.5 : room >= 3 ? 1 : 0.6;
      const leader = walk(start, rnd, 1 + Math.floor(rnd() * 4), scale);
      if (!leader || leader.cells.length < 5) continue;

      const r = rnd();
      let count = r < 0.3 ? 1 : r < 0.55 ? 2 : r < 0.8 ? 3 : r < 0.93 ? 4 : 5;
      count = Math.min(count, Math.max(1, Math.floor(room / spacing)));
      const lead = Math.floor(rnd() * count); // leader's position inside the bundle
      const stagA = Math.floor(rnd() * 3) + (spacing < 2 ? 1 : 0);
      const stagB = Math.floor(rnd() * 3) + (spacing < 2 ? 1 : 0);

      const members: number[][] = [];
      for (let m = 0; m < count; m++) {
        const j = m - lead;
        const pts = j === 0 ? leader.pts : offsetWalk(leader, j);
        if (!pts) continue;
        let inBoard = true;
        for (let i = 0; i < pts.length; i += 2) {
          if (pts[i] < 0 || pts[i] >= cols || pts[i + 1] < 0 || pts[i + 1] >= rows) inBoard = false;
        }
        if (!inBoard) continue;
        const run = usable(rasterize(pts), m * stagA, (count - 1 - m) * stagB);
        if (run) members.push(run);
      }
      if (!members.length) continue;
      const all: number[] = [];
      for (const m of members) {
        emit(m);
        for (const c of m) all.push(c);
      }
      claim(all, gap);
    }

    // ---- short stubs: a via, a few cells of copper, a via ----
    const stubs = Math.round((freeCells / 1400) * opts.density + rnd() * 0.6);
    for (let s = 0; s < stubs; s++) {
      const start = pick(2, 2);
      if (start < 0) continue;
      const cells = [start];
      const h = Math.floor(rnd() * 8);
      if (advance(cells, h, 2 + Math.floor(rnd() * 4)) < 2) continue;
      emit(cells);
      claim(cells, gap);
    }

    // ---- via clusters: small stitching grids in open copper ----
    const clusters = Math.round((freeCells / 2600) * opts.density + rnd() * 0.55);
    for (let s = 0; s < clusters; s++) {
      const start = pick(5, 3);
      if (start < 0) continue;
      const sx = start % cols;
      const sy = Math.floor(start / cols);
      const shapes = [
        [2, 2],
        [3, 2],
        [2, 3],
        [3, 1],
        [1, 3],
        [3, 3],
        [4, 2],
      ];
      const [nx, ny] = shapes[Math.floor(rnd() * shapes.length)];
      const cells: number[] = [];
      let ok = true;
      for (let iy = 0; iy < ny && ok; iy++) {
        for (let ix = 0; ix < nx && ok; ix++) {
          const x = sx + ix * 2;
          const y = sy + iy * 2;
          if (!free(x, y)) ok = false;
          else cells.push(y * cols + x);
        }
      }
      if (!ok) continue;
      for (const c of cells) vias.push(c % cols, Math.floor(c / cols));
      claim(cells, gap);
    }
  }

  return { paths, vias, parts };
}
