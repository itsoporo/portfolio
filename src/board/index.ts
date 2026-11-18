/**
 * Public API of the board engine. Everything else in src/board is internal.
 * The DOM contract this engine reads is documented in docs/ARCHITECTURE.md.
 *
 *   scene.ts     measures pads and keepouts from the DOM
 *   plan.ts      scene -> routed traces + filler (pure; runs in worker.ts)
 *   render.ts    static copper as one SVG
 *   light.ts     pulses and the cursor probe on one canvas
 *   index.ts     wiring: when to route, hover/focus, sections, cleanup
 */

import './engine.css';
import { Light } from './light';
import { introTiming, renderBoard } from './render';
import { measureScene, readPitch, sceneKey } from './scene';
import type { BoardPlan, PlanStats, Scene, Trace } from './types';
import type { PlanRequest, PlanResponse } from './worker';

export interface BoardOptions {
  /** Routing grid in CSS px. Defaults to the --pitch token. */
  pitch?: number;
  /** Free tracks kept between traces. Defaults to 0: bundles run on adjacent tracks. */
  clearance?: number;
  /** Filler copper density. 1 is the default, 0 turns it off. */
  filler?: number;
  /** Set false to skip the route-in animation on first load. */
  intro?: boolean;
  /** Force the cursor probe on or off. By default it is on for fine pointers only. */
  probe?: boolean;
}

export interface BoardHandle {
  /** Brighten one net and dim the rest. Pass null to clear. */
  highlight(net: string | null): void;
  /** Send one signal pulse down a net, from its source pad outwards. */
  pulse(net: string): void;
  /** Re-read the DOM and route everything again. Called automatically on resize. */
  reroute(): void;
  destroy(): void;
  /** Numbers from the most recent route, or null before the first one. */
  readonly stats?: PlanStats | null;
}

/** `detail` of the `board:routed` event. */
export interface BoardRoutedDetail {
  stats: PlanStats;
  /** Main-thread time spent measuring the DOM and building the SVG, in ms. */
  mainMs: number;
  /** True for the first route after init. */
  first: boolean;
}

const REROUTE_DEBOUNCE = 150;
const NARROW = 720;
const DEV = !!(import.meta as { env?: { DEV?: boolean } }).env?.DEV;

const handles = new WeakMap<HTMLElement, BoardHandle>();

/** Runs the planner in a worker; falls back to the main thread if workers are unavailable. */
class Planner {
  private worker: Worker | null = null;
  private broken = false;
  private waiting = new Map<number, (plan: BoardPlan | null) => void>();
  private seq = 0;

  plan(scene: Scene): Promise<BoardPlan | null> {
    const id = ++this.seq;
    if (!this.broken && !this.worker) {
      try {
        this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (e: MessageEvent<PlanResponse>) => {
          const done = this.waiting.get(e.data.id);
          this.waiting.delete(e.data.id);
          done?.(e.data.plan ?? null);
        };
        this.worker.onerror = () => {
          // The worker could not load (blocked, offline, old browser): route here instead.
          this.broken = true;
          this.worker?.terminate();
          this.worker = null;
          const pending = [...this.waiting.values()];
          this.waiting.clear();
          for (const done of pending) done(null);
        };
      } catch {
        this.broken = true;
      }
    }
    if (this.worker) {
      return new Promise<BoardPlan | null>((resolve) => {
        this.waiting.set(id, (plan) => {
          if (plan || !this.broken) resolve(plan);
          else resolve(this.inline(scene));
        });
        this.worker!.postMessage({ id, scene } satisfies PlanRequest);
      });
    }
    return this.inline(scene);
  }

  private async inline(scene: Scene): Promise<BoardPlan | null> {
    try {
      const { planBoard } = await import('./plan');
      await new Promise((r) => setTimeout(r, 0));
      return planBoard(scene);
    } catch {
      return null;
    }
  }

  destroy(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const done of this.waiting.values()) done(null);
    this.waiting.clear();
  }
}

export function initBoard(root: HTMLElement, opts: BoardOptions = {}): BoardHandle {
  const existing = handles.get(root);
  if (existing) return existing;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');

  const canvas = document.createElement('canvas');
  canvas.className = 'board-light';
  canvas.setAttribute('aria-hidden', 'true');
  root.insertBefore(canvas, root.firstChild);

  const light = new Light(root, canvas);
  const planner = new Planner();

  let svg: SVGSVGElement | null = null;
  let plan: BoardPlan | null = null;
  let lastKey = '';
  let job = 0;
  let first = true;
  let destroyed = false;
  let activeNet: string | null = null;
  let debounce = 0;
  let introTimer = 0;
  let lastWidth = window.innerWidth;
  let sectionsStarted = false;
  let sectionObserver: IntersectionObserver | null = null;
  const timers = new Set<number>();

  root.setAttribute('data-board-state', 'routing');

  // ---- routing -----------------------------------------------------------

  const route = (): void => {
    if (destroyed) return;
    const t0 = performance.now();
    const pitch = opts.pitch ?? readPitch(root);
    const scene = measureScene(root, pitch);
    if (scene.width < pitch * 4 || scene.height < pitch * 4) return;
    const narrow = scene.width < NARROW;
    scene.clearance = opts.clearance ?? 0;
    scene.edge = narrow ? 0 : 1;
    if (opts.filler !== undefined) scene.filler = opts.filler;
    const key = sceneKey(scene);
    if (key === lastKey) return; // nothing moved: the board we have is still right
    lastKey = key;
    const measureMs = performance.now() - t0;

    const id = ++job;
    root.setAttribute('data-board-state', 'routing');
    planner.plan(scene).then((result) => {
      if (destroyed || id !== job) return; // a newer route superseded this one
      if (!result) {
        // could not route at all: leave whatever board is showing
        root.setAttribute('data-board-state', 'ready');
        return;
      }
      apply(result, measureMs);
    });
  };

  /**
   * A pad that ends up with no trace is flagged so CSS can hide it: bare
   * copper that connects to nothing reads as a mistake. That covers pads the
   * router could not reach (no free channel at this viewport) and pads whose
   * `data-link` target is not on this page (a section heading on a page
   * without the hero chip).
   */
  const markUnrouted = (ids: string[]): void => {
    const failed = new Set(ids);
    const pads = [...root.querySelectorAll<HTMLElement>('[data-pad]')];
    const present = new Set(pads.map((pad) => pad.getAttribute('data-pad')));
    for (const pad of pads) {
      const link = pad.getAttribute('data-link');
      const dangling = link !== null && !present.has(link);
      pad.toggleAttribute('data-unrouted', dangling || failed.has(pad.getAttribute('data-pad') ?? ''));
    }
  };

  const apply = (next: BoardPlan, measureMs: number): void => {
    const t0 = performance.now();
    const wasFirst = first;
    first = false;
    plan = next;

    const animate = wasFirst && opts.intro !== false && !reducedMotion.matches;
    const timing = animate ? introTiming(next) : null;
    const fresh = renderBoard(next, timing);
    if (activeNet !== null) markActive(fresh, activeNet);
    if (svg) svg.replaceWith(fresh);
    else root.insertBefore(fresh, root.firstChild);
    svg = fresh;
    light.setPlan(next);
    markUnrouted(next.stats.unrouted);

    if (DEV && next.stats.failed) {
      console.debug('[board] could not route', next.stats.unrouted);
    }

    root.setAttribute('data-board-state', 'ready');
    const detail: BoardRoutedDetail = {
      stats: next.stats,
      mainMs: Math.round((measureMs + performance.now() - t0) * 10) / 10,
      first: wasFirst,
    };
    root.dispatchEvent(new CustomEvent('board:routed', { bubbles: true, detail }));

    window.clearTimeout(introTimer);
    if (timing) {
      introTimer = window.setTimeout(() => {
        fresh.classList.remove('is-intro');
        startSections();
      }, timing.total + 60);
    } else {
      startSections();
    }
  };

  const schedule = (delay = REROUTE_DEBOUNCE): void => {
    window.clearTimeout(debounce);
    debounce = window.setTimeout(route, delay);
  };

  // ---- highlight and pulses ---------------------------------------------

  const markActive = (el: SVGSVGElement, net: string | null): void => {
    el.querySelectorAll<SVGGElement>('.board-nets > g').forEach((g) => {
      g.toggleAttribute('data-active', net !== null && g.getAttribute('data-net') === net);
    });
  };

  const highlight = (net: string | null): void => {
    if (net === activeNet) return;
    activeNet = net;
    if (net === null) root.removeAttribute('data-active-net');
    else root.setAttribute('data-active-net', net);
    if (svg) markActive(svg, net);
  };

  const trees = (filter: (t: Trace) => boolean): Trace[][] => {
    const out = new Map<number, Trace[]>();
    if (plan) {
      for (const t of plan.traces) {
        if (!filter(t)) continue;
        const list = out.get(t.tree);
        if (list) list.push(t);
        else out.set(t.tree, [t]);
      }
    }
    return [...out.values()];
  };

  const canAnimate = (): boolean => !reducedMotion.matches && !destroyed;

  const pulse = (net: string): void => {
    if (!canAnimate()) return;
    for (const tree of trees((t) => t.net === net)) light.pulse(tree);
  };

  // ---- hover and focus ---------------------------------------------------

  let hoverEl: Element | null = null;
  let focusEl: Element | null = null;
  let touchTimer = 0;

  /** The element whose net a pointer/focus target belongs to, if it should light up. */
  const netElement = (target: EventTarget | null): Element | null => {
    if (!(target instanceof Element)) return null;
    const el = target.closest('[data-net]');
    if (!el || !root.contains(el)) return null;
    // Sections carry data-net for the scroll pulse; hovering empty section
    // space should not light anything.
    if (el.hasAttribute('data-net-quiet') || el.hasAttribute('data-section')) return null;
    return el;
  };

  const syncActive = (changed: Element | null): void => {
    const el = hoverEl ?? focusEl;
    const net = el?.getAttribute('data-net') || null;
    const before = activeNet;
    highlight(net);
    if (net && changed && net !== before && light.active(net) === 0) pulse(net);
  };

  const onOver = (e: PointerEvent): void => {
    const el = netElement(e.target);
    if (el === hoverEl) return;
    hoverEl = el;
    syncActive(el);
    if (e.pointerType === 'touch' && el) {
      // no hover on touch: show the net briefly, then let go
      window.clearTimeout(touchTimer);
      touchTimer = window.setTimeout(() => {
        if (hoverEl === el) {
          hoverEl = null;
          syncActive(null);
        }
      }, 1400);
    }
  };
  const onOut = (e: PointerEvent): void => {
    const el = netElement(e.relatedTarget);
    if (el === hoverEl) return;
    hoverEl = el;
    syncActive(el);
  };
  const onFocusIn = (e: FocusEvent): void => {
    focusEl = netElement(e.target);
    syncActive(focusEl);
  };
  const onFocusOut = (e: FocusEvent): void => {
    focusEl = netElement(e.relatedTarget);
    syncActive(focusEl);
  };

  root.addEventListener('pointerover', onOver);
  root.addEventListener('pointerout', onOut);
  root.addEventListener('focusin', onFocusIn);
  root.addEventListener('focusout', onFocusOut);

  // ---- sections: power up when first scrolled into view ------------------

  const goLive = (section: Element): void => {
    section.setAttribute('data-live', '');
  };

  const powerUp = (section: Element): void => {
    const net = section.getAttribute('data-net') || '';
    const bus = trees((t) => t.source === `u1.${net}.bus` && t.sink === `sec.${net}.in`)[0];
    if (!bus || !canAnimate()) {
      goLive(section);
      return;
    }
    // If the tab is hidden the pulse never draws; do not leave the LED dark.
    const safety = window.setTimeout(() => {
      timers.delete(safety);
      goLive(section);
    }, 2200);
    timers.add(safety);
    light.pulse(bus, () => {
      window.clearTimeout(safety);
      timers.delete(safety);
      if (destroyed || section.hasAttribute('data-live')) return;
      goLive(section);
      // the signal carries on out of the heading to the section's cards
      if (canAnimate()) for (const tree of trees((t) => t.source === `sec.${net}.out`)) light.pulse(tree);
    });
  };

  const startSections = (): void => {
    if (sectionsStarted || destroyed) return;
    sectionsStarted = true;
    const sections = root.querySelectorAll('[data-section][data-net]');
    if (!('IntersectionObserver' in window)) {
      sections.forEach(goLive);
      return;
    }
    sectionObserver = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const viewport = e.rootBounds?.height ?? window.innerHeight;
          // 25% of the section, or (for sections taller than the screen) a good part of the screen
          if (e.intersectionRatio >= 0.25 || e.intersectionRect.height >= viewport * 0.4) {
            sectionObserver?.unobserve(e.target);
            powerUp(e.target);
          }
        }
      },
      { threshold: [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.35, 0.5, 0.75, 1] },
    );
    sections.forEach((s) => {
      if (!s.hasAttribute('data-live')) sectionObserver!.observe(s);
    });
  };

  // ---- when to route again ----------------------------------------------

  const onResize = (): void => {
    light.resize();
    if (window.innerWidth !== lastWidth) {
      lastWidth = window.innerWidth;
      schedule();
    }
  };
  window.addEventListener('resize', onResize, { passive: true });

  let lastW = root.clientWidth;
  let lastH = root.clientHeight;
  const resizeObserver =
    'ResizeObserver' in window
      ? new ResizeObserver(() => {
          const w = root.clientWidth;
          const h = root.clientHeight;
          if (w === lastW && h === lastH) return;
          lastW = w;
          lastH = h;
          schedule();
        })
      : null;
  resizeObserver?.observe(root);

  // Mask theme: copper recolours through CSS; only the canvas needs telling.
  const maskObserver = new MutationObserver(() => light.refreshStyle());
  maskObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mask', 'class', 'style'] });

  const onMotionChange = (): void => {
    light.setProbe((opts.probe ?? finePointer.matches) && !reducedMotion.matches);
  };
  reducedMotion.addEventListener('change', onMotionChange);
  finePointer.addEventListener('change', onMotionChange);
  onMotionChange();

  // First route: wait for web fonts (they move everything) but not for long.
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  if (fonts && fonts.status !== 'loaded') {
    let started = false;
    const go = (): void => {
      if (started) return;
      started = true;
      route();
    };
    fonts.ready.then(go, go);
    const t = window.setTimeout(go, 700);
    timers.add(t);
    // and once more when they do arrive, in case the timeout won
    fonts.ready.then(() => schedule(), () => {});
  } else {
    route();
  }

  const handle: BoardHandle = {
    highlight,
    pulse,
    reroute: () => {
      lastKey = '';
      schedule(0);
    },
    get stats() {
      return plan?.stats ?? null;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      handles.delete(root);
      window.clearTimeout(debounce);
      window.clearTimeout(introTimer);
      window.clearTimeout(touchTimer);
      for (const t of timers) window.clearTimeout(t);
      timers.clear();
      window.removeEventListener('resize', onResize);
      root.removeEventListener('pointerover', onOver);
      root.removeEventListener('pointerout', onOut);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', onFocusOut);
      reducedMotion.removeEventListener('change', onMotionChange);
      finePointer.removeEventListener('change', onMotionChange);
      resizeObserver?.disconnect();
      maskObserver.disconnect();
      sectionObserver?.disconnect();
      planner.destroy();
      light.destroy();
      svg?.remove();
      canvas.remove();
      svg = null;
      plan = null;
      root.removeAttribute('data-board-state');
      root.removeAttribute('data-active-net');
    },
  };
  handles.set(root, handle);
  return handle;
}
