import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MermaidDocumentOutcome } from '@/pages/mermaidRenderer/protocol';

import { renderInIsolatedDocument } from '../isolatedRender';
import { MermaidRenderer } from '../renderer';

vi.mock('../isolatedRender', () => ({ renderInIsolatedDocument: vi.fn() }));

const FIREFOX = 'Mozilla/5.0 (Macintosh; rv:156.0) Gecko/20100101 Firefox/156.0';
const CHROME = 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/150.0.0.0 Safari/537.36';
const CODE = 'flowchart TD\n A --> B';
const drawn: MermaidDocumentOutcome = {
  kind: 'rendered',
  diagram: {
    id: 'mermaid-1',
    svg: '<svg></svg>',
    lightExportSvg: null,
    errorMessage: null,
    theme: 'light',
  },
};

let hidden: boolean;
let renderer: MermaidRenderer;

function show(next: 'hidden' | 'visible'): void {
  hidden = next === 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  hidden = true;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  vi.mocked(renderInIsolatedDocument).mockReset().mockResolvedValue(drawn);
  renderer = new MermaidRenderer(() => 'light');
});

afterEach(() => {
  renderer.dispose();
  vi.restoreAllMocks();
});

describe('Mermaid in a background tab', () => {
  it('waits in Firefox until the tab is shown, then draws once', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(FIREFOX);
    const pending = renderer.render(CODE);
    show('hidden');
    await Promise.resolve();
    expect(renderInIsolatedDocument).not.toHaveBeenCalled();

    show('visible');
    expect((await pending)?.svg).toBe('<svg></svg>');
    show('hidden');
    show('visible');
    expect(renderInIsolatedDocument).toHaveBeenCalledOnce();
  });

  it('ends the wait without drawing when the plugin turns off', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(FIREFOX);
    const pending = renderer.render(CODE);
    renderer.dispose();
    expect(await pending).toBeNull();
    expect(renderInIsolatedDocument).not.toHaveBeenCalled();
  });

  it('keeps drawing in the background where the browser can measure', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(CHROME);
    expect((await renderer.render(CODE))?.svg).toBe('<svg></svg>');
  });
});
