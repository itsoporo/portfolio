/**
 * Corner dressing. The router is told that a diagonal step costs more than
 * going around the corner, so it produces straight runs joined by the shortest
 * chamfer it is allowed. That keeps bundles orderly but the corners are small.
 * This pass lengthens each 90° corner's chamfer where the board has room. It
 * runs after everything is routed, one cell per corner per round, so the
 * nested corners of a bundle grow together and stay concentric, and no trace
 * takes room another one still needed. DOM-free.
 */

import { DX, DY } from './grid';

/**
 * @param cells   path, one entry per cell
 * @param cols    grid width
 * @param target  chamfer length to aim for, in cells
 * @param lockStart cells at the start that must not move (pad corridor)
 * @param lockEnd   cells at the end that must not move
 * @param free    whether a cell may carry this trace
 * @param maxStep how much a corner may grow in one call
 */
export function growChamfers(
  cells: number[],
  cols: number,
  target: number,
  lockStart: number,
  lockEnd: number,
  free: (cell: number) => boolean,
  maxStep = Infinity,
): number[] {
  const n = cells.length;
  if (n < 5) return cells;

  // segments as (heading, length in steps)
  const heads: number[] = [];
  const lens: number[] = [];
  for (let i = 1; i < n; i++) {
    const dx = Math.sign((cells[i] % cols) - (cells[i - 1] % cols));
    const dy = Math.sign(Math.floor(cells[i] / cols) - Math.floor(cells[i - 1] / cols));
    let h = 0;
    for (let k = 0; k < 8; k++) if (DX[k] === dx && DY[k] === dy) h = k;
    if (heads.length && heads[heads.length - 1] === h) lens[lens.length - 1]++;
    else {
      heads.push(h);
      lens.push(1);
    }
  }
  if (heads.length < 3) return cells;

  const xy = (c: number): [number, number] => [c % cols, Math.floor(c / cols)];
  // corner points: start of each segment
  const starts: [number, number][] = [];
  {
    let [x, y] = xy(cells[0]);
    for (let s = 0; s < heads.length; s++) {
      starts.push([x, y]);
      x += DX[heads[s]] * lens[s];
      y += DY[heads[s]] * lens[s];
    }
    starts.push([x, y]);
  }

  // how much of the first and last segments is spoken for
  const spare = lens.slice();
  let lock = lockStart;
  for (let s = 0; s < spare.length && lock > 0; s++) {
    const take = Math.min(spare[s], lock);
    spare[s] -= take;
    lock -= take;
  }
  lock = lockEnd;
  for (let s = spare.length - 1; s >= 0 && lock > 0; s--) {
    const take = Math.min(spare[s], lock);
    spare[s] -= take;
    lock -= take;
  }

  let changed = false;
  for (let s = 1; s < heads.length - 1; s++) {
    const h = heads[s];
    if ((h & 1) === 0) continue; // only diagonals
    const a = heads[s - 1];
    const c = heads[s + 1];
    // a 90° corner: the runs either side are orthogonal and at right angles
    if ((a & 1) !== 0 || (c & 1) !== 0 || ((c - a) & 7) % 4 !== 2) continue;
    // each neighbouring run keeps at least one step, or two if it is shared with another corner
    const keepA = s - 2 >= 0 && (heads[s - 2] & 1) === 1 ? 2 : 1;
    const keepC = s + 2 < heads.length && (heads[s + 2] & 1) === 1 ? 2 : 1;
    let grow = Math.min(target - lens[s], spare[s - 1] - keepA, spare[s + 1] - keepC, maxStep);
    for (; grow > 0; grow--) {
      // new diagonal: from (start of s, moved back along a) for lens[s] + grow steps
      let x = starts[s][0] - DX[a] * grow;
      let y = starts[s][1] - DY[a] * grow;
      let ok = true;
      for (let k = 0; k < lens[s] + grow && ok; k++) {
        const nx = x + DX[h];
        const ny = y + DY[h];
        // the corner cells of the old path that the new diagonal cuts past must
        // not hide an obstacle the diagonal would squeeze by
        if (k < lens[s] + grow - 1 && !free(ny * cols + nx)) ok = false;
        if (!free(y * cols + nx) && !free(ny * cols + x)) ok = false;
        x = nx;
        y = ny;
      }
      if (ok) break;
    }
    if (grow <= 0) continue;
    starts[s] = [starts[s][0] - DX[a] * grow, starts[s][1] - DY[a] * grow];
    starts[s + 1] = [starts[s + 1][0] + DX[c] * grow, starts[s + 1][1] + DY[c] * grow];
    lens[s] += grow;
    lens[s - 1] -= grow;
    lens[s + 1] -= grow;
    spare[s - 1] -= grow;
    spare[s + 1] -= grow;
    changed = true;
  }
  if (!changed) return cells;

  const out: number[] = [];
  let [x, y] = xy(cells[0]);
  out.push(y * cols + x);
  for (let s = 0; s < heads.length; s++) {
    for (let k = 0; k < lens[s]; k++) {
      x += DX[heads[s]];
      y += DY[heads[s]];
      out.push(y * cols + x);
    }
  }
  return out;
}
