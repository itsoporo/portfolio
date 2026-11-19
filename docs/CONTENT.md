# Editing and publishing

How to change what the site says and shows, and how it gets published. For how
the page is built, see [ARCHITECTURE.md](ARCHITECTURE.md); for how it should
look, see [DESIGN.md](DESIGN.md).

Facts on the site come from the résumé. Do not add a number, an employer or a
result that is not true.

## Who you are: `src/site.ts`

- `site`: `name`, `initials`, `role` (marked on the chip in the hero),
  `tagline`, `intro`, and `contact`. The name in the hero is drawn from the
  font's outlines at build time, so changing `name` is all it takes (restart
  `npm run dev` to see it). Each
  contact entry becomes a cell in the battery pack at the bottom of the page;
  two to four fit best. Add `copy: true` to an entry to give it a button that
  copies its `value` (the email address has one).
- `about`: the paragraphs, the facts table, and the skill groups in the About
  section. The portrait is `src/assets/portrait.jpg` (it needs a backdrop
  lighter than your hair, or the two merge on the pane display): replace the file to
  change it (roughly square, face near the middle).
- `about.credentials`: certifications and honours, in the order shown. Give
  each its official name. To show a certificate, put the scan in
  `src/assets/honors/` and name the file in `image`.
- `nets`: the section titles and blurbs. Keep the `id`s.

## Websites: `src/content/websites/`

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
sets the order. `cover` is the screenshot on the chip. `gallery` takes extra
pictures for the project's page, the same way projects do.

## Projects: `src/content/projects/`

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
- `cover` is optional. The picture keeps its own shape on the card, and on the
  project's page it opens at full size when clicked. A project without one
  shows just its display.

## CAD and 3D prints: `src/content/cad/`

Parts you designed and printed. They are shown as a row of small cards at the
end of the Projects section and have no page of their own.

```md
---
title: Cable comb
summary: A clip that keeps eight sleeved cables in a flat row.
order: 4
images:
  - src: ../../assets/cad/cable-comb.jpg
    alt: A black clip holding eight red cables side by side.
    focus: 50% 30%
  - src: ../../assets/cad/cable-comb-cad.png
    alt: The CAD model of the clip.
video:
  src: /media/cable-comb.mp4
  poster: ../../assets/cad/cable-comb-clip.jpg
  alt: A clip of the comb being snapped onto the cables.
---
```

- `order` sets the sequence, lowest first.
- The first image is the picture on the card; the rest become small tiles on
  its corner. Every picture opens full size. The card crops to 4:3, and `focus`
  says which part of a tall or wide picture to keep.
- `video` is optional. The file goes in `public/media/` as an H.264 MP4 with no
  sound, and `poster` is the still shown before it plays. With a clip, the clip
  is the picture on the card.

## Video clips: `src/content/clips/`

Short clips shown with the photos, after the last photo. The thumbnail is a
still with a play mark, and the clip plays in the viewer.

```md
---
title: First Friday in Bryan, freestyle cypher with FUSD
alt: Describes the clip for people who cannot watch it.
src: /media/first-friday-cypher.mp4
poster: ../../assets/clips/first-friday-cypher.jpg
order: 1
---
```

- Put the file in `public/media/`. It must be an **H.264 MP4** (phone videos are
  often H.265, which many browsers cannot play) and **under 25 MB**, which is
  Cloudflare's limit for one file. Roughly 720p at 3 Mbit/s keeps a 40 second
  clip near 15 MB.
- `poster` is a still from the clip, kept in `src/assets/clips/`.
- `order` sets the sequence, lowest first.

## Work and clubs: `src/content/clubs/`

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

A role can carry photos, shown under its highlights and opened in the viewer:

```md
photos:
  - src: ../../assets/roles/big-event-garage.jpg
    alt: What the photo shows.
    caption: Optional line printed under it.
```

## Photos: `src/photos/`

Drop image files into the folder. They appear in the Photos section in
filename order. One or two photos are shown large; more pack into rows. `src/photos/captions.json` is optional and gives a photo its
alt text and caption, keyed by filename:

```json
{
  "harbour.jpg": { "alt": "Fishing boats at low tide", "caption": "Harbour, early morning" }
}
```

## Résumé

Put the PDF at `public/resume.pdf` and set `resumeUrl: '/resume.pdf'` in
`src/site.ts`. A "Download résumé" button then appears in the hero. Leave
`resumeUrl` empty to hide it. Check the PDF for anything you would not want
public (a phone number, a home address) before you add it.

## Small things

- `public/og.png` is the image shown when the link is shared (1200 by 630). It
  is a screenshot of the hero, so retake it if the name or tagline changes.
- `public/favicon.svg` and `public/apple-touch-icon.png`.
- The footer links to this repository: `repoUrl` in `src/site.ts`.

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

## Relevant coursework

`about.coursework` in `src/site.ts` lists courses under "Taken" and "Planned". When you finish a course, move its line from Planned to Taken.
