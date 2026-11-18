/**
 * Reads the DOM contract (docs/ARCHITECTURE.md) into a plain Scene.
 * This is the only place that measures layout.
 */

import type { Dir, KeepoutRect, PadSpec, Scene } from './types';

const DIRS = new Set(['n', 'e', 's', 'w']);

/** Read the routing pitch from the --pitch token. */
export function readPitch(root: HTMLElement, fallback = 8): number {
  const raw = getComputedStyle(root).getPropertyValue('--pitch');
  const v = parseFloat(raw);
  return Number.isFinite(v) && v >= 2 ? v : fallback;
}

/**
 * Elements that are not part of the board surface: anything hidden, and
 * anything inside a `position: fixed` box (it does not scroll with the board).
 * Sticky boxes are measured at their natural position.
 */
class Positioning {
  private cache = new Map<Element, 'ok' | 'skip'>();
  private stuck: { el: HTMLElement; css: string }[] = [];

  constructor(private root: HTMLElement) {}

  /** Temporarily un-stick sticky ancestors so they are measured where they sit in the flow. */
  neutralise(elements: Iterable<Element>): void {
    const seen = new Set<Element>();
    for (const start of elements) {
      let el: Element | null = start;
      while (el && el !== this.root && !seen.has(el)) {
        seen.add(el);
        el = (el as HTMLElement).offsetParent;
      }
    }
    for (const el of seen) {
      if (!(el instanceof HTMLElement)) continue;
      if (getComputedStyle(el).position === 'sticky') {
        this.stuck.push({ el, css: el.style.cssText });
        el.style.setProperty('position', 'relative', 'important');
        el.style.setProperty('inset', 'auto', 'important');
      }
    }
  }

  restore(): void {
    for (const s of this.stuck) s.el.style.cssText = s.css;
    this.stuck = [];
  }

  onBoard(el: Element): boolean {
    const chain: Element[] = [];
    let cur: Element | null = el;
    let verdict: 'ok' | 'skip' = 'ok';
    while (cur && cur !== this.root) {
      const known = this.cache.get(cur);
      if (known) {
        verdict = known;
        break;
      }
      chain.push(cur);
      const parent: Element | null = (cur as HTMLElement).offsetParent ?? null;
      if (!parent) {
        // no offsetParent: hidden, fixed, or the body itself
        verdict = cur === document.body || cur === document.documentElement ? 'ok' : 'skip';
        break;
      }
      cur = parent;
    }
    for (const c of chain) this.cache.set(c, verdict);
    return verdict === 'ok';
  }
}

export function measureScene(root: HTMLElement, pitch: number): Scene {
  const padEls = Array.from(root.querySelectorAll<HTMLElement>('[data-pad]'));
  const keepEls = Array.from(root.querySelectorAll<HTMLElement>('[data-keepout]'));
  const pos = new Positioning(root);
  pos.neutralise([...padEls, ...keepEls]);

  const rr = root.getBoundingClientRect();
  const ox = rr.left + root.clientLeft;
  const oy = rr.top + root.clientTop;
  const width = Math.round(root.clientWidth || rr.width);
  const height = Math.round(root.clientHeight || rr.height);

  const keepouts: KeepoutRect[] = [];
  for (const el of keepEls) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || !pos.onBoard(el)) continue;
    const extra = parseFloat(el.getAttribute('data-keepout') || '');
    keepouts.push({
      x: round(r.left - ox),
      y: round(r.top - oy),
      w: round(r.width),
      h: round(r.height),
      extra: Number.isFinite(extra) && extra > 0 ? extra : 0,
    });
  }

  const pads: PadSpec[] = [];
  for (const el of padEls) {
    const id = el.getAttribute('data-pad');
    if (!id) continue;
    const r = el.getBoundingClientRect();
    if ((r.width <= 0 && r.height <= 0) || !pos.onBoard(el)) continue;
    const dir = (el.getAttribute('data-dir') || 's').toLowerCase();
    pads.push({
      id,
      net: el.getAttribute('data-net') || '',
      x: round(r.left + r.width / 2 - ox),
      y: round(r.top + r.height / 2 - oy),
      dir: (DIRS.has(dir) ? dir : 's') as Dir,
      link: el.getAttribute('data-link') || undefined,
    });
  }

  pos.restore();
  return { width, height, pitch, keepouts, pads };
}

function round(v: number): number {
  return Math.round(v * 10) / 10;
}

/** Cheap fingerprint: two scenes with the same key produce the same board. */
export function sceneKey(scene: Scene): string {
  return JSON.stringify(scene);
}
