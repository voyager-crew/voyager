/**
 * Diagnostics a content feature adds to the site check report, for evidence a
 * selector table cannot carry (what a feature saw, mounted or matched). Site
 * agnostic: a feature registers a named provider while it runs on the page and
 * the site check reads every provider when it builds a report.
 *
 * Providers must build rows only from counts, booleans, closed-vocabulary words
 * and the shapes of ids, never page text, titles, URLs or id values: the report
 * is pasted into public issues. The registry enforces what it can (a narrow
 * character set, short values, a row cap) and a provider that throws becomes an
 * `error` row instead of breaking the check.
 */

export type DiagnosticValue = string | number | boolean | null;

export interface DiagnosticRow {
  readonly key: string;
  readonly value: DiagnosticValue;
}

const WARNINGS = [
  'times-unavailable',
  'timestamp-write',
  'sidebar-fallback',
  'model-pick',
  'feature-failure',
  'export-failure',
  'bridge-failure',
  'plugin-targets',
] as const;
export type DiagnosticWarning = (typeof WARNINGS)[number];

export interface DiagnosticContribution {
  readonly warning?: DiagnosticWarning;
  readonly rows: readonly DiagnosticRow[];
  /** A sanitized structure dump (the site check's skeleton format), one element per line. */
  readonly structure?: readonly string[];
  readonly structureTruncated?: boolean;
}

export type DiagnosticProvider = () => DiagnosticContribution | null;

export interface DiagnosticSection {
  readonly warning?: DiagnosticWarning;
  readonly name: string;
  readonly rows: readonly { readonly key: string; readonly value: string }[];
  readonly structure?: readonly string[];
  readonly structureTruncated?: boolean;
}

export const DIAGNOSTIC_LIMITS = {
  providers: 10,
  rows: 32,
  value: 160,
  structureLines: 48,
  structureChars: 3000,
} as const;

const NAME = /^[a-z][a-z0-9.-]{0,47}$/;
const KEY = /^[a-z][a-z0-9 ./_()-]{0,39}$/i;
/** Words, counts, shapes and skeleton lines: no `@`, `?`, `&`, quotes or `%`. */
const SAFE = /^[\w .,:;/×()+=<>#[\]{}…-]*$/u;

const providers = new Map<string, DiagnosticProvider>();

/** Register `provider` under `name` until the returned function runs; a newer one replaces it. */
export function registerSiteCheckDiagnostics(
  name: string,
  provider: DiagnosticProvider,
): () => void {
  if (!NAME.test(name)) throw new Error(`Invalid diagnostics name: ${name}`);
  providers.set(name, provider);
  return () => {
    if (providers.get(name) === provider) providers.delete(name);
  };
}

function safeText(value: string, max: number): string {
  if (!SAFE.test(value)) return 'withheld';
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function formatValue(value: DiagnosticValue): string {
  if (value === null) return '—';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'withheld';
  return safeText(value, DIAGNOSTIC_LIMITS.value);
}

function sanitize(name: string, contribution: DiagnosticContribution): DiagnosticSection {
  const rows = (contribution.rows ?? []).slice(0, DIAGNOSTIC_LIMITS.rows).map((row) => ({
    key: KEY.test(row.key) ? row.key : 'withheld',
    value: formatValue(row.value),
  }));
  const warning = WARNINGS.find((value) => value === contribution.warning);
  const section = { name, rows, ...(warning ? { warning } : {}) };
  if (!contribution.structure?.length) return section;
  const structure: string[] = [];
  let chars = 0;
  let truncated = contribution.structureTruncated === true;
  for (const line of contribution.structure) {
    if (structure.length >= DIAGNOSTIC_LIMITS.structureLines) {
      truncated = true;
      break;
    }
    const safe = SAFE.test(line) ? line : `${/^ */.exec(line)?.[0] ?? ''}withheld`;
    chars += safe.length + 1;
    if (chars > DIAGNOSTIC_LIMITS.structureChars) {
      truncated = true;
      break;
    }
    structure.push(safe);
  }
  return { ...section, structure, structureTruncated: truncated };
}

/** One-shot checks can supply a provider without installing page-lifetime listeners. */
export function collectSiteCheckDiagnostics(
  extra?: ReadonlyMap<string, DiagnosticProvider>,
): DiagnosticSection[] {
  const registered = extra ? new Map([...providers, ...extra]) : providers;
  const sections: DiagnosticSection[] = [];
  for (const [name, provider] of [...registered].sort(([a], [b]) => a.localeCompare(b))) {
    if (!NAME.test(name)) continue;
    try {
      const contribution = provider();
      if (contribution) sections.push(sanitize(name, contribution));
    } catch {
      sections.push({ name, rows: [{ key: 'provider', value: 'error' }] });
    }
    if (sections.length === DIAGNOSTIC_LIMITS.providers) break;
  }
  return sections;
}

/** Test seam: forget every provider. */
export function resetSiteCheckDiagnosticsForTest(): void {
  providers.clear();
}

/**
 * An id's shape without its value: `r_hex16` for `r_` and 16 hex digits,
 * `hex16` for bare hex, otherwise its length and character classes.
 */
export function describeIdShape(id: string): string {
  if (!id) return 'empty';
  if (/^r_[0-9a-f]+$/i.test(id)) return `r_hex${id.length - 2}`;
  if (/^[0-9a-f]+$/i.test(id)) return `hex${id.length}`;
  const classes = [
    /[a-z]/.test(id) && 'lower',
    /[A-Z]/.test(id) && 'upper',
    /\d/.test(id) && 'digit',
    /_/.test(id) && '_',
    /-/.test(id) && '-',
    /:/.test(id) && ':',
    /\./.test(id) && '.',
    /[^\w\-:.]/.test(id) && 'other',
  ].filter(Boolean);
  return `other(len ${id.length}: ${classes.join('+')})`;
}

/** `a ×3, b ×1`: the most frequent first, at most `max` entries. */
export function formatHistogram(values: Iterable<string>, max = 6): string {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  if (counts.size === 0) return 'none';
  const sorted = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const shown = sorted.slice(0, max).map(([value, n]) => `${value} ×${n}`);
  if (sorted.length > max) shown.push(`+${sorted.length - max} more`);
  return shown.join(', ');
}
