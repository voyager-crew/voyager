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

  describe('comments on an earlier reply', () => {
    const annotated = (items: unknown, request: string) =>
      `\n# Response annotations:\n\n<response-annotations>\n${JSON.stringify(items)}\n</response-annotations>\n${request}`;
    const items = [
      { id: '1', text: 'Selected passage' },
      { id: '2', text: 'Another passage', annotation: 'First comment\n## My request:\nstill it' },
      { id: '3', text: 'Third passage', annotation: 'Second comment' },
    ];

    it('shows what the user typed below them', () => {
      expect(chatGptPromptPreview(annotated(items, '\n## My request:\nFollow up\n'))).toBe(
        'Follow up',
      );
    });

    it('shows the first comment when nothing was typed', () => {
      for (const request of ['', '\n## My request:\n\n']) {
        expect(chatGptPromptPreview(annotated(items, request))).toBe(items[1].annotation);
      }
    });

    it('shows the passage when it has no comment', () => {
      expect(chatGptPromptPreview(annotated(items.slice(0, 1), ''))).toBe('Selected passage');
    });

    it('keeps the raw text of a block it cannot read', () => {
      const raw = '# Response annotations:\n<response-annotations>\n{\n</response-annotations>';
      expect(chatGptPromptPreview(raw)).toBe(raw);
    });
  });
});
