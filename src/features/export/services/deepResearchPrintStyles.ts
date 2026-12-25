import { buildKatexExportStyles } from './katexExportStyles';
import { buildMermaidExportStyles } from './mermaidExportStyles';
import { buildTextWrapExportStyles } from './textWrapExportStyles';

export const DEEP_RESEARCH_PRINT_STYLES_ID = 'gv-deep-research-pdf-print-styles';
export const DEEP_RESEARCH_PRINT_CONTAINER_ID = 'gv-deep-research-pdf-print-container';
export const DEEP_RESEARCH_PRINT_BODY_CLASS = 'gv-deep-research-pdf-printing';
export const DEEP_RESEARCH_PRINT_SAFARI_BODY_CLASS = 'gv-deep-research-pdf-safari-printing';

export function injectDeepResearchPrintStyles(fontSize?: number): void {
  if (document.getElementById(DEEP_RESEARCH_PRINT_STYLES_ID)) return;

  const basePt = fontSize ?? 11;
  const coverTitlePt = Math.round(basePt * (36 / 11));
  const metaPt = Math.max(basePt + 1, 10);
  const codePt = Math.max(basePt - 2, 8);
  const footerPt = Math.max(basePt - 2, 8);

  const style = document.createElement('style');
  style.id = DEEP_RESEARCH_PRINT_STYLES_ID;
  style.textContent = `
    .gv-deep-research-print-only {
      display: none;
    }

    @media print {
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} > *:not(#${DEEP_RESEARCH_PRINT_CONTAINER_ID}) {
        display: none !important;
        visibility: hidden !important;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} {
        display: block !important;
        visibility: visible !important;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID},
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} * {
        visibility: visible !important;
      }

      html,
      body {
        background: #fff !important;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} {
        background: #fff !important;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} * {
        display: revert !important;
      }

      ${buildKatexExportStyles(`body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID}`, true)}

      /* Preserve KaTeX layout primitives after the global display override above.
         Without these, sub/sup scripts (e.g. x_1) may become misaligned in PDF print. */
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex-display,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex-display > .katex,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex-display > .katex > .katex-html {
        display: block !important;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .base,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .strut,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .vlist > span > span,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .mspace,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .mfrac .frac-line,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .rule,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .hline,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .hdashline,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .overline .overline-line,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .underline .underline-line,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .nulldelimiter,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .clap > .fix,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .llap > .fix,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .rlap > .fix,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .mtable .vertical-separator,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .mtable .arraycolsep,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .cd-vert-arrow,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .cd-label-left,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .cd-label-right {
        display: inline-block !important;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .vlist-t {
        display: inline-table !important;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .vlist-r {
        display: table-row !important;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .vlist,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .vlist-s {
        display: table-cell !important;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .vlist > span,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .katex-html > .newline,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .overlay,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex svg,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .stretchy {
        display: block !important;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .vbox,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .hbox,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .katex .thinbox {
        display: inline-flex !important;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} .gv-dr-print-report .katex {
        line-height: 1.2 !important;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} #${DEEP_RESEARCH_PRINT_CONTAINER_ID} {
        font-family: Georgia, 'Times New Roman', serif;
        color: #000;
        background: #fff;
      }

      @page {
        margin: 2cm;
        size: A4;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-cover-page {
        min-height: calc(297mm - 4cm);
        position: relative;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        page-break-after: always;
        margin: 0;
        padding: 0;
        border: none;
        text-align: center;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-cover-content {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 80%;
        max-width: 80%;
        box-sizing: border-box;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-cover-title {
        font-size: ${coverTitlePt}pt;
        font-weight: 800;
        letter-spacing: -0.02em;
        margin: 0 0 1.5em 0;
        color: oklch(0.7227 0.1920 149.5793);
        line-height: 1.2;
        word-wrap: break-word;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-meta {
        font-size: ${metaPt}pt;
        color: #666;
        line-height: 2;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-meta p {
        margin: 0.3em 0;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-meta a {
        color: #666;
        text-decoration: none;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-meta a:after {
        content: none !important;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-content {
        margin: 2em 0;
        line-height: 1.65;
        font-size: ${basePt}pt;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-report p {
        margin: 0.5em 0;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-report img {
        max-width: 100%;
        height: auto;
        display: block;
        margin: 0.75em 0;
        page-break-inside: avoid;
      }

      ${buildMermaidExportStyles(`body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-report`, {
        containerMaxWidth: true,
        avoidContainerBreak: true,
        diagramSelector: '> img',
        diagramMargin: '0.75em auto',
        avoidDiagramBreak: true,
        preservePrintBackground: true,
        diagramMaxHeight: '160mm',
      })}

      ${buildTextWrapExportStyles(
        `body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-cover-title`,
        `body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-report`,
      )}

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-report pre,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-report code {
        font-family: 'Courier New', monospace;
        font-size: ${codePt}pt;
        background: #f5f5f5;
        border-radius: 3px;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-report pre {
        padding: 0.75em;
        border-left: 3px solid #d1d5db;
        overflow-x: auto;
        white-space: pre-wrap;
        word-wrap: break-word;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-report .math-inline,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-report .math-block,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-report [data-math] {
        page-break-inside: avoid;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-footer {
        margin-top: 2em;
        padding-top: 1em;
        border-top: 1px solid #ccc;
        font-size: ${footerPt}pt;
        color: #666;
        text-align: center;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-footer p {
        margin: 0.25em 0;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-report sources-carousel-inline,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-report source-inline-chips,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-report source-inline-chip,
      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-report .source-inline-chip-container {
        display: none !important;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-report a {
        color: #2563eb;
        text-decoration: none;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS} .gv-dr-print-report a[href]:after {
        content: " (" attr(href) ")";
        font-size: 9pt;
        color: #666;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS}.${DEEP_RESEARCH_PRINT_SAFARI_BODY_CLASS} .gv-dr-print-cover-page {
        min-height: auto !important;
        position: static !important;
        display: block !important;
        padding: 0 0 1.25em 0 !important;
        border-bottom: 1px solid #e5e7eb !important;
        text-align: left !important;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS}.${DEEP_RESEARCH_PRINT_SAFARI_BODY_CLASS} .gv-dr-print-cover-content {
        position: static !important;
        top: auto !important;
        left: auto !important;
        transform: none !important;
        width: 100% !important;
        max-width: 100% !important;
      }

      body.${DEEP_RESEARCH_PRINT_BODY_CLASS}.${DEEP_RESEARCH_PRINT_SAFARI_BODY_CLASS} .gv-dr-print-content {
        break-before: auto !important;
        page-break-before: auto !important;
      }
    }
  `;

  document.head.appendChild(style);
}
