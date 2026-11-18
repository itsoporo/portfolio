import { describe, expect, it } from 'vitest';
import { fitPath, polylineLength, projectOnPolyline, simplify, toPx } from './geometry';

const COLS = 100;
const cell = (x: number, y: number) => y * COLS + x;

/** Direction of each segment as an angle in degrees. */
function angles(pts: number[]): number[] {
  const out: number[] = [];
  for (let i = 2; i < pts.length; i += 2) {
    out.push(Math.round((Math.atan2(pts[i + 1] - pts[i - 1], pts[i] - pts[i - 2]) * 180) / Math.PI));
  }
  return out;
}

describe('simplify', () => {
  it('reduces a cell path to its corner points', () => {
    const cells: number[] = [];
    for (let x = 2; x <= 10; x++) cells.push(cell(x, 5)); // east
    for (let i = 1; i <= 4; i++) cells.push(cell(10 + i, 5 + i)); // south-east
    for (let y = 10; y <= 20; y++) cells.push(cell(14, y)); // south
    expect(simplify(cells, COLS)).toEqual([2, 5, 10, 5, 14, 9, 14, 20]);
  });

  it('handles the degenerate cases', () => {
    expect(simplify([], COLS)).toEqual([]);
    expect(simplify([cell(3, 3)], COLS)).toEqual([3, 3]);
    expect(simplify([cell(3, 3), cell(4, 4)], COLS)).toEqual([3, 3, 4, 4]);
    expect(simplify([cell(3, 3), cell(4, 3), cell(5, 3)], COLS)).toEqual([3, 3, 5, 3]);
  });

  it('converts to px through cell centres', () => {
    expect(toPx([2, 5, 10, 5], 8)).toEqual([20, 44, 84, 44]);
  });
});

describe('polyline helpers', () => {
  it('measures length', () => {
    expect(polylineLength([0, 0, 30, 0, 30, 40])).toBe(70);
    expect(polylineLength([0, 0, 3, 4])).toBe(5);
  });

  it('projects a point and reports how far along it is', () => {
    const p = projectOnPolyline([0, 0, 100, 0, 100, 100], 104, 30);
    expect(p.x).toBe(100);
    expect(p.y).toBe(30);
    expect(p.along).toBe(130);
    expect(p.dist).toBe(4);
  });
});

describe('fitPath', () => {
  it('slides the end segments onto off-grid pads and keeps every angle', () => {
    // east, south-east, south on the grid; pads a few px off the grid lines
    const grid = [20, 44, 84, 44, 116, 76, 116, 164];
    const fitted = fitPath(grid, { startPad: { x: 17, y: 46.5 }, endPad: { x: 113, y: 170 } });
    expect(fitted.slice(0, 2)).toEqual([17, 46.5]);
    expect(fitted.slice(-2)).toEqual([113, 170]);
    expect(angles(fitted)).toEqual([0, 45, 90]);
    expect(fitted.length).toBe(grid.length);
  });

  it('adds a 45 degree jog when one straight segment joins two off-grid pads', () => {
    const fitted = fitPath([20, 44, 180, 44], { startPad: { x: 18, y: 41 }, endPad: { x: 184, y: 47 } });
    expect(fitted.slice(0, 2)).toEqual([18, 41]);
    expect(fitted.slice(-2)).toEqual([184, 47]);
    expect(angles(fitted)).toEqual([0, 45, 0]);
  });

  it('keeps a straight segment straight when both pads agree', () => {
    const fitted = fitPath([20, 44, 180, 44], { startPad: { x: 18, y: 41 }, endPad: { x: 184, y: 41 } });
    expect(fitted).toEqual([18, 41, 184, 41]);
  });

  it('moves the start of a branch onto the fitted trunk', () => {
    // trunk ran along y = 44 on the grid but was slid to y = 41
    const trunk = [18, 41, 300, 41];
    // branch comes up to grid point (116, 44) from a pad below and to the side
    const fitted = fitPath([116, 44, 116, 164], { endPad: { x: 119, y: 170 }, joinTo: [trunk] });
    expect(fitted).toEqual([119, 41, 119, 170]);
    // a diagonal arrival is extended along its own direction until it meets the trunk
    const diag = fitPath([116, 44, 148, 76, 148, 164], { endPad: { x: 148, y: 170 }, joinTo: [trunk] });
    expect(diag.slice(0, 2)).toEqual([113, 41]);
    expect(angles(diag)).toEqual([45, 90]);
  });

  it('leaves a path alone when there is nothing to fit', () => {
    const grid = [20, 44, 84, 44];
    expect(fitPath(grid, {})).toEqual(grid);
    expect(fitPath([20, 44], { startPad: { x: 1, y: 1 } })).toEqual([20, 44]);
  });
});
