import { afterEach, describe, expect, it } from 'vitest';

import {
  DEEP_RESEARCH_PRINT_STYLES_ID,
  injectDeepResearchPrintStyles,
} from '../deepResearchPrintStyles';
import { buildConversationImageStyles, buildDocumentImageStyles } from '../imageExportStyles';
import { PDF_PRINT_STYLES_ID, injectPDFPrintStyles } from '../pdfPrintStyles';

function injectedStyles(inject: () => void, id: string): string {
  inject();
  return document.getElementById(id)?.textContent ?? '';
}

describe('export text wrapping', () => {
  afterEach(() => {
    document.head.innerHTML = '';
  });

  it.each([
    {
      format: 'conversation PDF',
      title: '.gv-print-cover-title',
      content: '.gv-print-turn-text',
      css: () => injectedStyles(injectPDFPrintStyles, PDF_PRINT_STYLES_ID),
    },
    {
      format: 'Deep Research PDF',
      title: '.gv-dr-print-cover-title',
      content: '.gv-dr-print-report',
      css: () => injectedStyles(injectDeepResearchPrintStyles, DEEP_RESEARCH_PRINT_STYLES_ID),
    },
    {
      format: 'conversation image',
      title: '.gv-image-export-title',
      content: '.gv-image-export-content',
      css: buildConversationImageStyles,
    },
    {
      format: 'document image',
      title: '.gv-image-export-title',
      content: '.gv-image-export-report-content',
      css: buildDocumentImageStyles,
    },
  ])('balances titles and avoids stray last words in a $format', ({ title, content, css }) => {
    const styles = css();
    const titleRule = styles.slice(styles.indexOf(`${title},`)).split('}')[0];
    expect(titleRule).toContain(`${content} :is(h1, h2, h3, h4, h5, h6)`);
    expect(titleRule).toContain('text-wrap-style: balance;');
    expect(titleRule).toContain('word-break: keep-all;');
    expect(titleRule).toContain('overflow-wrap: anywhere;');

    const textRule = styles.slice(styles.indexOf(`${content} :is(p, li`)).split('}')[0];
    expect(textRule).toContain('text-wrap-style: pretty;');
    // The shorthand would let text that must stay on one line wrap.
    expect(styles).not.toMatch(/text-wrap:/);
  });
});
