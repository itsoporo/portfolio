# Architecture

A static Astro site. Every page is prerendered; there is no server code. The page is drawn as a printed circuit board: content
blocks are components on the board, and a small routing engine draws real
traces between them for whatever viewport the visitor has.

```
src/
  site.ts               who you are, contact links, about text and skills, the five nets
  content.config.ts     schemas for websites / projects / clubs / cad
  content/              one Markdown file per project
  photos/               drop images here; they appear in the Photos section
  styles/tokens.css     colours, type, spacing; the four soldermask themes
  styles/board.css      shared primitives: .pad .component .lcd .seg .designator .led .btn
  styles/global.css     reset, base typography, page layout
  board/                the routing engine (framework-free TypeScript)
  components/shell/     Nav, Hero (+ laser.ts), About (+ panes.ts), Footer, MaskSwitch, SectionHeading
  components/sections/  Websites, Projects, Clubs, Photos
  components/cards/     the cards those sections render
  layouts/Base.astro    <html>, fonts, meta, mounts the board
  pages/                index, websites/[slug], projects/[slug], 404, lab (engine test bench)
```

## Nets

There are five nets, defined in `src/site.ts`: `websites`, `projects`, `clubs`,
`photos`, `contact`. A net is three things at once: a nav link, a page section,
and a trace from the main chip (U1, in the hero) to that section. Hovering
anything that belongs to a net highlights the whole net, the way an EDA tool does.

## The DOM contract

The engine knows nothing about Astro or about any specific component. It reads
these attributes and nothing else. Components opt in by adding them.

### Root

```html
<div data-board>            <!-- position: relative; wraps all page content -->
  <!-- engine injects: <svg class="board-traces">  absolute, full content size, z-index 0 -->
  <!-- engine injects: <canvas class="board-light"> fixed, viewport size,     z-index 1 -->
  <div class="board-content"> ... </div>   <!-- position: relative; z-index 2 -->
</div>
```

The engine sets `data-board-state="routing" | "ready"` on the root and
dispatches a bubbling `board:routed` CustomEvent on it after every (re)route.

### Pads: where traces start and end

```html
<i class="pad" data-pad="sec.websites.in" data-net="websites" data-dir="w"
   data-link="u1.websites.bus" aria-hidden="true"></i>
```

| attribute   | meaning |
|-------------|---------|
| `data-pad`  | unique id of this pad on the page |
| `data-net`  | the net it belongs to (decides highlight grouping and colour state) |
| `data-dir`  | side the trace leaves from: `n` `e` `s` `w` |
| `data-link` | id of the pad this one connects to. Omit on a pad that is only a target. |

A trace is drawn for every pad that has a `data-link` whose target exists. If
the target is missing (for example the hero chip on a page with no hero) the
trace is skipped without error. Several pads may link to the same target; they
share a trunk and branch off it, like a real multi-drop net. The trace meets
the pad at its centre, arriving from the `data-dir` side.

Pad id conventions (so shell and sections can link to each other):

| id                    | owner          | links to |
|-----------------------|----------------|----------|
| `u1.<net>.nav`        | Hero chip      | - |
| `u1.<net>.bus`        | Hero chip      | - |
| `nav.<net>`           | Nav            | `u1.<net>.nav` |
| `sec.<net>.in`        | SectionHeading | `u1.<net>.bus` |
| `sec.<net>.out`       | SectionHeading | - |
| `card.<net>.<n>`      | section cards (for contact: the battery pack's two tabs) | `sec.<net>.out` |
| `u1.pwr.<n>`, `u1.clk.<n>`, `u1.disp.<n>` | Hero chip | - |
| `c1.*`, `c2.*`, `y1.*` | Hero passives | the `u1.pwr.*` / `u1.clk.*` legs |
| `ds1.<n>` | About (the pane display) | `u1.disp.<n>` |

The last three rows are the chip's decoupling capacitors, its crystal, and the
four wires down to the portrait display. They sit on private nets (`pwr`,
`clk`, `disp`) that have no section or nav link; they exist so the parts around
the chip are really wired to it. The display's wires are only present in the
two-column layout, where the display sits under the chip: hide a pad with
`display: none` and the engine leaves its trace out.

When the router cannot reach a pad (no free channel at that viewport, which
happens for some cards on phones) it sets `data-unrouted` on the pad and the
engine's CSS hides it, so no bare pad is left connected to nothing.

### Keepouts: where traces may not go

```html
<article data-keepout> ... </article>
<p data-keepout="12"> ... </p>     <!-- optional extra clearance in px -->
```

Any element with `data-keepout` blocks routing under its border box plus a
default clearance. Put it on everything that holds text or images. A pad may
sit on the edge of, or inside, a keepout: the engine always opens a path out
of the pad in its `data-dir` direction.

Leave room for copper. Traces need channels: gaps between cards of at least
`calc(var(--pitch) * 4)`, and the left `--spine` channel kept clear for the bus.

### Sections

```html
<section id="websites" data-section data-net="websites"> ... </section>
```

When a section first scrolls into view the engine sends a pulse down its net
and, when the pulse reaches `sec.<net>.in`, sets `data-live` on the section.
CSS uses that to light the section's `.led`. With reduced motion, or after the
first time, `data-live` is set immediately. Without JavaScript the LEDs are lit
by CSS (`html:not(.js)`).

### Highlight triggers

Any interactive element (or its ancestor) with `data-net` highlights that net
on hover and on keyboard focus. Nav links and cards get this for free by
carrying `data-net`. To exclude an element, add `data-net-quiet`.

## Engine internals (src/board)

```
scene.ts     measures pads and keepouts from the DOM
grid.ts      the routing grid and keepout marking
router.ts    A* maze router
geometry.ts  polyline helpers: simplify, length, projection
chamfer.ts   lengthens corner chamfers where there is room
filler.ts    decorative unconnected copper, and where the parts go
parts.ts     decorative footprints (R/C, SOT, SOIC, QFP, header, crystal, test point)
plan.ts      scene -> routed traces + filler (pure; runs in worker.ts)
render.ts    static copper as one SVG
light.ts     pulses and the cursor probe on one canvas
index.ts     wiring: when to route, hover/focus, sections, cleanup
```

Everything up to `plan.ts` is DOM-free and covered by `npm test`. Planning runs
in a Web Worker (about 140ms for the home page at 1440px wide; the main thread
spends under 10ms), with a main-thread fallback if the worker cannot load.
`/lab` is a synthetic page that exercises the whole contract; use it when
changing the engine.

- **Grid.** The document is divided into `--pitch` cells. Keepouts mark cells blocked.
- **Router.** A* over the grid with 8 directions; turns are limited to 45° per
  step so every corner is a chamfer, like a real board. Linked nets are routed
  first (longest first), each one becoming an obstacle with clearance for the
  next, which is what makes parallel bundles appear on their own.
- **Filler.** After the real nets, seeded random walkers draw decorative
  unconnected traces and vias in the space that is left, at lower contrast.
  It also places small decorative parts (`parts.ts`): pads, silkscreen outline
  and a reference such as `R21`, with fan-out stubs and vias on some pads. They
  only use free cells, are numbered from 21 so they never repeat a real
  designator, and are seeded per tile like the traces. `board-pad`, `board-silk`
  and `board-ref` in `engine.css` style them.
- **Render.** Static copper is one SVG, coloured by CSS variables so mask themes
  switch instantly. Light (pulses, the glow near the cursor) is drawn on a
  viewport-sized canvas so nothing reflows.
- **Reroute.** On resize, on font load, and when the content height changes.

## The two other moving parts

Both live beside the component that owns them and neither touches the engine.

- **`build/art.mjs`** is a Vite plugin that makes two pieces of data while the
  site builds: the name as SVG outlines (read from the display font with
  `fontkit`, Archivo at weight 800, width 125, with its kerning) and the
  portrait sampled down to one brightness value per pane (with `sharp`). Pages
  import them as `virtual:board-art/lettering` and `virtual:board-art/portrait`.
  They are made in the plugin, not in the page components, because the
  Cloudflare adapter prerenders pages inside its own runtime, which cannot read
  files or load native modules; a Vite plugin always runs in Node. Changing
  `name` in `site.ts` or replacing the portrait regenerates them.
- **`components/shell/laser.ts`** cuts the name once on load. The beam follows
  each contour in turn at a constant speed: the contour's stroke is revealed up
  to the beam (`stroke-dashoffset`), a canvas over the name draws the ball, the
  cooling bead and the spatter, and a letter's fill appears when its last
  contour closes. CSS shows the finished lettering if the script never runs.
- **`components/shell/panes.ts`** draws the portrait as a grid of rotating
  panes, from the 100 x 100 brightness values `build/art.mjs` made, so the
  photo itself is never downloaded. A pane's state is one number that maps to the angle its tile has
  turned through; `stateFor()` picks the angle that gives a wanted tone. Each
  pane is a damped spring with its own stiffness and friction; commands reach
  panes through `address()`, which gives each one a delay from the driver's
  scan order plus its own lag, and makes a few chatter or respond late. Cells
  of 14px or more are drawn with their full mechanism (`drawPane`), smaller
  ones as one rectangle per tile (`drawFine`). The pointer is a nozzle over a
  small fluid simulation (`stepAir()`, a 40 x 40 grid of velocity and fluid
  amount): a moving pointer emits fluid travelling in its direction at about
  twice its speed; each step the flow carries itself along, a pressure solve
  keeps it from piling up (which makes it roll), and it carries the fluid,
  which thins out. Each cell remembers the most fluid that has just passed
  (`soaked`), and a pane under it is turned towards its opposite. The grid starts at 10 x 10 with a self-test and
  re-divides (20, 50, 100) as the display scrolls up the viewport; it only ever
  gets finer.

- **`components/shell/typewriter.ts`** prints the text of each display module
  (`.lcd`) the first time it comes into view. It swaps every text node for a
  shown part and a hidden part, moves characters across each frame, then puts
  the plain text nodes back. The hidden part still takes up its space, so
  nothing reflows and the board is not re-routed.
- **`components/cards/Readout.astro`** draws the digits of a value as
  seven-segment SVGs and leaves the rest as text.

All of these respect `prefers-reduced-motion` by showing their finished state.

## Deploy

Hosted on Cloudflare. The project has the Cloudflare adapter
(`@astrojs/cloudflare`) and a `wrangler.jsonc`; the repository is connected to
Cloudflare Workers Builds, which runs `npm run build` and then
`npx wrangler deploy` on every push to `main`. The build writes the static
site to `dist/client`. `npm run deploy` does the same from a local machine.
The address (`axel-garcia.com`) is set under `routes` in `wrangler.jsonc` and
as the default `site` in `astro.config.mjs`.

`astro.config.mjs` reads `SITE_URL` and `BASE_PATH` from the environment; all
internal links go through `href()` in `src/lib/paths.ts` so the site also
works under a sub-path.
