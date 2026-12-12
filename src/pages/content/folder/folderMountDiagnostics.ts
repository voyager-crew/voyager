/**
 * The site check's evidence for where the Gemini folders mount (#1113). The
 * rebuilt sidebar cannot be reproduced here, so each check reports what the
 * derived mount saw: its verdict, the rows, where their ids come from and the
 * ids' shapes, and the rows' ancestry up to the sidenav without classes.
 * Counts, closed words and shapes only: no title, text, id value or URL.
 */
import {
  type DiagnosticRow,
  describeIdShape,
  formatHistogram,
  registerSiteCheckDiagnostics,
} from '@/core/services/siteCheckDiagnostics';
import { buildSkeleton, describeElement } from '@/features/plugins/verbs/siteCheck/skeleton';

import type { FolderMountStatus } from './FolderSidebarRuntime';
import { readDerivedSidebarMount } from './derivedSidebarMount';
import {
  matchIdSegmentInHref,
  normalizeConversationHex,
  readConversationIdAttribute,
} from './nativeConversationIds';

export const FOLDER_DIAGNOSTICS_NAME = 'gemini-folders';
const JSLOG_ID = /[",[]c_[a-f0-9]+[",\]]|c_[a-f0-9]+/;
const LINK = 'a[href]';
const HEADING = 'h1, h2, h3, h4, h5, h6, [role="heading"]';
/** Rows read for sources and shapes; a long history adds nothing past this. */
const MAX_ROWS = 200;
const CHAIN_LEVELS = 14;
const SIBLINGS_PER_LEVEL = 3;
const ROW_SKELETON = { depth: 4, nodes: 12, children: 3, classes: 0, data: 6 } as const;

export interface FolderDiagnosticsSource {
  status: () => FolderMountStatus;
  /** The user chose the floating panel; no sidebar place was looked for. */
  floatingChosen: () => boolean;
}

type IdSource = 'jslog' | 'data-conversation-id' | 'href' | 'none';

function rowIdSource(row: HTMLElement): IdSource {
  if (JSLOG_ID.test(row.getAttribute('jslog') ?? '')) return 'jslog';
  if (normalizeConversationHex(readConversationIdAttribute(row))) return 'data-conversation-id';
  const href = row.matches(LINK) ? row : row.querySelector(LINK);
  const segment = href ? matchIdSegmentInHref(href.getAttribute('href') ?? '') : null;
  return segment ? 'href' : 'none';
}

function hrefForm(row: HTMLElement): string {
  const link = row.matches(LINK) ? row : row.querySelector(LINK);
  if (!link) return 'no link';
  const href = link.getAttribute('href') ?? '';
  if (/\/app\/[^/?#]+/.test(href)) return 'app id';
  if (/\/gem\/[^/]+\/[^/?#]+/.test(href)) return 'gem id';
  return 'other';
}

/** The first row's ancestors up to the sidenav, outermost first, each with a few siblings. */
function chainStructure(row: HTMLElement, top: HTMLElement | null): string[] {
  const chain: Element[] = [];
  for (let node: Element | null = row; node && chain.length < CHAIN_LEVELS;) {
    chain.unshift(node);
    if (node === top) break;
    node = node.parentElement;
  }
  const lines: string[] = [];
  chain.forEach((node, depth) => {
    const indent = '  '.repeat(depth);
    const siblings = node.parentElement
      ? Array.from(node.parentElement.children).filter((child) => child !== node)
      : [];
    lines.push(`${indent}${describeElement(node, { withoutClasses: true })}`);
    for (const sibling of siblings.slice(0, SIBLINGS_PER_LEVEL)) {
      const kids = sibling.children.length;
      lines.push(
        `${indent}+ ${describeElement(sibling, { withoutClasses: true })}${kids ? ` (${kids} children)` : ''}`,
      );
    }
    if (siblings.length > SIBLINGS_PER_LEVEL) {
      lines.push(`${indent}+ … ${siblings.length - SIBLINGS_PER_LEVEL} more siblings`);
    }
  });
  return lines;
}

function headingsAbove(list: HTMLElement | null, sidenav: HTMLElement | null): number | null {
  if (!list || !sidenav) return null;
  return Array.from(sidenav.querySelectorAll(HEADING)).filter(
    (heading) =>
      !list.contains(heading) &&
      (heading.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
  ).length;
}

/** One report of the folders' place and the rows it was derived from. */
export function snapshotFolderMount(source: FolderDiagnosticsSource, doc: Document = document) {
  const status = source.status();
  const read = readDerivedSidebarMount(doc);
  const inline = status === 'inline-overflow' || status === 'inline-derived';
  const reason = inline
    ? null
    : source.floatingChosen()
      ? 'floating-chosen'
      : read.reason === 'overflow-present'
        ? 'overflow-anchor-missing'
        : (read.reason ?? (status === 'floating' ? 'derived-mount-pending' : 'not-mounted'));
  const rows = read.rows.slice(0, MAX_ROWS);
  const attributeShapes: string[] = [];
  const hrefShapes: string[] = [];
  for (const row of rows) {
    const attribute = readConversationIdAttribute(row);
    if (attribute !== null) attributeShapes.push(describeIdShape(attribute));
    const link = row.matches(LINK) ? row : row.querySelector(LINK);
    const segment = link ? matchIdSegmentInHref(link.getAttribute('href') ?? '') : null;
    if (segment !== null) hrefShapes.push(describeIdShape(segment));
  }
  const inSidenav = read.sidenav ? read.rows.filter((row) => read.sidenav!.contains(row)) : [];
  const result: DiagnosticRow[] = [
    { key: 'mount status', value: status },
    { key: 'not inline because', value: reason },
    { key: 'derived verdict', value: read.reason ?? 'mountable' },
    { key: 'sidenav found', value: read.sidenav !== null },
    { key: 'rows total', value: read.rows.length },
    { key: 'rows visible', value: read.visibleRows.length },
    { key: 'rows in sidenav', value: inSidenav.length },
    { key: 'row id sources', value: formatHistogram(rows.map(rowIdSource)) },
    { key: 'data-conversation-id shapes', value: formatHistogram(attributeShapes) },
    { key: 'href id shapes', value: formatHistogram(hrefShapes) },
    { key: 'href forms', value: formatHistogram(rows.map(hrefForm)) },
    { key: 'rows with jslog', value: rows.filter((row) => row.hasAttribute('jslog')).length },
    { key: 'list children', value: read.list ? read.list.children.length : null },
    { key: 'headings above list', value: headingsAbove(read.list, read.sidenav) },
  ];
  const first = inSidenav[0] ?? read.rows[0];
  if (!first) return { rows: result };
  const rowSkeleton = buildSkeleton(first, () => true, ROW_SKELETON);
  return {
    rows: result,
    structure: [...chainStructure(first, read.sidenav), '-- first row --', ...rowSkeleton.lines],
    structureTruncated: rowSkeleton.truncated,
  };
}

/** Register the provider while the folders run; returns its removal. */
export function startFolderMountDiagnostics(source: FolderDiagnosticsSource): () => void {
  return registerSiteCheckDiagnostics(FOLDER_DIAGNOSTICS_NAME, () => {
    const snapshot = snapshotFolderMount(source);
    return source.status() === 'floating' && !source.floatingChosen()
      ? { ...snapshot, warning: 'sidebar-fallback' }
      : snapshot;
  });
}
