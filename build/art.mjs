/**
 * Build-time artwork, as a Vite plugin.
 *
 * Two things on the home page are made from files while the site builds:
 *
 *   virtual:board-art/portrait   the portrait, sampled down to one brightness
 *                                value per pane of the display (About section)
 *   virtual:board-art/lettering  the name, as the outlines of its letters, for
 *                                the laser to follow (hero)
 *
 * They are made here, in the build process, and handed to the pages as plain
 * data. That matters because the pages themselves may be rendered somewhere
 * that cannot read files or load native modules (the Cloudflare adapter
 * prerenders inside its own runtime), while a Vite plugin always runs in Node.
 *
 * Inputs:  src/assets/portrait.jpg, and `site.name` in src/site.ts.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import * as fontkit from 'fontkit';
import ts from 'typescript';

const PREFIX = 'virtual:board-art/';
const RESOLVED = '\0board-art/';

const PORTRAIT = 'src/assets/portrait.jpg';
const SITE = 'src/site.ts';
const FONT = 'node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2';

/** Panes along one side of the portrait display. */
const PANES = 100;

/** The display setting of the name: see "Type" in docs/DESIGN.md. */
const VARIATION = { wght: 800, wdth: 125 };
/** Tracking, in em. Tight, as display type should be. */
const TRACKING = -0.025;
/** Distance between baselines, in em. */
const LEADING = 0.9;
/** Room left around the ink for the outline stroke, in font units. */
const PAD = 16;

/**
 * One byte of brightness per pane, row by row, base64 encoded. Crop to the
 * most interesting square, stretch the contrast to the full range, lift the
 * midtones a little (gold panes on a dark board read darker than a photo on a
 * screen), then darken towards the corners so the face carries the picture.
 * The photo should have a backdrop lighter than the hair, or the two merge.
 */
async function portrait(root) {
  const pixels = await sharp(resolve(root, PORTRAIT))
    .resize(PANES, PANES, { fit: 'cover', position: 'attention' })
    .greyscale()
    .normalise()
    .gamma(1.15)
    .raw()
    .toBuffer();
  const lit = Buffer.alloc(PANES * PANES);
  for (let y = 0; y < PANES; y++) {
    for (let x = 0; x < PANES; x++) {
      const d = Math.hypot((x + 0.5) / PANES - 0.5, (y + 0.5) / PANES - 0.47) / 0.5;
      const fall = d < 0.74 ? 1 : Math.max(0.2, 1 - (d - 0.74) * 1.9);
      lit[y * PANES + x] = Math.round(pixels[y * PANES + x] * fall);
    }
  }
  return { size: PANES, data: lit.toString('base64') };
}

/** `site.name` from src/site.ts. The file is plain data, so it is compiled and loaded as it stands. */
async function siteName(root) {
  const source = readFileSync(resolve(root, SITE), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const module = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
  const name = module.site?.name;
  if (typeof name !== 'string' || !name.trim()) {
    throw new Error(`build/art.mjs could not read site.name from ${SITE}.`);
  }
  return name;
}

const round = (n) => Math.round(n * 10) / 10;

/**
 * Lay the name out one word per line, in the display font with its own
 * kerning, and return the outline of every letter:
 *
 *   viewBox     min-x, min-y, width, height of the artwork, in font units
 *   unitsPerEm  to turn the viewBox into a size in em
 *   glyphs      per letter: `d` is the whole letter as one path (so counters
 *               stay open), `contours` is each closed outline on its own (what
 *               the laser traces, outer edge first), `line` is its line
 *   lines       per line: where the copper's top and bottom are
 */
function lettering(root, text) {
  const opened = fontkit.openSync(resolve(root, FONT));
  const font = ('fonts' in opened ? opened.fonts[0] : opened).getVariation(VARIATION);
  const upm = font.unitsPerEm;
  const words = text.trim().split(/\s+/);

  const glyphs = [];
  const lines = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  words.forEach((word, line) => {
    const baseline = line * LEADING * upm;
    lines.push({ top: baseline - font.capHeight, baseline });
    const run = font.layout(word);
    let pen = 0;

    run.glyphs.forEach((glyph, index) => {
      const char = [...word][index] ?? '';
      if (glyph.id === 0) {
        throw new Error(
          `The display font has no outline for "${char}" in "${text}". ` +
            `build/art.mjs reads the Latin subset of Archivo; point FONT at a subset that has it.`,
        );
      }
      const position = run.positions[index];
      const ox = pen + position.xOffset;
      const oy = baseline - position.yOffset;
      // font space has y up, SVG has y down
      const X = (x) => round(ox + x);
      const Y = (y) => round(oy - y);

      const contours = [];
      let current = '';
      for (const { command, args: a } of glyph.path.commands) {
        for (let k = 0; k < a.length; k += 2) {
          const x = ox + a[k];
          const y = oy - a[k + 1];
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        if (command === 'moveTo') {
          if (current) contours.push(current);
          current = `M${X(a[0])} ${Y(a[1])}`;
        } else if (command === 'lineTo') {
          current += `L${X(a[0])} ${Y(a[1])}`;
        } else if (command === 'quadraticCurveTo') {
          current += `Q${X(a[0])} ${Y(a[1])} ${X(a[2])} ${Y(a[3])}`;
        } else if (command === 'bezierCurveTo') {
          current += `C${X(a[0])} ${Y(a[1])} ${X(a[2])} ${Y(a[3])} ${X(a[4])} ${Y(a[5])}`;
        } else if (command === 'closePath') {
          current += 'Z';
        }
      }
      if (current) contours.push(current);
      if (contours.length > 0) glyphs.push({ char, d: contours.join(''), contours, line });

      pen += position.xAdvance + TRACKING * upm;
    });
  });

  return {
    viewBox: [Math.floor(minX - PAD), Math.floor(minY - PAD), Math.ceil(maxX - minX + PAD * 2), Math.ceil(maxY - minY + PAD * 2)],
    unitsPerEm: upm,
    glyphs,
    lines,
  };
}

/** @returns {import('vite').Plugin} */
export default function boardArt() {
  let root = process.cwd();
  return {
    name: 'board-art',
    configResolved(config) {
      root = config.root;
    },
    resolveId(id) {
      if (id.startsWith(PREFIX)) return RESOLVED + id.slice(PREFIX.length);
    },
    async load(id) {
      if (!id.startsWith(RESOLVED)) return;
      const which = id.slice(RESOLVED.length);
      if (which === 'portrait') {
        this.addWatchFile(resolve(root, PORTRAIT));
        return `export default ${JSON.stringify(await portrait(root))};`;
      }
      if (which === 'lettering') {
        this.addWatchFile(resolve(root, SITE));
        return `export default ${JSON.stringify(lettering(root, await siteName(root)))};`;
      }
    },
  };
}
