import { SCHEME_ATTR } from '@/pages/content/platformTheme/scheme';

import { DIAGRAM_OWNER_ATTR } from './diagramExportRegistry';

interface DiagramHubSubscriber {
  onContent(): void;
  onOwnerFreed(): void;
  onScheme(): void;
}

class SharedDiagramObserverHub {
  private readonly subscribers = new Set<DiagramHubSubscriber>();
  private contentObserver: MutationObserver | null = null;
  private ownerObserver: MutationObserver | null = null;
  private schemeObserver: MutationObserver | null = null;

  constructor(private readonly doc: Document) {}

  subscribe(sub: DiagramHubSubscriber): () => void {
    this.subscribers.add(sub);
    if (this.subscribers.size === 1) this.start();
    return () => {
      this.subscribers.delete(sub);
      if (this.subscribers.size === 0) this.stop();
    };
  }

  private start(): void {
    if (this.doc.body) {
      this.contentObserver = new MutationObserver(() => {
        for (const sub of this.subscribers) sub.onContent();
      });
      this.contentObserver.observe(this.doc.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      this.ownerObserver = new MutationObserver((records) => {
        const freed = records.some(
          ({ target }) => target instanceof Element && !target.hasAttribute(DIAGRAM_OWNER_ATTR),
        );
        if (!freed) return;
        for (const sub of this.subscribers) sub.onOwnerFreed();
      });
      this.ownerObserver.observe(this.doc.body, {
        attributes: true,
        subtree: true,
        attributeFilter: [DIAGRAM_OWNER_ATTR],
      });
    }
    this.schemeObserver = new MutationObserver(() => {
      for (const sub of this.subscribers) sub.onScheme();
    });
    this.schemeObserver.observe(this.doc.documentElement, {
      attributes: true,
      attributeFilter: [SCHEME_ATTR],
    });
  }

  private stop(): void {
    this.contentObserver?.disconnect();
    this.contentObserver = null;
    this.ownerObserver?.disconnect();
    this.ownerObserver = null;
    this.schemeObserver?.disconnect();
    this.schemeObserver = null;
  }
}

const diagramHubs = new WeakMap<Document, SharedDiagramObserverHub>();

export function getSharedDiagramObserverHub(doc: Document): SharedDiagramObserverHub {
  let hub = diagramHubs.get(doc);
  if (!hub) {
    hub = new SharedDiagramObserverHub(doc);
    diagramHubs.set(doc, hub);
  }
  return hub;
}
