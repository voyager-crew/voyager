import { expect, it } from 'vitest';

import { DIAGRAM_HIDDEN_ATTR, isOwnedDiagramSource } from '@/core/selectors/diagramSource';
import { stripExportArtifacts } from '@/core/utils/messageContent';

import { ownDiagramSource } from './diagramExportRegistry';

it('only trusts an active renderer’s own hidden code block during page reads', () => {
  const block = document.createElement('pre');
  block.setAttribute(DIAGRAM_HIDDEN_ATTR, '');
  expect(isOwnedDiagramSource(block)).toBe(false);
  const release = ownDiagramSource(block);
  expect(isOwnedDiagramSource(block)).toBe(true);

  const clone = document.createElement('div');
  clone.append(block.cloneNode(true));
  const copy = clone.querySelector('pre');
  if (!copy) throw new Error('Missing cloned source');
  expect(isOwnedDiagramSource(copy)).toBe(false);
  stripExportArtifacts(clone);
  expect(copy.hasAttribute(DIAGRAM_HIDDEN_ATTR)).toBe(false);
  expect(isOwnedDiagramSource(block)).toBe(true);
  release();
  expect(isOwnedDiagramSource(block)).toBe(false);
});
