import { afterEach, describe, expect, it } from 'vitest';

import { PDF_PRINT_STYLES_ID, fitPrintMath, injectPDFPrintStyles } from '../pdfPrintStyles';

describe('PDF math layout', () => {
  afterEach(() => {
    document.getElementById(PDF_PRINT_STYLES_ID)?.remove();
    document.body.replaceChildren();
  });

  it('allows line breaks between math bases and within long prose', () => {
    injectPDFPrintStyles();
    const styleText = document.getElementById(PDF_PRINT_STYLES_ID)?.textContent ?? '';
    expect(styleText).toMatch(
      /\.gv-print-turn-text \.katex-html\s*\{[^}]*white-space: normal !important;/,
    );
    expect(styleText).toMatch(/\.gv-print-turn-text\s*\{[^}]*overflow-wrap: anywhere;/);
  });

  it('fits the widest indivisible base without shrinking an equation that can wrap', () => {
    const container = document.createElement('div');
    const turn = document.createElement('div');
    turn.className = 'gv-print-turn-text';
    turn.style.fontSize = '16px';
    Object.defineProperty(turn, 'clientWidth', { value: 619 });
    container.append(turn);
    document.body.append(container);
    const formula = (...widths: number[]) => {
      const math = turn.appendChild(document.createElement('span'));
      math.className = 'katex';
      const html = math.appendChild(document.createElement('span'));
      html.className = 'katex-html';
      for (const width of widths) {
        const base = html.appendChild(document.createElement('span'));
        base.className = 'base';
        base.getBoundingClientRect = () => new DOMRect(0, 0, width, 20);
      }
      return math;
    };
    const wrapped = formula(500, 400);
    const wide = formula(1200, 800);
    fitPrintMath(container);
    expect(wrapped.style.getPropertyValue('--gv-print-math-scale')).toBe('');
    expect(wide.style.getPropertyValue('--gv-print-math-scale')).toBe('0.5');
  });
});
