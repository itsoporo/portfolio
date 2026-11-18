import { describe, expect, it } from 'vitest';
import { growChamfers } from './chamfer';
import { planBoard } from './plan';
import { boardMarkup, introTiming } from './render';
import type { BoardPlan, KeepoutRect, PadSpec, Scene, Trace } from './types';

const NETS = ['websites', 'builds', 'clubs', 'photos', 'contact'];

/**
 * A small version of the real page: a chip top right, a column of section
 * headings whose in-pads face west into a clear channel on the left, and a row
 * of cards under each heading.
 */
function page(width = 1200): Scene {
  const keepouts: KeepoutRect[] = [];
  const pads: PadSpec[] = [];
  const left = 200;
  // hero text and chip
  keepouts.push({ x: left, y: 80, w: 480, h: 260 });
  const chip = { x: width - 320, y: 120, w: 200, h: 200 };
  keepouts.push(chip);
  // bus pads on the chip's bottom edge; the longest net is leftmost
  [...NETS].reverse().forEach((net, i) => {
    pads.push({ id: `u1.${net}.bus`, net, x: chip.x + 60 + i * 16, y: chip.y + chip.h, dir: 's' });
  });
  NETS.forEach((net, s) => {
    const y = 460 + s * 420;
    keepouts.push({ x: left, y, w: 360, h: 90 });
    pads.push({ id: `sec.${net}.in`, net, x: left, y: y + 30, dir: 'w', link: `u1.${net}.bus` });
    pads.push({ id: `sec.${net}.out`, net, x: left + 24, y: y + 90, dir: 's' });
    for (let c = 0; c < 3; c++) {
      const cx = left + c * 280;
      keepouts.push({ x: cx, y: y + 150, w: 240, h: 180 });
      pads.push({ id: `card.${net}.${c + 1}`, net, x: cx + 32, y: y + 150, dir: 'n', link: `sec.${net}.out` });
    }
  });
  return { width, height: 460 + NETS.length * 420 + 60, pitch: 8, keepouts, pads };
}

function segments(t: Trace): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let i = 2; i < t.points.length; i += 2) {
    out.push([t.points[i - 2], t.points[i - 1], t.points[i], t.points[i + 1]]);
  }
  return out;
}

function inside(k: KeepoutRect, x: number, y: number, shrink = 1): boolean {
  return x > k.x + shrink && x < k.x + k.w - shrink && y > k.y + shrink && y < k.y + k.h - shrink;
}

function properCross(a: number[], b: number[]): boolean {
  const o = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  const d1 = o(a[0], a[1], a[2], a[3], b[0], b[1]);
  const d2 = o(a[0], a[1], a[2], a[3], b[2], b[3]);
  const d3 = o(b[0], b[1], b[2], b[3], a[0], a[1]);
  const d4 = o(b[0], b[1], b[2], b[3], a[2], a[3]);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

function byPad(plan: BoardPlan, sink: string): Trace {
  const t = plan.traces.find((x) => x.sink === sink);
  if (!t) throw new Error(`no trace to ${sink}`);
  return t;
}

describe('planBoard', () => {
  const scene = page();
  const plan = planBoard(scene);

  it('routes every link on the page', () => {
    expect(plan.stats.unrouted).toEqual([]);
    expect(plan.traces.length).toBe(5 + 15);
    expect(plan.stats.routed).toBe(20);
  });

  it('ends each trace on its pad centres', () => {
    const pad = (id: string) => scene.pads.find((p) => p.id === id)!;
    for (const t of plan.traces) {
      const sink = pad(t.sink);
      expect(t.points[t.points.length - 2]).toBeCloseTo(sink.x, 1);
      expect(t.points[t.points.length - 1]).toBeCloseTo(sink.y, 1);
      if (t.parent < 0) {
        const source = pad(t.source);
        expect(t.points[0]).toBeCloseTo(source.x, 1);
        expect(t.points[1]).toBeCloseTo(source.y, 1);
        expect(t.startDist).toBe(0);
      }
      expect(t.net).toBe(sink.net);
      expect(t.length).toBeGreaterThan(0);
    }
  });

  it('draws only horizontals, verticals and 45 degree diagonals, with 45 degree corners', () => {
    for (const t of plan.traces) {
      const dirs: number[] = [];
      for (const [x1, y1, x2, y2] of segments(t)) {
        const ax = Math.abs(x2 - x1);
        const ay = Math.abs(y2 - y1);
        if (ax < 0.02 && ay < 0.02) continue;
        expect(ax < 0.02 || ay < 0.02 || Math.abs(ax - ay) < 0.02).toBe(true);
        dirs.push((Math.round((Math.atan2(y2 - y1, x2 - x1) * 4) / Math.PI) + 8) % 8);
      }
      for (let i = 1; i < dirs.length; i++) {
        const turn = Math.min((dirs[i] - dirs[i - 1] + 8) % 8, (dirs[i - 1] - dirs[i] + 8) % 8);
        expect(turn).toBe(1);
      }
    }
  });

  it('never runs a trace under a keepout', () => {
    const pad = (id: string) => scene.pads.find((p) => p.id === id)!;
    for (const t of plan.traces) {
      const ends = [pad(t.sink), pad(t.source)];
      for (const [x1, y1, x2, y2] of segments(t)) {
        const len = Math.hypot(x2 - x1, y2 - y1);
        for (let d = 0; d <= len; d += 2) {
          const x = x1 + ((x2 - x1) * d) / (len || 1);
          const y = y1 + ((y2 - y1) * d) / (len || 1);
          // a pad sits on the edge of its component: allow the first few px
          if (ends.some((p) => Math.hypot(p.x - x, p.y - y) < 6)) continue;
          for (const k of scene.keepouts) expect(inside(k, x, y)).toBe(false);
        }
      }
    }
  });

  it('keeps clearance between a trace and components it passes', () => {
    // away from its own pads a trace stays at least ~one pitch off every keepout
    const pad = (id: string) => scene.pads.find((p) => p.id === id)!;
    for (const t of plan.traces) {
      const ends = [pad(t.sink), pad(t.source)];
      for (const [x1, y1, x2, y2] of segments(t)) {
        const len = Math.hypot(x2 - x1, y2 - y1);
        for (let d = 0; d <= len; d += 4) {
          const x = x1 + ((x2 - x1) * d) / (len || 1);
          const y = y1 + ((y2 - y1) * d) / (len || 1);
          if (ends.some((p) => Math.hypot(p.x - x, p.y - y) < 40)) continue;
          for (const k of scene.keepouts) expect(inside(k, x, y, -3.9)).toBe(false);
        }
      }
    }
  });

  it('never crosses two different nets', () => {
    for (let i = 0; i < plan.traces.length; i++) {
      for (let j = i + 1; j < plan.traces.length; j++) {
        const a = plan.traces[i];
        const b = plan.traces[j];
        if (a.tree === b.tree) continue;
        for (const sa of segments(a)) for (const sb of segments(b)) expect(properCross(sa, sb)).toBe(false);
      }
    }
  });

  it('runs the bus down the left channel as a tight parallel bundle and peels off in order', () => {
    // the long vertical run of each bus trace
    const column = (net: string): number => {
      let best = 0;
      let x = NaN;
      for (const [x1, y1, x2, y2] of segments(byPad(plan, `sec.${net}.in`))) {
        if (Math.abs(x1 - x2) < 0.01 && Math.abs(y2 - y1) > best) {
          best = Math.abs(y2 - y1);
          x = x1;
        }
      }
      return x;
    };
    const xs = NETS.map(column);
    for (const x of xs) expect(x).toBeLessThan(200); // left of the content column
    // the first section to peel off is on the inside, each later one a track further out
    for (let i = 1; i < xs.length; i++) expect(xs[i - 1] - xs[i]).toBe(8);
  });

  it('builds multi-drop nets as a trunk with branches that start on the tree', () => {
    for (const net of NETS) {
      const group = plan.traces.filter((t) => t.source === `sec.${net}.out`);
      expect(group.length).toBe(3);
      expect(new Set(group.map((t) => t.tree)).size).toBe(1);
      const trunks = group.filter((t) => t.parent < 0);
      expect(trunks.length).toBe(1);
      for (const t of group) {
        if (t.parent < 0) continue;
        const parent = plan.traces[t.parent];
        expect(parent.tree).toBe(t.tree);
        expect(t.startDist).toBeGreaterThan(0);
        // the branch's first point lies on its parent
        let min = Infinity;
        for (const [x1, y1, x2, y2] of segments(parent)) {
          const vx = x2 - x1;
          const vy = y2 - y1;
          const l2 = vx * vx + vy * vy || 1;
          const u = Math.max(0, Math.min(1, ((t.points[0] - x1) * vx + (t.points[1] - y1) * vy) / l2));
          min = Math.min(min, Math.hypot(t.points[0] - (x1 + vx * u), t.points[1] - (y1 + vy * u)));
        }
        expect(min).toBeLessThan(0.05);
      }
    }
  });

  it('is deterministic', () => {
    const again = planBoard(page());
    expect(again.traces).toEqual(plan.traces);
    expect(again.filler).toEqual(plan.filler);
  });

  it('adds filler copper that stays clear of keepouts and of the real nets', () => {
    expect(plan.filler.paths.length).toBeGreaterThan(20);
    expect(plan.filler.vias.length).toBeGreaterThan(plan.filler.paths.length * 2);
    const real: [number, number, number, number][] = plan.traces.flatMap(segments);
    const distToSeg = (x: number, y: number, s: number[]) => {
      const vx = s[2] - s[0];
      const vy = s[3] - s[1];
      const l2 = vx * vx + vy * vy || 1;
      const u = Math.max(0, Math.min(1, ((x - s[0]) * vx + (y - s[1]) * vy) / l2));
      return Math.hypot(x - (s[0] + vx * u), y - (s[1] + vy * u));
    };
    for (const p of plan.filler.paths) {
      for (let i = 0; i < p.length; i += 2) {
        for (const k of scene.keepouts) expect(inside(k, p[i], p[i + 1], -4)).toBe(false);
        for (const s of real) expect(distToSeg(p[i], p[i + 1], s)).toBeGreaterThan(12);
      }
    }
    for (let i = 0; i < plan.filler.vias.length; i += 2) {
      for (const k of scene.keepouts) expect(inside(k, plan.filler.vias[i], plan.filler.vias[i + 1], -4)).toBe(false);
    }
  });

  it('skips links whose target does not exist, without failing', () => {
    const s = page();
    s.pads.push({ id: 'orphan', net: 'x', x: 900, y: 420, dir: 's', link: 'nowhere' });
    const p = planBoard(s);
    expect(p.traces.find((t) => t.sink === 'orphan')).toBeUndefined();
    expect(p.stats.unrouted).toEqual([]);
  });

  it('skips a link it cannot route and still routes the rest', () => {
    const s = page();
    // a pad sealed inside a ring of keepouts
    s.keepouts.push({ x: 800, y: 380, w: 120, h: 16 }, { x: 800, y: 440, w: 120, h: 16 });
    s.keepouts.push({ x: 800, y: 380, w: 16, h: 76 }, { x: 904, y: 380, w: 16, h: 76 });
    s.pads.push({ id: 'sealed', net: 'x', x: 860, y: 418, dir: 'e', link: 'u1.contact.bus' });
    let p!: BoardPlan;
    expect(() => (p = planBoard(s))).not.toThrow();
    expect(p.stats.unrouted).toContain('sealed');
    expect(p.traces.find((t) => t.sink === 'sealed')).toBeUndefined();
    expect(p.traces.length).toBeGreaterThanOrEqual(19);
  });

  it('copes with an empty or tiny board', () => {
    expect(planBoard({ width: 300, height: 200, pitch: 8, keepouts: [], pads: [] }).traces).toEqual([]);
    expect(() => planBoard({ width: 10, height: 10, pitch: 8, keepouts: [], pads: [] })).not.toThrow();
    expect(() =>
      planBoard({ width: 300, height: 200, pitch: 8, keepouts: [], pads: [{ id: 'a', net: 'n', x: 900, y: 900, dir: 'n', link: 'a' }] }),
    ).not.toThrow();
  });

  it('coarsens the grid on very large boards', () => {
    const p = planBoard(page(), { maxCells: 20_000 });
    expect(p.pitch).toBe(16);
    expect(p.stats.cols).toBe(75);
  });

  it('nests a bus that leaves a column of pads and turns across them', () => {
    // chip pads stacked on the west side, top pad travels farthest; the bundle
    // turns south right in front of the lower pads, then west, then south again
    const keepouts: KeepoutRect[] = [{ x: 760, y: 120, w: 280, h: 280 }, { x: 200, y: 100, w: 440, h: 330 }];
    const pads: PadSpec[] = [];
    [...NETS].reverse().forEach((net, i) => pads.push({ id: `u1.${net}.bus`, net, x: 760, y: 180 + i * 40, dir: 'w' }));
    NETS.forEach((net, s) => {
      const y = 560 + s * 260;
      keepouts.push({ x: 200, y, w: 700, h: 180 });
      pads.push({ id: `sec.${net}.in`, net, x: 200, y: y + 30, dir: 'w', link: `u1.${net}.bus` });
    });
    const p = planBoard({ width: 1200, height: 560 + 5 * 260, pitch: 8, keepouts, pads });
    expect(p.stats.unrouted).toEqual([]);
    // down the gap between the text block and the chip: five adjacent tracks, in pad order
    const gapX = NETS.map((net) => {
      const t = byPad(p, `sec.${net}.in`);
      for (const [x1, y1, x2, y2] of segments(t)) {
        if (Math.abs(x1 - x2) < 0.01 && x1 > 640 && x1 < 760 && Math.abs(y2 - y1) > 40) return x1;
      }
      return NaN;
    });
    for (let i = 1; i < gapX.length; i++) expect(gapX[i - 1] - gapX[i]).toBe(8);
    // and no two of them cross
    for (let i = 0; i < p.traces.length; i++) {
      for (let j = i + 1; j < p.traces.length; j++) {
        for (const sa of segments(p.traces[i])) for (const sb of segments(p.traces[j])) expect(properCross(sa, sb)).toBe(false);
      }
    }
  });

  it('gives up quickly on a board where most nets cannot be routed', () => {
    // every heading is sealed off from the chip by a wall with no gap
    const s = page();
    s.keepouts.push({ x: 0, y: 400, w: s.width, h: 24 });
    const p = planBoard(s, { searchBudget: 200_000 });
    expect(p.stats.unrouted.sort()).toEqual(NETS.map((n) => `sec.${n}.in`).sort());
    // the card nets below the wall are unaffected
    expect(p.traces.length).toBe(15);
    expect(p.stats.expansions).toBeLessThan(1_500_000);
  });

  it('still routes the bus on a phone-width board', () => {
    // 44px channel on the left: exactly five tracks
    const keepouts: KeepoutRect[] = [{ x: 200, y: 40, w: 150, h: 150 }, { x: 44, y: 280, w: 320, h: 200 }];
    const pads: PadSpec[] = [];
    [...NETS].reverse().forEach((net, i) => pads.push({ id: `u1.${net}.bus`, net, x: 240 + i * 16, y: 190, dir: 's' }));
    NETS.forEach((net, s) => {
      const y = 560 + s * 300;
      keepouts.push({ x: 44, y, w: 300, h: 220 });
      pads.push({ id: `sec.${net}.in`, net, x: 44, y: y + 24, dir: 'w', link: `u1.${net}.bus` });
    });
    const p = planBoard({ width: 390, height: 560 + 5 * 300, pitch: 8, edge: 0, keepouts, pads });
    expect(p.stats.unrouted).toEqual([]);
    expect(p.traces.length).toBe(5);
  });
});

describe('growChamfers', () => {
  const COLS = 50;
  const cell = (x: number, y: number) => y * COLS + x;
  /** east 10, south-east 2, south 10 */
  const corner = (): number[] => {
    const c: number[] = [];
    for (let x = 5; x <= 15; x++) c.push(cell(x, 5));
    c.push(cell(16, 6), cell(17, 7));
    for (let y = 8; y <= 17; y++) c.push(cell(17, y));
    return c;
  };

  it('lengthens a short chamfer where the cells are free', () => {
    const before = corner();
    const after = growChamfers(before, COLS, 5, 1, 1, () => true);
    expect(after[0]).toBe(before[0]);
    expect(after[after.length - 1]).toBe(before[before.length - 1]);
    const diagonals = (c: number[]) =>
      c.slice(1).filter((v, i) => Math.abs((v % COLS) - (c[i] % COLS)) === 1 && Math.abs(Math.floor(v / COLS) - Math.floor(c[i] / COLS)) === 1).length;
    expect(diagonals(before)).toBe(2);
    expect(diagonals(after)).toBe(5);
    // a shorter path: the corner was cut
    expect(after.length).toBe(before.length - 3);
  });

  it('grows one step at a time when asked, and stops at obstacles', () => {
    const before = corner();
    const one = growChamfers(before, COLS, 5, 1, 1, () => true, 1);
    expect(one.length).toBe(before.length - 1);
    // the cell the next step would need is taken
    const blocked = new Set([cell(15, 6)]);
    const stuck = growChamfers(before, COLS, 5, 1, 1, (c) => !blocked.has(c), 1);
    expect(stuck).toBe(before);
  });

  it('does not touch the locked ends', () => {
    const before = corner();
    // the whole first run is a pad corridor
    expect(growChamfers(before, COLS, 5, 11, 1, () => true)).toBe(before);
  });
});

describe('render', () => {
  const plan = planBoard(page());

  it('groups paths per net and keeps filler separate', () => {
    const html = boardMarkup(plan, null);
    for (const net of NETS) expect(html).toContain(`<g data-net="${net}">`);
    expect(html.match(/class="board-trace"/g)!.length).toBe(plan.traces.length);
    expect(html).toContain('class="board-fill"');
    expect(html).toContain('class="board-via"');
    expect(html).not.toContain('--board-d');
  });

  it('times the route-in so everything lands in about two seconds', () => {
    const t = introTiming(plan);
    expect(t.total).toBeGreaterThan(1200);
    expect(t.total).toBeLessThan(2300);
    plan.traces.forEach((trace, i) => {
      expect(t.duration[i]).toBeGreaterThan(0);
      // a branch does not start before its trunk
      if (trace.parent >= 0) expect(t.delay[i]).toBeGreaterThanOrEqual(t.delay[trace.parent]);
    });
    expect(boardMarkup(plan, t)).toContain('--board-d');
  });
});
