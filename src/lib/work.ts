import { getCollection, type CollectionEntry } from 'astro:content';
import { nets, type NetId } from '@/site';

/** An entry plus its position on the board: n is 1-based, ref is "U1", "M2", "J1". */
export type Placed<C extends 'websites' | 'projects' | 'clubs'> = {
  entry: CollectionEntry<C>;
  n: number;
  ref: string;
};

/** The reference designator for the nth item of a net, e.g. ("websites", 2) gives "U2". */
export function designator(net: NetId, n: number): string {
  const letter = nets.find((x) => x.id === net)?.designator ?? '';
  return `${letter}${n}`;
}

function place<C extends 'websites' | 'projects' | 'clubs'>(net: C, entries: CollectionEntry<C>[]): Placed<C>[] {
  return entries.map((entry, i) => ({ entry, n: i + 1, ref: designator(net, i + 1) }));
}

/** Lowest `order` first, then newest, then by title so the order never depends on the file system. */
function byOrder<T extends { data: { order: number; year: number; title: string } }>(a: T, b: T): number {
  return a.data.order - b.data.order || b.data.year - a.data.year || a.data.title.localeCompare(b.data.title);
}

export async function getWebsites(): Promise<Placed<'websites'>[]> {
  return place('websites', (await getCollection('websites')).sort(byOrder));
}

/** Newest first. Something with no end date is still going, so it sorts above everything that has ended. */
function byRecency<T extends { data: { start: string; end?: string } }>(a: T, b: T): number {
  const endA = a.data.end ?? '9999-12';
  const endB = b.data.end ?? '9999-12';
  return endB.localeCompare(endA) || b.data.start.localeCompare(a.data.start);
}

/** The projects timeline, newest first. */
export async function getProjects(): Promise<Placed<'projects'>[]> {
  const entries = (await getCollection('projects')).sort(
    (a, b) => byRecency(a, b) || a.data.title.localeCompare(b.data.title),
  );
  return place('projects', entries);
}

/** Work, clubs, and volunteering as one timeline, newest first. */
export async function getClubs(): Promise<Placed<'clubs'>[]> {
  const entries = (await getCollection('clubs')).sort((a, b) => byRecency(a, b) || a.data.org.localeCompare(b.data.org));
  return place('clubs', entries);
}
