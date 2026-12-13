import { describe, expect, it } from 'vitest';

import { normalizeMermaidCode } from '../source';
import { modelOutputSamples } from './modelOutputSamples';

describe('model-output Mermaid compatibility', () => {
  it.each(modelOutputSamples)('normalizes into syntax accepted by Mermaid', async (code) => {
    const mermaid = (await import('mermaid')).default;
    mermaid.initialize({ startOnLoad: false, securityLevel: 'loose' });

    await expect(mermaid.parse(normalizeMermaidCode(code))).resolves.toBeTruthy();
  });
});
