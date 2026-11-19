/**
 * Decorative parts: footprints dropped into the free space of the board, with
 * their pads, silkscreen outline and reference. They are not connected to
 * anything real (the filler just gives some of their pads a short fan-out
 * stub and a via), they only make the empty copper look populated.
 *
 * Everything here is in cell units and DOM-free. A footprint is described
 * once, lying down; `layout` turns it into a placed part, optionally
 * transposed so it stands up.
 */

/** A placed part, in cell coordinates. */
export interface Part {
  /** Reference designator printed next to it, e.g. "R12". */
  ref: string;
  /** Rectangular copper pads: [cx, cy, w, h, ...]. */
  pads: number[];
  /** Round copper pads: [cx, cy, r, ...]. */
  discs: number[];
  /** Silkscreen outlines, each a polyline of [x0, y0, x1, y1, ...]; closed ones repeat their first point. */
  silk: number[][];
  /** Silkscreen circles: [cx, cy, r, ...]. */
  rings: number[];
  /** Fan-out stubs, as polylines in cell-index coordinates (centre to centre). */
  stubs: number[][];
  /** Vias at the ends of the stubs, in cell-index coordinates. */
  vias: number[];
  /** Where the reference is printed: [x, y, anchor], anchor 0 for centred, 1 for right-aligned. */
  tag: [number, number, number];
}

export type PartKind = 'passive' | 'sot' | 'soic' | 'qfp' | 'header' | 'crystal' | 'testpoint';

/** A pad's escape: where a stub of copper may leave it, and in which direction. */
export interface Exit {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

interface Footprint {
  prefix: string;
  w: number;
  h: number;
  pads: number[];
  discs: number[];
  silk: number[][];
  rings: number[];
  /** Pad escapes, for stubs. */
  exits: Exit[];
  /** Fraction of the exits that get a stub. */
  fan: number;
  /** Where the reference sits when lying down: centre x and baseline y. */
  tag: [number, number];
}

const box = (x0: number, y0: number, x1: number, y1: number): number[] => [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0];

function passive(): Footprint {
  return {
    prefix: 'R',
    w: 6,
    h: 3,
    pads: [1.25, 1.5, 1.5, 2, 4.75, 1.5, 1.5, 2],
    discs: [],
    silk: [box(2.4, 0.3, 3.6, 2.7)],
    rings: [],
    exits: [
      { x: 0.5, y: 1.5, dx: -1, dy: 0 },
      { x: 5.5, y: 1.5, dx: 1, dy: 0 },
    ],
    fan: 0.75,
    tag: [3, -0.7],
  };
}

function sot(): Footprint {
  return {
    prefix: 'Q',
    w: 5,
    h: 5,
    pads: [2.5, 0.9, 1.2, 1.6, 1, 4.1, 1.2, 1.6, 4, 4.1, 1.2, 1.6],
    discs: [],
    silk: [box(0.3, 1.8, 4.7, 3.2)],
    rings: [],
    exits: [
      { x: 2.5, y: 0.1, dx: 0, dy: -1 },
      { x: 1, y: 4.9, dx: 0, dy: 1 },
      { x: 4, y: 4.9, dx: 0, dy: 1 },
    ],
    fan: 0.8,
    tag: [2.5, -0.7],
  };
}

function soic(): Footprint {
  const pads: number[] = [];
  const exits: Exit[] = [];
  for (let i = 0; i < 4; i++) {
    const x = 1.25 + i * 1.75;
    pads.push(x, 0.9, 0.8, 1.8, x, 5.1, 0.8, 1.8);
    exits.push({ x, y: 0, dx: 0, dy: -1 }, { x, y: 6, dx: 0, dy: 1 });
  }
  return {
    prefix: 'U',
    w: 8,
    h: 6,
    pads,
    discs: [],
    silk: [box(0.4, 2.0, 7.6, 4.0)],
    rings: [1.2, 3.2, 0.35],
    exits,
    fan: 0.5,
    tag: [4, -0.7],
  };
}

function qfp(): Footprint {
  const pads: number[] = [];
  const exits: Exit[] = [];
  for (let i = 0; i < 5; i++) {
    const c = 2.75 + i * 1.625;
    pads.push(c, 1.1, 0.7, 1.8, c, 10.9, 0.7, 1.8, 1.1, c, 1.8, 0.7, 10.9, c, 1.8, 0.7);
    exits.push(
      { x: c, y: 0.2, dx: 0, dy: -1 },
      { x: c, y: 11.8, dx: 0, dy: 1 },
      { x: 0.2, y: c, dx: -1, dy: 0 },
      { x: 11.8, y: c, dx: 1, dy: 0 },
    );
  }
  return {
    prefix: 'IC',
    w: 12,
    h: 12,
    pads,
    discs: [],
    silk: [box(2, 2, 10, 10)],
    rings: [3.3, 3.3, 0.45],
    exits,
    fan: 0.35,
    tag: [6, -0.7],
  };
}

function header(n: number): Footprint {
  const discs: number[] = [];
  const pads: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i === 0) pads.push(1, 1.5, 1.5, 1.5);
    else discs.push(1 + i * 2, 1.5, 0.85);
  }
  return {
    prefix: 'P',
    w: n * 2,
    h: 3,
    pads,
    discs,
    silk: [box(0.1, 0.1, n * 2 - 0.1, 2.9)],
    rings: [],
    exits: [],
    fan: 0,
    tag: [n, -0.7],
  };
}

function crystal(): Footprint {
  return {
    prefix: 'X',
    w: 7,
    h: 4,
    pads: [1.1, 1, 1.6, 1.4, 5.9, 1, 1.6, 1.4, 1.1, 3, 1.6, 1.4, 5.9, 3, 1.6, 1.4],
    discs: [],
    silk: [box(0.1, 0.1, 6.9, 3.9)],
    rings: [],
    exits: [],
    fan: 0,
    tag: [3.5, -0.7],
  };
}

function testpoint(): Footprint {
  return {
    prefix: 'TP',
    w: 3,
    h: 3,
    pads: [],
    discs: [1.5, 1.5, 1],
    silk: [],
    rings: [1.5, 1.5, 1.45],
    exits: [{ x: 1.5, y: 2.5, dx: 0, dy: 1 }],
    fan: 0.6,
    tag: [1.5, -0.7],
  };
}

const KINDS: [PartKind, number][] = [
  ['passive', 0.4],
  ['soic', 0.14],
  ['sot', 0.14],
  ['testpoint', 0.1],
  ['header', 0.1],
  ['crystal', 0.06],
  ['qfp', 0.06],
];

/** Pick a kind from the weights with a uniform number in [0, 1). */
export function pickKind(u: number): PartKind {
  let acc = 0;
  for (const [kind, w] of KINDS) {
    acc += w;
    if (u < acc) return kind;
  }
  return 'passive';
}

export function footprint(kind: PartKind, u: number): Footprint {
  switch (kind) {
    case 'passive': {
      const f = passive();
      // roughly a third are capacitors
      if (u < 0.35) f.prefix = 'C';
      return f;
    }
    case 'sot':
      return sot();
    case 'soic':
      return soic();
    case 'qfp':
      return qfp();
    case 'header':
      return header(3 + Math.floor(u * 4));
    case 'crystal':
      return crystal();
    default:
      return testpoint();
  }
}

export interface Placed {
  part: Part;
  /** Pad escapes in board cells. */
  exits: Exit[];
  fan: number;
  /** Footprint extent in cells, after any transposition. */
  w: number;
  h: number;
}

/**
 * Place a footprint with its top-left corner at (ox, oy). Standing up swaps
 * x and y everywhere, and the reference moves to the left of the part.
 */
export function layout(fp: Footprint, ox: number, oy: number, upright: boolean, ref: string): Placed {
  const mapX = (x: number, y: number) => (upright ? y : x) + ox;
  const mapY = (x: number, y: number) => (upright ? x : y) + oy;
  const pads: number[] = [];
  for (let i = 0; i < fp.pads.length; i += 4) {
    const [x, y, w, h] = [fp.pads[i], fp.pads[i + 1], fp.pads[i + 2], fp.pads[i + 3]];
    pads.push(mapX(x, y), mapY(x, y), upright ? h : w, upright ? w : h);
  }
  const discs: number[] = [];
  for (let i = 0; i < fp.discs.length; i += 3) {
    discs.push(mapX(fp.discs[i], fp.discs[i + 1]), mapY(fp.discs[i], fp.discs[i + 1]), fp.discs[i + 2]);
  }
  const rings: number[] = [];
  for (let i = 0; i < fp.rings.length; i += 3) {
    rings.push(mapX(fp.rings[i], fp.rings[i + 1]), mapY(fp.rings[i], fp.rings[i + 1]), fp.rings[i + 2]);
  }
  const silk = fp.silk.map((line) => {
    const out: number[] = [];
    for (let i = 0; i < line.length; i += 2) out.push(mapX(line[i], line[i + 1]), mapY(line[i], line[i + 1]));
    return out;
  });
  const exits = fp.exits.map((e) => ({
    x: mapX(e.x, e.y),
    y: mapY(e.x, e.y),
    dx: upright ? e.dy : e.dx,
    dy: upright ? e.dx : e.dy,
  }));
  const [tx, ty] = fp.tag;
  // flat parts carry the reference above; standing ones carry it on the left, right-aligned
  const tag: [number, number, number] = upright ? [ox - 0.5, oy + fp.w / 2 + 0.4, 1] : [ox + tx, oy + ty, 0];
  return {
    part: { ref, pads, discs, silk, rings, stubs: [], vias: [], tag },
    exits,
    fan: fp.fan,
    w: upright ? fp.h : fp.w,
    h: upright ? fp.w : fp.h,
  };
}
