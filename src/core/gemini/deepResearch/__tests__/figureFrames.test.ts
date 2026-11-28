import { afterEach, describe, expect, it } from 'vitest';

import {
  hasSandboxedFigures,
  readSandboxedFigures,
  requestFigureHtml,
} from '@/pages/content/deepResearch/figureFrames';
import { installFigureResponder, restoreFigureMessaging } from '@/tests/figureFrameHarness';

const CHART = '<!DOCTYPE html><html><body><canvas></canvas><script>draw()</script></body></html>';

/** A figure whose sandbox frame runs the responder, as the background injects it. */
function sandboxedFigure(fill: (frameDocument: Document) => void): HTMLElement {
  const figure = document.createElement('web-preview');
  const frame = document.createElement('iframe');
  figure.append(frame);
  document.body.append(figure);
  installFigureResponder(frame, fill);
  return figure;
}

afterEach(() => {
  restoreFigureMessaging();
  document.body.replaceChildren();
});

describe('reading a figure Gemini draws in its sandbox', () => {
  it('answers with the HTML Gemini wrote into a nested frame', async () => {
    const figure = sandboxedFigure((frameDocument) => {
      const inner = frameDocument.createElement('iframe');
      inner.setAttribute('srcdoc', CHART);
      frameDocument.body.append(inner);
    });

    expect(await requestFigureHtml(figure.querySelector('iframe')!)).toBe(CHART);
  });

  it('answers with a snapshot without scripts when only the drawn page is left', async () => {
    const figure = sandboxedFigure((frameDocument) => {
      frameDocument.body.innerHTML = '<h2>Revenue by year</h2><script>draw()</script>';
    });

    const html = await requestFigureHtml(figure.querySelector('iframe')!);

    expect(html).toContain('<h2>Revenue by year</h2>');
    expect(html).not.toContain('<script');
  });

  it('answers with the figure drawn into a nested frame it can read', async () => {
    const figure = sandboxedFigure((frameDocument) => {
      const inner = frameDocument.createElement('iframe');
      frameDocument.body.append(inner);
      inner.contentDocument!.body.innerHTML = '<h2>Token cost</h2><script>plot()</script>';
    });

    const html = await requestFigureHtml(figure.querySelector('iframe')!);

    expect(html).toContain('<h2>Token cost</h2>');
    expect(html).not.toContain('<script');
  });

  it('reads only the figures the page cannot read itself', async () => {
    const sandboxed = sandboxedFigure((frameDocument) => {
      frameDocument.body.innerHTML = '<p>Sandboxed figure</p>';
    });
    const inPage = document.createElement('web-preview');
    inPage.innerHTML = `<iframe srcdoc="${CHART.replace(/"/g, '&quot;')}"></iframe>`;
    document.body.append(inPage);

    expect(hasSandboxedFigures([inPage])).toBe(false);
    expect(hasSandboxedFigures([inPage, sandboxed])).toBe(true);
    const read = await readSandboxedFigures([inPage, sandboxed]);
    expect([...read.keys()]).toEqual([sandboxed]);
    expect(read.get(sandboxed)).toContain('Sandboxed figure');
  });

  it('gives up on a frame without a responder', async () => {
    const figure = document.createElement('web-preview');
    figure.append(document.createElement('iframe'));
    document.body.append(figure);

    expect(await requestFigureHtml(figure.querySelector('iframe')!, 50)).toBeNull();
  });
});
