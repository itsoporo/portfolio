import { describe, expect, it } from 'vitest';
import { generateFiller, hashSeed, mulberry32, openness } from './filler';

const COLS = 120;
const ROWS = 160;

function board(): Uint8Array {
  const b = new Uint8Array(COLS * ROWS);
  const block = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) b[y * COLS + x] = 1;
  };
  block(20, 10, 100, 40);
  block(20, 60, 55, 110);
  block(65, 60, 100, 110);
  block(0, 0, COLS - 1, 0);
  block(0, ROWS - 1, COLS - 1, ROWS - 1);
  return b;
}

/** Every cell a polyline of corner points passes through, plus each step's heading. */
function walk(pts: number[]): { cells: [number, number][]; turns: number[] } {
  const cells: [number, number][] = [[pts[0], pts[1]]];
  const dirs: number[] = [];
  for (let i = 2; i < pts.length; i += 2) {
    const dx = Math.sign(pts[i] - pts[i - 2]);
    const dy = Math.sign(pts[i + 1] - pts[i - 1]);
    // segments are horizontal, vertical or exactly diagonal
    const ax = Math.abs(pts[i] - pts[i - 2]);
    const ay = Math.abs(pts[i + 1] - pts[i - 1]);
    expect(ax === 0 || ay === 0 || ax === ay).toBe(true);
    dirs.push((Math.round((Math.atan2(dy, dx) * 4) / Math.PI) + 8) % 8);
    let [x, y] = cells[cells.length - 1];
    while (x !== pts[i] || y !== pts[i + 1]) {
      x += dx;
      y += dy;
      cells.push([x, y]);
    }
  }
  const turns: number[] = [];
  for (let i = 1; i < dirs.length; i++) {
    turns.push(Math.min((dirs[i] - dirs[i - 1] + 8) % 8, (dirs[i - 1] - dirs[i] + 8) % 8));
  }
  return { cells, turns };
}

describe('filler', () => {
  it('is deterministic for a given seed', () => {
    const a = generateFiller(board(), COLS, ROWS, { seed: 42 });
    const b = generateFiller(board(), COLS, ROWS, { seed: 42 });
    expect(b).toEqual(a);
    expect(a.paths.length).toBeGreaterThan(5);
    expect(a.vias.length).toBeGreaterThan(10);
  });

  it('changes with the seed', () => {
    const a = generateFiller(board(), COLS, ROWS, { seed: 1 });
    const b = generateFiller(board(), COLS, ROWS, { seed: 2 });
    expect(b).not.toEqual(a);
  });

  it('never puts copper or vias on a blocked cell', () => {
    const blocked = board();
    for (const seed of [1, 7, 99, 12345]) {
      const f = generateFiller(blocked, COLS, ROWS, { seed });
      for (const p of f.paths) {
        for (const [x, y] of walk(p).cells) {
          expect(x >= 0 && x < COLS && y >= 0 && y < ROWS).toBe(true);
          expect(blocked[y * COLS + x]).toBe(0);
        }
      }
      for (let i = 0; i < f.vias.length; i += 2) {
        expect(blocked[f.vias[i + 1] * COLS + f.vias[i]]).toBe(0);
      }
    }
  });

  it('obeys the 45 degree rule and never overlaps itself', () => {
    const f = generateFiller(board(), COLS, ROWS, { seed: 5 });
    const used = new Set<number>();
    for (const p of f.paths) {
      const { cells, turns } = walk(p);
      for (const t of turns) expect(t).toBe(1);
      for (const [x, y] of cells) {
        const c = y * COLS + x;
        expect(used.has(c)).toBe(false);
        used.add(c);
      }
    }
  });

  it('ends every trace in a via', () => {
    const f = generateFiller(board(), COLS, ROWS, { seed: 5 });
    const vias = new Set<string>();
    for (let i = 0; i < f.vias.length; i += 2) vias.add(`${f.vias[i]},${f.vias[i + 1]}`);
    for (const p of f.paths) {
      expect(vias.has(`${p[0]},${p[1]}`)).toBe(true);
      expect(vias.has(`${p[p.length - 2]},${p[p.length - 1]}`)).toBe(true);
    }
  });

  it('keeps the top of the board when only the bottom changes', () => {
    const a = board();
    const b = board();
    // new obstacle far down the board
    for (let y = 130; y < 150; y++) for (let x = 30; x < 90; x++) b[y * COLS + x] = 1;
    const fa = generateFiller(a, COLS, ROWS, { seed: 3, tile: 48 });
    const fb = generateFiller(b, COLS, ROWS, { seed: 3, tile: 48 });
    const top = (paths: number[][]) => paths.filter((p) => p.every((v, i) => i % 2 === 0 || v < 48));
    expect(top(fb.paths)).toEqual(top(fa.paths));
    expect(top(fa.paths).length).toBeGreaterThan(0);
  });

  it('places parts only on free cells, with unique references', () => {
    const b = board();
    const f = generateFiller(b, COLS, ROWS, { seed: 7 });
    expect(f.parts.length).toBeGreaterThan(3);
    const refs = f.parts.map((p) => p.ref);
    expect(new Set(refs).size).toBe(refs.length);
    for (const part of f.parts) {
      expect(part.pads.length + part.discs.length).toBeGreaterThan(0);
      for (let i = 0; i < part.pads.length; i += 4) {
        const x = Math.floor(part.pads[i]);
        const y = Math.floor(part.pads[i + 1]);
        expect(b[y * COLS + x]).toBe(0);
      }
      for (let i = 0; i < part.discs.length; i += 3) {
        expect(b[Math.floor(part.discs[i + 1]) * COLS + Math.floor(part.discs[i])]).toBe(0);
      }
    }
  });

  it('produces nothing at zero density or on a full board', () => {
    expect(generateFiller(board(), COLS, ROWS, { seed: 1, density: 0 }).paths).toEqual([]);
    const full = new Uint8Array(COLS * ROWS).fill(1);
    expect(generateFiller(full, COLS, ROWS, { seed: 1 })).toEqual({ paths: [], vias: [], parts: [] });
  });
});

describe('helpers', () => {
  it('mulberry32 repeats and stays in [0, 1)', () => {
    const a = mulberry32(9);
    const b = mulberry32(9);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v >= 0 && v < 1).toBe(true);
    }
    expect(hashSeed(1, 2)).not.toBe(hashSeed(2, 1));
  });

  it('openness is the distance to the nearest blocked cell', () => {
    const b = new Uint8Array(9 * 9);
    b[4 * 9 + 4] = 1;
    const withEdge = openness(b, 9, 9);
    expect(withEdge[4 * 9 + 4]).toBe(0);
    expect(withEdge[4 * 9 + 5]).toBe(1);
    expect(withEdge[2 * 9 + 2]).toBe(2);
    expect(withEdge[0]).toBe(1); // the board edge counts
    const noEdge = openness(b, 9, 9, false);
    expect(noEdge[0]).toBe(4);
    expect(noEdge[4 * 9 + 6]).toBe(2);
  });
});
