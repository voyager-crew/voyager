/**
 * Answers a report page's requests for the figure in this frame. Runs in Gemini's
 * figure sandbox (`*.scf.usercontent.goog`) through `figureFrameResponderEntry.ts`,
 * which the background registers in every sandbox frame at document_start once the
 * user grants the sandbox, including the
 * `blob:` document the sandbox navigates its frame to; the background runs it
 * again at export, for a page whose listeners `document.write` dropped. It
 * imports and exports nothing else, so the entry builds as one self-contained
 * script, and tests run it from its source text in a frame's own realm.
 *
 * Gemini's sandbox page (`shim.html?origin=<Gemini>`) takes the figure as a
 * message `{ body, mimeType }` from that origin, then writes it over itself or
 * navigates to it as a `blob:` document, which keeps nothing of this one. So the
 * responder hands the HTML it sees delivered to the report page at once
 * (`FIGURE_SOURCE`), and keeps it to answer with. In the report page's own top
 * frame the same script keeps those hand-offs from document_start, before any
 * figure can arrive, under `__gvDeliveredFigures` in Voyager's content-script
 * world (`DELIVERED_FIGURES_KEY`), keyed by the frame's window.
 *
 * Otherwise the figure's HTML, best first:
 * 1. a child frame's `srcdoc`, or the child's `blob:` document fetched again from
 *    here, where it was made: the figure as Gemini wrote it, scripts and all;
 * 2. this document fetched again, when it is a `blob:` document;
 * 3. what a child frame's own responder answers, or a snapshot of a child this
 *    document may read (the figure one level deeper);
 * 4. a static snapshot of this document: canvases become images, scripts go.
 * An empty `html` answer means the figure could not be read.
 */
export function installFigureFrameResponder(): void {
  const REQUEST = 'gv-figure-html-request';
  const RESPONSE = 'gv-figure-html-response';
  const SOURCE = 'gv-figure-source';
  const SANDBOX = '.scf.usercontent.goog';
  // Shorter than the page's wait, so a silent child still leaves time to answer.
  const FORWARD_TIMEOUT_MS = 1500;
  // What the sandbox adds around a figure: its transport scripts and CSP.
  const SANDBOX_JUNK =
    'script[data-sandbox-injected], [data-sandbox-injected], meta[http-equiv="Content-Security-Policy" i]';
  type Answer = { html: string; kind: 'source' | 'snapshot' };
  type ResponderWindow = Window & {
    __gvFigureResponder?: (event: MessageEvent) => void;
    __gvFigureSource?: string;
    __gvDeliveredFigures?: WeakMap<object, string>;
  };
  const frame = window as ResponderWindow;

  if (window.top === window) {
    if (frame.__gvDeliveredFigures) return;
    const kept = new WeakMap<object, string>();
    frame.__gvDeliveredFigures = kept;
    window.addEventListener('message', (event) => {
      const data = event.data as { type?: unknown; html?: unknown };
      if (data?.type !== SOURCE || typeof data.html !== 'string' || !data.html.trim()) return;
      // A sandbox page, opaque when its frame is sandboxed.
      const fromSandbox =
        event.origin === 'null' || /^https:\/\/[^/]+\.scf\.usercontent\.goog$/.test(event.origin);
      if (event.source && fromSandbox) kept.set(event.source, data.html);
    });
    return;
  }
  // Only the sandbox and the documents it makes (srcdoc, blob:, about:blank).
  const inSandbox =
    location.hostname.endsWith(SANDBOX) ||
    self.origin.endsWith(SANDBOX) ||
    location.protocol === 'about:' ||
    location.protocol === 'blob:';
  if (!inSandbox) return;
  // `document.open` drops this window's listeners; a rerun swaps in a fresh one, never a second.
  if (frame.__gvFigureResponder) window.removeEventListener('message', frame.__gvFigureResponder);
  // The page the sandbox takes its figure from; `history.replaceState` drops it once drawn.
  const deliverer = location.hostname.endsWith(SANDBOX)
    ? new URLSearchParams(location.search).get('origin')
    : null;

  const serialize = (doc: Document, node: Element = doc.documentElement): string =>
    `${doc.doctype ? `<!DOCTYPE ${doc.doctype.name}>` : '<!DOCTYPE html>'}\n${node.outerHTML}`;

  const clean = (html: string): string => {
    if (!/data-sandbox-injected|Content-Security-Policy/i.test(html)) return html;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll(SANDBOX_JUNK).forEach((node) => node.remove());
    return serialize(doc);
  };

  const fetchHtml = async (url: string): Promise<string | null> => {
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      const text = await response.text();
      return /<(html|body|head|script|div|svg|canvas)\b/i.test(text) ? clean(text) : null;
    } catch {
      // Revoked, or made by another origin.
      return null;
    }
  };

  const textOf = (doc: Document): string =>
    (doc.body?.innerText ?? doc.body?.textContent ?? '').trim();

  /** A drawn document as static HTML; null when it shows nothing yet. */
  const snapshot = (doc: Document): string | null => {
    const shown =
      textOf(doc).length > 0 ||
      Array.from(doc.querySelectorAll('canvas, svg, img, video, picture')).some((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 10 && rect.height > 10;
      });
    if (!shown) return null;
    const live = Array.from(doc.querySelectorAll('canvas'));
    const clone = doc.documentElement.cloneNode(true) as HTMLElement;
    // A cloned canvas is blank: take each picture from the live canvas in the same place.
    Array.from(clone.querySelectorAll('canvas')).forEach((canvas, index) => {
      const source = live[index];
      if (!source) return;
      try {
        const image = doc.createElement('img');
        image.src = source.toDataURL('image/png');
        image.width = source.width;
        image.height = source.height;
        const style = source.getAttribute('style');
        if (style) image.setAttribute('style', style);
        if (source.className) image.className = source.className;
        const rect = source.getBoundingClientRect();
        if (!image.style.width) image.style.width = `${rect.width}px`;
        if (!image.style.height) image.style.height = `${rect.height}px`;
        canvas.replaceWith(image);
      } catch {
        // A canvas tainted by another origin stays as it is.
      }
    });
    // Run again over the drawn DOM, the scripts would draw the figure a second time.
    clone.querySelectorAll('script, noscript').forEach((node) => node.remove());
    clone.querySelectorAll(SANDBOX_JUNK).forEach((node) => node.remove());
    return serialize(doc, clone);
  };

  /** A child this document may read itself (same origin, e.g. written with `document.write`). */
  const childSnapshot = (child: HTMLIFrameElement): Answer | null => {
    try {
      const doc = child.contentDocument;
      const html = doc?.documentElement ? snapshot(doc) : null;
      return html ? { html, kind: 'snapshot' } : null;
    } catch {
      // Another origin: only its own responder can answer.
      return null;
    }
  };

  const askChild = (child: HTMLIFrameElement, id: string): Promise<Answer | null> => {
    const target = child.contentWindow;
    if (!target) return Promise.resolve(null);
    return new Promise((resolve) => {
      let timer = 0;
      const onMessage = (event: MessageEvent) => {
        const data = event.data as { type?: unknown; id?: unknown; html?: unknown; kind?: unknown };
        if (event.source !== target || data?.type !== RESPONSE || data.id !== id) return;
        const html = typeof data.html === 'string' ? data.html : '';
        finish(html.trim() ? { html, kind: data.kind === 'source' ? 'source' : 'snapshot' } : null);
      };
      const finish = (found: Answer | null) => {
        window.clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        resolve(found);
      };
      timer = window.setTimeout(() => finish(null), FORWARD_TIMEOUT_MS);
      window.addEventListener('message', onMessage);
      target.postMessage({ type: REQUEST, id }, '*');
    });
  };

  /** Gemini's own document beats a snapshot; between equals, the longer one. */
  const best = (answers: Array<Answer | null>): Answer | null =>
    answers
      .filter((found): found is Answer => found !== null)
      .sort((a, b) =>
        a.kind === b.kind ? b.html.length - a.html.length : a.kind === 'source' ? -1 : 1,
      )[0] ?? null;

  const answer = async (id: string): Promise<Answer | null> => {
    if (frame.__gvFigureSource) return { html: frame.__gvFigureSource, kind: 'source' };
    const children = Array.from(document.querySelectorAll('iframe'));
    const written = best(
      await Promise.all(
        children.map(async (child): Promise<Answer | null> => {
          const srcdoc = child.getAttribute('srcdoc');
          if (srcdoc?.trim()) return { html: clean(srcdoc), kind: 'source' };
          const src = child.getAttribute('src') ?? '';
          const html = src.startsWith('blob:') ? await fetchHtml(src) : null;
          return html ? { html, kind: 'source' } : null;
        }),
      ),
    );
    if (written) return written;
    if (location.protocol === 'blob:') {
      const html = await fetchHtml(location.href);
      if (html) return { html, kind: 'source' };
    }
    const nested = best([
      ...(await Promise.all(children.map((child) => askChild(child, id)))),
      ...children.map(childSnapshot),
    ]);
    if (nested?.kind === 'source') return nested;
    const own = snapshot(document);
    // A shell around a child frame has next to no text of its own: the child is the figure.
    if (nested && (!own || textOf(document).length < 20)) return nested;
    return own ? { html: own, kind: 'snapshot' } : nested;
  };

  /** The HTML document in Gemini's delivery to its sandbox page, if that is one. */
  const delivered = (data: unknown): string | null => {
    const { body, mimeType } = (data ?? {}) as { body?: unknown; mimeType?: unknown };
    if (typeof mimeType !== 'string' || !mimeType.startsWith('text/html')) return null;
    if (typeof body === 'string') return body;
    // Tested by tag: a body cloned into this content script's world is no `instanceof` match.
    if (Object.prototype.toString.call(body) === '[object ArrayBuffer]') {
      return new TextDecoder().decode(body as ArrayBuffer);
    }
    return null;
  };

  const onMessage = (event: MessageEvent) => {
    const data = event.data as { type?: unknown; id?: unknown };
    if (deliverer && event.origin === deliverer) {
      const html = delivered(data);
      if (html?.trim()) {
        frame.__gvFigureSource = clean(html);
        // Only the page that delivered it may read it back.
        window.parent.postMessage({ type: SOURCE, html: frame.__gvFigureSource }, deliverer);
        return;
      }
    }
    if (data?.type !== REQUEST || typeof data.id !== 'string' || event.source !== window.parent) {
      return;
    }
    const id = data.id;
    void answer(id).then((found) => {
      // The parent may be an opaque sandbox document, so no target origin can be named.
      window.parent.postMessage(
        { type: RESPONSE, id, html: found?.html ?? '', kind: found?.kind ?? 'none' },
        '*',
      );
    });
  };
  frame.__gvFigureResponder = onMessage;
  window.addEventListener('message', onMessage);
}
