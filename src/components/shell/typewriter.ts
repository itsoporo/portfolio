/**
 * Types out the text of each display module (.lcd) the first time it comes
 * into view, the way a terminal prints.
 *
 * Nothing moves while it types. Every piece of text is already in place and
 * takes up its final space; it is only revealed, a few characters per frame,
 * with a block cursor at the point reached. So the layout never shifts (the
 * traces are routed around these boxes) and a screen reader has the whole
 * text from the start.
 *
 * A panel is marked with data-lcd: "ready" once its text has been prepared,
 * "typing" while it prints, "done" afterwards. CSS keeps a panel blank until
 * it is ready (see .lcd in board.css), and shows it by itself after a few
 * seconds if this script never arrives. With reduced motion nothing is typed.
 */

/** Text is printed at about this many characters per second, within the limits below. */
const RATE = 520;
const MIN_MS = 450;
const MAX_MS = 1500;

interface Piece {
  /** the wrapper that stands in for the original text node */
  wrap: HTMLSpanElement;
  on: HTMLSpanElement;
  off: HTMLSpanElement;
  text: string;
  /** characters before this piece in the panel */
  start: number;
}

/** Replace every text node in the panel with a shown part and a hidden part. */
function prepare(panel: HTMLElement): Piece[] {
  const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent || parent.closest('svg, script, style, .visually-hidden, [data-no-type]')) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);

  const pieces: Piece[] = [];
  let start = 0;
  for (const node of nodes) {
    const text = node.nodeValue ?? '';
    const wrap = document.createElement('span');
    wrap.className = 'tw';
    const on = document.createElement('span');
    const off = document.createElement('span');
    off.className = 'tw__off';
    off.textContent = text;
    wrap.append(on, off);
    node.replaceWith(wrap);
    pieces.push({ wrap, on, off, text, start });
    start += text.length;
  }
  return pieces;
}

function type(panel: HTMLElement, pieces: Piece[]): void {
  const last = pieces[pieces.length - 1];
  const total = last ? last.start + last.text.length : 0;
  const finish = (): void => {
    // put the plain text back exactly as it was
    for (const piece of pieces) piece.wrap.replaceWith(document.createTextNode(piece.text));
    panel.dataset.lcd = 'done';
  };
  if (total === 0) {
    finish();
    return;
  }

  panel.dataset.lcd = 'typing';
  const duration = Math.min(MAX_MS, Math.max(MIN_MS, (total / RATE) * 1000));
  let began = 0;
  let index = 0; // the piece the cursor is in

  const step = (now: number): void => {
    if (!began) began = now;
    const reached = Math.min(total, Math.floor(((now - began) / duration) * total));
    while (index < pieces.length) {
      const piece = pieces[index]!;
      const shown = Math.min(piece.text.length, reached - piece.start);
      piece.on.textContent = piece.text.slice(0, shown);
      piece.off.textContent = piece.text.slice(shown);
      if (shown < piece.text.length) {
        piece.wrap.classList.add('tw--now');
        break;
      }
      piece.wrap.classList.remove('tw--now');
      index++;
    }
    if (reached < total) requestAnimationFrame(step);
    else finish();
  };
  requestAnimationFrame(step);
}

export function initTypewriters(): void {
  const panels = [...document.querySelectorAll<HTMLElement>('.lcd')];
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (still || !('IntersectionObserver' in window)) {
    for (const panel of panels) panel.dataset.lcd = 'done';
    return;
  }

  const prepared = new Map<HTMLElement, Piece[]>();
  for (const panel of panels) {
    prepared.set(panel, prepare(panel));
    panel.dataset.lcd = 'ready';
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const panel = entry.target as HTMLElement;
        observer.unobserve(panel);
        const pieces = prepared.get(panel);
        prepared.delete(panel);
        if (pieces) type(panel, pieces);
      }
    },
    // start once a little of the panel is on screen
    { rootMargin: '0px 0px -8% 0px' },
  );
  for (const panel of panels) observer.observe(panel);

  // A tab that is hidden gets no frames: finish everything so nothing is left half printed.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    for (const [panel, pieces] of prepared) {
      for (const piece of pieces) piece.wrap.replaceWith(document.createTextNode(piece.text));
      panel.dataset.lcd = 'done';
      observer.unobserve(panel);
    }
    prepared.clear();
  });
}
