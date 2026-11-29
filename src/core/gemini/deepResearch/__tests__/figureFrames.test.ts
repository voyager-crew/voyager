import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  hasSandboxedFigures,
  readSandboxedFigures,
  requestFigureHtml,
} from '@/pages/content/deepResearch/figureFrames';
import {
  deliverToFrame,
  installFigureKeeper,
  installFigureResponder,
  restoreFigureMessaging,
} from '@/tests/figureFrameHarness';

const CHART = '<!DOCTYPE html><html><body><canvas></canvas><script>draw()</script></body></html>';
const GEMINI = 'https://gemini.google.com';
/** Gemini's sandbox page, named after its figure and told which page delivers it. */
const SHIM_URL = `https://figure-h1.scf.usercontent.goog/gemini-code-immersive/shim.html?origin=${encodeURIComponent(GEMINI)}&cache=1`;

/** A figure whose sandbox frame runs the responder, as the manifest injects it. */
function sandboxedFigure(
  fill: (frameDocument: Document) => void,
  options?: { url?: string },
): HTMLElement {
  const figure = document.createElement('web-preview');
  const frame = document.createElement('iframe');
  figure.append(frame);
  document.body.append(figure);
  installFigureResponder(frame, fill, options);
  return figure;
}

beforeAll(installFigureKeeper);
afterEach(() => {
  restoreFigureMessaging();
  document.body.replaceChildren();
});

describe('keeping the figure Gemini delivers to its sandbox page', () => {
  it('keeps it, scripts and all, after the sandbox has drawn it over its page', async () => {
    const figure = sandboxedFigure(() => {}, { url: SHIM_URL });
    const frame = figure.querySelector('iframe')!;

    deliverToFrame(frame, { body: CHART, mimeType: 'text/html' }, GEMINI);
    // What the sandbox then draws no longer holds the figure's scripts.
    frame.contentDocument!.body.innerHTML = '<p>Drawn chart</p>';

    await vi.waitFor(async () =>
      expect((await readSandboxedFigures([figure], false)).get(figure)).toBe(CHART),
    );
    expect(await requestFigureHtml(frame)).toBe(CHART);
  });

  it('takes no delivery from a page the sandbox does not draw for', async () => {
    const figure = sandboxedFigure(
      (frameDocument) => {
        frameDocument.body.innerHTML = '<p>Drawn chart</p>';
      },
      { url: SHIM_URL },
    );
    const frame = figure.querySelector('iframe')!;

    deliverToFrame(frame, { body: CHART, mimeType: 'text/html' }, 'https://example.com');

    const html = await requestFigureHtml(frame);
    expect(html).toContain('Drawn chart');
    expect(html).not.toContain('<script');
    expect((await readSandboxedFigures([figure], false)).size).toBe(0);
  });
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
