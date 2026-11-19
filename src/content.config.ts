import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

/**
 * Four collections, one folder each under src/content/.
 * Add an entry by adding a Markdown file; the filename becomes the URL slug.
 * Photos are not a collection: drop image files into src/photos/ (see README).
 */

const link = z.object({ label: z.string(), url: z.url() });
const month = z.string().regex(/^\d{4}-\d{2}$/);

const websites = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/websites' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      /** One sentence: what it is and who it is for. */
      summary: z.string(),
      year: z.number().int(),
      /** What you did on it, e.g. "Design and front end". */
      role: z.string().optional(),
      /** Tech used. Shown as the labelled pins on the project's chip. Keep to 8 or fewer. */
      stack: z.array(z.string()).max(8).default([]),
      /** Live site. */
      url: z.url().optional(),
      /** Source code. */
      repo: z.url().optional(),
      /** Leave out until you have a screenshot: the card shows an empty footprint. */
      cover: image().optional(),
      coverAlt: z.string().default(''),
      /** Extra pictures shown on the project's page. */
      gallery: z.array(z.object({ src: image(), alt: z.string().default('') })).default([]),
      /** Lower numbers appear first. */
      order: z.number().default(100),
    }),
});

/**
 * Projects are laid out as a timeline, newest first: an ongoing project (no
 * `end`) sorts above everything that has finished.
 */
const projects = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/projects' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      summary: z.string(),
      /** "YYYY-MM" */
      start: month,
      /** "YYYY-MM". Leave out while the project is ongoing. Same as `start` for a one-off event. */
      end: month.optional(),
      role: z.string().optional(),
      /** One of the big ones: gets a full-width card in its place on the timeline. */
      featured: z.boolean().default(false),
      /** Skills, tools, and parts, e.g. "C++", "ESP32", "SolidWorks". */
      parts: z.array(z.string()).default([]),
      /** Headline numbers, e.g. { label: "Teams", value: "100+" }. Up to 4. Only real ones. */
      specs: z.array(z.object({ label: z.string(), value: z.string() })).max(4).default([]),
      /** Leave out until you have a photo: the card shows an empty footprint. */
      cover: image().optional(),
      coverAlt: z.string().default(''),
      /** Extra photos shown on the project's page. */
      gallery: z.array(z.object({ src: image(), alt: z.string().default('') })).default([]),
      /** YouTube videos of or about the project. `by` is the channel that made it. */
      videos: z.array(z.object({ title: z.string(), url: z.url(), by: z.string().optional() })).default([]),
      links: z.array(link).default([]),
    }),
});

const clubs = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/clubs' }),
  schema: ({ image }) =>
    z.object({
    /** The employer, club, or team. */
    org: z.string(),
    /** Your role or title. */
    role: z.string(),
    /** What kind of role it is. Shown as a small label. */
    kind: z.enum(['work', 'club', 'volunteer']).default('club'),
    /** "YYYY-MM" */
    start: month,
    /** "YYYY-MM", or leave out if you are still there. Same as `start` for a one-day event. */
    end: month.optional(),
    /** Where, e.g. "College Station, TX" or "Remote". */
    place: z.string().optional(),
    summary: z.string(),
    /** Concrete things you did or shipped. Lead with a verb. */
    highlights: z.array(z.string()).default([]),
    link: z.url().optional(),
    /** Photos from the role, shown under the highlights and opened in the viewer. */
    photos: z.array(z.object({ src: image(), alt: z.string(), caption: z.string().optional() })).default([]),
  }),
});

/**
 * Parts designed in CAD and printed. They are shown as a row of small cards at
 * the end of the Projects section and have no page of their own.
 */
const cad = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/cad' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      /** One or two plain sentences: what it is and what it is for. */
      summary: z.string(),
      /** Lower numbers appear first. */
      order: z.number().default(100),
      /**
       * Photos and CAD views. The first is the picture on the card unless there
       * is a clip. `focus` is the part of a tall or wide picture to keep when
       * the card crops it, as a CSS position such as "50% 30%".
       */
      images: z.array(z.object({ src: image(), alt: z.string(), focus: z.string().optional() })).min(1),
      /**
       * A short clip of it in use. `src` is a file in public/, e.g.
       * "/media/part.mp4" (H.264 MP4, no sound). `poster` is the still shown
       * before it plays. With a clip, the clip is the picture on the card.
       */
      video: z
        .object({ src: z.string().startsWith('/'), poster: image(), alt: z.string(), focus: z.string().optional() })
        .optional(),
    }),
});

/**
 * Video clips shown with the photos. Each is a short clip of something done
 * live (a dance, a performance); the still is what the thumbnail shows, and the
 * clip plays in the viewer.
 */
const clips = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/clips' }),
  schema: ({ image }) =>
    z.object({
      /** Where and what, in a few words. Shown in the viewer. */
      title: z.string(),
      /** Describes the clip for people who cannot watch it. */
      alt: z.string(),
      /** A file in public/, e.g. "/media/cypher.mp4" (H.264 MP4, under about 15 MB). */
      src: z.string().startsWith('/'),
      /** The still shown before it plays. */
      poster: image(),
      /** Lower numbers appear first. */
      order: z.number().default(100),
    }),
});

export const collections = { websites, projects, clubs, cad, clips };
