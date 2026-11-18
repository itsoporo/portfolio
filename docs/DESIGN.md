# Design direction

**The page is a real board, not a neon circuit wallpaper.** Most "circuit"
sites draw glowing lines on black. This one is modelled on what a PCB actually
looks like in your hand: coloured soldermask, copper traces a shade lighter
than the mask, exposed gold pads, white silkscreen ink, black epoxy packages.

Audience: recruiters and engineers skimming for 30 to 90 seconds. The job of
the page is to let them find real work fast, and to leave one memory: "the
portfolio that routed itself."

## The one bold thing

The traces are routed live, for the visitor's viewport, by an actual maze
router, and they connect real things: the main chip to the nav, to each
section, to each card. Everything else stays quiet so that reads clearly.

## Layers (use the right one)

| layer | token | used for |
|-------|-------|----------|
| Soldermask | `--mask` | page surface. Never put a card-coloured panel on it "for contrast". |
| Copper under mask | `--trace` | routed traces only. Drawn by the engine. |
| Exposed gold | `--gold` | pads, the contact cells, the one primary action, the name in the hero, the portrait's panes. Scarce. |
| Silkscreen | `--silk` | all text printed on the board, outlines, designators. |
| Component | `--component` | things that sit on the board: website cards, the main chip. Text on them is `--marking` (laser etch), not silk. |
| Display | `--screen`, `--ink`, `--amber` | black dot-matrix panels that reading text is mounted on. See "Text on the board". |
| Signal | `--signal` | focus rings, lit traces. Never as a fill. |
| LED | `--led` | section status LEDs only. |

## Type

- **Archivo Variable** for everything readable. Display uses the width axis:
  `font-stretch: 125%; font-weight: 800` for the name and section titles, set
  tight (`letter-spacing: -0.02em`, `line-height: 0.92`). Body is
  `font-stretch: 100%; font-weight: 400; line-height: 1.6`.
- **Martian Mono Variable**, condensed (`font-stretch: 87.5%`), for things that
  would be silkscreen or laser marking on a real board (reference designators,
  pin labels, part numbers, dates) and for everything shown on a display
  module, where it is the terminal face.
- Sentence case everywhere. Designators are uppercase because they are codes.
- Body copy never exceeds `--measure` (62ch).
- Sizes are in rem, and the root size is `clamp(100%, 92% + 0.27vw, 112.5%)`:
  it follows the reader's own browser setting and grows with the screen. Body
  text is 18px on a phone and about 20px on a desktop. The smallest label
  (`--step--2`) is 13px at the default setting; nothing goes below it.

## Vocabulary of the board

Borrow these only where they carry real information:

- **Reference designators** number real items: websites are `U1…`, projects
  `M1…`, roles `J1…`, photos `D1…`. The number is the item's position. The
  main chip is `IC1` and the portrait display is `DS1`.
- **Pins** on a website's chip are its tech stack. One pin, one technology.
- **Pads** mark where a trace really connects. No decorative pads on content.
- **LED** next to a section title shows that its net is live.
- **Battery pack** (`BT1`) in the footer is the contact section: one cell per
  way to reach you, in a holder with springs and contact plates, wired in
  series so every other cell faces the other way. A contact that people paste
  elsewhere (the email address) has a tactile switch at the end of its bay
  that copies it; the plunger shows a tick when it has.
- **Pin-1 dot** on components.

Section headings are plain words ("Websites", "Projects"), not jokes. The board
metaphor lives in the visuals and small labels; the copy says what things are.

## Things this design does not do

- No glow on everything. Light appears where current flows: a pulse, the
  cursor probe, a highlighted net, a lit LED.
- No rounded SaaS cards with soft grey shadows. Components have 2 to 3px
  corners and a hard contact shadow.
- No scroll-triggered fade-up on every block. The one orchestrated moment is
  the first load: the board routes itself while a laser etches the name. After
  that, motion only answers the visitor: hover a net, scroll into a section
  (its LED lights and its displays print their text), scroll the portrait into
  focus, switch mask colour.
- No all-caps eyebrow labels, no "→" on links, no dot-separated meta strings.
- No gradient text, except the gold copper fill on the name: large in the hero,
  and small beside the chip in the nav, where it is the link home.

## The name and the portrait

The name is laser-cut: the beam burns the soldermask away and leaves copper.
So it is gold like every other exposed pad, slightly recessed (a shaded lip
along its top edge), with a dark scorched line around every letter. On load a
beam traces each letter's outline, drawn like a welding laser: a white-hot ball
with a flickering bloom, a bead behind it cooling from white through yellow,
orange and red to black, and spatter. A letter's copper appears, white-hot,
when its outline closes.

The portrait is a mechanical mirror: 10,000 gold panes, each on a vertical axle
with a small servo behind it. A pane does not change colour. It turns. Face-on
it fills its cell and reads bright; edge-on it shows almost nothing of itself
and you look past it into the dark cavity, at the axle and the motor. Tone is
how far each tile has physically turned, which makes the finished picture a
halftone of gold slats. It sits on the black of a component, in the same gold
as the pads, so it belongs to the board instead of sitting on it like a photo.

It starts at 10 x 10, where every tile, axle, servo and lead is plain to see,
and re-divides as it is scrolled into view (20, 50, 100). This is the one place
on the page where scrolling changes what something looks like.

The pointer is a nozzle. While it moves it lets out a stream, and the stream
leaves in the direction the pointer was going, faster than the pointer, so it
shoots on ahead and keeps going after the hand stops. It rolls up, spreads and
runs off the display. Panes are flipped towards their opposite by the stream
washing over them, and a short wake shows where it has been. A slow pointer
lets nothing out. A click or tap is a splash.

Three earlier versions were rejected, and the reasons are the brief. A
magnifier read as a software effect, not as something happening to the
hardware. A wind that moved the panes near the pointer left a visible disc
under the cursor. A wider, slower wind still read as "my hand passing through
it". What was wanted is the feel of a fluid toy, where the water you let out
has its own momentum: the disturbance must leave the cursor and travel on its
own, in the direction of the last movement.

The photo needs a backdrop lighter than the hair. A dark background and dark
hair turn the same panes edge-on and the head loses its outline.

It has to move like hardware, which means never in unison. It runs a self-test
on power-up (checkerboards, then stripes), the driver addresses panes in an
order and each answers with its own lag, every pane has its own spring so they
swing round and rattle to rest differently (big panes are heavy and slow, small
ones snap), a few chatter before latching, a few are late, and now and then one
misfires and corrects itself. A pane that overshoots past edge-on shows its
unfinished back.

## Text on the board

White text on a saturated green board is tiring to read at length. So there are
two kinds of text, and each has its own surface:

- **Silkscreen**, straight on the mask: headings, section blurbs, designators,
  captions. Short, large or incidental.
- **Display modules** (`.lcd` in `board.css`): anything a reader has to work
  through. The hero introduction, the About text and skills, every role on the
  timeline, the text of a project card, and the body of a project page.

A display module is a black dot-matrix panel, built to read as a real part:

- a moulded bezel, wider along the bottom, with the model number printed on it
  (`LCD1 AG-12864A`, numbered down the page) and a power LED in the corner;
- a pixel grid over everything on the screen, and a faint dot at every pixel
  that is off;
- text in the terminal face (Martian Mono, condensed), warm white for prose and
  amber for titles, prompts and the figures worth noticing;
- a prompt line at the top saying what "printed" the panel (`$ whoami`,
  `$ cat about.txt`, `$ ls skills/`);
- numbers as seven-segment digits (`cards/Readout.astro`): every segment is
  drawn, the lit ones bright and the rest just visible, and a decimal point is
  the dot on the digit before it.

Each panel types its text out the first time it scrolls into view, in about a
second, then stays put. Nothing moves while it types: the text is already in
place and is only revealed, so the layout and the traces do not shift.

Website cards stay as black packages with pale laser marking. Inside a panel
the silkscreen tokens are re-pointed at the screen's colours and the type scale
steps down a little, so any component placed in one adapts without changes of
its own.

## Cards on a computer

Project cards are horizontal on a computer: the photo on the left, the display
on the right, one project per row, with the write-up and the "built with" list
side by side inside the display. Three narrow columns of tall cards read badly
at desktop widths. On a phone the photo sits above the display.

## Soldermask themes

Four masks, chosen by the visitor and remembered: green (default), purple,
blue, black. Only the mask, trace and component tokens change. Gold, silk,
signal and LED are constant, which is why every theme stays legible.

## Quality floor

Works at 360px wide, with no sideways scrolling. Anything tappable in the nav and the mask switch is at least 44px tall; other buttons and links are at least 24px. Keyboard focus always visible. `prefers-reduced-motion`
turns off the route-in animation and pulses (the board appears finished).
Text contrast at least 4.5:1 on every mask. Usable with JavaScript off: no
traces, but every section, link and image is there.
