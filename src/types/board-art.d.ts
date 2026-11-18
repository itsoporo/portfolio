/** Artwork made while the site builds. See build/art.mjs. */

declare module 'virtual:board-art/portrait' {
  /** The portrait as one brightness byte per pane, row by row, base64 encoded. */
  const portrait: { size: number; data: string };
  export default portrait;
}

declare module 'virtual:board-art/lettering' {
  export interface LetterGlyph {
    /** The character. */
    char: string;
    /** The whole letter as one path: every contour, so counters stay open. */
    d: string;
    /** Each closed contour on its own: the paths the laser traces, outer edge first. */
    contours: string[];
    /** Which line of the name it is on, from 0. */
    line: number;
  }
  /** The name as letter outlines. */
  const lettering: {
    /** min-x, min-y, width, height, in font units. */
    viewBox: [number, number, number, number];
    unitsPerEm: number;
    glyphs: LetterGlyph[];
    /** Per line: where the copper's top and bottom are, for the fill gradient. */
    lines: { top: number; baseline: number }[];
  };
  export default lettering;
}
