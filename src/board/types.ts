/**
 * Shared types for the board engine. Everything in here is plain data so it can
 * cross the worker boundary and be used from Node tests.
 */

export type Dir = 'n' | 'e' | 's' | 'w';

import type { Part } from './parts';

/** A keepout rectangle in board px (origin: top-left of the board root). */
export interface KeepoutRect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Extra clearance in px on top of the default. */
  extra?: number;
}

export interface PadSpec {
  id: string;
  net: string;
  /** Pad centre in board px. */
  x: number;
  y: number;
  dir: Dir;
  /** Id of the pad this one connects to. */
  link?: string;
}

/** Everything the router needs to know about the page. Measured from the DOM. */
export interface Scene {
  width: number;
  height: number;
  /** Routing grid in px. */
  pitch: number;
  keepouts: KeepoutRect[];
  pads: PadSpec[];
  /** Free cells required between two traces. 0 packs traces on adjacent tracks. */
  clearance?: number;
  /** Default clearance around keepouts in px. Defaults to one pitch. */
  keepoutClearance?: number;
  /** Cells along the left/right board edge that stay empty. */
  edge?: number;
  /** 0 disables filler copper, 1 is the default density. */
  filler?: number;
}

/** One routed connection: a polyline from the source side towards a sink pad. */
export interface Trace {
  net: string;
  /** Pad the signal comes from (the linked-to pad). */
  source: string;
  /** Pad this trace ends on. */
  sink: string;
  /** Index of the tree this trace belongs to (one tree per source pad). */
  tree: number;
  /** Index of the trace this one branches off, or -1 for the trunk. */
  parent: number;
  /** Distance in px from the tree's source pad to the start of this trace. */
  startDist: number;
  /** Polyline in board px: [x0, y0, x1, y1, ...]. */
  points: number[];
  length: number;
}

export interface Filler {
  /** Decorative components, with pads, outlines and references in board px. */
  parts: Part[];
  /** Decorative polylines in board px. */
  paths: number[][];
  /** Via centres in board px: [x0, y0, x1, y1, ...]. */
  vias: number[];
}

export interface PlanStats {
  /** Time spent routing, in ms. */
  ms: number;
  cols: number;
  rows: number;
  routed: number;
  failed: number;
  /** Ids of the sink pads that could not be routed. */
  unrouted: string[];
  expansions: number;
}

export interface BoardPlan {
  width: number;
  height: number;
  pitch: number;
  traces: Trace[];
  filler: Filler;
  stats: PlanStats;
}
