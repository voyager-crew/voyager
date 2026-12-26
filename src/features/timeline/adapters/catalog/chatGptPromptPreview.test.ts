import { describe, expect, it } from 'vitest';

import { chatGptPromptPreview } from './chatGptPromptPreview';

const ambient =
  '<in-app-browser-context source="ambient-ui-state">Browser metadata</in-app-browser-context>';

describe('ChatGPT history previews', () => {
  it('shows the request without the selected passage and headings', () => {
    const raw = '# Selected text:\n\n## Selection 1\nExcerpt\n\n## My request:\nExplain it';
    expect(chatGptPromptPreview(raw).trim()).toBe('Explain it');
  });

  it('removes the request heading paired with browser metadata', () => {
    expect(chatGptPromptPreview(`${ambient}\n\n## My request: Check this`).trim()).toBe(
      'Check this',
    );
  });

  it('preserves a request heading that is part of an ordinary prompt', () => {
    const heading = '## My request:\nCheck this';
    expect(chatGptPromptPreview(heading)).toBe(heading);
  });

  it('shows the request body when response annotations accompany a non-empty prompt', () => {
    const raw =
      'Response annotations:\n\n## Annotation 1\nSelected text: excerpt\nComment: First note\n\n## My request:\nFollow up';
    expect(chatGptPromptPreview(raw).trim()).toBe('Follow up');
  });

  it('uses the first annotation comment when response annotations have an empty body', () => {
    const raw =
      'Response annotations:\n\n## Annotation 1\nSelected text: excerpt\nComment: First note\n\n## Annotation 2\nComment: Second note\n\n## My request:\n';
    expect(chatGptPromptPreview(raw)).toBe('First note');
  });

  it('falls back to the first annotation line when no explicit comment label is present', () => {
    const raw = '# Response annotations:\n- First note\n- Second note';
    expect(chatGptPromptPreview(raw)).toBe('First note');
  });

  it('keeps the raw text when response annotations have no extractable text', () => {
    const raw = 'Response annotations:\n\n## Annotation 1\nSelected text: excerpt';
    expect(chatGptPromptPreview(raw)).toBe(raw);
  });
});
