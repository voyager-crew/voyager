/** Root attribute every Voyager light/dark rule keys off, on every site. */
export const SCHEME_ATTR = 'data-gv-scheme';

export type Scheme = 'light' | 'dark';

/**
 * The scheme Voyager UI is currently painted in. Reads the root attribute
 * rather than a module variable so a surface mounted before `startScheme`, or
 * living in another bundle, still sees the truth.
 */
export function getScheme(doc: Document = document): Scheme {
  return doc.documentElement?.getAttribute(SCHEME_ATTR) === 'dark' ? 'dark' : 'light';
}
