/**
 * Polyline helpers: turning a cell path into corner points, and fitting the
 * ends of a gridded polyline onto off-grid pad centres without breaking the
 * 45° geometry. DOM-free.
 */

export interface Point {
  x: number;
  y: number;
}

/**
 * Reduce a path of adjacent cells to its corner points.
 * Returns cell coordinates: [x0, y0, x1, y1, ...].
 */
export function simplify(cells: ArrayLike<number>, cols: number): number[] {
  const out: number[] = [];
  const n = cells.length;
  if (n === 0) return out;
  let px = cells[0] % cols;
  let py = Math.floor(cells[0] / cols);
  out.push(px, py);
  let ddx = 0;
  let ddy = 0;
  for (let i = 1; i < n; i++) {
    const x = cells[i] % cols;
    const y = Math.floor(cells[i] / cols);
    const dx = Math.sign(x - px);
    const dy = Math.sign(y - py);
    if (i > 1 && (dx !== ddx || dy !== ddy)) out.push(px, py);
    ddx = dx;
    ddy = dy;
    px = x;
    py = y;
  }
  if (n > 1) out.push(px, py);
  return out;
}

/** Cell-coordinate corner points to px (cell centres). */
export function toPx(points: number[], pitch: number): number[] {
  const out = new Array<number>(points.length);
  for (let i = 0; i < points.length; i++) out[i] = (points[i] + 0.5) * pitch;
  return out;
}

export function polylineLength(pts: ArrayLike<number>): number {
  let len = 0;
  for (let i = 2; i < pts.length; i += 2) {
    len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  }
  return len;
}

/** Closest point on a polyline, and how far along the polyline it is. */
export function projectOnPolyline(
  pts: ArrayLike<number>,
  x: number,
  y: number,
): { x: number; y: number; along: number; dist: number } {
  let best = { x: pts[0], y: pts[1], along: 0, dist: Math.hypot(x - pts[0], y - pts[1]) };
  let acc = 0;
  for (let i = 2; i < pts.length; i += 2) {
    const ax = pts[i - 2];
    const ay = pts[i - 1];
    const bx = pts[i];
    const by = pts[i + 1];
    const vx = bx - ax;
    const vy = by - ay;
    const len2 = vx * vx + vy * vy;
    const len = Math.sqrt(len2);
    let t = len2 > 0 ? ((x - ax) * vx + (y - ay) * vy) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + vx * t;
    const qy = ay + vy * t;
    const d = Math.hypot(x - qx, y - qy);
    if (d < best.dist) best = { x: qx, y: qy, along: acc + len * t, dist: d };
    acc += len;
  }
  return best;
}

interface Line {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

function intersect(a: Line, b: Line): Point | null {
  const cross = a.dx * b.dy - a.dy * b.dx;
  if (Math.abs(cross) < 1e-9) return null;
  const t = ((b.x - a.x) * b.dy - (b.y - a.y) * b.dx) / cross;
  return { x: a.x + a.dx * t, y: a.y + a.dy * t };
}

/** Component of (p - line point) perpendicular to the line. */
function offsetTo(line: Line, p: Point): Point {
  const rx = p.x - line.x;
  const ry = p.y - line.y;
  const along = rx * line.dx + ry * line.dy;
  return { x: rx - along * line.dx, y: ry - along * line.dy };
}

export interface FitOptions {
  /** Pad centre the first point must land on. */
  startPad?: Point | null;
  /** Pad centre the last point must land on. */
  endPad?: Point | null;
  /** When there is no start pad: polylines of the tree this path branches off. */
  joinTo?: ArrayLike<number>[];
  /** How far a junction may move to meet the tree, in px. */
  tolerance?: number;
}

/**
 * Fit a gridded polyline (px) onto its real end points.
 *
 * Pads are rarely centred on a grid cell. Instead of bending the last segment
 * to reach the pad, the whole first/last segment is slid sideways so it passes
 * through the pad centre, and the neighbouring corner moves along its own
 * segment to match. Every segment keeps its direction, so the 45° geometry
 * survives. A path that branches off a tree gets its first point moved onto
 * the tree's final geometry the same way.
 */
export function fitPath(points: number[], opts: FitOptions): number[] {
  const n = points.length / 2 - 1; // segments
  if (n < 1) return points.slice();
  const tol = opts.tolerance ?? 12;

  const lines: Line[] = [];
  for (let i = 0; i < n; i++) {
    const x = points[i * 2];
    const y = points[i * 2 + 1];
    const vx = points[i * 2 + 2] - x;
    const vy = points[i * 2 + 3] - y;
    const len = Math.hypot(vx, vy) || 1;
    lines.push({ x, y, dx: vx / len, dy: vy / len });
  }
  const first = lines[0];
  const last = lines[n - 1];
  const gridStart: Point = { x: points[0], y: points[1] };
  const gridEnd: Point = { x: points[n * 2], y: points[n * 2 + 1] };

  let start: Point = gridStart;
  let end: Point = gridEnd;
  let endOff: Point | null = null;
  let startOff: Point | null = null;

  if (opts.endPad) {
    end = opts.endPad;
    endOff = offsetTo(last, end);
  }
  if (opts.startPad) {
    start = opts.startPad;
    startOff = offsetTo(first, start);
  }

  const shift = (l: Line, o: Point) => {
    l.x += o.x;
    l.y += o.y;
  };

  // Shift the last line first: a one-segment branch must be on its final line
  // before it is intersected with the tree.
  if (endOff && !(n === 1 && startOff)) {
    shift(last, endOff);
    endOff = { x: 0, y: 0 };
  }

  if (!opts.startPad && opts.joinTo && opts.joinTo.length) {
    // Find where the first line meets the tree, close to the gridded junction.
    let best: Point | null = null;
    let bestD = Infinity;
    let nearest: Point | null = null;
    let nearestD = Infinity;
    for (const poly of opts.joinTo) {
      const q = projectOnPolyline(poly, gridStart.x, gridStart.y);
      if (q.dist < nearestD) {
        nearestD = q.dist;
        nearest = { x: q.x, y: q.y };
      }
      for (let i = 2; i < poly.length; i += 2) {
        const ax = poly[i - 2];
        const ay = poly[i - 1];
        const vx = poly[i] - ax;
        const vy = poly[i + 1] - ay;
        const len = Math.hypot(vx, vy);
        if (len < 1e-6) continue;
        const seg: Line = { x: ax, y: ay, dx: vx / len, dy: vy / len };
        const p = intersect(first, seg);
        if (!p) continue;
        const t = (p.x - ax) * seg.dx + (p.y - ay) * seg.dy;
        if (t < -0.5 || t > len + 0.5) continue;
        const d = Math.hypot(p.x - gridStart.x, p.y - gridStart.y);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
    }
    if (best && bestD <= tol) {
      start = best;
    } else if (nearest && nearestD <= tol) {
      // The branch continues the tree in a straight line: slide onto it.
      start = nearest;
      startOff = offsetTo(first, start);
    }
  }

  if (startOff) {
    if (n === 1 && endOff) {
      const ddx = endOff.x - startOff.x;
      const ddy = endOff.y - startOff.y;
      const jog = Math.hypot(ddx, ddy);
      if (jog < 0.05) {
        shift(first, startOff);
      } else {
        // One straight segment between two off-grid ends: add a 45° jog in the middle.
        const len = Math.hypot(gridEnd.x - gridStart.x, gridEnd.y - gridStart.y);
        if (len < jog + 4) return [start.x, start.y, end.x, end.y];
        const a: Line = { ...first, x: first.x + startOff.x, y: first.y + startOff.y };
        const c: Line = { ...first, x: first.x + endOff.x, y: first.y + endOff.y };
        const ux = first.dx + ddx / jog;
        const uy = first.dy + ddy / jog;
        const ul = Math.hypot(ux, uy);
        const b: Line = {
          x: first.x + (first.dx * len) / 2 + (startOff.x + endOff.x) / 2,
          y: first.y + (first.dy * len) / 2 + (startOff.y + endOff.y) / 2,
          dx: ux / ul,
          dy: uy / ul,
        };
        const p1 = intersect(a, b)!;
        const p2 = intersect(b, c)!;
        return [start.x, start.y, p1.x, p1.y, p2.x, p2.y, end.x, end.y];
      }
    } else {
      shift(first, startOff);
    }
  }

  const out: number[] = [start.x, start.y];
  for (let i = 1; i < n; i++) {
    const p = intersect(lines[i - 1], lines[i]);
    if (p) out.push(p.x, p.y);
    else out.push(points[i * 2], points[i * 2 + 1]);
  }
  out.push(end.x, end.y);

  // If sliding the ends flipped a short segment, fall back to the plain grid
  // corners with only the end points moved.
  for (let i = 0; i < n; i++) {
    const vx = out[i * 2 + 2] - out[i * 2];
    const vy = out[i * 2 + 3] - out[i * 2 + 1];
    if (vx * lines[i].dx + vy * lines[i].dy < -1e-6) {
      const plain = points.slice();
      plain[0] = start.x;
      plain[1] = start.y;
      plain[n * 2] = end.x;
      plain[n * 2 + 1] = end.y;
      return plain;
    }
  }
  return out;
}

/** Round px coordinates so the SVG stays small. */
export function roundPoints(pts: number[]): number[] {
  return pts.map((v) => Math.round(v * 100) / 100);
}
