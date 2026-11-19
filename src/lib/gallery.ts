import type { ImageMetadata } from 'astro';

/** One image in a <Gallery>. */
export interface GalleryItem {
  src: ImageMetadata;
  /** Describes the picture. Leave empty only for pure decoration. */
  alt: string;
  /** Shown under the large image in the viewer. */
  caption?: string;
  /** Short code printed under the thumbnail and in the viewer, e.g. "D3". */
  label?: string;
  /** A clip: `src` above is its still, and this is the file played in the viewer. */
  video?: string;
}

/** The longest edge of the large image the viewer opens. */
export const FULL_WIDTH = 2000;
