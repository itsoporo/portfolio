import type { ImageMetadata } from 'astro';
import { designator } from './work';

/**
 * Every image in src/photos/, sorted by filename. Dropping a file into that
 * folder is all it takes to add a photo.
 *
 * src/photos/captions.json is optional. It is keyed by filename:
 *   { "harbour.jpg": { "alt": "Fishing boats at low tide", "caption": "Harbour, early morning" } }
 * `alt` describes the picture for people who cannot see it; `caption` is shown
 * in the viewer. `sample: true` marks a placeholder.
 */

export interface Photo {
  /** Filename, e.g. "harbour.jpg". */
  file: string;
  /** 1-based position in the gallery. */
  n: number;
  /** "D1", "D2"… */
  ref: string;
  src: ImageMetadata;
  alt: string;
  caption?: string;
  sample: boolean;
}

interface CaptionEntry {
  alt?: string;
  caption?: string;
  sample?: boolean;
}

const images = import.meta.glob<{ default: ImageMetadata }>(
  '/src/photos/*.{jpg,jpeg,png,webp,avif,gif,tif,tiff,JPG,JPEG,PNG,WEBP,AVIF,GIF,TIF,TIFF}',
  { eager: true },
);

// Globbed (not imported) so the site still builds when the file does not exist.
const captionFiles = import.meta.glob<{ default: Record<string, CaptionEntry> }>('/src/photos/captions.json', {
  eager: true,
});
const captions: Record<string, CaptionEntry> = Object.values(captionFiles)[0]?.default ?? {};

const sorter = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function getPhotos(): Photo[] {
  const files = Object.entries(images)
    .map(([path, mod]) => ({ file: path.split('/').pop()!, src: mod.default }))
    .sort((a, b) => sorter.compare(a.file, b.file));

  return files.map(({ file, src }, i) => {
    const meta = captions[file] ?? {};
    return {
      file,
      n: i + 1,
      ref: designator('photos', i + 1),
      src,
      // A photo is content, so it always gets a text alternative, even a plain one.
      alt: meta.alt?.trim() || meta.caption?.trim() || `Photo ${i + 1} of ${files.length}`,
      caption: meta.caption?.trim() || undefined,
      sample: meta.sample === true,
    };
  });
}
