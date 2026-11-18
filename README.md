# axel-garcia.com

Axel Garcia's portfolio, drawn as a printed circuit board. Live at
[axel-garcia.com](https://axel-garcia.com).

Each section of the page (websites, projects, work and clubs, photos, contact)
is a net on the board: a nav link, a block of content, and a copper trace that
runs to it from the main chip in the hero. The traces are not a picture. A
small router works them out in the browser for whatever screen the visitor
has, so the board is laid out fresh on a phone and on a wide monitor.

A few other things on the board:

- The name is cut by a welding laser that follows the outline of each letter.
- The portrait is a 100 by 100 grid of gold panes, each turned by its own
  motor. It sharpens as you scroll.
- Text sits on black dot-matrix displays and types itself out. Numbers are
  seven-segment digits.
- The contact section is a battery pack, one cell per way to reach me.
- The soldermask comes in green, purple, blue and black.

## Built with

[Astro](https://astro.build) and TypeScript, with no UI framework and no
backend. Every page is static HTML; the routing engine, the laser and the pane
display are plain TypeScript on SVG and canvas. Content is Markdown files and a
folder of photos. It is hosted on Cloudflare, and every push to `main` is
published.

## Run it

You need Node 22 or newer.

```sh
npm install
npm run dev        # http://localhost:4321
```

| command           | what it does                                 |
| ----------------- | -------------------------------------------- |
| `npm run build`   | builds the site into `dist/client`           |
| `npm run preview` | builds, then serves it locally with wrangler |
| `npm run check`   | type-checks the Astro and TypeScript files   |
| `npm test`        | runs the unit tests                          |

## Where things are

```
src/site.ts               name, contact links, about text and skills, the five nets
src/content/              websites, projects, CAD parts, work and clubs (Markdown)
src/photos/               photos and their captions
src/assets/               the portrait, project pictures, CAD pictures, certificates
public/media/             video clips
src/styles/               colours, type, spacing, and the shared board parts
src/components/           the shell (nav, hero, about, footer), the cards, the sections
src/board/                the routing engine
build/art.mjs             makes the name's outlines and the portrait's pane data at build time
```

## More

- [docs/CONTENT.md](docs/CONTENT.md): how to add or change a website, project,
  role or photo, and how the site is published.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the page is put together
  and what the routing engine reads.
- [docs/DESIGN.md](docs/DESIGN.md): what each colour and part means, and what
  the design avoids.
