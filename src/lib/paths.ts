/**
 * Build an internal URL that respects the configured base path.
 * Always use this for internal links and public assets: href('/work/foo'), href('/#photos').
 */
export function href(path = '/'): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  if (!path.startsWith('/')) path = `/${path}`;
  return `${base}${path}` || '/';
}
