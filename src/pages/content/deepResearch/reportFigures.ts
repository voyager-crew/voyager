/**
 * Interactive figures in a Deep Research report, kept when the report is saved
 * as Markdown instead of dropping out of it.
 *
 * Gemini draws each figure (`web-preview`) in a sandboxed frame. When the frame
 * carries its document in `srcdoc`, that HTML is the figure, scripts included.
 * A frame loaded from Gemini's sandbox origin is read through the figure
 * responder the manifest runs there (`figureFrames.ts`); a figure still unread
 * leaves a short note where it stood.
 */
import type { ExportContentDialect } from '@/features/export/services/exportContentDialect';
import type { MarkdownArchiveFile } from '@/features/export/types/export';
import packaged from '@/features/plugins/catalog/sites/gemini/selector-data/deep-research-packaged.json';

/** `files`: each figure is an .html file beside the note; `inline`: its HTML is in the note. */
export type ReportFigureMode = 'files' | 'inline';

/** The words written into the note, in the extension's language; `number` counts from 1. */
export interface ReportFigureText {
  /** Link text for a figure saved as its own file. */
  link: (number: number) => string;
  /** The note left where a figure this page cannot read stood. */
  notIncluded: (number: number) => string;
}

export interface ReportFigureOptions {
  mode: ReportFigureMode;
  /** The text-only export is a single .md, so `files` mode leaves every figure out. */
  textOnly: boolean;
  text: ReportFigureText;
  /** HTML read from Gemini's sandbox for figures whose frame does not carry it (`figureFrames.ts`). */
  frameHtml?: ReadonlyMap<Element, string>;
}

export interface ReportFigures {
  /** The Markdown written in place of each figure; an empty string leaves the figure out. */
  readonly markdown: ReadonlyMap<Element, string>;
  /** The files that `markdown` links to. */
  readonly files: readonly MarkdownArchiveFile[];
}

/** The figures of a report, in reading order. */
export function findReportFigures(reportRoot: Element): Element[] {
  return Array.from(reportRoot.querySelectorAll(packaged['deepResearch.figures']));
}

/** The document the figure's frame was given, else what its sandbox answered, else null. */
function readFigureHtml(
  figure: Element,
  frameHtml: ReadonlyMap<Element, string> | undefined,
): string | null {
  const html = figure.querySelector('iframe')?.getAttribute('srcdoc');
  return html?.trim() ? html : (frameHtml?.get(figure) ?? null);
}

/** A fence longer than any backtick run in the HTML, so the HTML cannot close it early. */
function fenceHtml(html: string): string {
  let longestRun = 0;
  for (const run of html.matchAll(/`+/g)) longestRun = Math.max(longestRun, run[0].length);
  const fence = '`'.repeat(Math.max(3, longestRun + 1));
  return `${fence}html\n${html.replace(/\n$/, '')}\n${fence}`;
}

function figureMarkdown(
  html: string | null,
  number: number,
  options: ReportFigureOptions,
  files: MarkdownArchiveFile[],
): string {
  if (options.mode === 'files' && options.textOnly) return '';
  if (html === null) return `*[${options.text.notIncluded(number)}]*`;
  if (options.mode === 'inline') return fenceHtml(html);
  const path = `assets/figure-${String(number).padStart(3, '0')}.html`;
  files.push({ path, content: html });
  return `[${options.text.link(number)}](${path})`;
}

/** Reads every figure once, before the synchronous Markdown walk. */
export function buildReportFigures(
  figures: readonly Element[],
  options: ReportFigureOptions,
): ReportFigures {
  const markdown = new Map<Element, string>();
  const files: MarkdownArchiveFile[] = [];
  figures.forEach((figure, index) => {
    const html = readFigureHtml(figure, options.frameHtml);
    markdown.set(figure, figureMarkdown(html, index + 1, options, files));
  });
  return { markdown, files };
}

/** The dialect, writing each read figure where the walk meets it. */
export function withReportFigures(
  dialect: ExportContentDialect,
  figures: ReportFigures,
): ExportContentDialect {
  return {
    ...dialect,
    extractEmbeddedFrame: (child: Element, _htmlParts: string[], textParts: string[]) => {
      const markdown = figures.markdown.get(child);
      if (markdown === undefined) return false;
      if (markdown) textParts.push(`\n${markdown}\n\n`);
      return true;
    },
  };
}
