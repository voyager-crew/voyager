import { buildKatexExportStyles } from './katexExportStyles';
import { buildListExportStyles } from './listExportStyles';
import { buildMermaidExportStyles } from './mermaidExportStyles';
import { buildTextWrapExportStyles } from './textWrapExportStyles';

// Long workspace URLs would otherwise widen the metadata grid beyond the PNG.
const LINK_STYLES = `
      .gv-image-export-doc a {
        color: #2563eb !important;
        overflow-wrap: anywhere;
      }`;

/** Styles for a conversation image, sized in pixels from `fontSize`. */
export function buildConversationImageStyles(fontSize?: number): string {
  const basePx = fontSize ?? 20;
  const titlePx = Math.round(basePx * 2.5);
  const metaPx = Math.max(basePx - 2, 10);
  const headerPx = Math.round(basePx * 1.2);
  const codePx = Math.max(basePx - 2, 10);
  const footerPx = Math.max(basePx - 4, 10);

  return `
      .gv-image-export-doc {
        font-family: Georgia, 'Times New Roman', serif;
        font-size: ${basePx}px;
        line-height: 1.9;
        padding: 26px;
      }

      .gv-image-export-header {
        margin-bottom: 18px;
        padding-bottom: 14px;
        border-bottom: 1px solid rgba(0,0,0,0.12);
      }

      .gv-image-export-title {
        margin: 0;
        font-size: ${titlePx}px;
        line-height: 1.2;
        color: #111827;
        word-break: break-word;
      }

      .gv-image-export-meta {
        margin-top: 10px;
        color: #6b7280;
        font-size: ${metaPx}px;
        display: grid;
        gap: 8px;
      }

      ${LINK_STYLES}

      .gv-image-export-turn {
        margin: 24px 0;
        padding: 20px 0;
        border-bottom: 1px solid rgba(0,0,0,0.08);
      }

      .gv-image-export-turn-header {
        font-weight: 700;
        font-size: ${headerPx}px;
        color: #374151;
        margin-bottom: 14px;
      }

      .gv-image-export-block {
        margin: 16px 0;
      }

      .gv-image-export-label {
        font-weight: 700;
        font-size: ${basePx}px;
        margin-bottom: 10px;
        color: #111827;
      }

      .gv-image-export-content {
        font-size: ${basePx}px;
        padding-left: 16px;
        border-left: 3px solid rgba(0,0,0,0.10);
      }

      .gv-image-export-content img {
        max-width: 100%;
        height: auto;
        display: block;
        margin: 12px 0;
      }

      .gv-image-export-content figure.gv-export-figure {
        margin: 12px 0;
      }

      .gv-image-export-content figure.gv-export-figure figcaption {
        margin-top: 6px;
        font-size: 0.85em;
        color: #6b7280;
      }

      ${buildMermaidExportStyles('.gv-image-export-content', {
        containerMargin: '20px auto',
        diagramSelector: '> img',
      })}

      ${buildListExportStyles('.gv-image-export-content', true)}

      ${buildTextWrapExportStyles('.gv-image-export-title', '.gv-image-export-content')}

      .gv-image-export-content .gv-export-attachment {
        display: flex;
        align-items: center;
        gap: 10px;
        width: fit-content;
        max-width: 100%;
        margin: 12px 0;
        padding: 10px 14px;
        border: 1px solid rgba(0,0,0,0.14);
        border-radius: 8px;
        background: rgba(0,0,0,0.025);
      }

      .gv-image-export-content .gv-export-attachment-icon {
        flex: none;
      }

      .gv-image-export-content .gv-export-attachment-name {
        overflow-wrap: anywhere;
      }

      .gv-image-export-content pre {
        background: rgba(0,0,0,0.05);
        padding: 14px 16px;
        border-radius: 8px;
        overflow-x: auto;
        white-space: pre-wrap;
        word-break: break-word;
        font-size: ${codePx}px;
        line-height: 1.8;
      }

      .gv-image-export-footer {
        margin-top: 24px;
        padding-top: 14px;
        border-top: 1px solid rgba(0,0,0,0.12);
        color: #6b7280;
        font-size: ${footerPx}px;
        display: grid;
        gap: 8px;
      }

      ${buildKatexExportStyles('.gv-image-export-doc')}
    `;
}

/** Styles for a document image, sized in em from the container's font size. */
export function buildDocumentImageStyles(): string {
  return `
      .gv-image-export-doc {
        font-family: Georgia, 'Times New Roman', serif;
        font-size: 1em;
        line-height: 1.9;
        padding: 1.3em;
      }

      .gv-image-export-header {
        margin-bottom: 0.9em;
        padding-bottom: 0.7em;
        border-bottom: 1px solid rgba(0,0,0,0.12);
      }

      .gv-image-export-title {
        margin: 0;
        font-size: 2.5em;
        line-height: 1.2;
        color: #111827;
        word-break: break-word;
      }

      .gv-image-export-meta {
        margin-top: 0.5em;
        color: #6b7280;
        font-size: 0.9em;
        display: grid;
        gap: 0.4em;
      }

      ${LINK_STYLES}

      .gv-image-export-report-content {
        margin: 0.9em 0 1.2em;
        color: #1a1a1a;
        font-size: 1em;
      }

      .gv-image-export-report-content p {
        margin: 0.6em 0;
      }

      .gv-image-export-report-content img {
        max-width: 100%;
        height: auto;
        display: block;
        margin: 0.6em 0;
      }

      .gv-image-export-report-content figure.gv-export-figure {
        margin: 0.6em 0;
      }

      .gv-image-export-report-content figure.gv-export-figure figcaption {
        margin-top: 0.3em;
        font-size: 0.85em;
        color: #6b7280;
      }

      ${buildMermaidExportStyles('.gv-image-export-report-content', {
        containerMargin: '1em auto',
        diagramSelector: '> img',
      })}

      ${buildListExportStyles('.gv-image-export-report-content', true)}

      ${buildTextWrapExportStyles('.gv-image-export-title', '.gv-image-export-report-content')}

      .gv-image-export-report-content pre {
        background: rgba(0,0,0,0.05);
        padding: 0.7em 0.8em;
        border-radius: 8px;
        overflow-x: auto;
        white-space: pre-wrap;
        word-break: break-word;
        font-size: 0.9em;
        line-height: 1.8;
      }

      .gv-image-export-footer {
        margin-top: 1.2em;
        padding-top: 0.7em;
        border-top: 1px solid rgba(0,0,0,0.12);
        color: #6b7280;
        font-size: 0.8em;
        display: grid;
        gap: 0.4em;
      }

      ${buildKatexExportStyles('.gv-image-export-doc')}
    `;
}
