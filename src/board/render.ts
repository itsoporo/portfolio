/**
 * Static copper: one SVG for the whole board. Colours come from CSS variables
 * (see board.css in this folder), so a mask theme change needs no JS.
 */

import type { Part } from './parts';
import type { BoardPlan } from './types';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Via geometry in px: radius of the ring's centre line. */
export const VIA_R = 2.9;

export interface IntroTiming {
  /** Per trace: delay and duration of its draw-in, in ms. */
  delay: number[];
  duration: number[];
  /** When the filler starts fading in, and when everything is done. */
  fillerAt: number;
  total: number;
}

/**
 * The route-in choreography: traces draw from their source outwards, staggered
 * in route order; branches start when their trunk reaches the junction; filler
 * fades in last. About two seconds in all.
 */
export function introTiming(plan: BoardPlan): IntroTiming {
  const n = plan.traces.length;
  const delay = new Array<number>(n).fill(0);
  const duration = new Array<number>(n).fill(0);
  const trunks = plan.traces.filter((t) => t.parent < 0).length;
  const stagger = trunks > 1 ? Math.min(100, 720 / (trunks - 1)) : 0;
  let k = 0;
  let end = 0;
  plan.traces.forEach((t, i) => {
    if (t.parent < 0) {
      delay[i] = 80 + k++ * stagger;
      duration[i] = clamp(t.length / 1.5, 420, 800);
    } else {
      const p = plan.traces[t.parent];
      const along = p.length > 0 ? clamp((t.startDist - p.startDist) / p.length, 0, 1) : 0;
      // the trunk eases in, so it reaches a point later than linear time would say
      delay[i] = delay[t.parent] + duration[t.parent] * Math.pow(along, 0.6);
      duration[i] = clamp(t.length / 1.5, 220, 460);
    }
    end = Math.max(end, delay[i] + duration[i]);
  });
  const fillerAt = n ? clamp(end - 350, 600, 1450) : 0;
  return { delay, duration, fillerAt, total: Math.max(end, fillerAt + 650) };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function fmt(v: number): string {
  return String(Math.round(v * 100) / 100);
}

export function polylineD(pts: ArrayLike<number>): string {
  let d = `M${fmt(pts[0])} ${fmt(pts[1])}`;
  for (let i = 2; i < pts.length; i += 2) d += `L${fmt(pts[i])} ${fmt(pts[i + 1])}`;
  return d;
}

function viasD(vias: ArrayLike<number>, r: number): string {
  let d = '';
  for (let i = 0; i < vias.length; i += 2) {
    d += `M${fmt(vias[i] - r)} ${fmt(vias[i + 1])}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0z`;
  }
  return d;
}

/** All the parts' pads as one path: rectangles and discs. */
function padsD(parts: Part[]): string {
  let d = '';
  for (const part of parts) {
    for (let i = 0; i < part.pads.length; i += 4) {
      const [cx, cy, w, h] = [part.pads[i], part.pads[i + 1], part.pads[i + 2], part.pads[i + 3]];
      d += `M${fmt(cx - w / 2)} ${fmt(cy - h / 2)}h${fmt(w)}v${fmt(h)}h${fmt(-w)}z`;
    }
    for (let i = 0; i < part.discs.length; i += 3) d += circleD(part.discs[i], part.discs[i + 1], part.discs[i + 2]);
  }
  return d;
}

function circleD(cx: number, cy: number, r: number): string {
  return `M${fmt(cx - r)} ${fmt(cy)}a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(r * 2)} 0a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(-r * 2)} 0z`;
}

/** Silkscreen: outlines and rings of every part in one path. */
function silkD(parts: Part[]): string {
  let d = '';
  for (const part of parts) {
    for (const line of part.silk) d += polylineD(line);
    for (let i = 0; i < part.rings.length; i += 3) d += circleD(part.rings[i], part.rings[i + 1], part.rings[i + 2]);
  }
  return d;
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** Inner markup of the board SVG. Exported so it can be tested without a DOM. */
export function boardMarkup(plan: BoardPlan, intro: IntroTiming | null): string {
  let out = '';

  // filler: all traces in one path, all vias in another
  let fill = '';
  for (const p of plan.filler.paths) fill += polylineD(p);
  const parts = plan.filler.parts ?? [];
  for (const part of parts) for (const st of part.stubs) fill += polylineD(st);
  const partVias = parts.flatMap((part) => part.vias);
  const fillerStyle = intro ? ` style="--board-d:${Math.round(intro.fillerAt)}ms"` : '';
  out += `<g class="board-filler"${fillerStyle}>`;
  if (fill) out += `<path class="board-fill" d="${fill}"/>`;
  if (plan.filler.vias.length || partVias.length) {
    out += `<path class="board-via" d="${viasD([...plan.filler.vias, ...partVias], VIA_R)}"/>`;
  }
  // components: copper pads, then the silkscreen over them
  if (parts.length) {
    out += `<path class="board-pad" d="${padsD(parts)}"/>`;
    out += `<path class="board-silk" d="${silkD(parts)}"/>`;
    for (const part of parts) {
      const [x, y, anchor] = part.tag;
      out += `<text class="board-ref" x="${fmt(x)}" y="${fmt(y)}"${anchor ? ' text-anchor="end"' : ' text-anchor="middle"'}>${esc(part.ref)}</text>`;
    }
  }
  out += '</g>';

  // real nets, grouped so highlighting is one attribute
  const groups = new Map<string, string>();
  plan.traces.forEach((t, i) => {
    const style = intro
      ? ` style="--board-d:${Math.round(intro.delay[i])}ms;--board-t:${Math.round(intro.duration[i])}ms"`
      : '';
    const path = `<path class="board-trace" pathLength="1" d="${polylineD(t.points)}"${style}/>`;
    groups.set(t.net, (groups.get(t.net) ?? '') + path);
  });
  out += '<g class="board-nets">';
  for (const [net, paths] of groups) out += `<g data-net="${esc(net)}">${paths}</g>`;
  out += '</g>';
  return out;
}

export function renderBoard(plan: BoardPlan, intro: IntroTiming | null): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', intro ? 'board-traces is-intro' : 'board-traces');
  svg.setAttribute('width', String(plan.width));
  svg.setAttribute('height', String(plan.height));
  svg.setAttribute('viewBox', `0 0 ${plan.width} ${plan.height}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.innerHTML = boardMarkup(plan, intro);
  return svg;
}
