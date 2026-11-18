import { describe, expect, it } from 'vitest';
import { Grid, HEADING, KEEPOUT, RESV, TRACE, HALO } from './grid';

describe('Grid', () => {
  it('divides the board into pitch-sized cells', () => {
    const g = new Grid(400, 240, 8);
    expect(g.cols).toBe(50);
    expect(g.rows).toBe(30);
    expect(g.cellAt(0, 0)).toBe(0);
    expect(g.cellAt(17, 9)).toBe(1 * 50 + 2);
    expect(g.cx(g.idx(2, 1))).toBe(20);
    expect(g.cy(g.idx(2, 1))).toBe(12);
  });

  it('blocks the cells whose centre is under a keepout plus its clearance', () => {
    const g = new Grid(400, 240, 8);
    // box from x 80..160, y 40..80, 8px clearance: centres strictly inside 72..168 / 32..88
    g.blockRect(80, 40, 80, 40, 8);
    const blocked = (x: number, y: number) => (g.flags[g.idx(x, y)] & KEEPOUT) !== 0;
    expect(blocked(9, 4)).toBe(true); // centre 76,36
    expect(blocked(20, 10)).toBe(true); // centre 164,84
    expect(blocked(8, 4)).toBe(false); // centre 68
    expect(blocked(21, 10)).toBe(false); // centre 172
    expect(blocked(9, 3)).toBe(false); // centre y 28
    expect(blocked(9, 11)).toBe(false); // centre y 92
    // every blocked cell really is within clearance of the box
    for (let y = 0; y < g.rows; y++) {
      for (let x = 0; x < g.cols; x++) {
        const cx = (x + 0.5) * 8;
        const cy = (y + 0.5) * 8;
        const inside = cx > 72 && cx < 168 && cy > 32 && cy < 88;
        expect(blocked(x, y)).toBe(inside);
      }
    }
  });

  it('adds the extra clearance a keepout asks for', () => {
    const a = new Grid(400, 240, 8);
    const b = new Grid(400, 240, 8);
    a.blockRect(80, 40, 80, 40, 8);
    b.blockRect(80, 40, 80, 40, 8 + 16);
    const count = (g: Grid) => g.flags.reduce((n, f) => n + (f & KEEPOUT ? 1 : 0), 0);
    expect(count(b)).toBeGreaterThan(count(a));
    expect(b.flags[b.idx(7, 4)] & KEEPOUT).toBeTruthy(); // centre 60, within 24px of the box
  });

  it('ignores empty rectangles and clips to the board', () => {
    const g = new Grid(80, 80, 8);
    g.blockRect(10, 10, 0, 20);
    expect(g.flags.every((f) => f === 0)).toBe(true);
    g.blockRect(-50, -50, 70, 70);
    expect(g.flags[0] & KEEPOUT).toBeTruthy();
  });

  it('carves an escape corridor out of a pad that sits inside a keepout', () => {
    const g = new Grid(400, 240, 8);
    g.blockRect(80, 40, 80, 40, 8);
    // pad on the left edge of the box, facing west
    const pad = g.cellAt(82, 60);
    expect(g.flags[pad] & KEEPOUT).toBeTruthy();
    const corridor = g.carveCorridor(0, pad, HEADING.w, 2)!;
    expect(corridor).not.toBeNull();
    expect(corridor[0]).toBe(pad);
    // straight line to the west, ending two free cells outside the keepout
    const y = Math.floor(pad / g.cols);
    corridor.forEach((c, i) => {
      expect(Math.floor(c / g.cols)).toBe(y);
      expect(c % g.cols).toBe((pad % g.cols) - i);
      expect(g.flags[c] & KEEPOUT).toBe(0);
      expect(g.flags[c] & RESV).toBeTruthy();
      expect(g.resvOwner[c]).toBe(1);
    });
    expect(corridor.length).toBe(4); // pad, one keepout cell, two free
    expect(g.resvMouth[corridor[corridor.length - 1]]).toBe(1);
  });

  it('reports a pad that cannot get out', () => {
    const g = new Grid(80, 80, 8);
    g.blockRect(0, 0, 80, 80, 0);
    expect(g.carveCorridor(0, g.cellAt(40, 40), HEADING.n, 2)).toBeNull();
  });

  it('marks a routed trace and a halo of clearance around it', () => {
    const g = new Grid(160, 160, 8);
    const cells = [g.idx(5, 5), g.idx(6, 5), g.idx(7, 5)];
    g.markTrace(cells, 3, 1);
    for (const c of cells) {
      expect(g.flags[c] & TRACE).toBeTruthy();
      expect(g.traceOwner[c]).toBe(4);
    }
    expect(g.flags[g.idx(4, 4)] & HALO).toBeTruthy();
    expect(g.flags[g.idx(8, 6)] & HALO).toBeTruthy();
    expect(g.flags[g.idx(9, 5)] & HALO).toBe(0);
    expect(g.haloOwner[g.idx(6, 4)]).toBe(4);
    // a second tree nearby makes the shared halo cells belong to nobody
    g.markTrace([g.idx(6, 3)], 7, 1);
    expect(g.haloOwner[g.idx(6, 4)]).toBe(-1);
  });

  it('adds and removes keep-clear rays without leaving cost behind', () => {
    const g = new Grid(160, 160, 8);
    const corridor = g.carveCorridor(0, g.idx(10, 10), HEADING.w, 1)!;
    g.addRay(0, corridor, HEADING.w, 4, 3);
    const mouth = corridor[corridor.length - 1];
    expect(g.cost[mouth - 1]).toBe(12);
    expect(g.cost[mouth - 4]).toBe(3);
    expect(g.cost[mouth - 5]).toBe(0);
    g.removeRay(0);
    expect(Array.from(g.cost).every((v) => v === 0)).toBe(true);
    expect(Array.from(g.rayCount).every((v) => v === 0)).toBe(true);
  });
});
