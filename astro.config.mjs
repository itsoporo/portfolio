// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

import cloudflare from '@astrojs/cloudflare';
import boardArt from './build/art.mjs';

// The public address, used for the sitemap, canonical links and share previews.
// SITE_URL overrides it. BASE_PATH is only needed if the site is served under a
// sub-path. Locally the site still runs at http://localhost:4321.
// ASTRO_OUT_DIR / ASTRO_CACHE_DIR let parallel builds avoid stepping on each other.
const site = process.env.SITE_URL ?? 'https://axel-garcia.com';
const base = process.env.BASE_PATH ?? '/';

export default defineConfig({
  site,
  base,
  trailingSlash: 'ignore',
  outDir: process.env.ASTRO_OUT_DIR ?? './dist',
  cacheDir: process.env.ASTRO_CACHE_DIR ?? './node_modules/.astro',

  // /lab is the engine's test bench, not a page for visitors.
  integrations: [sitemap({ filter: (page) => !page.includes('/lab') })],

  devToolbar: { enabled: false },
  vite: {
    // the portrait's pane data and the name's outlines (see build/art.mjs)
    plugins: [boardArt()],
  },
  adapter: cloudflare(),
});