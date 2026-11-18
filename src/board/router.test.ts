import { describe, expect, it } from 'vitest';
import { DX, DY, Grid, HEADING, KEEPOUT, TRACE } from './grid';
import { Router, selfCrossing, type RouteRequest } from './router';

const W = 60;
const H = 40;

function grid(): Grid {
  return new Grid(W * 8, H * 8, 8);
}

function request(g: Grid, from: [number, number, number], to: [number, number, number]): RouteRequest {
  return {
    start: g.idx(from[0], from[1]),
    startHeading: from[2],
    goal: g.idx(to[0], to[1]),
    goalHeading: to[2],
    tree: 0,
    padA: 0,
    padB: 0,
  };
}

/** Heading of each step of a cell path. */
function headings(path: number[], cols: number): number[] {
  const out: number[] = [];
  for (let i = 1; i < path.length; i++) {
    const dx = (path[i] % cols) - (path[i - 1] % cols);
    const dy = Math.floor(path[i] / cols) - Math.floor(path[i - 1] / cols);
    const h = DX.findIndex((x, k) => x === dx && DY[k] === dy);
    out.push(h);
  }
  return out;
}

function expectLegal(path: number[], g: Grid): void {
  const hs = headings(path, g.cols);
  // every step moves to one of the 8 neighbours
  for (const h of hs) expect(h).toBeGreaterThanOrEqual(0);
  // no turn sharper than 45 degrees
  for (let i = 1; i < hs.length; i++) {
    const turn = Math.min((hs[i] - hs[i - 1] + 8) % 8, (hs[i - 1] - hs[i] + 8) % 8);
    expect(turn).toBeLessThanOrEqual(1);
  }
  expect(selfCrossing(path, g.cols)).toBe(false);
}

describe('Router', () => {
  it('finds a path between two points on an empty board', () => {
    const g = grid();
    const r = new Router(g);
    const path = r.route(request(g, [5, 20, HEADING.e], [50, 8, HEADING.e]))!;
    expect(path).not.toBeNull();
    expect(path[0]).toBe(g.idx(5, 20));
    expect(path[path.length - 1]).toBe(g.idx(50, 8));
    expectLegal(path, g);
  });

  it('runs dead straight when the goal is straight ahead', () => {
    const g = grid();
    const path = new Router(g).route(request(g, [5, 20, HEADING.e], [40, 20, HEADING.e]))!;
    expect(path.length).toBe(36);
    expect(new Set(headings(path, g.cols)).size).toBe(1);
  });

  it('never enters a blocked cell', () => {
    const g = grid();
    // a wall with one gap, and a block in the way
    for (let y = 0; y < H; y++) if (y < 28 || y > 31) g.flags[g.idx(30, y)] |= KEEPOUT;
    g.blockRect(100, 100, 80, 60, 8);
    const path = new Router(g).route(request(g, [4, 6, HEADING.e], [55, 6, HEADING.e]))!;
    expect(path).not.toBeNull();
    for (const c of path) expect(g.flags[c] & KEEPOUT).toBe(0);
    // it had to go through the gap
    expect(path.some((c) => c % g.cols === 30 && Math.floor(c / g.cols) >= 28)).toBe(true);
    expectLegal(path, g);
  });

  it('only turns 45 degrees at a time, even to reverse direction', () => {
    const g = grid();
    // start heading east, goal behind it and to be entered heading west
    const path = new Router(g).route(request(g, [30, 20, HEADING.e], [10, 20, HEADING.w]))!;
    expect(path).not.toBeNull();
    expectLegal(path, g);
  });

  it('keeps a straight run after each turn', () => {
    const g = grid();
    const r = new Router(g, { minRun: 3 });
    const path = r.route(request(g, [5, 30, HEADING.e], [50, 5, HEADING.n]))!;
    const hs = headings(path, g.cols);
    let run = 1;
    const runs: number[] = [];
    for (let i = 1; i < hs.length; i++) {
      if (hs[i] === hs[i - 1]) run++;
      else {
        runs.push(run);
        run = 1;
      }
    }
    // every run that follows a turn and is followed by another is at least minRun long
    for (const len of runs.slice(1)) expect(len).toBeGreaterThanOrEqual(3);
  });

  it('does not squeeze diagonally between two blocked cells', () => {
    const g = grid();
    // a diagonal wall: cells touch only at their corners
    for (let i = 0; i < Math.min(W, H); i++) g.flags[g.idx(i, i)] |= KEEPOUT;
    const path = new Router(g).route(request(g, [30, 5, HEADING.s], [5, 30, HEADING.s]));
    // the wall spans the whole board corner to corner: there is no way through
    expect(path).toBeNull();
  });

  it('routes around an earlier trace and keeps its clearance', () => {
    const g = grid();
    const r = new Router(g);
    const first = r.route(request(g, [5, 20, HEADING.e], [55, 20, HEADING.e]))!;
    g.markTrace(first, 0, 1);
    const second = r.route(request(g, [5, 22, HEADING.e], [55, 22, HEADING.e]))!;
    expect(second).not.toBeNull();
    const taken = new Set(first);
    for (const c of second) {
      const x = c % g.cols;
      const y = Math.floor(c / g.cols);
      // no cell of the second trace is on, or right next to, the first
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) expect(taken.has(g.idx(x + ox, y + oy))).toBe(false);
      }
    }
    expectLegal(second, g);
  });

  it('cannot cross another trace', () => {
    const g = grid();
    const r = new Router(g);
    // a trace from edge to edge splits the board
    const wall: number[] = [];
    for (let x = 0; x < W; x++) wall.push(g.idx(x, 20));
    g.markTrace(wall, 0, 0);
    expect(r.route(request(g, [10, 5, HEADING.s], [10, 35, HEADING.s]))).toBeNull();
    // a diagonal one cannot be slipped through either
    const g2 = grid();
    const diag: number[] = [];
    for (let i = 0; i < H; i++) diag.push(g2.idx(i + 10, i));
    g2.markTrace(diag, 0, 0);
    for (let y = 0; y < H; y++) for (let x = 0; x < 10; x++) g2.flags[g2.idx(x, y)] |= KEEPOUT;
    for (let y = 0; y < H; y++) for (let x = 50; x < W; x++) g2.flags[g2.idx(x, y)] |= KEEPOUT;
    expect(new Router(g2).route(request(g2, [40, 5, HEADING.s], [15, 35, HEADING.s]))).toBeNull();
  });

  it('lets a branch end on any cell of its own tree', () => {
    const g = grid();
    const r = new Router(g);
    const trunk = r.route(request(g, [5, 10, HEADING.e], [55, 10, HEADING.e]))!;
    g.markTrace(trunk, 4, 0);
    const branch = r.route({
      start: g.idx(30, 30),
      startHeading: HEADING.n,
      goal: -1,
      goalHeading: 0,
      tree: 5,
      treeBox: [5, 10, 55, 10],
      padA: 0,
      padB: 0,
    })!;
    expect(branch).not.toBeNull();
    const end = branch[branch.length - 1];
    expect(g.flags[end] & TRACE).toBeTruthy();
    expect(g.traceOwner[end]).toBe(5);
    // it stops at the first trunk cell it reaches and touches the trunk nowhere else
    expect(branch.slice(0, -1).every((c) => !(g.flags[c] & TRACE))).toBe(true);
    // straight up is the cheapest way there
    expect(end).toBe(g.idx(30, 10));
    expectLegal(branch, g);
  });

  it('does not join a different tree', () => {
    const g = grid();
    const r = new Router(g);
    const other: number[] = [];
    for (let x = 0; x < W; x++) other.push(g.idx(x, 20));
    g.markTrace(other, 1, 0);
    const trunk = r.route(request(g, [5, 5, HEADING.e], [55, 5, HEADING.e]))!;
    g.markTrace(trunk, 2, 0);
    // tree 2 is on the far side of tree 1
    const branch = r.route({
      start: g.idx(30, 35),
      startHeading: HEADING.n,
      goal: -1,
      goalHeading: 0,
      tree: 3,
      treeBox: [5, 5, 55, 5],
      padA: 0,
      padB: 0,
    });
    expect(branch).toBeNull();
  });

  it('returns null when the goal is walled in, and does not throw', () => {
    const g = grid();
    g.blockRect(300, 100, 80, 80, 0);
    const inside = g.cellAt(340, 140);
    g.flags[inside] = 0; // a free cell with no way in
    const r = new Router(g);
    expect(r.route(request(g, [5, 5, HEADING.e], [inside % g.cols, Math.floor(inside / g.cols), HEADING.e]))).toBeNull();
    expect(r.route({ ...request(g, [5, 5, HEADING.e], [50, 30, HEADING.e]), start: -1 })).toBeNull();
    expect(r.route({ ...request(g, [5, 5, HEADING.e], [50, 30, HEADING.e]), goal: -1 })).toBeNull();
  });

  it('gives up within its search budget', () => {
    const g = grid();
    const r = new Router(g, { maxExpansions: 50 });
    expect(r.route(request(g, [2, 2, HEADING.e], [57, 37, HEADING.n]))).toBeNull();
    expect(r.expansions).toBeLessThanOrEqual(51);
  });

  it('leaves and enters pad corridors in a straight line', () => {
    const g = grid();
    g.blockRect(40, 120, 80, 80, 8); // a component with a pad on its right edge
    g.blockRect(360, 120, 80, 80, 8); // and one with a pad on its top edge
    const a = g.cellAt(118, 160);
    const b = g.cellAt(400, 122);
    const ca = g.carveCorridor(0, a, HEADING.e, 2)!;
    const cb = g.carveCorridor(1, b, HEADING.n, 2)!;
    const path = new Router(g).route({
      start: a,
      startHeading: HEADING.e,
      goal: b,
      goalHeading: HEADING.s,
      tree: 0,
      padA: 1,
      padB: 2,
    })!;
    expect(path).not.toBeNull();
    expect(path.slice(0, ca.length)).toEqual(ca);
    expect(path.slice(-cb.length)).toEqual(cb.slice().reverse());
    expectLegal(path, g);
    // a route that does not own the corridors may not use them
    const outsider = new Router(g).route({ ...request(g, [20, 5, HEADING.s], [20, 35, HEADING.s]) })!;
    const reserved = new Set([...ca, ...cb]);
    for (const c of outsider) expect(reserved.has(c)).toBe(false);
  });
});
