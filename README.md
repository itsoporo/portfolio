# Portfolio

A personal portfolio drawn as a printed circuit board. Each section of the page
is a net: a nav link, a block of content, and a copper trace that runs from the
main chip in the hero to that section. The traces are not an image. A small
router in `src/board` works them out in the browser for whatever screen the
visitor has.

It is a static [Astro](https://astro.build) site with no framework and no
backend. Content is Markdown files and a folder of photos.

## Run it

You need Node 22 or newer.

```sh
npm install
npm run dev        # http://localhost:4321
```

Other commands:

| command           | what it does                                  |
| ----------------- | --------------------------------------------- |
| `npm run build`   | builds the site into `dist/client`            |
| `npm run preview` | builds, then serves it locally with wrangler  |
| `npm run deploy`  | builds, then publishes to Cloudflare          |
| `npm run check`   | type-checks the Astro and TypeScript files    |
| `npm test`        | runs the unit tests (`src/**/*.test.ts`)      |

## What is still waiting on you

The words on the site are real: they come from the résumé. What is missing is
mostly pictures. Each item below is marked on the page until it is done.

- [ ] **Project photos.** GERM, TAMU CTF, the robot and Bitazai Online each show
      an empty footprint marked "Photo to come". Add an image under
      `src/assets/covers/` and point `cover:` at it in the project's file.
- [ ] **Photos.** The Photos section still holds eight generated samples. Drop
      your own into `src/photos/` and delete the `sample-*.jpg` files.
- [ ] **Résumé PDF**, if you want a download button (see below).
- [ ] Read every entry once. Most content files have a `# TODO` line in their
      frontmatter with what would make them stronger.

## Editing the content

### Who you are: `src/site.ts`

- `site`: `name`, `initials`, `role` (marked on the chip in the hero),
  `tagline`, `intro`, and `contact`. The name in the hero is drawn from the
  font's outlines at build time, so changing `name` is all it takes (restart
  `npm run dev` to see it). Each
  contact entry becomes a cell in the battery pack at the bottom of the page;
  two to four fit best.
- `about`: the paragraphs, the facts table, and the skill groups in the About
  section. The portrait is `src/assets/portrait.jpg`: replace the file to
  change it (roughly square, face near the middle).
- `nets`: the section titles and blurbs. Keep the `id`s.

### Websites: `src/content/websites/`

One Markdown file per site. The filename becomes the URL
(`my-site.md` is served at `/websites/my-site`). The text under the frontmatter
is the project's own page.

```md
---
title: Trail conditions map
summary: A map that shows which trails are open, for a local hiking club.
year: 2026
role: Design and front end
stack: [Astro, TypeScript, Leaflet]
url: https://example.com
repo: https://github.com/you/trail-map
cover: ../../assets/covers/trail-map.jpg
coverAlt: The map with three trails highlighted in green.
---

What the site had to do, what you built, and what happened when it went live.
```

`title`, `summary` and `year` are required. `stack` is drawn as the labelled
pins of the project's chip, eight at most. `order` (a number, lower first)
sets the order. Leave `cover` out until you have a screenshot; the card shows
an empty die marked "Screenshot to come". `gallery` takes extra pictures for
the project's page, the same way projects do.

### Projects: `src/content/projects/`

Hardware, games, competitions. They are laid out as a timeline, newest first,
worked out from `start` and `end`.

```md
---
title: Desk air-quality monitor
summary: A CO2 and particulate sensor that sits on a desk and runs for a week on one charge.
start: '2025-03'
end: '2025-06'
role: Electronics and firmware
parts: [ESP32-C3, SCD41, PETG, KiCad]
specs:
  - { label: Runtime, value: '7 d' }
  - { label: Weight, value: '180 g' }
cover: ../../assets/covers/monitor.jpg
coverAlt: A small white enclosure with a round display on a wooden desk.
gallery:
  - { src: ../../assets/covers/monitor-inside.jpg, alt: The board and battery inside the open enclosure. }
videos:
  - { title: First power-on, by: Your channel, url: 'https://www.youtube.com/watch?v=...' }
links:
  - { label: Schematic, url: 'https://example.com/schematic.pdf' }
---

Why you made it, how it is put together, what you would change.
```

- Leave out `end` while a project is ongoing. Use the same month for `start`
  and `end` for a one-off event.
- `featured: true` gives a project a full-width card (Bitazai Online has it).
- `parts` is shown as "Built with": skills, tools and parts.
- `specs` holds up to four headline numbers. Only use real ones.
- `videos` are YouTube links. The card lists the first three; the project page
  shows them all, and each loads its player only when clicked.
- Leave `cover` out until you have a photo.

### Work and clubs: `src/content/clubs/`

One file per role. These appear as one timeline, newest first, and do not get
their own page.

```md
---
org: Robotics club
role: Electrical lead
kind: club            # work, club, or volunteer
start: '2024-09'
end: '2026-06'
place: College Station, TX
summary: Ran the electrical subteam for the competition robot.
highlights:
  - Designed the power distribution board the robot ran on for two seasons.
  - Taught a soldering workshop for 20 new members.
link: https://example.com/robotics
---
```

Leave out `end` for a role you still hold. Wrap a figure in two asterisks
(`a class of **97 students**`) to set it bold; those are what a reader scans
for.

### Photos: `src/photos/`

Drop image files into the folder. They appear in the Photos section in
filename order. `src/photos/captions.json` is optional and gives a photo its
alt text and caption, keyed by filename:

```json
{
  "harbour.jpg": { "alt": "Fishing boats at low tide", "caption": "Harbour, early morning" }
}
```

### Résumé

Put the PDF at `public/resume.pdf` and set `resumeUrl: '/resume.pdf'` in
`src/site.ts`. A "Download résumé" button then appears in the hero. Leave
`resumeUrl` empty to hide it. Check the PDF for anything you would not want
public (a phone number, a home address) before you add it.

### Small things

- `public/og.png` is the image shown when the link is shared (1200 by 630). It
  is a screenshot of the hero, so retake it if the name or tagline changes.
- `public/favicon.svg` and `public/apple-touch-icon.png`.
- The footer links to this repository: `repoUrl` in `src/site.ts`.

## How the "sample" tag works

A sample tag is shown wherever a `sample` flag is true, so that placeholder
text is never mistaken for real work:

| where                                 | flag                                   |
| ------------------------------------- | -------------------------------------- |
| hero tagline and intro                | `taglineSample`, `introSample` in `src/site.ts` |
| the portrait                          | `portraitSample` in `src/site.ts`               |
| a contact link                        | `sample: true` on that entry in `src/site.ts`   |
| a website, project or role            | `sample: true` in the file's frontmatter        |
| a photo                               | `"sample": true` in `src/photos/captions.json`  |

Nothing else depends on the flag. Remove it (or set it to `false`) when the
content is real.

## Deploy

The site is hosted on Cloudflare. The repository is connected to Cloudflare
Workers Builds, so every push to `main` is built and published, and pushes to
other branches get a preview. The build settings in the Cloudflare dashboard
(Workers & Pages, portfolio, Settings, Build) are:

| setting                              | value                         |
| ------------------------------------ | ----------------------------- |
| Build command                        | `npm run build`               |
| Deploy command                       | `npx wrangler deploy`         |
| Non-production branch deploy command | `npx wrangler versions upload` |
| Production branch                    | `main`                        |

To publish from your own computer instead:

```sh
npm run deploy     # builds, then publishes with wrangler
```

`npm run preview` builds and runs the site locally the way Cloudflare will
serve it.

Internal links and files from `public/` go through `href()` from
`src/lib/paths.ts`, so the site also works if it is ever served under a
sub-path (set `BASE_PATH` when building):

```astro
---
import { href } from '@/lib/paths';
---
<a href={href('/#projects')}>Projects</a>
```

### The address

The site is served at `axel-garcia.com` (and `www.axel-garcia.com`). Both are
listed under `routes` in `wrangler.jsonc`; the domain is on the same Cloudflare
account, so Cloudflare creates the DNS records when it deploys. The same
address is the default `site` in `astro.config.mjs`, which is what the sitemap,
canonical links and share previews use.

To move to a different domain, change it in those two places and push.

## Where things are

```
src/site.ts               name, contact links, about text and skills, the five nets
src/content/              websites, projects, clubs (Markdown)
src/photos/               photos and captions.json
src/styles/tokens.css     colours, type, spacing, the four soldermask themes
src/styles/board.css      shared parts: pads, components, display modules, buttons
build/art.mjs             makes the name's outlines and the portrait's pane data at build time
src/components/shell/     nav, hero (and its laser), about (and its pane display), footer, headings, mask switch
src/components/sections/  the four content sections
src/board/                the routing engine
```

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the page is put
  together: the nets, the attributes the routing engine reads (`data-pad`,
  `data-keepout` and so on), and how to add something new that traces connect to.
- [docs/DESIGN.md](docs/DESIGN.md) is the design direction: what each colour
  means, the type rules, and what the design deliberately avoids. Read it before
  changing how anything looks.
