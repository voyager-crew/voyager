/** Shared by the diagram renderer, message extraction and native visibility checks. */
export const DIAGRAM_HIDDEN_ATTR = 'data-gv-diagram-hidden';

const hiddenSources = new WeakSet<Element>();

/** Only the renderer that hides a native block can preserve its visibility proof. */
export function ownDiagramSource(block: Element): () => void {
  hiddenSources.add(block);
  return () => hiddenSources.delete(block);
}

export function isOwnedDiagramSource(block: Element): boolean {
  return hiddenSources.has(block) && block.hasAttribute(DIAGRAM_HIDDEN_ATTR);
}
